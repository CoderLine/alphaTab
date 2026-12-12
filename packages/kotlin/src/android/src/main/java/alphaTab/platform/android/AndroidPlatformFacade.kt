@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.platform.android

import alphaTab.AlphaTabApiBase
import alphaTab.EventEmitter
import alphaTab.IEventEmitter
import alphaTab.core.ecmaScript.Error
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.importer.ScoreLoader
import alphaTab.model.Score
import alphaTab.platform.IPlatformFacade
import alphaTab.platform.InitialSource
import alphaTab.platform.hosted.IRenderImageAdapter
import alphaTab.platform.jvm.JavaSynthPlayerOutputFactory
import alphaTab.platform.jvm.JavaThreadAlphaTabRendererWorker
import alphaTab.platform.jvm.MediaPlayerSoundFont
import alphaTab.platform.worker.AlphaTabWorkerScoreRenderer
import alphaTab.rendering.IScoreRenderer
import alphaTab.rendering.RenderFinishedEventArgs
import alphaTab.synth.AlphaSynth
import alphaTab.synth.ExternalMediaSynthOutput
import alphaTab.synth.IAlphaSynth
import alphaTab.synth.IAudioExporterWorker
import alphaTab.synth.createWithAudioDevice
import alphaTab.synth.player.SynthPlayerFactory
import android.content.Context
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.InputStream

/** The images of the Android hosts: bitmaps, none kept for hidden partials. */
internal object AndroidImageAdapter : IRenderImageAdapter {
    override fun create(result: RenderFinishedEventArgs): Any? = AndroidRenderImages.create(result)

    override fun release(image: Any?) {
        AndroidRenderImages.release(image)
    }

    override val retentionBudget: Double
        get() = 0.0
}

/**
 * The platform services of the Android API objects, independent of the host displaying them.
 *
 * It keeps no reference to a view or an activity; it holds only the application context. Hosts
 * attach to the surface of the API object.
 */
internal class AndroidPlatformFacade<TSettings>(context: Context) : IPlatformFacade<TSettings> {
    private val _appContext: Context = context.applicationContext ?: context
    private val _uiLooper = Handler(Looper.getMainLooper())
    private val _scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var _isDestroyed = false

    /** The dispatcher reading and parsing the data of `load` and `loadSoundFont`. */
    internal var ioDispatcher: CoroutineDispatcher = Dispatchers.IO

    /** Counts the loads; a finished read only applies if no later load started. */
    private var _loadId = 0
    private var _pendingLoad: Job? = null

    /** Whether a load read on the [ioDispatcher] is still running. */
    internal val isLoadPending: Boolean
        get() = _pendingLoad != null

    private var _restorableSource: String? = null
    private var _restorableScore: Score? = null

    private lateinit var _api: AlphaTabApiBase<TSettings>

    private val _audioFocus = AudioFocusHandler(_appContext, { _api.pause() }, { _api.play() })

    /** Whether the API object holds the audio focus while playing, see [AudioFocusHandler]. */
    var handleAudioFocus: Boolean
        get() = _audioFocus.isEnabled
        set(value) {
            _audioFocus.isEnabled = value
        }

    override val resizeThrottle: Double
        get() = 25.0

    override val areWorkersSupported: Boolean
        get() = true

    override val canRender: Boolean
        get() = true

    override val canRenderChanged: IEventEmitter = EventEmitter()

    override val isUiThread: Boolean
        get() = Looper.myLooper() === Looper.getMainLooper()

    override fun initialize(api: AlphaTabApiBase<TSettings>) {
        _api = api
        // a score displayed by any means supersedes the read of a pending load
        api.scoreLoaded.on { cancelPendingLoad() }
        api.playerStateChanged.on { e ->
            _audioFocus.onPlayerStateChanged(e.state)
        }
    }

    override fun destroy() {
        _isDestroyed = true
        _scope.cancel()
        _audioFocus.release()
        _restorableScore = null
    }

    /**
     * The source of the displayed score if it was loaded from a [android.net.Uri] or a URI string
     * through `load`, or recorded with [rememberSource]; `null` otherwise.
     */
    internal val restorableSource: String?
        get() {
            val score = _api.score
            return if (score != null && score === _restorableScore) _restorableSource else null
        }

    /** Records [source] as the origin of [score], see [restorableSource]. */
    internal fun rememberSource(source: String, score: Score) {
        _restorableSource = source
        _restorableScore = score
    }

    override fun createWorkerRenderer(): IScoreRenderer {
        val worker = JavaThreadAlphaTabRendererWorker(this::postToUi)
        return AlphaTabWorkerScoreRenderer(_api.settings, worker, _api.surface.renderScale)
    }

    override fun postToUi(action: () -> Unit) {
        _uiLooper.post(action)
    }

    override fun now(): Double = System.nanoTime() / 1_000_000.0

    override fun discardRenderResult(result: RenderFinishedEventArgs) {
        AndroidRenderImages.discard(result)
    }

    override fun initialSource(): InitialSource? = null

    override fun triggerEvent(name: String, details: Any?, nativeEvent: Any?) {
        // Kotlin code receives the events through the emitters of the API object.
    }

    private fun openDefaultSoundFont(): InputStream {
        return _appContext.assets.open("sonivox.sf3")
    }

    /**
     * The outputs of the players and audio exporters: synthesis threads replying on the UI thread,
     * synthesized playback on an [AudioTrackSynthDevice].
     */
    private val _synthOutputs: JavaSynthPlayerOutputFactory by lazy {
        JavaSynthPlayerOutputFactory(this::postToUi) { sink, sampleRate ->
            AudioTrackSynthDevice(_appContext, sink, sampleRate)
        }
    }

    override fun createWorkerPlayer(): IAlphaSynth {
        val player = AlphaSynth.createWithAudioDevice(_api.settings, this::postToUi) { sink, sampleRate ->
            AudioTrackSynthDevice(_appContext, sink, sampleRate)
        }
        player.ready.on {
            player.loadSoundFont(readDefaultSoundFont(), false)
        }
        return player
    }

    private fun readDefaultSoundFont(): Uint8Array {
        return openDefaultSoundFont().use {
            Uint8Array(it.readBytes())
        }
    }

    /** A player following a media; plays the song with the default sound font in the mixed player modes. */
    private fun withDefaultSoundFont(player: IAlphaSynth): IAlphaSynth =
        MediaPlayerSoundFont.loadWhenReady(player, _api.settings, this::postToUi, this::readDefaultSoundFont)

    override fun createWorkerAudioExporter(synth: IAlphaSynth?): IAudioExporterWorker {
        return SynthPlayerFactory.createAudioExporter(_synthOutputs, synth)
    }

    override fun createBackingTrackPlayer(): IAlphaSynth {
        val output = AndroidBackingTrackSynthOutput(_appContext, this::beginInvoke)
        return withDefaultSoundFont(
            SynthPlayerFactory.createExternalPlayer(_synthOutputs, output, _api.settings, output.mediaEnded)
        )
    }

    override fun createExternalMediaPlayer(): IAlphaSynth {
        return withDefaultSoundFont(
            SynthPlayerFactory.createExternalPlayer(_synthOutputs, ExternalMediaSynthOutput(), _api.settings)
        )
    }

    override fun beginInvoke(action: () -> Unit) {
        // post to "own" event loop if running inside worker
        val renderWorker = JavaThreadAlphaTabRendererWorker.currentThreadWorker
        if (renderWorker != null) {
            renderWorker.postToWorker(action)
            return
        }
        postToUi(action)
    }

    // The delay runs off the UI thread; only the action is posted to it.
    override fun throttle(action: () -> Unit, delay: Double): () -> Unit {
        var job: Job? = null
        return {
            job?.cancel()
            @Suppress("AssignedValueIsNeverRead")
            job = _scope.launch {
                delay(delay.toLong())
                postToUi(action)
            }
        }
    }

    /**
     * Loads a score from [data]: a [Score], bytes, an input stream, a [android.net.Uri], a URI
     * string or an asset source. Everything but a [Score] is read and parsed on the
     * [ioDispatcher], and [success] or [error] is posted to the main thread. A new load cancels
     * the read of a pending one.
     */
    override fun load(
        data: Any?,
        success: (arg1: Score) -> Unit,
        error: (arg1: Error) -> Unit
    ): Boolean {
        if (data is Score) {
            cancelPendingLoad()
            success(data)
            return true
        }

        val read = AndroidDataSource.reader(_appContext, data) ?: return false
        val source = AndroidDataSource.restorableSource(data)
        val settings = _api.settings
        cancelPendingLoad()
        val loadId = _loadId
        fun complete(apply: () -> Unit) {
            postToUi {
                if (!_isDestroyed && loadId == _loadId) {
                    _pendingLoad = null
                    apply()
                }
            }
        }
        _pendingLoad = _scope.launch(ioDispatcher) {
            val score = try {
                ScoreLoader.loadScoreFromBytes(read(), settings)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                complete { error(e) }
                return@launch
            }
            complete {
                if (source != null) {
                    rememberSource(source, score)
                }
                success(score)
            }
        }
        return true
    }

    /** Cancels a pending read and drops its result; later loads are not affected. */
    private fun cancelPendingLoad() {
        _loadId++
        val pending = _pendingLoad ?: return
        _pendingLoad = null
        pending.cancel()
    }

    override fun loadSoundFont(data: Any?, append: Boolean): Boolean {
        if (_api.player == null) {
            return false
        }
        val read = AndroidDataSource.reader(_appContext, data) ?: return false
        if (!AndroidDataSource.isDeferred(data)) {
            _api.player?.loadSoundFont(read(), append)
            return true
        }

        _scope.launch(ioDispatcher) {
            val bytes = try {
                read()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                postToUi {
                    if (!_isDestroyed) {
                        _api.onError(e)
                    }
                }
                return@launch
            }
            postToUi {
                if (!_isDestroyed) {
                    _api.player?.loadSoundFont(bytes, append)
                }
            }
        }
        return true
    }
}

@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.platform.android

import alphaTab.AlphaTabApiBase
import alphaTab.EventEmitter
import alphaTab.IEventEmitter
import alphaTab.Logger
import alphaTab.Settings
import alphaTab.core.ecmaScript.Error
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.importer.ScoreLoader
import alphaTab.model.Score
import alphaTab.platform.Cursors
import alphaTab.platform.IContainer
import alphaTab.platform.IMouseEventArgs
import alphaTab.platform.IUiFacade
import alphaTab.platform.jvm.JavaSynthPlayerOutputFactory
import alphaTab.platform.jvm.JavaThreadAlphaTabRendererWorker
import alphaTab.platform.jvm.MediaPlayerSoundFont
import alphaTab.platform.skia.AlphaSkiaImage
import alphaTab.platform.worker.AlphaTabWorkerScoreRenderer
import alphaTab.rendering.IScoreRenderer
import alphaTab.rendering.RenderFinishedEventArgs
import alphaTab.rendering.utils.Bounds
import alphaTab.synth.AlphaSynth
import alphaTab.synth.ExternalMediaSynthOutput
import alphaTab.synth.IAlphaSynth
import alphaTab.synth.IAudioExporterWorker
import alphaTab.synth.createWithAudioDevice
import alphaTab.synth.player.SynthPlayerFactory
import android.content.Context
import android.graphics.Bitmap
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
import java.io.FileNotFoundException
import java.io.InputStream
import java.nio.ByteBuffer

/** The asset path the artifact `alphaTab-soundfont` ships the default SoundFont at. */
private const val DEFAULT_SOUND_FONT_ASSET = "alphaTab/default.sf3"

/**
 * The UI facade of the Android engines, independent of the host displaying them.
 *
 * It reads the [Settings] from the settings container once in [initialize] and keeps no
 * reference to the container, a view or an activity; it holds only the application context. The
 * view state lives in the models of [surface], which the attached host draws.
 *
 * @param settingsOf Reads the settings from the settings container passed to [initialize].
 */
internal class AndroidUiFacade<TSettings>(
    context: Context,
    private val settingsOf: (TSettings) -> Settings
) : IUiFacade<TSettings> {
    private val _appContext: Context = context.applicationContext ?: context
    private val _uiLooper = Handler(Looper.getMainLooper())
    private val _scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var _isDestroyed = false

    /** The dispatcher reading and parsing the data of `load` and `loadSoundFont`. */
    internal var ioDispatcher: CoroutineDispatcher = Dispatchers.IO

    /** Counts the loads; a finished load only applies if no later one started. */
    private var _loadId = 0
    private var _pendingLoad: Job? = null

    /** Whether a load read on the [ioDispatcher] is still running. */
    internal val isLoadPending: Boolean
        get() = _pendingLoad != null

    private var _restorableSource: String? = null
    private var _restorableScore: Score? = null

    val surface: AlphaTabSurface = AlphaTabSurface(this::runOnUiThread, this::postToUIThread)

    lateinit var api: AlphaTabApiBase<TSettings>

    private val _audioFocus = AudioFocusHandler(_appContext, { api.pause() }, { api.play() })

    /** Whether the engine holds the audio focus while playing, see [AudioFocusHandler]. */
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

    override val rootContainer: IContainer
        get() = surface.rootContainer

    override val rootContainerBecameVisible: IEventEmitter
        get() = surface.rootContainer.rootContainerBecameVisible

    private val _canRenderChanged: EventEmitter = EventEmitter()
    override val canRenderChanged: IEventEmitter
        get() = _canRenderChanged

    override fun initialize(api: AlphaTabApiBase<TSettings>, settings: TSettings) {
        this.api = api
        api.settings = settingsOf(settings)
        // A score displayed by any means (tex, renderScore, a load) supersedes a pending load.
        api.scoreLoaded.on { cancelPendingLoad() }
        surface.renderSurface.requestRender = {
            api.renderer.renderResult(it)
        }
        surface.onDensityChanged = {
            if (api.score != null) {
                api.updateSettings()
                api.render()
            }
        }
    }

    /**
     * Attaches a host; [density] refreshes `Environment.highDpiFactor`.
     * @see AlphaTabSurface.attach
     */
    internal fun attach(port: ScrollPort, density: Float) {
        surface.attach(port, density)
    }

    /** @see AlphaTabSurface.detach */
    internal fun detach(port: ScrollPort) {
        surface.detach(port)
    }

    /**
     * The source of the displayed score if it was loaded from a [android.net.Uri] or a URI string
     * through [load], or recorded with [rememberSource]; `null` otherwise.
     */
    internal val restorableSource: String?
        get() {
            val score = api.score
            return if (score != null && score === _restorableScore) _restorableSource else null
        }

    /** Records [source] as the origin of [score], see [restorableSource]. */
    internal fun rememberSource(source: String, score: Score) {
        _restorableSource = source
        _restorableScore = score
    }

    override fun createWorkerRenderer(): IScoreRenderer {
        val worker = JavaThreadAlphaTabRendererWorker(this::postToUIThread)
        return AlphaTabWorkerScoreRenderer(api, worker)
    }

    private fun postToUIThread(action: () -> Unit) {
        _uiLooper.post(action)
    }

    private fun runOnUiThread(action: () -> Unit) {
        if (Looper.myLooper() === Looper.getMainLooper()) {
            action()
        } else {
            postToUIThread(action)
        }
    }

    /**
     * The asset `alphaTab/default.sf3` of the artifact `alphaTab-soundfont`; `null` when the app
     * excludes that dependency.
     */
    private fun openDefaultSoundFont(): InputStream? {
        return try {
            _appContext.assets.open(DEFAULT_SOUND_FONT_ASSET)
        } catch (_: FileNotFoundException) {
            Logger.info(
                "AlphaSynth",
                "No default SoundFont found (asset $DEFAULT_SOUND_FONT_ASSET); the synthesizer plays once a SoundFont is loaded"
            )
            null
        }
    }

    /**
     * The outputs of the players and audio exporters: synthesis threads replying on the UI thread,
     * synthesized playback on an [AudioTrackSynthDevice].
     */
    private val _synthOutputs: JavaSynthPlayerOutputFactory by lazy {
        JavaSynthPlayerOutputFactory(this::postToUIThread) { sink, sampleRate ->
            AudioTrackSynthDevice(_appContext, sink, sampleRate)
        }
    }

    override fun createWorkerPlayer(): IAlphaSynth {
        val player = AlphaSynth.createWithAudioDevice(api.settings, this::postToUIThread) { sink, sampleRate ->
            AudioTrackSynthDevice(_appContext, sink, sampleRate)
        }
        player.ready.on {
            readDefaultSoundFont()?.let { player.loadSoundFont(it, false) }
        }
        return player
    }

    /** The data of the default SoundFont, see [openDefaultSoundFont]. */
    internal fun readDefaultSoundFont(): Uint8Array? {
        return openDefaultSoundFont()?.use {
            Uint8Array(it.readBytes())
        }
    }

    /** A player following a media; plays the song with the default sound font in the mixed player modes. */
    private fun withDefaultSoundFont(player: IAlphaSynth): IAlphaSynth =
        MediaPlayerSoundFont.loadWhenReady(player, api.settings, this::postToUIThread, this::readDefaultSoundFont)

    override fun createWorkerAudioExporter(synth: IAlphaSynth?): IAudioExporterWorker {
        return SynthPlayerFactory.createAudioExporter(_synthOutputs, synth)
    }

    override fun destroy() {
        _isDestroyed = true
        _scope.cancel()
        _audioFocus.release()
        surface.detachAny()
        surface.renderSurface.clear()
        surface.cursors.hide()
        _restorableScore = null
    }

    override fun triggerEvent(
        container: IContainer,
        eventName: String,
        details: Any?,
        originalEvent: IMouseEventArgs?
    ) {
        // Kotlin code receives the events through the emitters of the API object.
    }

    override fun initialRender() {
        api.playerStateChanged.on { e ->
            _audioFocus.onPlayerStateChanged(e.state)
        }

        api.renderer.preRender.on { _ ->
            surface.renderSurface.clear()
        }

        rootContainerBecameVisible.on {
            api.renderer.width = rootContainer.width
            api.renderer.updateSettings(api.settings)
            if (api.score != null) {
                api.render()
            }
        }
    }

    override fun beginAppendRenderResults(renderResults: RenderFinishedEventArgs?) {
        if (renderResults != null) {
            postToUIThread {
                surface.renderSurface.add(renderResults)
            }
        }
    }

    override fun beginUpdateRenderResults(renderResults: RenderFinishedEventArgs) {
        postToUIThread {
            val renderResult = renderResults.renderResult
            if (renderResult is AlphaSkiaImage) {
                renderResults.renderResult = convertAlphaSkiaImageToAndroidBitmap(renderResult)
            }
            surface.renderSurface.fill(renderResults)
        }
    }

    private fun convertAlphaSkiaImageToAndroidBitmap(renderResult: AlphaSkiaImage): Bitmap {
        renderResult.use {
            val bitmap = Bitmap.createBitmap(
                renderResult.width.toInt(), renderResult.height.toInt(),
                Bitmap.Config.ARGB_8888
            )
            val pixels = renderResult.readPixels()!!
            bitmap.copyPixelsFromBuffer(ByteBuffer.wrap(pixels.asByteArray()))
            return bitmap
        }
    }

    override fun destroyCursors() {
        runOnUiThread {
            surface.cursors.hide()
        }
    }

    override fun createCursors(): Cursors {
        runOnUiThread {
            surface.cursors.show()
        }
        return Cursors(
            surface.createCursorWrapper(),
            surface.createBarCursor(),
            surface.createBeatCursor(),
            surface.createSelectionWrapper()
        )
    }

    override fun createCanvasElement(): IContainer {
        return surface.canvasContainer
    }

    override fun beginInvoke(action: () -> Unit) {
        // post to "own" event loop if running inside worker
        val renderWorker = JavaThreadAlphaTabRendererWorker.currentThreadWorker
        if (renderWorker != null) {
            renderWorker.postToWorker(action)
            return
        }

        // not in worker -> run on main
        postToUIThread(action)
    }

    override fun removeHighlights() {
        // Partials are bitmaps: there are no elements to highlight.
    }

    override fun highlightElements(groupId: String, masterBarIndex: Double) {
        // Partials are bitmaps: there are no elements to highlight.
    }

    // The main throttle scope is not on Main but we then trigger the actual logic via postToUIThread.
    // this way we do not load the UI thread unnecessarily until we have actual work.
    override fun throttle(action: () -> Unit, delay: Double): () -> Unit {
        var job: Job? = null
        return {
            job?.cancel()
            @Suppress("AssignedValueIsNeverRead")
            job = _scope.launch {
                delay(delay.toLong())
                postToUIThread(action)
            }
        }
    }

    override fun createSelectionElement(): IContainer {
        return surface.createSelectionElement()
    }

    override fun getScrollContainer(): IContainer {
        return rootContainer
    }

    override fun getOffset(scrollElement: IContainer?, container: IContainer): Bounds {
        val root = surface.rootContainer
        return if (scrollElement == null) {
            Bounds(0.0, 0.0, container.width, container.height)
        } else {
            // the score starts after the content padding of the scrollable area
            Bounds(root.contentLeft, root.contentTop, container.width, container.height)
        }
    }

    private fun scrollDuration(speed: Double): Int = if (speed < 10) 0 else speed.toInt()

    override fun scrollToX(scrollElement: IContainer, offset: Double, speed: Double) {
        runOnUiThread {
            surface.port?.scrollToX((offset * surface.scale).toInt(), scrollDuration(speed))
        }
    }

    override fun scrollToY(scrollElement: IContainer, offset: Double, speed: Double) {
        runOnUiThread {
            surface.port?.scrollToY((offset * surface.scale).toInt(), scrollDuration(speed))
        }
    }

    override fun stopScrolling(scrollElement: IContainer) {
        runOnUiThread {
            surface.port?.stopScrolling()
        }
    }

    override fun setCanvasOverflow(
        canvasElement: IContainer,
        overflow: Double,
        isVertical: Boolean
    ) {
        runOnUiThread {
            surface.renderSurface.setOverflow(overflow, isVertical)
        }
    }

    /**
     * Loads a score from [data]: a [Score], bytes, an input stream, a [android.net.Uri] or a URI
     * string. Everything but a [Score] is read and parsed on the [ioDispatcher], and [success] or
     * [error] is posted to the main thread. Every load, and every score displayed otherwise,
     * supersedes a pending load: it is cancelled and its result is dropped.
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
        val source = if (AndroidDataSource.isDeferred(data)) data.toString() else null
        val settings = api.settings
        cancelPendingLoad()
        val loadId = _loadId
        fun complete(apply: () -> Unit) {
            postToUIThread {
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

    /** Cancels a pending load and drops its result; later loads are not affected. */
    private fun cancelPendingLoad() {
        _loadId++
        val pending = _pendingLoad ?: return
        _pendingLoad = null
        pending.cancel()
    }

    override fun loadSoundFont(data: Any?, append: Boolean): Boolean {
        if (api.player == null) {
            return false
        }
        val read = AndroidDataSource.reader(_appContext, data) ?: return false
        if (!AndroidDataSource.isDeferred(data)) {
            api.player?.loadSoundFont(read(), append)
            return true
        }

        _scope.launch(ioDispatcher) {
            val bytes = try {
                read()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                postToUIThread {
                    if (!_isDestroyed) {
                        api.onError(e)
                    }
                }
                return@launch
            }
            postToUIThread {
                if (!_isDestroyed) {
                    api.player?.loadSoundFont(bytes, append)
                }
            }
        }
        return true
    }

    override fun createBackingTrackPlayer(): IAlphaSynth {
        val output = AndroidBackingTrackSynthOutput(_appContext, this::beginInvoke)
        return withDefaultSoundFont(
            SynthPlayerFactory.createExternalPlayer(_synthOutputs, output, api.settings, output.mediaEnded)
        )
    }

    override fun createExternalMediaPlayer(): IAlphaSynth {
        return withDefaultSoundFont(
            SynthPlayerFactory.createExternalPlayer(_synthOutputs, ExternalMediaSynthOutput(), api.settings)
        )
    }
}

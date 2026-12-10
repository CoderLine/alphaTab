package alphaTab.platform.android

import alphaTab.AlphaTabApiBase
import alphaTab.AlphaTabView
import alphaTab.Environment
import alphaTab.EventEmitter
import alphaTab.IEventEmitter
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
import alphaTab.synth.ExternalMediaSynthOutput
import alphaTab.synth.AlphaSynth
import alphaTab.synth.IAlphaSynth
import alphaTab.synth.createWithAudioDevice
import alphaTab.synth.IAudioExporterWorker
import alphaTab.synth.player.SynthPlayerFactory
import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.RelativeLayout
import androidx.core.view.children
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import kotlin.contracts.ExperimentalContracts


@ExperimentalContracts
@ExperimentalUnsignedTypes
@SuppressLint("ClickableViewAccessibility")
internal class AndroidUiFacade : IUiFacade<AlphaTabView> {
    private var _internalRootContainerBecameVisible: EventEmitter? = EventEmitter()
    private val _outerScroll: SuspendableHorizontalScrollView
    private val _innerScroll: SuspendableScrollView
    private val _renderSurface: AlphaTabRenderSurface
    private val _renderWrapper: RelativeLayout

    private val _uiLooper:Handler;

    public constructor(
        outerScroll: SuspendableHorizontalScrollView,
        innerScroll: SuspendableScrollView,
        renderWrapper: RelativeLayout,
        renderSurface: AlphaTabRenderSurface
    ) {
        _outerScroll = outerScroll
        _innerScroll = innerScroll
        _renderSurface = renderSurface
        _renderWrapper = renderWrapper
        _uiLooper = Handler(Looper.getMainLooper())

        rootContainer =
            AndroidRootViewContainer(outerScroll, innerScroll, renderSurface, this::beginInvoke)

        rootContainerBecameVisible = object : IEventEmitter,
            ViewTreeObserver.OnGlobalLayoutListener, View.OnLayoutChangeListener {
            override fun on(value: () -> Unit): () -> Unit {
                if (rootContainer.isVisible) {
                    value()
                } else {
                    outerScroll.viewTreeObserver.addOnGlobalLayoutListener(this)
                    outerScroll.addOnLayoutChangeListener(this)
                }
                return fun() { off(value) }
            }

            override fun off(value: () -> Unit) {
                _internalRootContainerBecameVisible?.off(value)
            }

            override fun onGlobalLayout() {
                outerScroll.viewTreeObserver.removeOnGlobalLayoutListener(this)
                outerScroll.removeOnLayoutChangeListener(this)
                if (rootContainer.isVisible) {
                    _internalRootContainerBecameVisible?.trigger()
                    _internalRootContainerBecameVisible = null
                }
            }

            override fun onLayoutChange(
                v: View?,
                left: Int,
                top: Int,
                right: Int,
                bottom: Int,
                oldLeft: Int,
                oldTop: Int,
                oldRight: Int,
                oldBottom: Int
            ) {
                onGlobalLayout()
            }
        }
    }


    public override val resizeThrottle: Double
        get() = 25.0

    public override val areWorkersSupported: Boolean
        get() = true

    override val canRender: Boolean
        get() = true

    public lateinit var api: AlphaTabApiBase<AlphaTabView>
    public lateinit var settingsContainer: AlphaTabView

    public override fun initialize(api: AlphaTabApiBase<AlphaTabView>, settings: AlphaTabView) {
        this.api = api
        settingsContainer = settings
        api.settings = settings.settings
        _renderSurface.requestRender = {
            api.renderer.renderResult(it)
        }
        settings.settingsChanged.on(this::onSettingsChanged)
        api.settingsUpdated.on(this::onSettingsUpdated)
    }

    private fun onSettingsChanged() {
        api.settings = settingsContainer.settings
        api.updateSettings()
        api.render()
    }

    private fun onSettingsUpdated() {
        (this._cursors?.barCursor as AndroidViewContainer?)?.view?.setBackgroundColor(
            settingsContainer.barCursorFillColor
        )
        (this._cursors?.beatCursor as AndroidViewContainer?)?.view?.setBackgroundColor(
            settingsContainer.beatCursorFillColor
        )

        val selectionWrapper = (this._cursors?.selectionWrapper as AndroidViewContainer?)?.view
        if (selectionWrapper is ViewGroup) {
            for (c in selectionWrapper.children) {
                c.setBackgroundColor(
                    settingsContainer.selectionFillColor
                )
            }
        }
    }

    override fun createWorkerRenderer(): IScoreRenderer {
        val worker = JavaThreadAlphaTabRendererWorker(this::postToUIThread)
        return AlphaTabWorkerScoreRenderer(api, worker)
    }

    private fun postToUIThread(action: () -> Unit) {
        _uiLooper.post(action)
    }

    private fun openDefaultSoundFont(): InputStream {
        return settingsContainer.context.assets.open("sonivox.sf2")
    }

    /**
     * The outputs of the players and audio exporters: synthesis threads replying on the UI thread,
     * synthesized playback on an [AudioTrackSynthDevice].
     */
    private val _synthOutputs: JavaSynthPlayerOutputFactory by lazy {
        val context = _renderWrapper.context
        JavaSynthPlayerOutputFactory(this::postToUIThread) { sink, sampleRate ->
            AudioTrackSynthDevice(context, sink, sampleRate)
        }
    }

    override fun createWorkerPlayer(): IAlphaSynth {
        val context = _renderWrapper.context
        val player = AlphaSynth.createWithAudioDevice(api.settings, this::postToUIThread) { sink, sampleRate ->
            AudioTrackSynthDevice(context, sink, sampleRate)
        }
        player.ready.on {
            player.loadSoundFont(readDefaultSoundFont(), false)
        }
        return player
    }

    private fun readDefaultSoundFont(): Uint8Array {
        val bos = ByteArrayOutputStream()
        openDefaultSoundFont().use {
            it.copyTo(bos)
        }
        return Uint8Array(bos.toByteArray().toUByteArray())
    }

    /** A player following a media; plays the song with the default sound font in the mixed player modes. */
    private fun withDefaultSoundFont(player: IAlphaSynth): IAlphaSynth =
        MediaPlayerSoundFont.loadWhenReady(player, api.settings, this::postToUIThread, this::readDefaultSoundFont)

    override fun createWorkerAudioExporter(synth: IAlphaSynth?): IAudioExporterWorker {
        return SynthPlayerFactory.createAudioExporter(_synthOutputs, synth)
    }


    override var rootContainer: IContainer

    private val _canRenderChanged: EventEmitter = EventEmitter()
    override val canRenderChanged: IEventEmitter
        get() = _canRenderChanged

    override var rootContainerBecameVisible: IEventEmitter

    override fun destroy() {
        settingsContainer.settingsChanged.off(this::onSettingsChanged)
        (rootContainer as AndroidRootViewContainer).destroy()
        api.settingsUpdated.off(this::onSettingsUpdated)
    }

    override fun triggerEvent(
        container: IContainer,
        eventName: String,
        details: Any?,
        originalEvent: IMouseEventArgs?
    ) {
    }

    override fun initialRender() {
        api.renderer.preRender.on { _ ->
            _renderSurface.clearPlaceholders()
        }

        rootContainerBecameVisible.on {
            api.renderer.width = rootContainer.width
            api.renderer.updateSettings(api.settings)
            renderTracks()
        }
    }

    private fun renderTracks() {
        settingsContainer.renderTracks()
    }

    override fun beginAppendRenderResults(renderResults: RenderFinishedEventArgs?) {
        postToUIThread {
            if (renderResults != null) {
                _renderSurface.addPlaceholder(renderResults)
            }
        }
    }

    override fun beginUpdateRenderResults(renderResults: RenderFinishedEventArgs) {
        postToUIThread {
            // convert AlphaSkia image to Android Bitmap
            val renderResult = renderResults.renderResult
            if (renderResult is AlphaSkiaImage) {
                renderResults.renderResult = convertAlphaSkiaImageToAndroidBitmap(renderResult)
            }

            _renderSurface.fillPlaceholder(renderResults)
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
        val cursors = _cursors
        if (cursors != null) {
            (cursors.cursorWrapper as AndroidViewContainer).destroy()
            (cursors.beatCursor as AndroidViewContainer).destroy()
            (cursors.barCursor as AndroidViewContainer).destroy()
            (cursors.selectionWrapper as AndroidViewContainer).destroy()

            _renderWrapper.removeView(
                (cursors.cursorWrapper as AndroidViewContainer).view
            )
            _renderWrapper.removeView(
                (cursors.selectionWrapper as AndroidViewContainer).view
            )
        }
    }

    private var _cursors: Cursors? = null
    override fun createCursors(): Cursors? {
        val cursorWrapper = object : RelativeLayout(_renderWrapper.context) {
            override fun onTouchEvent(event: MotionEvent?): Boolean {
                return false
            }
        }
        cursorWrapper.layoutParams = RelativeLayout.LayoutParams(
            RelativeLayout.LayoutParams.MATCH_PARENT,
            RelativeLayout.LayoutParams.MATCH_PARENT
        )
        _renderWrapper.addView(cursorWrapper)

        val selectionWrapper = object : RelativeLayout(_renderWrapper.context) {
            override fun onTouchEvent(event: MotionEvent?): Boolean {
                return false
            }
        }
        selectionWrapper.layoutParams = RelativeLayout.LayoutParams(
            RelativeLayout.LayoutParams.MATCH_PARENT,
            RelativeLayout.LayoutParams.MATCH_PARENT
        )
        _renderWrapper.addView(selectionWrapper)

        val barCursor = object : View(_renderWrapper.context) {
            override fun onTouchEvent(event: MotionEvent?): Boolean {
                return false
            }
        }
        barCursor.layoutParams = RelativeLayout.LayoutParams(
            0,
            0
        )
        barCursor.setBackgroundColor(settingsContainer.barCursorFillColor)
        cursorWrapper.addView(barCursor)

        val beatCursor = object : View(_renderWrapper.context) {
            @SuppressLint("ClickableViewAccessibility")
            override fun onTouchEvent(event: MotionEvent?): Boolean {
                return false
            }
        }
        beatCursor.layoutParams = RelativeLayout.LayoutParams(
            (3 * Environment.highDpiFactor).toInt(),
            0
        )
        beatCursor.setBackgroundColor(settingsContainer.beatCursorFillColor)
        cursorWrapper.addView(beatCursor)

        _cursors = Cursors(
            AndroidViewContainer(cursorWrapper, this::beginInvoke),
            AndroidViewContainer(barCursor, this::beginInvoke),
            AndroidViewContainer(beatCursor, this::beginInvoke),
            AndroidViewContainer(selectionWrapper, this::beginInvoke)
        )
        return _cursors
    }

    override fun createCanvasElement(): IContainer {
        val c = AndroidViewContainer(_renderSurface, this::beginInvoke)
        c.enableUserInteraction(_outerScroll, _innerScroll)
        return c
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
    }

    // The main throttle scope is not on Main but we then trigger the actual logic via postToUIThread.
    // this way we do not load the UI thread unnecessarily until we have actual work.
    private val throttleScope = CoroutineScope(Dispatchers.Default)
    override fun throttle(action: () -> Unit, delay: Double): () -> Unit {
        // we schedule delayed jobs
        var job: Job? = null
        return {
            job?.cancel()
            @Suppress("AssignedValueIsNeverRead")
            job = throttleScope.launch {
                delay(delay.toLong())
                postToUIThread(action)
            }
        }
    }

    override fun createSelectionElement(): IContainer? {
        val selection = object : View(_renderWrapper.context) {
            override fun onTouchEvent(event: MotionEvent?): Boolean {
                return false
            }
        }
        selection.layoutParams = RelativeLayout.LayoutParams(
            0,
            0
        )
        selection.setBackgroundColor(settingsContainer.selectionFillColor)

        return AndroidViewContainer(selection, this::beginInvoke)
    }

    override fun highlightElements(groupId: String, masterBarIndex: Double) {
    }

    override fun getScrollContainer(): IContainer {
        return rootContainer
    }

    override fun getOffset(scrollElement: IContainer?, container: IContainer): Bounds {
        val bounds = Bounds()
        // TODO
        bounds.x = 0.0
        bounds.y = 0.0
        bounds.w = container.width
        bounds.h = container.height
        return bounds
    }

    override fun scrollToX(scrollElement: IContainer, offset: Double, speed: Double) {
        val view = (scrollElement as AndroidRootViewContainer)
        view.scrollToX(offset, speed)
    }

    override fun scrollToY(scrollElement: IContainer, offset: Double, speed: Double) {
        val view = (scrollElement as AndroidRootViewContainer)
        view.scrollToY(offset, speed)
    }

    override fun stopScrolling(scrollElement: IContainer) {
        val view = (scrollElement as AndroidRootViewContainer)
        view.stopScrolling()
    }

    override fun setCanvasOverflow(
        canvasElement: IContainer,
        overflow: Double,
        isVertical: Boolean
    ) {
        val view = (canvasElement as AndroidViewContainer).view
        if (view is AlphaTabRenderSurface) {
            if (isVertical) {
                view.setPadding(0, 0, 0, overflow.toInt())
            } else {
                view.setPadding(0, 0, overflow.toInt(), 0)
            }
        }
    }

    override fun load(
        data: Any?,
        success: (arg1: Score) -> Unit,
        error: (arg1: Error) -> Unit
    ): Boolean {
        when (data) {
            (data is Score) -> {
                success(data as Score)
                return true
            }

            (data is ByteArray) -> {
                success(
                    ScoreLoader.loadScoreFromBytes(
                        Uint8Array((data as ByteArray).asUByteArray()),
                        api.settings
                    )
                )
                return true
            }

            (data is UByteArray) -> {
                success(
                    ScoreLoader.loadScoreFromBytes(
                        Uint8Array((data as UByteArray)),
                        api.settings
                    )
                )
                return true
            }

            (data is InputStream) -> {
                val bos = ByteArrayOutputStream()
                (data as InputStream).copyTo(bos)
                success(
                    ScoreLoader.loadScoreFromBytes(
                        Uint8Array(bos.toByteArray().asUByteArray()),
                        api.settings
                    )
                )
                return true
            }

            else -> {
                return false
            }
        }
    }

    override fun loadSoundFont(data: Any?, append: Boolean): Boolean {
        val player = api.player ?: return false

        when (data) {
            (data is ByteArray) -> {
                player.loadSoundFont(Uint8Array((data as ByteArray).asUByteArray()), append)
                return true
            }

            (data is UByteArray) -> {
                player.loadSoundFont(Uint8Array((data as UByteArray)), append)
                return true
            }

            (data is InputStream) -> {
                val bos = ByteArrayOutputStream()
                (data as InputStream).copyTo(bos)
                player.loadSoundFont(Uint8Array(bos.toByteArray().asUByteArray()), append)
                return true
            }

            else -> {
                return false
            }
        }
    }

    override fun createBackingTrackPlayer(): IAlphaSynth {
        val output = AndroidBackingTrackSynthOutput(_renderWrapper.context, this::beginInvoke)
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

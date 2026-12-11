package alphaTab.platform.android

import alphaTab.Environment
import alphaTab.EventEmitter
import alphaTab.EventEmitterOfT
import alphaTab.IEventEmitter
import alphaTab.IEventEmitterOfT
import alphaTab.platform.IContainer
import alphaTab.platform.IMouseEventArgs

/**
 * The part of an engine a host displays: the models to draw, the attachment of the host's
 * [ScrollPort] and the pointer input of the host.
 *
 * An engine outlives its hosts: a host attaches when it is shown and detaches when it goes away,
 * and a later host attaches to the same engine without reloading or re-rendering the score. Only
 * one host is attached at a time; attaching another one detaches the previous host.
 *
 * All members are used on the main thread.
 * @since 1.10.0
 */
public class AlphaTabSurface internal constructor(
    private val uiInvoke: (action: () -> Unit) -> Unit,
    private val uiPost: (action: () -> Unit) -> Unit = uiInvoke
) {
    /** The rendered partials to draw. */
    public val renderSurface: RenderSurfaceModel = RenderSurfaceModel()

    /** The cursors and the selection to draw on top of the partials. */
    public val cursors: CursorModel = CursorModel()

    private var _port: ScrollPort? = null
    private var _viewportWidth = 0
    private var _viewportHeight = 0

    /** Called after [attach] changed `Environment.highDpiFactor`. */
    internal var onDensityChanged: () -> Unit = {}

    internal val rootContainer: RootContainer = RootContainer()
    internal val canvasContainer: CanvasContainer = CanvasContainer()

    internal var scale: Double
        get() = renderSurface.scale
        private set(value) {
            renderSurface.scale = value
            cursors.scale = value
        }

    init {
        scale = Environment.highDpiFactor
    }

    internal val port: ScrollPort?
        get() = _port

    /** Whether a host is attached. */
    public val isAttached: Boolean
        get() = _port != null

    /**
     * Attaches the host owning [port], taking the engine from a previously attached host.
     * [density] is the display density of the host (`DisplayMetrics.density`); the score is
     * re-rendered when it differs from the density of the last render. Attaching the attached port
     * again applies a new density.
     */
    public fun attach(port: ScrollPort, density: Float) {
        val previous = _port
        if (previous != null && previous !== port) {
            detach(previous)
        }
        _port = port
        val factor = density.toDouble()
        if (factor > 0 && factor != Environment.highDpiFactor) {
            Environment.highDpiFactor = factor
            scale = factor
            onDensityChanged()
        } else {
            scale = Environment.highDpiFactor
        }
        viewportChanged()
    }

    /**
     * Detaches the host owning [port] and releases the bitmaps drawn by it. Does nothing when
     * another host took the engine in the meantime.
     */
    public fun detach(port: ScrollPort) {
        if (_port == null || _port !== port) {
            return
        }
        port.stopScrolling()
        _port = null
        renderSurface.clearViewport()
    }

    /** Detaches whichever host is attached. */
    internal fun detachAny() {
        _port?.let { detach(it) }
    }

    /** Tells the engine that the viewport size or the scroll offsets of the attached host changed. */
    public fun viewportChanged() {
        val port = _port ?: return
        val width = port.viewportWidth
        val height = port.viewportHeight
        if (width != _viewportWidth || height != _viewportHeight) {
            _viewportWidth = width
            _viewportHeight = height
            rootContainer.raiseResize()
        }
        if (rootContainer.isVisible) {
            rootContainer.raiseBecameVisible()
        }
        renderSurface.setViewport(
            (port.scrollX - port.contentLeft).toFloat(),
            (port.scrollY - port.contentTop).toFloat(),
            width.toFloat(),
            height.toFloat()
        )
    }

    /**
     * A finger went down at the given content position (device pixels). This starts a
     * seek-to-click or a playback range selection, depending on the player settings.
     * Every [pointerDown] must be followed by exactly one [pointerUp].
     * @return Whether the engine handles the gesture.
     */
    public fun pointerDown(x: Float, y: Float): Boolean {
        val args = AndroidMouseEventArgs(x / scale, y / scale, this)
        (canvasContainer.mouseDown as EventEmitterOfT<IMouseEventArgs>).trigger(args)
        return args.defaultPrevented
    }

    /** The finger of the current gesture moved to the given content position (device pixels). */
    public fun pointerMove(x: Float, y: Float) {
        (canvasContainer.mouseMove as EventEmitterOfT<IMouseEventArgs>)
            .trigger(AndroidMouseEventArgs(x / scale, y / scale, this))
    }

    /** The finger of the current gesture went up at the given content position (device pixels). */
    public fun pointerUp(x: Float, y: Float) {
        (canvasContainer.mouseUp as EventEmitterOfT<IMouseEventArgs>)
            .trigger(AndroidMouseEventArgs(x / scale, y / scale, this))
    }

    /** The container alphaTab sees as its root: the viewport of the attached host. */
    internal inner class RootContainer : AndroidContainer() {
        private var _becameVisible = EventEmitter()

        val rootContainerBecameVisible: IEventEmitter = object : IEventEmitter {
            override fun on(value: () -> Unit): () -> Unit {
                if (isVisible) {
                    value()
                    return {}
                }
                return _becameVisible.on(value)
            }

            override fun off(value: () -> Unit) {
                _becameVisible.off(value)
            }
        }

        fun raiseResize() {
            (resize as EventEmitter).trigger()
        }

        /** Calls the listeners waiting for visibility once and forgets them. */
        fun raiseBecameVisible() {
            val listeners = _becameVisible
            _becameVisible = EventEmitter()
            listeners.trigger()
        }

        override var width: Double
            get() = _viewportWidth / scale
            set(@Suppress("UNUSED_PARAMETER") value) {}

        override var height: Double
            get() = _viewportHeight / scale
            set(@Suppress("UNUSED_PARAMETER") value) {}

        override val isVisible: Boolean
            get() = _port != null && _viewportWidth > 0

        override var scrollLeft: Double
            get() = (_port?.scrollX ?: 0) / scale
            set(value) {
                uiInvoke { _port?.scrollToX((value * scale).toInt(), 0) }
            }

        override var scrollTop: Double
            get() = (_port?.scrollY ?: 0) / scale
            set(value) {
                uiInvoke { _port?.scrollToY((value * scale).toInt(), 0) }
            }

        val contentLeft: Double
            get() = (_port?.contentLeft ?: 0) / scale

        val contentTop: Double
            get() = (_port?.contentTop ?: 0) / scale
    }

    /**
     * The container of the rendered partials, in content space. Its size is the final size of a
     * render and applies after the partials of that render, which are posted to the main thread
     * and report the previous size while a resize is laid out.
     */
    internal inner class CanvasContainer : AndroidContainer() {
        private var _width = 0.0
        private var _height = 0.0

        override var width: Double
            get() = _width
            set(value) {
                _width = value
                uiPost { renderSurface.setTotalSize(_width, _height) }
            }

        override var height: Double
            get() = _height
            set(value) {
                _height = value
                uiPost { renderSurface.setTotalSize(_width, _height) }
            }

        override val isVisible: Boolean
            get() = rootContainer.isVisible
    }

    internal fun createCursorWrapper(): IContainer = AndroidContainer()

    internal fun createBarCursor(): IContainer = object : AndroidContainer() {
        override fun applyBounds(x: Double, y: Double, w: Double, h: Double) {
            uiInvoke { cursors.placeBarCursor(x, y, w, h) }
        }
    }

    internal fun createBeatCursor(): IContainer = object : AndroidContainer() {
        override fun applyBounds(x: Double, y: Double, w: Double, h: Double) {
            uiInvoke { cursors.placeBeatCursor(x, y, w, h) }
        }

        override fun transitionToX(duration: Double, x: Double) {
            uiInvoke { cursors.transitionBeatCursorTo(duration, x) }
        }

        override fun stopAnimation() {
            uiInvoke { cursors.stopBeatCursor() }
        }
    }

    internal fun createSelectionWrapper(): IContainer = object : AndroidContainer() {
        override fun appendChild(child: IContainer) {
            val bounds = (child as AndroidContainer).bounds
            uiInvoke { cursors.addSelection(bounds[0], bounds[1], bounds[2], bounds[3]) }
        }

        override fun clear() {
            uiInvoke { cursors.clearSelection() }
        }
    }

    internal fun createSelectionElement(): IContainer = AndroidContainer()
}

/**
 * A container without a view of its own: it remembers its bounds and leaves their display to a
 * model.
 */
internal open class AndroidContainer : IContainer {
    /** The last bounds passed to [setBounds]: x, y, width and height. */
    val bounds: DoubleArray = DoubleArray(4)

    override fun setBounds(x: Double, y: Double, w: Double, h: Double) {
        // NaN keeps the previous value, as on the web.
        if (!x.isNaN()) bounds[0] = x
        if (!y.isNaN()) bounds[1] = y
        if (!w.isNaN()) bounds[2] = w
        if (!h.isNaN()) bounds[3] = h
        applyBounds(bounds[0], bounds[1], bounds[2], bounds[3])
    }

    protected open fun applyBounds(x: Double, y: Double, w: Double, h: Double) {
    }

    override var width: Double = 0.0
    override var height: Double = 0.0
    override val isVisible: Boolean
        get() = true
    override var scrollLeft: Double = 0.0
    override var scrollTop: Double = 0.0

    override fun appendChild(child: IContainer) {
    }

    override fun stopAnimation() {
    }

    override fun transitionToX(duration: Double, x: Double) {
    }

    override fun clear() {
    }

    override var resize: IEventEmitter = EventEmitter()
    override var mouseDown: IEventEmitterOfT<IMouseEventArgs> = EventEmitterOfT()
    override var mouseMove: IEventEmitterOfT<IMouseEventArgs> = EventEmitterOfT()
    override var mouseUp: IEventEmitterOfT<IMouseEventArgs> = EventEmitterOfT()
}

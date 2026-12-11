package alphaTab.platform.android

import alphaTab.rendering.RenderFinishedEventArgs
import android.graphics.Bitmap
import kotlin.math.ceil

/**
 * A rectangle in content space: device pixels, relative to the top left corner of the rendered
 * score.
 * @since 1.10.0
 */
public class ContentRect(
    public val left: Float,
    public val top: Float,
    public val right: Float,
    public val bottom: Float
) {
    public val width: Float get() = right - left
    public val height: Float get() = bottom - top

    internal fun intersects(left: Float, top: Float, right: Float, bottom: Float): Boolean =
        this.left < right && left < this.right && this.top < bottom && top < this.bottom

    override fun toString(): String = "ContentRect($left, $top, $right, $bottom)"
}

internal class RenderPlaceholder(var result: RenderFinishedEventArgs, val bounds: ContentRect) {
    companion object {
        const val STATE_LAYOUT_DONE = 0
        const val STATE_RENDER_REQUESTED = 1
        const val STATE_RENDER_DONE = 2
    }

    var state: Int = STATE_LAYOUT_DONE
}

/**
 * The rendered partials of an engine, as a host displays them.
 *
 * The engine adds a placeholder for every partial once it is laid out. The bitmap of a partial is
 * rendered only while the partial intersects the render area of the attached host: its viewport
 * extended by one viewport width to the left and right and one viewport height above and below,
 * so partials are ready before they scroll into view. The bitmap is released again when the
 * partial leaves that area or the host detaches. A host draws the bitmaps from
 * [forEachVisibleBitmap] at their content position, shifted by its scroll offsets, and redraws
 * when a listener of [addChangeListener] fires.
 *
 * All members are used on the main thread.
 * @since 1.10.0
 */
public class RenderSurfaceModel internal constructor() {
    private val _placeholders: ArrayList<RenderPlaceholder> = ArrayList()
    private val _resultIdToPlaceholder: HashMap<String, RenderPlaceholder> = HashMap()
    private val _listeners: ArrayList<() -> Unit> = ArrayList()

    /** Asks the renderer for the partial with the given result id. */
    internal var requestRender: (resultId: String) -> Unit = {}

    /** Frees an image which is no longer drawn. */
    internal var releaseImage: (image: Any) -> Unit = { (it as? Bitmap)?.recycle() }

    /** Device pixels per alphaTab unit, applied to partials added after a change. */
    internal var scale: Double = 1.0

    private var _totalWidth = 0.0
    private var _totalHeight = 0.0
    private var _overflowX = 0.0
    private var _overflowY = 0.0

    private var _hasViewport = false
    private var _viewportLeft = 0f
    private var _viewportTop = 0f
    private var _viewportRight = 0f
    private var _viewportBottom = 0f

    /**
     * The width of the scrollable content in device pixels: the score plus the overflow some
     * scroll modes need to scroll the last bars to their scroll offset.
     */
    public val contentWidth: Int
        get() = ceil((_totalWidth + _overflowX) * scale).toInt()

    /** The height of the scrollable content in device pixels, see [contentWidth]. */
    public val contentHeight: Int
        get() = ceil((_totalHeight + _overflowY) * scale).toInt()

    /**
     * Registers a listener called after the content size, the placeholders or the bitmaps changed.
     * @return A function removing the listener again.
     */
    public fun addChangeListener(listener: () -> Unit): () -> Unit {
        _listeners.add(listener)
        return { _listeners.remove(listener) }
    }

    /**
     * Calls [action] for every rendered bitmap with its position in content space, in the order
     * the partials were laid out.
     */
    public fun forEachVisibleBitmap(action: (bitmap: Bitmap, bounds: ContentRect) -> Unit) {
        for (p in _placeholders) {
            val image = p.result.renderResult
            if (p.state == RenderPlaceholder.STATE_RENDER_DONE && image is Bitmap && !image.isRecycled) {
                action(image, p.bounds)
            }
        }
    }

    internal val placeholderCount: Int
        get() = _placeholders.size

    /** The result ids whose images are currently held, in layout order. */
    internal val renderedResultIds: List<String>
        get() = _placeholders.filter { it.state == RenderPlaceholder.STATE_RENDER_DONE }.map { it.result.id }

    internal fun clear() {
        for (p in _placeholders) {
            release(p)
        }
        _placeholders.clear()
        _resultIdToPlaceholder.clear()
        notifyChanged()
    }

    internal fun add(result: RenderFinishedEventArgs) {
        _totalWidth = result.totalWidth
        _totalHeight = result.totalHeight
        val bounds = ContentRect(
            (result.x * scale).toFloat(),
            (result.y * scale).toFloat(),
            ((result.x + result.width) * scale).toFloat(),
            ((result.y + result.height) * scale).toFloat()
        )
        val placeholder = RenderPlaceholder(result, bounds)
        _placeholders.add(placeholder)
        _resultIdToPlaceholder[result.id] = placeholder
        if (isInRenderArea(placeholder)) {
            request(placeholder)
        }
        notifyChanged()
    }

    internal fun fill(result: RenderFinishedEventArgs) {
        val placeholder = _resultIdToPlaceholder[result.id]
        val image = result.renderResult
        if (placeholder == null || !isInRenderArea(placeholder)) {
            if (image != null) {
                releaseImage(image)
            }
            result.renderResult = null
            if (placeholder != null) {
                placeholder.state = RenderPlaceholder.STATE_LAYOUT_DONE
            }
            return
        }
        val previous = placeholder.result.renderResult
        if (previous != null && previous !== image) {
            releaseImage(previous)
        }
        placeholder.result = result
        placeholder.state = RenderPlaceholder.STATE_RENDER_DONE
        notifyChanged()
    }

    internal fun setTotalSize(width: Double, height: Double) {
        if (width != _totalWidth || height != _totalHeight) {
            _totalWidth = width
            _totalHeight = height
            notifyChanged()
        }
    }

    internal fun setOverflow(overflow: Double, isVertical: Boolean) {
        if (overflow == 0.0) {
            _overflowX = 0.0
            _overflowY = 0.0
        } else if (isVertical) {
            _overflowY = overflow
        } else {
            _overflowX = overflow
        }
        notifyChanged()
    }

    /**
     * Sets the visible part of the content (device pixels): requests the partials coming into the
     * render area and releases the bitmaps of those leaving it.
     */
    internal fun setViewport(left: Float, top: Float, width: Float, height: Float) {
        _hasViewport = true
        _viewportLeft = left
        _viewportTop = top
        _viewportRight = left + width
        _viewportBottom = top + height

        var changed = false
        for (p in _placeholders) {
            if (isInRenderArea(p)) {
                request(p)
            } else if (p.state != RenderPlaceholder.STATE_LAYOUT_DONE) {
                changed = changed || p.state == RenderPlaceholder.STATE_RENDER_DONE
                release(p)
            }
        }
        if (changed) {
            notifyChanged()
        }
    }

    /** Releases all bitmaps; partials are requested again once a viewport is set. */
    internal fun clearViewport() {
        _hasViewport = false
        for (p in _placeholders) {
            release(p)
        }
        notifyChanged()
    }

    private fun isInRenderArea(p: RenderPlaceholder): Boolean {
        val width = _viewportRight - _viewportLeft
        val height = _viewportBottom - _viewportTop
        return _hasViewport && p.bounds.intersects(
            _viewportLeft - width,
            _viewportTop - height,
            _viewportRight + width,
            _viewportBottom + height
        )
    }

    private fun request(p: RenderPlaceholder) {
        if (p.state == RenderPlaceholder.STATE_LAYOUT_DONE) {
            p.state = RenderPlaceholder.STATE_RENDER_REQUESTED
            requestRender(p.result.id)
        }
    }

    private fun release(p: RenderPlaceholder) {
        val image = p.result.renderResult
        if (image != null) {
            releaseImage(image)
            p.result.renderResult = null
        }
        p.state = RenderPlaceholder.STATE_LAYOUT_DONE
    }

    private fun notifyChanged() {
        for (l in _listeners.toTypedArray()) {
            l()
        }
    }
}

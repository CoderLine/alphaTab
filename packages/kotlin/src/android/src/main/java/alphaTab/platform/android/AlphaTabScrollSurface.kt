package alphaTab.platform.android

import alphaTab.platform.hosted.AlphaTabSurface
import alphaTab.platform.hosted.IHostRoot
import alphaTab.platform.hosted.IRenderImageAdapter
import alphaTab.platform.hosted.IScrollPort
import alphaTab.platform.hosted.RenderSurfaceChange
import alphaTab.platform.hosted.SurfaceConnection
import alphaTab.rendering.utils.Bounds
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Paint
import android.util.DisplayMetrics
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.view.animation.LinearInterpolator
import android.widget.OverScroller
import androidx.core.view.NestedScrollingChild3
import androidx.core.view.NestedScrollingChildHelper
import androidx.core.view.ViewCompat
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The view host of an API object: a two-dimensional scroller drawing the models of its
 * [AlphaTabSurface]. Dragging scrolls (cooperating with nested scrolling parents), a tap seeks,
 * and a long press followed by a drag selects a playback range.
 */
@SuppressLint("ViewConstructor")
internal class AlphaTabScrollSurface(
    context: Context,
    images: IRenderImageAdapter = AndroidImageAdapter
) : View(context), NestedScrollingChild3 {
    /** The surface to show while attached to a window. */
    private var _surface: AlphaTabSurface? = null
    private var _density = 0f
    private val _bounds = Bounds()

    private val _scroller = OverScroller(context)
    private val _nested = NestedScrollingChildHelper(this)
    private val _gestures = GestureDetector(context, GestureListener())
    private var _scrollAnimationX: ValueAnimator? = null
    private var _scrollAnimationY: ValueAnimator? = null
    private var _isSelecting = false
    private val _consumed = IntArray(2)
    private val _offsetInWindow = IntArray(2)

    private var _pendingScrollX = -1
    private var _pendingScrollY = -1

    val barCursorPaint = Paint()
    val beatCursorPaint = Paint()
    val selectionPaint = Paint()

    init {
        isNestedScrollingEnabled = true
        isHorizontalScrollBarEnabled = true
        isVerticalScrollBarEnabled = true
        setWillNotDraw(false)
    }

    /** The root and the scroll port the surface sees: the padding scrolls with the score, which is laid out between it. */
    private val _port = object : IHostRoot, IScrollPort {
        override val width: Double
            get() = viewportWidth
        override val height: Double
            get() = viewportHeight
        override val isVisible: Boolean
            get() = viewportWidth > 0
        override val viewportWidth: Double
            get() = max(0, this@AlphaTabScrollSurface.width - paddingLeft - paddingRight).toDouble()
        override val viewportHeight: Double
            get() = max(0, this@AlphaTabScrollSurface.height - paddingTop - paddingBottom).toDouble()
        override val scrollX: Double
            get() = this@AlphaTabScrollSurface.scrollX.toDouble()
        override val scrollY: Double
            get() = this@AlphaTabScrollSurface.scrollY.toDouble()
        override val contentLeft: Double
            get() = paddingLeft.toDouble()
        override val contentTop: Double
            get() = paddingTop.toDouble()

        override fun scrollToX(offset: Double, durationMs: Double) {
            _scrollAnimationX?.cancel()
            _scrollAnimationX = animateScroll(scrollX.toInt(), offset.roundToInt(), durationMs.toInt()) {
                scrollClamped(it, this@AlphaTabScrollSurface.scrollY)
            }
        }

        override fun scrollToY(offset: Double, durationMs: Double) {
            _scrollAnimationY?.cancel()
            _scrollAnimationY = animateScroll(scrollY.toInt(), offset.roundToInt(), durationMs.toInt()) {
                scrollClamped(this@AlphaTabScrollSurface.scrollX, it)
            }
        }

        override fun stopScrolling() {
            stopScrollAnimations()
        }
    }

    /**
     * The attachment to the surface while this view is attached to a window and holds the surface. The surface
     * usually outlives the view (its API object is retained across activities), so the view stops observing it when
     * it leaves the window or another host takes the surface.
     */
    private val _connection = SurfaceConnection(_port, _port, images).also {
        it.connected = { onContentChanged() }
        it.contentChanged = { change, _ ->
            when (change) {
                RenderSurfaceChange.ContentSize, RenderSurfaceChange.LayoutFinished -> onContentChanged()
                else -> postInvalidateOnAnimation()
            }
        }
        it.cursorsChanged = { postInvalidateOnAnimation() }
        it.disconnected = { release() }
    }

    /** The surface while this view is its host. */
    private val shown: AlphaTabSurface?
        get() = _connection.surface

    /** Shows [surface], or nothing for `null`. */
    fun bind(surface: AlphaTabSurface?) {
        if (_surface === surface) {
            return
        }
        _connection.disconnect()
        _surface = surface
        if (surface != null && isAttachedToWindow) {
            connect(surface)
        }
        invalidate()
    }

    private fun connect(surface: AlphaTabSurface) {
        _density = resources.displayMetrics.density
        val density = _density.toDouble()
        _connection.connect(surface, density, density)
    }

    private fun release() {
        stopScrollAnimations()
        _scroller.forceFinished(true)
        invalidate()
    }

    /** Scrolls to the given offsets once the content is large enough, unless the user scrolls first. */
    fun restoreScroll(x: Int, y: Int) {
        _pendingScrollX = x
        _pendingScrollY = y
        applyPendingScroll()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        _surface?.let { connect(it) }
    }

    override fun onDetachedFromWindow() {
        _connection.disconnect()
        super.onDetachedFromWindow()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val density = newConfig.densityDpi / DisplayMetrics.DENSITY_DEFAULT.toFloat()
        if (shown != null && density > 0f && density != _density) {
            _density = density
            _connection.rescale(density.toDouble(), density.toDouble())
        }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        scrollClamped(scrollX, scrollY)
        shown?.viewportChanged()
    }

    override fun onScrollChanged(l: Int, t: Int, oldl: Int, oldt: Int) {
        super.onScrollChanged(l, t, oldl, oldt)
        shown?.viewportChanged()
    }

    private fun onContentChanged() {
        if (!applyPendingScroll()) {
            scrollClamped(scrollX, scrollY)
        }
        postInvalidateOnAnimation()
    }

    private fun applyPendingScroll(): Boolean {
        if (_pendingScrollX < 0) {
            return false
        }
        scrollClamped(_pendingScrollX, _pendingScrollY)
        if (maxScrollX >= _pendingScrollX && maxScrollY >= _pendingScrollY) {
            _pendingScrollX = -1
            _pendingScrollY = -1
        }
        return true
    }

    private val contentWidth: Int
        get() = ceil(shown?.renderSurface?.contentWidth ?: 0.0).toInt()

    private val contentHeight: Int
        get() = ceil(shown?.renderSurface?.contentHeight ?: 0.0).toInt()

    private val maxScrollX: Int
        get() = max(0, contentWidth + paddingLeft + paddingRight - width)

    private val maxScrollY: Int
        get() = max(0, contentHeight + paddingTop + paddingBottom - height)

    private fun scrollClamped(x: Int, y: Int) {
        val cx = min(max(0, x), maxScrollX)
        val cy = min(max(0, y), maxScrollY)
        if (cx != scrollX || cy != scrollY) {
            scrollTo(cx, cy)
        }
    }

    private fun animateScroll(from: Int, to: Int, durationMillis: Int, apply: (Int) -> Unit): ValueAnimator? {
        // a tween shorter than 10 ms shows no motion
        if (durationMillis < 10 || from == to) {
            apply(to)
            return null
        }
        return ValueAnimator.ofInt(from, to).apply {
            duration = durationMillis.toLong()
            interpolator = LinearInterpolator()
            addUpdateListener { apply(it.animatedValue as Int) }
            start()
        }
    }

    private fun stopScrollAnimations() {
        _scrollAnimationX?.cancel()
        _scrollAnimationX = null
        _scrollAnimationY?.cancel()
        _scrollAnimationY = null
    }

    override fun computeScroll() {
        if (_scroller.computeScrollOffset()) {
            scrollClamped(_scroller.currX, _scroller.currY)
            postInvalidateOnAnimation()
        }
    }

    override fun computeHorizontalScrollRange(): Int = contentWidth + paddingLeft + paddingRight
    override fun computeHorizontalScrollExtent(): Int = width
    override fun computeHorizontalScrollOffset(): Int = scrollX
    override fun computeVerticalScrollRange(): Int = contentHeight + paddingTop + paddingBottom
    override fun computeVerticalScrollExtent(): Int = height
    override fun computeVerticalScrollOffset(): Int = scrollY

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val surface = shown ?: return
        canvas.save()
        // the render area extends beyond the viewport, and not every parent clips its children
        canvas.clipRect(scrollX, scrollY, scrollX + width, scrollY + height)
        canvas.translate(paddingLeft.toFloat(), paddingTop.toFloat())

        val model = surface.renderSurface
        val coordinateScale = model.coordinateScale.toFloat()
        for (i in 0 until model.count.toInt()) {
            val index = i.toDouble()
            val image = model.imageAt(index) ?: continue
            val b = model.boundsInto(index, _bounds)
            AndroidRenderImages.draw(
                canvas, image, b.x.toFloat(), b.y.toFloat(), b.w.toFloat(), b.h.toFloat(), coordinateScale,
                model.isImageStale(index)
            )
        }

        val cursors = surface.cursors
        if (cursors.isVisible) {
            for (i in 0 until cursors.selectionCount.toInt()) {
                val s = cursors.selectionInto(i.toDouble(), _bounds)
                canvas.drawRect(s.x.toFloat(), s.y.toFloat(), (s.x + s.w).toFloat(), (s.y + s.h).toFloat(), selectionPaint)
            }
            val bar = _bounds
            if (cursors.barCursorInto(bar)) {
                canvas.drawRect(
                    bar.x.toFloat(), bar.y.toFloat(), (bar.x + bar.w).toFloat(), (bar.y + bar.h).toFloat(), barCursorPaint
                )
            }
            val beat = _bounds
            if (cursors.beatCursorInto(beat)) {
                val now = cursors.currentTime
                val x = cursors.beatCursorX(now).toFloat()
                val half = (beat.w * BEAT_CURSOR_WIDTH / 2).toFloat()
                canvas.drawRect(x - half, beat.y.toFloat(), x + half, (beat.y + beat.h).toFloat(), beatCursorPaint)
                if (cursors.isBeatCursorAnimating(now)) {
                    postInvalidateOnAnimation()
                }
            }
        }
        canvas.restore()
    }

    private fun contentX(e: MotionEvent): Double = (e.x + scrollX - paddingLeft).toDouble()
    private fun contentY(e: MotionEvent): Double = (e.y + scrollY - paddingTop).toDouble()

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        val surface = shown
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                _scroller.forceFinished(true)
                _pendingScrollX = -1
                _pendingScrollY = -1
                _isSelecting = false
                startNestedScroll(ViewCompat.SCROLL_AXIS_HORIZONTAL or ViewCompat.SCROLL_AXIS_VERTICAL, ViewCompat.TYPE_TOUCH)
            }

            MotionEvent.ACTION_MOVE -> if (_isSelecting) {
                surface?.pointerMove(contentX(event), contentY(event))
                return true
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                stopNestedScroll(ViewCompat.TYPE_TOUCH)
                if (_isSelecting) {
                    _isSelecting = false
                    surface?.pointerUp(contentX(event), contentY(event))
                    return true
                }
            }
        }
        _gestures.onTouchEvent(event)
        return true
    }

    override fun performClick(): Boolean {
        return super.performClick()
    }

    private inner class GestureListener : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent): Boolean = true

        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, distanceX: Float, distanceY: Float): Boolean {
            var dx = distanceX.toInt()
            var dy = distanceY.toInt()
            if (dispatchNestedPreScroll(dx, dy, _consumed, _offsetInWindow, ViewCompat.TYPE_TOUCH)) {
                dx -= _consumed[0]
                dy -= _consumed[1]
            }
            val oldX = scrollX
            val oldY = scrollY
            scrollClamped(oldX + dx, oldY + dy)
            val consumedX = scrollX - oldX
            val consumedY = scrollY - oldY
            if (consumedX != 0 || consumedY != 0) {
                parent?.requestDisallowInterceptTouchEvent(true)
            }
            _consumed[0] = 0
            _consumed[1] = 0
            dispatchNestedScroll(
                consumedX, consumedY, dx - consumedX, dy - consumedY,
                _offsetInWindow, ViewCompat.TYPE_TOUCH, _consumed
            )
            return true
        }

        override fun onFling(e1: MotionEvent?, e2: MotionEvent, velocityX: Float, velocityY: Float): Boolean {
            val vx = -velocityX
            val vy = -velocityY
            if (dispatchNestedPreFling(vx, vy)) {
                return true
            }
            val canScroll = maxScrollX > 0 || maxScrollY > 0
            dispatchNestedFling(vx, vy, canScroll)
            if (canScroll) {
                _scroller.fling(scrollX, scrollY, vx.toInt(), vy.toInt(), 0, maxScrollX, 0, maxScrollY)
                postInvalidateOnAnimation()
            }
            return true
        }

        override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            val surface = shown ?: return false
            surface.pointerDown(contentX(e), contentY(e))
            surface.pointerUp(contentX(e), contentY(e))
            performClick()
            return true
        }

        override fun onLongPress(e: MotionEvent) {
            val surface = shown ?: return
            stopNestedScroll(ViewCompat.TYPE_TOUCH)
            parent?.requestDisallowInterceptTouchEvent(true)
            _isSelecting = true
            surface.pointerDown(contentX(e), contentY(e))
        }
    }

    // NestedScrollingChild3

    override fun setNestedScrollingEnabled(enabled: Boolean) {
        _nested.isNestedScrollingEnabled = enabled
    }

    override fun isNestedScrollingEnabled(): Boolean = _nested.isNestedScrollingEnabled

    override fun startNestedScroll(axes: Int): Boolean = _nested.startNestedScroll(axes)

    override fun startNestedScroll(axes: Int, type: Int): Boolean = _nested.startNestedScroll(axes, type)

    override fun stopNestedScroll() = _nested.stopNestedScroll()

    override fun stopNestedScroll(type: Int) = _nested.stopNestedScroll(type)

    override fun hasNestedScrollingParent(): Boolean = _nested.hasNestedScrollingParent()

    override fun hasNestedScrollingParent(type: Int): Boolean = _nested.hasNestedScrollingParent(type)

    override fun dispatchNestedScroll(
        dxConsumed: Int, dyConsumed: Int, dxUnconsumed: Int, dyUnconsumed: Int,
        offsetInWindow: IntArray?, type: Int, consumed: IntArray
    ) = _nested.dispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow, type, consumed)

    override fun dispatchNestedScroll(
        dxConsumed: Int, dyConsumed: Int, dxUnconsumed: Int, dyUnconsumed: Int,
        offsetInWindow: IntArray?, type: Int
    ): Boolean = _nested.dispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow, type)

    override fun dispatchNestedScroll(
        dxConsumed: Int, dyConsumed: Int, dxUnconsumed: Int, dyUnconsumed: Int,
        offsetInWindow: IntArray?
    ): Boolean = _nested.dispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow)

    override fun dispatchNestedPreScroll(
        dx: Int, dy: Int, consumed: IntArray?, offsetInWindow: IntArray?, type: Int
    ): Boolean = _nested.dispatchNestedPreScroll(dx, dy, consumed, offsetInWindow, type)

    override fun dispatchNestedPreScroll(
        dx: Int, dy: Int, consumed: IntArray?, offsetInWindow: IntArray?
    ): Boolean = _nested.dispatchNestedPreScroll(dx, dy, consumed, offsetInWindow)

    override fun dispatchNestedFling(velocityX: Float, velocityY: Float, consumed: Boolean): Boolean =
        _nested.dispatchNestedFling(velocityX, velocityY, consumed)

    override fun dispatchNestedPreFling(velocityX: Float, velocityY: Float): Boolean =
        _nested.dispatchNestedPreFling(velocityX, velocityY)

    private companion object {
        /** The drawn width of the beat cursor per unit of the width the cursor placement gives it. */
        const val BEAT_CURSOR_WIDTH = 3.0
    }
}

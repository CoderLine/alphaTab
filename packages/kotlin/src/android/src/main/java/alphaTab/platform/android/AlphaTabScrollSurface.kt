package alphaTab.platform.android

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.view.animation.LinearInterpolator
import android.widget.OverScroller
import androidx.core.view.NestedScrollingChild3
import androidx.core.view.NestedScrollingChildHelper
import androidx.core.view.ViewCompat
import kotlin.math.max
import kotlin.math.min

/**
 * The view host of an engine: a two-dimensional scroller drawing the [AlphaTabSurface] models.
 * Dragging scrolls (cooperating with nested scrolling parents), a tap seeks, and a long press
 * followed by a drag selects a playback range.
 */
@SuppressLint("ViewConstructor")
internal class AlphaTabScrollSurface(context: Context) : View(context), NestedScrollingChild3 {
    private var _surface: AlphaTabSurface? = null
    private val _unsubscribe = ArrayList<() -> Unit>()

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

    private val _rect = RectF()
    val barCursorPaint = Paint()
    val beatCursorPaint = Paint()
    val selectionPaint = Paint()

    init {
        isNestedScrollingEnabled = true
        isHorizontalScrollBarEnabled = true
        isVerticalScrollBarEnabled = true
        setWillNotDraw(false)
    }

    private val _port = object : ScrollPort {
        // the padding scrolls with the score: the score is laid out to fit between it
        override val viewportWidth: Int
            get() = max(0, width - paddingLeft - paddingRight)
        override val viewportHeight: Int
            get() = max(0, height - paddingTop - paddingBottom)
        override val scrollX: Int
            get() = this@AlphaTabScrollSurface.scrollX
        override val scrollY: Int
            get() = this@AlphaTabScrollSurface.scrollY
        override val contentLeft: Int
            get() = paddingLeft
        override val contentTop: Int
            get() = paddingTop

        override fun scrollToX(offset: Int, durationMillis: Int) {
            _scrollAnimationX?.cancel()
            _scrollAnimationX = animateScroll(scrollX, offset, durationMillis) { scrollClamped(it, scrollY) }
        }

        override fun scrollToY(offset: Int, durationMillis: Int) {
            _scrollAnimationY?.cancel()
            _scrollAnimationY = animateScroll(scrollY, offset, durationMillis) { scrollClamped(scrollX, it) }
        }

        override fun stopScrolling() {
            stopScrollAnimations()
        }
    }

    /** Shows [surface], or nothing for `null`. */
    fun bind(surface: AlphaTabSurface?) {
        if (_surface === surface) {
            return
        }
        disconnect()
        _surface = surface
        if (surface != null && isAttachedToWindow) {
            connect(surface)
        }
        invalidate()
    }

    /**
     * Attaches to [surface] and observes its models while this view is attached to a window and
     * holds the engine. The surface usually outlives the view (its engine is retained across
     * activities), so the view must not stay registered with it after it left the window or
     * another host took the engine.
     */
    private fun connect(surface: AlphaTabSurface) {
        // attached first: the models notify the previous host while it loses the engine
        surface.attach(_port, resources.displayMetrics.density)
        _unsubscribe.add(surface.renderSurface.addChangeListener {
            if (surface.port === _port) onContentChanged() else disconnect()
        })
        _unsubscribe.add(surface.cursors.addChangeListener {
            if (surface.port === _port) postInvalidateOnAnimation() else disconnect()
        })
        onContentChanged()
    }

    private fun disconnect() {
        if (_unsubscribe.isEmpty()) {
            return
        }
        for (u in _unsubscribe) {
            u()
        }
        _unsubscribe.clear()
        stopScrollAnimations()
        _scroller.forceFinished(true)
        _surface?.detach(_port)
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
        disconnect()
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        scrollClamped(scrollX, scrollY)
        _surface?.viewportChanged()
    }

    override fun onScrollChanged(l: Int, t: Int, oldl: Int, oldt: Int) {
        super.onScrollChanged(l, t, oldl, oldt)
        _surface?.viewportChanged()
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
        get() = _surface?.renderSurface?.contentWidth ?: 0

    private val contentHeight: Int
        get() = _surface?.renderSurface?.contentHeight ?: 0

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
        if (durationMillis <= 0 || from == to) {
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
        val surface = _surface ?: return
        if (surface.port !== _port) {
            return
        }
        canvas.save()
        // the render area extends beyond the viewport, and not every parent clips its children
        canvas.clipRect(scrollX, scrollY, scrollX + width, scrollY + height)
        canvas.translate(paddingLeft.toFloat(), paddingTop.toFloat())

        surface.renderSurface.forEachVisibleBitmap { bitmap, bounds ->
            _rect.set(bounds.left, bounds.top, bounds.right, bounds.bottom)
            canvas.drawBitmap(bitmap, null, _rect, null)
        }

        val cursors = surface.cursors
        if (cursors.isVisible) {
            for (s in cursors.selection) {
                canvas.drawRect(s.left, s.top, s.right, s.bottom, selectionPaint)
            }
            val bar = cursors.barCursor
            if (bar != null) {
                canvas.drawRect(bar.left, bar.top, bar.right, bar.bottom, barCursorPaint)
            }
            if (cursors.hasBeatCursor) {
                val now = System.nanoTime()
                val x = cursors.beatCursorX(now)
                val half = cursors.beatCursorWidth / 2
                canvas.drawRect(x - half, cursors.beatCursorTop, x + half, cursors.beatCursorBottom, beatCursorPaint)
                if (cursors.isBeatCursorAnimating(now)) {
                    postInvalidateOnAnimation()
                }
            }
        }
        canvas.restore()
    }

    private fun contentX(e: MotionEvent): Float = e.x + scrollX - paddingLeft
    private fun contentY(e: MotionEvent): Float = e.y + scrollY - paddingTop

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        val surface = _surface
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
            val surface = _surface ?: return false
            surface.pointerDown(contentX(e), contentY(e))
            surface.pointerUp(contentX(e), contentY(e))
            performClick()
            return true
        }

        override fun onLongPress(e: MotionEvent) {
            val surface = _surface ?: return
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
}

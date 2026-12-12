package alphaTab.compose

import alphaTab.platform.hosted.IHostRoot
import alphaTab.platform.hosted.IScrollPort
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.MutatePriority
import androidx.compose.foundation.MutatorMutex
import androidx.compose.foundation.gestures.Scroll2DScope
import androidx.compose.foundation.gestures.Scrollable2DState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * The scroll position of an [AlphaTab] and the root and scroll port its surface sees: the offsets
 * and the viewport are snapshot state, so the host redraws when they change. Values are pixels.
 *
 * Deltas follow the convention of `scrollable2D`: positive values move the content right or
 * down, which decreases the scroll offsets.
 *
 * @param onViewportChanged Called when the viewport size, the padding or the reported scroll
 *   offsets changed.
 */
internal class AlphaTabScroller(
    private val onViewportChanged: () -> Unit = {}
) : IHostRoot, IScrollPort, Scrollable2DState {
    private val _mutex = MutatorMutex()
    private var _x by mutableFloatStateOf(0f)
    private var _y by mutableFloatStateOf(0f)
    private var _isScrolling by mutableStateOf(false)
    private var _animation: Job? = null
    private var _scope: CoroutineScope? = null
    private var _host: Any? = null

    private var _pendingX = -1
    private var _pendingY = -1

    var viewportWidthState by mutableIntStateOf(0)
        private set
    var viewportHeightState by mutableIntStateOf(0)
        private set
    var paddingLeft by mutableIntStateOf(0)
        private set
    var paddingTop by mutableIntStateOf(0)
        private set
    var paddingRight by mutableIntStateOf(0)
        private set
    var paddingBottom by mutableIntStateOf(0)
        private set

    /** The size of the score, without the padding. */
    var contentWidth by mutableIntStateOf(0)
        private set
    var contentHeight by mutableIntStateOf(0)
        private set

    val maxScrollX: Int
        get() = max(0, contentWidth + paddingLeft + paddingRight - viewportWidthState)

    val maxScrollY: Int
        get() = max(0, contentHeight + paddingTop + paddingBottom - viewportHeightState)

    // the padding scrolls with the score: the score is laid out to fit between it
    override val viewportWidth: Double get() = max(0, viewportWidthState - paddingLeft - paddingRight).toDouble()
    override val viewportHeight: Double get() = max(0, viewportHeightState - paddingTop - paddingBottom).toDouble()
    override val scrollX: Double get() = _x.roundToInt().toDouble()
    override val scrollY: Double get() = _y.roundToInt().toDouble()
    override val contentLeft: Double get() = paddingLeft.toDouble()
    override val contentTop: Double get() = paddingTop.toDouble()

    override val width: Double get() = viewportWidth
    override val height: Double get() = viewportHeight
    override val isVisible: Boolean get() = viewportWidth > 0

    /** Makes [host] the composable scrolling, replacing a previous one; scroll animations run in [scope]. */
    fun attach(scope: CoroutineScope, host: Any) {
        stopScrolling()
        _scope = scope
        _host = host
    }

    /** Whether [host] is the composable scrolling. */
    fun isHost(host: Any): Boolean = _host === host

    /** Ends the scrolling of [host]; returns `false` if another composable took over in the meantime. */
    fun detach(host: Any): Boolean {
        if (_host !== host) {
            return false
        }
        stopScrolling()
        _scope = null
        _host = null
        return true
    }

    fun setViewport(width: Int, height: Int) {
        if (width == viewportWidthState && height == viewportHeightState) {
            return
        }
        viewportWidthState = width
        viewportHeightState = height
        clamp()
        onViewportChanged()
    }

    fun setPadding(left: Int, top: Int, right: Int, bottom: Int) {
        if (left == paddingLeft && top == paddingTop && right == paddingRight && bottom == paddingBottom) {
            return
        }
        paddingLeft = left
        paddingTop = top
        paddingRight = right
        paddingBottom = bottom
        clamp()
        onViewportChanged()
    }

    fun setContentSize(width: Int, height: Int) {
        contentWidth = width
        contentHeight = height
        if (!applyPendingScroll()) {
            clamp()
        }
    }

    /** Scrolls to the given offsets once the content is large enough, unless the user scrolls first. */
    fun restoreScroll(x: Int, y: Int) {
        _pendingX = x
        _pendingY = y
        applyPendingScroll()
    }

    private fun applyPendingScroll(): Boolean {
        if (_pendingX < 0) {
            return false
        }
        moveTo(_pendingX.toFloat(), _pendingY.toFloat())
        if (maxScrollX >= _pendingX && maxScrollY >= _pendingY) {
            _pendingX = -1
            _pendingY = -1
        }
        return true
    }

    private fun clamp() {
        moveTo(_x, _y)
    }

    /** Moves to the given offsets, limited to the scrollable range. */
    private fun moveTo(x: Float, y: Float) {
        val cx = x.coerceIn(0f, maxScrollX.toFloat())
        val cy = y.coerceIn(0f, maxScrollY.toFloat())
        if (cx != _x || cy != _y) {
            val reports = cx.roundToInt() != _x.roundToInt() || cy.roundToInt() != _y.roundToInt()
            _x = cx
            _y = cy
            if (reports) {
                onViewportChanged()
            }
        }
    }

    /** Applies a scroll delta, see the class documentation, and returns the consumed part. */
    private fun consume(delta: Offset): Offset {
        val oldX = _x
        val oldY = _y
        moveTo(oldX - delta.x, oldY - delta.y)
        return Offset(oldX - _x, oldY - _y)
    }

    private val _scrollScope = object : Scroll2DScope {
        override fun scrollBy(delta: Offset): Offset = consume(delta)
    }

    override suspend fun scroll(
        scrollPriority: MutatePriority,
        block: suspend Scroll2DScope.() -> Unit
    ) {
        if (scrollPriority == MutatePriority.UserInput) {
            _pendingX = -1
            _pendingY = -1
        }
        _mutex.mutateWith(_scrollScope, scrollPriority) {
            _isScrolling = true
            try {
                block()
            } finally {
                _isScrolling = false
            }
        }
    }

    override fun dispatchRawDelta(delta: Offset): Offset = consume(delta)

    override val isScrollInProgress: Boolean
        get() = _isScrolling

    override fun canScroll(offset: Offset): Boolean =
        (offset.x < 0 && _x < maxScrollX) || (offset.x > 0 && _x > 0) ||
            (offset.y < 0 && _y < maxScrollY) || (offset.y > 0 && _y > 0)

    override fun scrollToX(offset: Double, durationMs: Double) {
        animateTo(offset.roundToInt().toFloat(), durationMs.toInt(), horizontal = true)
    }

    override fun scrollToY(offset: Double, durationMs: Double) {
        animateTo(offset.roundToInt().toFloat(), durationMs.toInt(), horizontal = false)
    }

    private fun animateTo(target: Float, durationMillis: Int, horizontal: Boolean) {
        _animation?.cancel()
        _animation = null
        val scope = _scope
        val from = if (horizontal) _x else _y
        if (scope == null || durationMillis <= 0 || from == target) {
            if (horizontal) moveTo(target, _y) else moveTo(_x, target)
            return
        }
        _animation = scope.launch {
            scroll(MutatePriority.Default) {
                animate(from, target, animationSpec = tween(durationMillis, easing = LinearEasing)) { value, _ ->
                    if (horizontal) moveTo(value, _y) else moveTo(_x, value)
                }
            }
        }
    }

    override fun stopScrolling() {
        _animation?.cancel()
        _animation = null
    }
}

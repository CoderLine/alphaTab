package alphaTab.compose

import alphaTab.AlphaTabApi
import alphaTab.AlphaTabSource
import alphaTab.TrackSelection
import alphaTab.model.Beat
import alphaTab.model.Note
import alphaTab.platform.android.AndroidRenderImages
import alphaTab.platform.hosted.AlphaTabSurface
import alphaTab.platform.hosted.RenderSurfaceChange
import alphaTab.platform.hosted.SurfaceConnection
import alphaTab.rendering.utils.Bounds
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.scrollable2D
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.overscroll
import androidx.compose.foundation.rememberOverscrollEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.semantics.ScrollAxisRange
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.horizontalScrollAxisRange
import androidx.compose.ui.semantics.scrollBy
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.verticalScrollAxisRange
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlin.math.ceil

/**
 * Displays the score of [state]: a scrollable score with playback cursors, seek by tap and
 * playback range selection by long press and drag.
 *
 * The score scrolls in both directions, flings, and cooperates with nested scrolling parents
 * (e.g. collapsing app bars). With bounded constraints it takes the maximum size; in a direction
 * without bound (e.g. inside a vertically scrolling parent) it takes the size of the score.
 * While playing, alphaTab scrolls the cursor into view as configured in `PlayerSettings`.
 *
 * [source] and [trackSelection] are reactive: a new [source] loads it, a change of
 * [trackSelection] alone re-renders the score of [source] with the new tracks, and passing equal
 * values again does nothing, also after a configuration change. After the app displayed another
 * score through `state.api`, a change of either loads [source] again. `null` keeps the displayed
 * score, also one the app loaded, and [trackSelection] then re-renders it. Apps that load scores
 * through `state.api` themselves pass no [source].
 *
 * Show a state in one [AlphaTab] at a time: a second one displaying the same state takes it over.
 *
 * @param state The engine and its state, from [rememberAlphaTabComposeState] or created by the app.
 * @param modifier The modifier of the score viewport.
 * @param source The score to display, or `null` to keep the displayed one.
 * @param trackSelection The tracks of the score to render.
 * @param colors The colors of the playback cursors and the selection.
 * @param contentPadding Space around the score inside the scrollable area.
 * @param pauseOnBackground Whether playback pauses when the lifecycle stops (the app goes to
 *   the background); configuration changes like a rotation do not pause.
 * @param onBeatClick Called with the beat the user tapped.
 * @param onNoteClick Called with the note the user tapped. alphaTab finds notes only with
 *   `settings.core.includeNoteBounds` enabled.
 * @since 1.10.0
 */
@Composable
public fun AlphaTab(
    state: AlphaTabComposeState,
    modifier: Modifier = Modifier,
    source: AlphaTabSource? = null,
    trackSelection: TrackSelection = TrackSelection.first,
    colors: AlphaTabColors = AlphaTabDefaults.colors(),
    contentPadding: PaddingValues = PaddingValues(0.dp),
    pauseOnBackground: Boolean = true,
    onBeatClick: ((Beat) -> Unit)? = null,
    onNoteClick: ((Note) -> Unit)? = null
) {
    val api = state.api
    val surface = api.surface
    val scroller = state.scroller
    val density = LocalDensity.current
    val layoutDirection = LocalLayoutDirection.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val host = remember(state, scope) { HostInput(state, scope) }

    val paddingLeft = with(density) { contentPadding.calculateLeftPadding(layoutDirection).roundToPx() }
    val paddingTop = with(density) { contentPadding.calculateTopPadding().roundToPx() }
    val paddingRight = with(density) { contentPadding.calculateRightPadding(layoutDirection).roundToPx() }
    val paddingBottom = with(density) { contentPadding.calculateBottomPadding().roundToPx() }
    SideEffect {
        scroller.setPadding(paddingLeft, paddingTop, paddingRight, paddingBottom)
    }

    DisposableEffect(host) {
        host.attach(density.density)
        onDispose {
            host.detach()
        }
    }
    SideEffect {
        host.applyDensity(density.density)
    }

    LaunchedEffect(state, source, trackSelection) {
        api.sources.apply(source, trackSelection)
    }

    val currentOnBeatClick by rememberUpdatedState(onBeatClick)
    val currentOnNoteClick by rememberUpdatedState(onNoteClick)
    DisposableEffect(api) {
        val offBeat = api.beatMouseDown.on { beat ->
            if (host.isTapping) currentOnBeatClick?.invoke(beat)
        }
        val offNote = api.noteMouseDown.on { note ->
            if (host.isTapping) currentOnNoteClick?.invoke(note)
        }
        onDispose {
            offBeat()
            offNote()
        }
    }

    val currentPauseOnBackground by rememberUpdatedState(pauseOnBackground)
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        if (currentPauseOnBackground && context.findActivity()?.isChangingConfigurations != true) {
            state.pause()
        }
    }

    var frameTime by remember { mutableDoubleStateOf(0.0) }
    LaunchedEffect(host) {
        val cursors = surface.cursors
        snapshotFlow { host.cursorVersion }.collectLatest {
            while (cursors.isBeatCursorAnimating(cursors.currentTime)) {
                withFrameNanos { }
                frameTime = cursors.currentTime
            }
            frameTime = cursors.currentTime
        }
    }

    val score by state.score.collectAsStateWithLifecycle()
    val description = score?.let { s ->
        listOf(s.title, s.artist).filter { it.isNotBlank() }.joinToString(", ").ifEmpty { null }
    }

    val overscroll = rememberOverscrollEffect()
    val viewConfiguration = LocalViewConfiguration.current
    val scoreViewConfiguration = remember(viewConfiguration, surface) {
        ScoreViewConfiguration(viewConfiguration, surface)
    }

    CompositionLocalProvider(LocalViewConfiguration provides scoreViewConfiguration) {
        Layout(
            modifier = modifier
                .clipToBounds()
                .onSizeChanged { scroller.setViewport(it.width, it.height) }
                .semantics {
                    if (description != null) {
                        contentDescription = description
                    }
                    horizontalScrollAxisRange = ScrollAxisRange(
                        value = { scroller.scrollX.toFloat() },
                        maxValue = { scroller.maxScrollX.toFloat() }
                    )
                    verticalScrollAxisRange = ScrollAxisRange(
                        value = { scroller.scrollY.toFloat() },
                        maxValue = { scroller.maxScrollY.toFloat() }
                    )
                    scrollBy { x, y ->
                        scope.launch { scroller.animateScrollBy(Offset(-x, -y)) }
                        true
                    }
                }
                .overscroll(overscroll)
                .scrollable2D(scroller, overscrollEffect = overscroll)
                .pointerInput(host) {
                    detectTapGestures(onTap = { host.tap(it) })
                }
                .pointerInput(host) {
                    detectDragGesturesAfterLongPress(
                        onDragStart = { host.selectionStart(it) },
                        onDrag = { change, _ ->
                            change.consume()
                            host.selectionMove(change.position)
                        },
                        onDragEnd = { host.selectionEnd() },
                        onDragCancel = { host.selectionEnd() }
                    )
                }
                .drawBehind {
                    // read for invalidation: the models are no snapshot state themselves
                    host.contentVersion
                    host.cursorVersion
                    frameTime
                    if (host.isAttached) {
                        translate(
                            left = (scroller.paddingLeft - scroller.scrollX).toFloat(),
                            top = (scroller.paddingTop - scroller.scrollY).toFloat()
                        ) {
                            drawScore(api, host.bounds)
                            drawCursors(api, colors, host.bounds)
                        }
                    }
                }
        ) { _, constraints ->
            val width = if (constraints.hasBoundedWidth) {
                constraints.maxWidth
            } else {
                constraints.constrainWidth(scroller.contentWidth + scroller.paddingLeft + scroller.paddingRight)
            }
            val height = if (constraints.hasBoundedHeight) {
                constraints.maxHeight
            } else {
                constraints.constrainHeight(scroller.contentHeight + scroller.paddingTop + scroller.paddingBottom)
            }
            layout(width, height) {}
        }
    }
}

/** The view configuration of the app with the hold time of the player settings, read on every touch. */
private class ScoreViewConfiguration(
    private val configuration: ViewConfiguration,
    private val surface: AlphaTabSurface
) : ViewConfiguration by configuration {
    override val longPressTimeoutMillis: Long
        get() = surface.touchHoldTime(configuration.longPressTimeoutMillis.toDouble()).toLong()
}

private fun DrawScope.drawScore(api: AlphaTabApi, bounds: Bounds) {
    val model = api.surface.renderSurface
    val coordinateScale = model.coordinateScale.toFloat()
    drawIntoCanvas { canvas ->
        val native = canvas.nativeCanvas
        for (i in 0 until model.count.toInt()) {
            val index = i.toDouble()
            val image = model.imageAt(index) ?: continue
            val b = model.boundsInto(index, bounds)
            AndroidRenderImages.draw(
                native, image, b.x.toFloat(), b.y.toFloat(), b.w.toFloat(), b.h.toFloat(), coordinateScale,
                model.isImageStale(index)
            )
        }
    }
}

private fun DrawScope.drawCursors(api: AlphaTabApi, colors: AlphaTabColors, bounds: Bounds) {
    val cursors = api.surface.cursors
    if (!cursors.isVisible) {
        return
    }
    for (i in 0 until cursors.selectionCount.toInt()) {
        val s = cursors.selectionInto(i.toDouble(), bounds)
        drawRect(colors.selection, Offset(s.x.toFloat(), s.y.toFloat()), Size(s.w.toFloat(), s.h.toFloat()))
    }
    val bar = bounds
    if (cursors.barCursorInto(bar)) {
        drawRect(colors.barCursor, Offset(bar.x.toFloat(), bar.y.toFloat()), Size(bar.w.toFloat(), bar.h.toFloat()))
    }
    val beat = bounds
    if (cursors.paintedBeatCursorInto(beat, cursors.currentTime)) {
        drawRect(colors.beatCursor, Offset(beat.x.toFloat(), beat.y.toFloat()), Size(beat.w.toFloat(), beat.h.toFloat()))
    }
}

/**
 * The attachment of one [AlphaTab] to the surface of its state and its gestures as the pointer
 * input of the surface. A later composable showing the same state takes the surface over; its
 * scroll animations run in [scope].
 */
private class HostInput(private val state: AlphaTabComposeState, private val scope: CoroutineScope) {
    private val _scroller = state.scroller
    private val _connection = SurfaceConnection(_scroller, AndroidRenderImages).also { connection ->
        connection.connected = {
            _scroller.scope = scope
            _scroller.onViewportChanged = { connection.viewportChanged() }
            updateContentSize()
            contentVersion++
            cursorVersion++
        }
        connection.contentChanged = { change, _ ->
            if (change == RenderSurfaceChange.ContentSize || change == RenderSurfaceChange.LayoutFinished) {
                updateContentSize()
            }
            contentVersion++
        }
        connection.cursorsChanged = { cursorVersion++ }
        connection.disconnected = {
            _scroller.scope = null
            _scroller.onViewportChanged = {}
        }
    }

    /** The bounds the drawing of this composable reads the models into. */
    val bounds = Bounds()

    /** Changes whenever the rendered partials change; read by the drawing of this composable. */
    var contentVersion by mutableIntStateOf(0)
        private set

    /** Changes whenever the cursors or the selection change; read by the drawing of this composable. */
    var cursorVersion by mutableIntStateOf(0)
        private set

    /** Whether this composable is the host of the surface. */
    val isAttached: Boolean
        get() = _connection.surface != null

    /** Whether the surface handles the pointer down of a tap; mouse-down events then count as clicks. */
    var isTapping = false
        private set

    fun attach(density: Float) {
        _scroller.density = density.toDouble()
        _connection.connect(state.api.surface, _scroller.density)
    }

    /** Applies a new density to the attached surface; the shown images stay until their replacements arrive. */
    fun applyDensity(density: Float) {
        val d = density.toDouble()
        if (isAttached && d != _scroller.density) {
            _scroller.density = d
            _connection.rescale(d)
        }
    }

    fun detach() {
        _connection.disconnect()
    }

    private fun updateContentSize() {
        val model = state.api.surface.renderSurface
        _scroller.setContentSize(ceil(model.contentWidth).toInt(), ceil(model.contentHeight).toInt())
    }

    private fun contentX(position: Offset) = (position.x + _scroller.scrollX - _scroller.paddingLeft).toDouble()
    private fun contentY(position: Offset) = (position.y + _scroller.scrollY - _scroller.paddingTop).toDouble()

    fun tap(position: Offset) {
        isTapping = true
        try {
            _connection.pointerDown(contentX(position), contentY(position))
        } finally {
            isTapping = false
        }
        _connection.pointerUp(contentX(position), contentY(position))
    }

    fun selectionStart(position: Offset) {
        _connection.pointerDown(contentX(position), contentY(position))
    }

    fun selectionMove(position: Offset) {
        _connection.pointerMove(contentX(position), contentY(position))
    }

    fun selectionEnd() {
        _connection.pointerCancel()
    }
}

private fun Context.findActivity(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) {
            return c
        }
        c = c.baseContext
    }
    return null
}

package alphaTab.compose

import alphaTab.AlphaTabApi
import alphaTab.collections.DoubleList
import alphaTab.model.Beat
import alphaTab.model.Note
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.RectF
import android.net.Uri
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.scrollable2D
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.overscroll
import androidx.compose.foundation.rememberOverscrollEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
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
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * Displays the score of [state]: a scrollable score with playback cursors, seek by tap and
 * playback range selection by long press and drag.
 *
 * The score scrolls in both directions, flings, and cooperates with nested scrolling parents
 * (e.g. collapsing app bars). With bounded constraints it takes the maximum size; in a direction
 * without bound (e.g. inside a vertically scrolling parent) it takes the size of the score.
 * While playing, alphaTab scrolls the cursor into view as configured in `PlayerSettings`.
 *
 * [source] and [tracks] are reactive: a new [source] loads it, a change of [tracks] alone
 * re-renders the displayed score with the new tracks (also a score the app loaded through
 * `state.api`), and passing equal values again does nothing, also after a configuration change.
 * `null` keeps the displayed score and the source passed last, so passing that source again
 * later loads nothing. Apps that load scores through `state.api` themselves pass no
 * [source].
 *
 * Show a state in one [AlphaTab] at a time: a second one displaying the same state takes it over.
 *
 * @param state The engine and its state, from [rememberAlphaTabState].
 * @param modifier The modifier of the score viewport.
 * @param source The score to display, or `null` to keep the displayed one.
 * @param tracks The tracks of the score to render.
 * @param colors The colors of the playback cursors and the selection.
 * @param contentPadding Space around the score inside the scrollable area.
 * @param pauseOnStop Whether playback pauses when the lifecycle stops (the app goes to the
 *   background); configuration changes like a rotation do not pause.
 * @param onBeatClick Called with the beat the user tapped.
 * @param onNoteClick Called with the note the user tapped. alphaTab finds notes only with
 *   `settings.core.includeNoteBounds` enabled.
 * @since 1.10.0
 */
@Composable
public fun AlphaTab(
    state: AlphaTabState,
    modifier: Modifier = Modifier,
    source: AlphaTabSource? = null,
    tracks: TrackSelection = TrackSelection.First,
    colors: AlphaTabColors = AlphaTabDefaults.colors(),
    contentPadding: PaddingValues = PaddingValues(0.dp),
    pauseOnStop: Boolean = true,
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
    val host = remember(state) { HostInput(state) }

    val paddingLeft = with(density) { contentPadding.calculateLeftPadding(layoutDirection).roundToPx() }
    val paddingTop = with(density) { contentPadding.calculateTopPadding().roundToPx() }
    val paddingRight = with(density) { contentPadding.calculateRightPadding(layoutDirection).roundToPx() }
    val paddingBottom = with(density) { contentPadding.calculateBottomPadding().roundToPx() }
    SideEffect {
        scroller.setPadding(paddingLeft, paddingTop, paddingRight, paddingBottom)
    }

    DisposableEffect(state, density.density) {
        scroller.attach(surface, scope, host)
        surface.attach(scroller, density.density)
        onDispose {
            if (scroller.detach(host)) {
                surface.detach(scroller)
            }
        }
    }

    LaunchedEffect(state, source, tracks) {
        applySource(state, source, tracks)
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

    val currentPauseOnStop by rememberUpdatedState(pauseOnStop)
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        if (currentPauseOnStop && context.findActivity()?.isChangingConfigurations != true) {
            state.pause()
        }
    }

    var frameNanos by remember { mutableLongStateOf(0L) }
    LaunchedEffect(state) {
        val cursors = surface.cursors
        snapshotFlow { state.cursorVersion }.collectLatest {
            while (cursors.isBeatCursorAnimating(System.nanoTime())) {
                frameNanos = withFrameNanos { it }
            }
            frameNanos = System.nanoTime()
        }
    }

    val score by state.score.collectAsStateWithLifecycle()
    val description = score?.let { s ->
        listOf(s.title, s.artist).filter { it.isNotBlank() }.joinToString(", ").ifEmpty { null }
    }

    val overscroll = rememberOverscrollEffect()
    val dest = remember { RectF() }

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
                state.contentVersion
                state.cursorVersion
                val frame = frameNanos
                translate(
                    left = (scroller.paddingLeft - scroller.scrollX).toFloat(),
                    top = (scroller.paddingTop - scroller.scrollY).toFloat()
                ) {
                    drawScore(api, dest)
                    drawCursors(api, colors, frame)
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

private fun DrawScope.drawScore(api: AlphaTabApi, dest: RectF) {
    drawIntoCanvas { canvas ->
        val native = canvas.nativeCanvas
        api.surface.renderSurface.forEachVisibleBitmap { bitmap, bounds ->
            dest.set(bounds.left, bounds.top, bounds.right, bounds.bottom)
            native.drawBitmap(bitmap, null, dest, null)
        }
    }
}

private fun DrawScope.drawCursors(api: AlphaTabApi, colors: AlphaTabColors, frameNanos: Long) {
    val cursors = api.surface.cursors
    if (!cursors.isVisible) {
        return
    }
    for (s in cursors.selection) {
        drawRect(colors.selection, Offset(s.left, s.top), Size(s.width, s.height))
    }
    val bar = cursors.barCursor
    if (bar != null) {
        drawRect(colors.barCursor, Offset(bar.left, bar.top), Size(bar.width, bar.height))
    }
    if (cursors.hasBeatCursor) {
        val x = cursors.beatCursorX(frameNanos)
        val half = cursors.beatCursorWidth / 2
        drawRect(
            colors.beatCursor,
            Offset(x - half, cursors.beatCursorTop),
            Size(cursors.beatCursorWidth, cursors.beatCursorBottom - cursors.beatCursorTop)
        )
    }
}

/** Translates the gestures of a host into the pointer input of the engine. */
private class HostInput(private val state: AlphaTabState) {
    /** Whether the engine handles the pointer down of a tap; mouse-down events then count as clicks. */
    var isTapping = false
        private set

    private var _last = Offset.Zero

    private fun contentX(position: Offset) = position.x + state.scroller.scrollX - state.scroller.paddingLeft
    private fun contentY(position: Offset) = position.y + state.scroller.scrollY - state.scroller.paddingTop

    fun tap(position: Offset) {
        val surface = state.api.surface
        isTapping = true
        try {
            surface.pointerDown(contentX(position), contentY(position))
        } finally {
            isTapping = false
        }
        surface.pointerUp(contentX(position), contentY(position))
    }

    fun selectionStart(position: Offset) {
        _last = position
        state.api.surface.pointerDown(contentX(position), contentY(position))
    }

    fun selectionMove(position: Offset) {
        _last = position
        state.api.surface.pointerMove(contentX(position), contentY(position))
    }

    fun selectionEnd() {
        state.api.surface.pointerUp(contentX(_last), contentY(_last))
    }
}

private fun applySource(state: AlphaTabState, source: AlphaTabSource?, tracks: TrackSelection) {
    val api = state.api
    when (val action = state.sources.next(source, tracks, api.score != null)) {
        SourceAction.None -> {}
        is SourceAction.RenderTracks -> api.score?.let { api.renderScore(it, action.tracks.toTrackIndexes()) }
        is SourceAction.Load -> load(api, action.source, action.tracks.toTrackIndexes())
    }
}

private fun load(api: AlphaTabApi, source: AlphaTabSource, tracks: DoubleList?) {
    when (source) {
        is AlphaTabSource.Uri -> api.load(source.uri, tracks)
        is AlphaTabSource.Asset -> api.load(assetUri(source.path), tracks)
        is AlphaTabSource.Bytes -> api.load(source.bytes, tracks)
        is AlphaTabSource.Score -> api.load(source.score, tracks)
        is AlphaTabSource.Tex -> api.tex(source.tex, tracks)
    }
}

/** The `file:///android_asset/…` URI `api.load` reads an asset from. */
internal fun assetUri(path: String): Uri =
    Uri.Builder().scheme("file").path("/android_asset/" + path.trimStart('/')).build()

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

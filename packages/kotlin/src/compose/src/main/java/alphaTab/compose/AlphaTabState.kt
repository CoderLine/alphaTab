package alphaTab.compose

import alphaTab.AlphaTabApi
import alphaTab.PlayerMode
import alphaTab.Settings
import alphaTab.asFlow
import alphaTab.model.Score
import alphaTab.synth.PlaybackRange
import alphaTab.synth.PlayerState
import alphaTab.synth.PositionChangedEventArgs
import alphaTab.updateSettings
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.currentCompositeKeyHashCode
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.stateIn

/**
 * The engine of an [AlphaTab] and the state it displays, created with [rememberAlphaTabState].
 *
 * The state outlives the composition and the activity: it is kept in a `ViewModel` of the
 * nearest `ViewModelStoreOwner` (the activity, a fragment or a navigation destination), so a
 * rotation keeps the loaded score, the layout, the playback position and the scroll position,
 * and playback continues. The engine is destroyed when that owner is cleared.
 *
 * The flows are read on the main thread and reflect the events of [api]. Everything not covered
 * here is available on [api], which has the full alphaTab API (`api.tickPosition`,
 * `api.isLooping`, `api.playbackRange`, `api.changeTrackMute(…)`, all events …).
 * @since 1.10.0
 */
@Stable
public class AlphaTabState internal constructor(
    /** The engine: loads, lays out, renders and plays the score. */
    public val api: AlphaTabApi,
    scope: CoroutineScope
) {
    /** The loaded score, `null` before the first load. */
    public val score: StateFlow<Score?> =
        api.scoreLoaded.asFlow().stateIn(scope, SharingStarted.Eagerly, api.score)

    /** Whether the player plays or is paused. */
    public val playerState: StateFlow<PlayerState> =
        api.playerStateChanged.asFlow().map { it.state }
            .stateIn(scope, SharingStarted.Eagerly, api.playerState)

    /** Whether the sound font and the song are loaded, so [play] starts playback. */
    public val isReadyForPlayback: StateFlow<Boolean> =
        merge(
            api.midiLoad.asFlow(),
            api.midiLoaded.asFlow(),
            api.soundFontLoaded.asFlow(),
            api.playerReady.asFlow()
        ).map { api.isReadyForPlayback }
            .stateIn(scope, SharingStarted.Eagerly, api.isReadyForPlayback)

    /**
     * The latest playback position, `null` before the player reported one. It updates many times
     * per second while playing; values in between two reads are dropped.
     */
    public val position: StateFlow<PositionChangedEventArgs?> =
        api.playerPositionChanged.asFlow()
            .stateIn(scope, SharingStarted.Eagerly, null)

    /** The latest error of loading, rendering or playback; `null` again after a score loads. */
    public val error: StateFlow<Throwable?> =
        merge(
            api.error.asFlow(),
            api.scoreLoaded.asFlow().map { null }
        ).stateIn(scope, SharingStarted.Eagerly, null)

    internal val scroller: AlphaTabScroller = AlphaTabScroller()
    internal val sources: SourceApplier = SourceApplier()

    /** Changes whenever the rendered partials change; read by the drawing of the host. */
    internal var contentVersion by mutableIntStateOf(0)
        private set

    /** Changes whenever the cursors or the selection change; read by the drawing of the host. */
    internal var cursorVersion by mutableIntStateOf(0)
        private set

    private var _isComposed = false
    private var _restored: AlphaTabViewState? = null
    private var _pendingPlayback: AlphaTabViewState? = null

    init {
        val surface = api.surface
        surface.renderSurface.addChangeListener {
            scroller.setContentSize(surface.renderSurface.contentWidth, surface.renderSurface.contentHeight)
            contentVersion++
        }
        surface.cursors.addChangeListener {
            cursorVersion++
        }
        api.midiLoaded.on {
            applyPendingPlayback()
        }
    }

    /**
     * Changes the settings and applies them: runs [block] on the settings of [api], then updates
     * the engine and re-renders the score once.
     *
     * ```kotlin
     * state.updateSettings { display.scale = 1.2 }
     * ```
     */
    public fun updateSettings(block: Settings.() -> Unit) {
        api.updateSettings(block)
    }

    /** Starts playback, if [isReadyForPlayback]. */
    public fun play() {
        api.play()
    }

    /** Pauses playback. */
    public fun pause() {
        api.pause()
    }

    /** Starts or pauses playback. */
    public fun playPause() {
        api.playPause()
    }

    /** Stops playback and moves to the start of the song or the playback range. */
    public fun stop() {
        api.stop()
    }

    /** Called after each composition that obtained this state; applies a restored view state once. */
    internal fun markComposed() {
        if (_isComposed) {
            return
        }
        _isComposed = true
        val saved = _restored ?: return
        _restored = null
        api.isLooping = saved.isLooping
        api.playbackSpeed = saved.playbackSpeed
        scroller.restoreScroll(saved.scrollX, saved.scrollY)
        _pendingPlayback = saved
    }

    internal fun captureViewState(): AlphaTabViewState {
        val range = api.playbackRange
        return AlphaTabViewState(
            scrollX = scroller.scrollX,
            scrollY = scroller.scrollY,
            tickPosition = api.tickPosition,
            rangeStartTick = range?.startTick ?: -1.0,
            rangeEndTick = range?.endTick ?: -1.0,
            isLooping = api.isLooping,
            playbackSpeed = api.playbackSpeed
        )
    }

    /**
     * Records a state saved before a process death, applied after the composition. A state which
     * was composed before (an activity recreated after a configuration change) keeps its live
     * state instead. The position and the range apply once the next song is loaded.
     */
    internal fun restoreViewState(saved: AlphaTabViewState) {
        if (!_isComposed) {
            _restored = saved
        }
    }

    private fun applyPendingPlayback() {
        val saved = _pendingPlayback ?: return
        _pendingPlayback = null
        if (saved.rangeStartTick >= 0) {
            api.playbackRange = PlaybackRange().apply {
                startTick = saved.rangeStartTick
                endTick = saved.rangeEndTick
            }
        }
        api.tickPosition = saved.tickPosition
    }

    internal companion object {
        /** The settings of a new engine: player, cursors, seek by tap and range selection enabled. */
        fun createSettings(configure: Settings.() -> Unit): Settings = Settings().apply {
            player.playerMode = PlayerMode.EnabledAutomatic
            player.enableCursor = true
            player.enableSeekToClick = true
            player.enablePlaybackRangeSelection = true
            player.resetPlaybackRangeOnClick = true
            configure()
        }
    }
}

/** Keeps an [AlphaTabState] across configuration changes and destroys its engine when cleared. */
internal class AlphaTabStateHolder(context: Context, configureSettings: Settings.() -> Unit) : ViewModel() {
    val state: AlphaTabState = AlphaTabState(
        AlphaTabApi(context, AlphaTabState.createSettings(configureSettings)),
        viewModelScope
    )

    override fun onCleared() {
        state.api.destroy()
    }
}

/**
 * Creates the [AlphaTabState] of an [AlphaTab], or returns the existing one after a configuration
 * change.
 *
 * The state is kept in a `ViewModel` of the current `LocalViewModelStoreOwner`, which destroys
 * the engine when it is cleared. Its view state (scroll offsets, playback position, playback
 * range, looping and speed) is saved like `rememberSaveable` state and restored after a process
 * death once the score is loaded again; playback never resumes on its own. The score itself is
 * not saved: keep the source in saveable state of the app (see [AlphaTabSource.Saver]).
 *
 * New engines start with the player enabled (`PlayerMode.EnabledAutomatic`), playback cursors,
 * seek by tap and playback range selection by long press; [configureSettings] changes these and
 * any other setting before the engine is created.
 *
 * @param key Identifies the state within its `ViewModelStoreOwner`. Without a key, the position
 *   of the call in the composition identifies it, like for `rememberSaveable`.
 * @param configureSettings Prepares the settings of a new engine. It is called only when the
 *   engine is created, not after a configuration change; change settings later with
 *   [AlphaTabState.updateSettings].
 * @since 1.10.0
 */
@Composable
public fun rememberAlphaTabState(
    key: String? = null,
    configureSettings: Settings.() -> Unit = {}
): AlphaTabState {
    val context = LocalContext.current.applicationContext
    val positionKey = currentCompositeKeyHashCode
    val holder = viewModel(key = "alphaTab:" + (key ?: positionKey.toString(36))) {
        AlphaTabStateHolder(context, configureSettings)
    }
    val state = holder.state
    val saver = remember(state) { viewStateSaver(state) }
    rememberSaveable(state, saver = saver) { state }
    SideEffect {
        state.markComposed()
    }
    return state
}

private fun viewStateSaver(state: AlphaTabState): Saver<AlphaTabState, Any> = Saver(
    save = { with(AlphaTabViewState.Saver) { save(it.captureViewState()) } },
    restore = { saved ->
        AlphaTabViewState.Saver.restore(saved)?.let { state.restoreViewState(it) }
        state
    }
)

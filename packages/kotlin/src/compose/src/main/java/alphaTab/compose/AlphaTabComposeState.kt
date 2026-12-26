package alphaTab.compose

import alphaTab.AlphaTabApi
import alphaTab.AlphaTabState
import alphaTab.AlphaTabStateProperty
import alphaTab.ControlDefaults
import alphaTab.PlaybackRestore
import alphaTab.Settings
import alphaTab.model.Score
import alphaTab.model.Track
import alphaTab.synth.PlaybackRange
import alphaTab.synth.PlayerState
import alphaTab.synth.PositionChangedEventArgs
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.currentCompositeKeyHashCode
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The engine of an [AlphaTab] and the state it displays, created with
 * [rememberAlphaTabComposeState] or, for an engine the app owns, with the constructor.
 *
 * A state of [rememberAlphaTabComposeState] outlives the composition and the activity: it is kept
 * in a `ViewModel` of the nearest `ViewModelStoreOwner` (the activity, a fragment or a navigation
 * destination), so a rotation keeps the loaded score, the layout, the playback position and the
 * scroll position, and playback continues. The engine is destroyed when that owner is cleared.
 *
 * A state created with the constructor belongs to the app, like its engine: keep one state per
 * engine where both survive configuration changes, typically in a `ViewModel` of the app, and
 * destroy the engine there (`api.destroy()` in `onCleared`). [AlphaTab] only displays such an
 * engine and never destroys it. The scroll offsets and the playback state are not restored after a
 * process death.
 *
 * The flows are read on the main thread and reflect the events of [api]. Everything not covered
 * here is available on [api], which has the full alphaTab API (`api.tickPosition`,
 * `api.isLooping`, `api.changeTrackMute(…)`, all events …).
 * @since 1.10.0
 */
@Stable
public class AlphaTabComposeState(
    /** The engine: loads, lays out, renders and plays the score. */
    public val api: AlphaTabApi
) {
    private val _values: AlphaTabState = api.state
    private val _score = MutableStateFlow(_values.score)
    private val _playerState = MutableStateFlow(_values.playerState)
    private val _isReadyForPlayback = MutableStateFlow(_values.isReadyForPlayback)
    private val _position = MutableStateFlow(_values.position)
    private val _playbackRange = MutableStateFlow(_values.playbackRange)
    private val _tracks = MutableStateFlow(_values.tracks.toList())
    private val _isRendering = MutableStateFlow(_values.isRendering)
    private val _error = MutableStateFlow(_values.error)

    /** The loaded score, `null` before the first load. */
    public val score: StateFlow<Score?> = _score.asStateFlow()

    /** Whether the player plays or is paused. */
    public val playerState: StateFlow<PlayerState> = _playerState.asStateFlow()

    /** Whether the sound font and the song are loaded, so [play] starts playback. */
    public val isReadyForPlayback: StateFlow<Boolean> = _isReadyForPlayback.asStateFlow()

    /**
     * The latest playback position the player reported, the start of the song after it is loaded.
     * It updates many times per second while playing; values in between two reads are dropped.
     */
    public val position: StateFlow<PositionChangedEventArgs> = _position.asStateFlow()

    /** The playback range, `null` while the whole song plays. */
    public val playbackRange: StateFlow<PlaybackRange?> = _playbackRange.asStateFlow()

    /** The rendered tracks, empty before the first render. */
    public val tracks: StateFlow<List<Track>> = _tracks.asStateFlow()

    /** Whether a render of the score is running. */
    public val isRendering: StateFlow<Boolean> = _isRendering.asStateFlow()

    /** The latest error of loading, rendering or playback; `null` again after a score loads. */
    public val error: StateFlow<Throwable?> = _error.asStateFlow()

    internal val scroller: AlphaTabScroller = AlphaTabScroller()

    private var _isComposed = false
    private var _restored: AlphaTabViewState? = null

    init {
        _values.changed.on { property ->
            when (property) {
                AlphaTabStateProperty.Score -> _score.value = _values.score
                AlphaTabStateProperty.PlayerState -> _playerState.value = _values.playerState
                AlphaTabStateProperty.IsReadyForPlayback -> _isReadyForPlayback.value = _values.isReadyForPlayback
                AlphaTabStateProperty.Position -> _position.value = _values.position
                AlphaTabStateProperty.PlaybackRange -> _playbackRange.value = _values.playbackRange
                AlphaTabStateProperty.Tracks -> _tracks.value = _values.tracks.toList()
                AlphaTabStateProperty.IsRendering -> _isRendering.value = _values.isRendering
                AlphaTabStateProperty.Error -> _error.value = _values.error
            }
        }
    }

    /**
     * Changes the settings and applies them: runs [block] on the settings of [api], then updates
     * the engine and renders the loaded score once.
     *
     * ```kotlin
     * state.updateSettings { display.scale = 1.2 }
     * ```
     */
    public fun updateSettings(block: Settings.() -> Unit) {
        api.updateSettings { it.block() }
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
        scroller.restoreScroll(saved.scrollX, saved.scrollY)
        saved.playback().applyTo(api)
    }

    internal fun captureViewState(): AlphaTabViewState =
        AlphaTabViewState.of(scroller.scrollX.toInt(), scroller.scrollY.toInt(), PlaybackRestore.capture(api))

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
}

/**
 * Keeps an [AlphaTabComposeState] across configuration changes and destroys its engine when
 * cleared.
 */
internal class AlphaTabStateHolder(context: Context, configureSettings: Settings.() -> Unit) : ViewModel() {
    val state: AlphaTabComposeState = AlphaTabComposeState(
        AlphaTabApi(context, ControlDefaults.createSettings().apply(configureSettings))
    )

    override fun onCleared() {
        state.api.destroy()
    }
}

/**
 * Creates the [AlphaTabComposeState] of an [AlphaTab], or returns the existing one after a
 * configuration change.
 *
 * The state is kept in a `ViewModel` of the current `LocalViewModelStoreOwner`, which destroys
 * the engine when it is cleared. Its view state (scroll offsets, playback position, playback
 * range, looping and speed) is saved like `rememberSaveable` state and restored after a process
 * death once the score is loaded again; playback never resumes on its own. The score itself is
 * not saved: keep the source in saveable state of the app (see `AlphaTabSource.Saver`).
 *
 * New engines start with the player enabled (`PlayerMode.EnabledAutomatic`), playback cursors,
 * seek by tap and playback range selection by long press; [configureSettings] changes these and
 * any other setting before the engine is created.
 *
 * @param key Identifies the state within its `ViewModelStoreOwner`. Without a key, the position
 *   of the call in the composition identifies it, like for `rememberSaveable`.
 * @param configureSettings Prepares the settings of a new engine. It is called only when the
 *   engine is created, not after a configuration change; change settings later with
 *   [AlphaTabComposeState.updateSettings].
 * @since 1.10.0
 */
@Composable
public fun rememberAlphaTabComposeState(
    key: String? = null,
    configureSettings: Settings.() -> Unit = {}
): AlphaTabComposeState {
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

private fun viewStateSaver(state: AlphaTabComposeState): Saver<AlphaTabComposeState, Any> = Saver(
    save = { with(AlphaTabViewState.Saver) { save(it.captureViewState()) } },
    restore = { saved ->
        AlphaTabViewState.Saver.restore(saved)?.let { state.restoreViewState(it) }
        state
    }
)

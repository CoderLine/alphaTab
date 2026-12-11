package alphaTab.compose

/** What an [AlphaTab] does with the engine for a combination of `source` and `tracks`. */
internal sealed interface SourceAction {
    data object None : SourceAction

    /** Load [source] and render [tracks] of it. */
    data class Load(val source: AlphaTabSource, val tracks: TrackSelection) : SourceAction

    /** Render [tracks] of the displayed score. */
    data class RenderTracks(val tracks: TrackSelection) : SourceAction
}

/**
 * Remembers the `source` and `tracks` last passed to an engine and decides what a new combination
 * requires: a new source loads, a change of the tracks only re-renders the displayed score (also
 * one the app loaded through the api), and an unchanged combination does nothing. `null` keeps
 * the displayed score and the source passed last, so passing that source again later loads
 * nothing.
 */
internal class SourceApplier {
    private var _hasApplied = false
    private var _source: AlphaTabSource? = null
    private var _tracks: TrackSelection = TrackSelection.First

    /** The last source other than `null`, or `null` before the first one. */
    val appliedSource: AlphaTabSource?
        get() = _source

    fun next(source: AlphaTabSource?, tracks: TrackSelection, hasScore: Boolean): SourceAction {
        val sameSource = _hasApplied && (source == null || _source == source)
        val tracksChanged = !_hasApplied || _tracks != tracks
        _hasApplied = true
        _source = source ?: _source
        _tracks = tracks
        return when {
            sameSource -> if (tracksChanged && hasScore) SourceAction.RenderTracks(tracks) else SourceAction.None
            source != null -> SourceAction.Load(source, tracks)
            else -> SourceAction.None
        }
    }
}

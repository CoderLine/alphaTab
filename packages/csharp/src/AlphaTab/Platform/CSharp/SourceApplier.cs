namespace AlphaTab.Platform.CSharp;

/// <summary>What a control does with the engine for a combination of source and tracks.</summary>
internal abstract record SourceAction
{
    private SourceAction()
    {
    }

    public static SourceAction None { get; } = new NoAction();

    private sealed record NoAction : SourceAction;

    /// <summary>Load <paramref name="Source"/> and render its tracks.</summary>
    public sealed record Load(AlphaTabSource Source) : SourceAction;

    /// <summary>Render <paramref name="Tracks"/> of the displayed score.</summary>
    public sealed record RenderTracks(TrackSelection Tracks) : SourceAction;
}

/// <summary>
/// Remembers the source and tracks last passed to an engine and decides what a new combination
/// requires: a new source loads, a change of the tracks only renders the displayed score again (also
/// one the app loaded through the engine), and an unchanged combination does nothing. <c>null</c> keeps
/// the displayed score and the source passed last, so passing that source again later loads nothing.
/// </summary>
internal sealed class SourceApplier
{
    private bool _hasApplied;

    /// <summary>The last source other than <c>null</c>, or <c>null</c> before the first one.</summary>
    public AlphaTabSource? Source { get; private set; }

    /// <summary>The tracks passed last; a load renders the tracks passed last when it completes.</summary>
    public TrackSelection Tracks { get; private set; } = TrackSelection.First;

    public SourceAction Next(AlphaTabSource? source, TrackSelection tracks, bool hasScore)
    {
        var sameSource = _hasApplied && (source == null || Equals(Source, source));
        var tracksChanged = !_hasApplied || !Equals(Tracks, tracks);
        _hasApplied = true;
        Source = source ?? Source;
        Tracks = tracks;
        if (sameSource)
        {
            return tracksChanged && hasScore ? new SourceAction.RenderTracks(tracks) : SourceAction.None;
        }

        return source != null ? new SourceAction.Load(source) : SourceAction.None;
    }
}

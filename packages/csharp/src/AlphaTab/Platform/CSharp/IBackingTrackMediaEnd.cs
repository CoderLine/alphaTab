namespace AlphaTab.Platform.CSharp;

/// <summary>
/// A backing-track output that signals when its media played to the end, which the media time
/// alone does not tell apart from a pause.
/// </summary>
internal interface IBackingTrackMediaEnd
{
    /// <summary>Fired on the UI thread when the media played to its end.</summary>
    IEventEmitter MediaEnded { get; }
}

namespace AlphaTab.Platform.CSharp;

/// <summary>The defaults the alphaTab controls apply to the engines they create.</summary>
/// <since>1.10.0</since>
public static class ControlDefaults
{
    /// <summary>
    /// The settings of an engine a control creates when none is given: the player in
    /// <see cref="PlayerMode.EnabledAutomatic"/>, with cursors, seek by click and playback range
    /// selection (reset by a click) enabled.
    /// </summary>
    public static Settings CreateSettings()
    {
        var settings = new Settings();
        settings.Player.PlayerMode = PlayerMode.EnabledAutomatic;
        settings.Player.EnableCursor = true;
        settings.Player.EnableSeekToClick = true;
        settings.Player.EnablePlaybackRangeSelection = true;
        settings.Player.ResetPlaybackRangeOnClick = true;
        return settings;
    }
}

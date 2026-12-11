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

    internal const string SvgEngineMessage =
        "The alphaTab controls draw images: Settings.Core.Engine \"svg\" is not supported, use \"skia\" (the default).";

    /// <summary>Whether the controls can draw the results of the render engine <paramref name="settings"/> select.</summary>
    internal static bool IsSupportedEngine(Settings settings)
    {
        return !string.Equals(settings.Core.Engine, "svg", System.StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Throws for the SVG engine, whose results the controls cannot draw.</summary>
    /// <exception cref="System.NotSupportedException">The settings select the SVG engine.</exception>
    internal static void RejectUnsupportedEngine(Settings settings)
    {
        if (!IsSupportedEngine(settings))
        {
            throw new System.NotSupportedException(SvgEngineMessage);
        }
    }
}

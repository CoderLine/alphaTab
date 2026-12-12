namespace AlphaTab;

public partial class ControlDefaults
{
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

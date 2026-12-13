using System;
using System.IO;
using System.Reflection;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The default SoundFont the AlphaTab.SoundFont package embeds into the app.
/// </summary>
internal static class DefaultSoundFont
{
    /// <summary>
    /// The logical name of the embedded resource, as buildTransitive/AlphaTab.SoundFont.targets of the
    /// package sets it.
    /// </summary>
    public const string ResourceName = "AlphaTab.SoundFont.default.sf3";

    /// <summary>
    /// Opens the resource <see cref="ResourceName"/> of the entry assembly or, if it has none, of the first
    /// loaded assembly having it; <c>null</c> when no assembly has it (the app opted out or does not reference
    /// the package).
    /// </summary>
    public static Stream? Open()
    {
        var entry = Assembly.GetEntryAssembly();
        var stream = entry?.GetManifestResourceStream(ResourceName);
        if (stream != null)
        {
            return stream;
        }

        foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
        {
            if (assembly == entry || assembly.IsDynamic)
            {
                continue;
            }

            stream = assembly.GetManifestResourceStream(ResourceName);
            if (stream != null)
            {
                return stream;
            }
        }

        Logger.Info("AlphaSynth",
            $"No default SoundFont found (resource {ResourceName}); the synthesizer plays once a SoundFont is loaded");
        return null;
    }
}

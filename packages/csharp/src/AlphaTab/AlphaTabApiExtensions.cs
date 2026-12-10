using System;

namespace AlphaTab;

/// <summary>Helpers for the engines of every platform.</summary>
/// <since>1.10.0</since>
public static class AlphaTabApiExtensions
{
    /// <summary>
    /// Changes the settings and applies them: runs <paramref name="change"/> on
    /// <see cref="AlphaTabApiBase{TSettings}.Settings"/>, then calls
    /// <see cref="AlphaTabApiBase{TSettings}.UpdateSettings"/> and
    /// <see cref="AlphaTabApiBase{TSettings}.Render"/> once.
    /// </summary>
    /// <example>
    /// <code>
    /// api.UpdateSettings(s =>
    /// {
    ///     s.Display.Scale = 1.2;
    ///     s.Display.LayoutMode = LayoutMode.Horizontal;
    /// });
    /// </code>
    /// </example>
    public static void UpdateSettings<TSettings>(this AlphaTabApiBase<TSettings> api, Action<Settings> change)
    {
        change(api.Settings);
        api.UpdateSettings();
        api.Render();
    }
}

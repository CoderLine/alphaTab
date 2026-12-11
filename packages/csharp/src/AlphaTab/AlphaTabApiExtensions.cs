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

    /// <summary>
    /// The observable state of an engine displayed by the alphaTab controls, for data binding: the same
    /// instance as the <c>State</c> of the engine and of every control displaying it.
    /// </summary>
    /// <example>
    /// <code>
    /// Engine = AlphaTab.Wpf.AlphaTab.CreateApi(ControlDefaults.CreateSettings());
    /// State = Engine.GetState();
    /// </code>
    /// </example>
    /// <exception cref="InvalidOperationException">The engine does not use a
    /// <see cref="Platform.CSharp.HostedUiFacade{TSettings}"/>, e.g. it was created with a custom
    /// UI facade.</exception>
    public static AlphaTabState GetState<TSettings>(this AlphaTabApiBase<TSettings> api)
        where TSettings : class
    {
        return api.UiFacade is Platform.CSharp.HostedUiFacade<TSettings> facade
            ? facade.State
            : throw new InvalidOperationException(
                "Only engines of the alphaTab controls (on a HostedUiFacade) have an AlphaTabState.");
    }
}

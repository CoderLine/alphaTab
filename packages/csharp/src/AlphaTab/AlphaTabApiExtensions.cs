using System;

namespace AlphaTab;

/// <summary>Helpers for the API objects of every platform.</summary>
/// <since>1.10.0</since>
public static class AlphaTabApiExtensions
{
    /// <summary>
    /// Changes the settings and applies them, as <see cref="AlphaTabApiBase{TSettings}.ApplySettings"/> does.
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
        api.ApplySettings(change);
    }

    /// <summary>
    /// The observable state of an API object, for data binding: the same instance as the <c>State</c> of every
    /// control displaying it.
    /// </summary>
    /// <example>
    /// <code>
    /// Api = AlphaTab.Wpf.AlphaTab.CreateApi(ControlDefaults.CreateSettings());
    /// State = Api.GetState();
    /// </code>
    /// </example>
    public static AlphaTabState GetState<TSettings>(this AlphaTabApiBase<TSettings> api)
    {
        return api.State;
    }
}

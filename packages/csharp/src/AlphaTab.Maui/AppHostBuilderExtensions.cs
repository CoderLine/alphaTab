using Microsoft.Maui.Hosting;

namespace AlphaTab.Maui;

/// <summary>Registers alphaTab in a MAUI app.</summary>
/// <since>1.10.0</since>
public static class AppHostBuilderExtensions
{
    /// <summary>Registers the handler of <see cref="AlphaTabView"/>.</summary>
    /// <example>
    /// <code>
    /// builder.UseMauiApp&lt;App&gt;().UseAlphaTab();
    /// </code>
    /// </example>
    public static MauiAppBuilder UseAlphaTab(this MauiAppBuilder builder)
    {
        builder.ConfigureMauiHandlers(handlers => handlers.AddHandler<AlphaTabView, AlphaTabViewHandler>());
        return builder;
    }
}

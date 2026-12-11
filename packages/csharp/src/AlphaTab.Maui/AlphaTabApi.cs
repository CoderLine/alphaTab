using AlphaTab.Platform.CSharp;

namespace AlphaTab.Maui;

/// <summary>
/// The alphaTab engine of an <see cref="AlphaTabView"/>: loads, renders and plays a score. It outlives
/// the views displaying it, so an app can keep it in a view model and bind it to the
/// <see cref="AlphaTabView.Api"/> of every view showing the score.
/// </summary>
/// <remarks>
/// Create the engine on the UI thread; its events are raised there. An engine the app creates is
/// destroyed by the app (<see cref="AlphaTabApiBase{TSettings}.Destroy"/>); views never destroy it.
/// </remarks>
/// <example>
/// <code>
/// public sealed class SongViewModel : IDisposable
/// {
///     public AlphaTabApi Engine { get; } = new(ControlDefaults.CreateSettings());
///     public void Dispose() => Engine.Destroy();
/// }
/// </code>
/// </example>
/// <since>1.10.0</since>
public sealed class AlphaTabApi : AlphaTabApiBase<Settings>
{
    /// <summary>Creates an engine with <paramref name="settings"/>, used as given.</summary>
    /// <param name="settings">The settings of the engine; <see cref="ControlDefaults.CreateSettings"/>
    /// gives the defaults of the engines the view creates.</param>
    public AlphaTabApi(Settings settings) : this(new MauiUiFacade(), settings)
    {
    }

    private AlphaTabApi(MauiUiFacade facade, Settings settings) : base(facade, settings)
    {
        Facade = facade;
    }

    internal MauiUiFacade Facade { get; }

    /// <summary>The models and the host attachment the views displaying this engine use.</summary>
    public AlphaTabSurface Surface => Facade.Surface;

    /// <summary>The observable state of the engine, for data binding.</summary>
    public AlphaTabState State => Facade.State;

    /// <summary>
    /// Whether the engine requests the audio focus while it plays and pauses when the focus is lost or
    /// the audio output becomes noisy (Android); <c>true</c> by default. Setting it to <c>false</c>
    /// releases a held focus at once. Without effect on Windows.
    /// </summary>
    public bool HandleAudioFocus
    {
        get => Facade.HandleAudioFocus;
        set => Facade.HandleAudioFocus = value;
    }

    internal bool IsDestroyed => Facade.IsDestroyed;
}

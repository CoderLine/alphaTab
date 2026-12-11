using System;
using AlphaTab.Model;
using AlphaTab.Platform.CSharp;
using Microsoft.Maui;
using Microsoft.Maui.Controls;
using Color = Microsoft.Maui.Graphics.Color;

namespace AlphaTab.Maui;

/// <summary>
/// Displays and plays a score: a scrollable view of the notation with playback cursors, seek by tap or
/// click and playback range selection by long press and drag (touch) or drag (mouse).
/// </summary>
/// <remarks>
/// <para>
/// The engine either comes from the app or belongs to the view. An engine bound or set as
/// <see cref="Api"/> (e.g. kept in a view model) is displayed and never destroyed by the view. Without
/// one, the view creates its own engine with <see cref="Settings"/> once it gets a handler, exposes it
/// as <see cref="Api"/>, and destroys it when the handler is removed (e.g. when MAUI disconnects the
/// handlers of a popped page), when its window is destroyed (closed) or when another engine replaces it.
/// Moving the view to another window swaps the handler and keeps the engine.
/// </para>
/// <para>
/// <see cref="Source"/> and <see cref="TrackSelection"/> declare what the engine shows: a new source is
/// loaded, a change of the tracks renders the displayed score again, and <c>null</c> keeps the score
/// loaded through the engine. Register the view with
/// <see cref="AppHostBuilderExtensions.UseAlphaTab"/>.
/// </para>
/// </remarks>
/// <example>
/// <code language="xml">
/// &lt;alphaTab:AlphaTabView Source="canon.gp" TrackSelection="all" Api="{Binding Engine}" /&gt;
/// </code>
/// </example>
/// <since>1.10.0</since>
public class AlphaTabView : View, IAlphaTabView
{
    /// <summary>The bindable property of <see cref="Source"/>.</summary>
    public static readonly BindableProperty SourceProperty = BindableProperty.Create(nameof(Source),
        typeof(AlphaTabSource), typeof(AlphaTabView), null,
        propertyChanged: (b, _, _) => ((AlphaTabView)b).ApplySource());

    /// <summary>The bindable property of <see cref="TrackSelection"/>.</summary>
    public static readonly BindableProperty TrackSelectionProperty = BindableProperty.Create(
        nameof(TrackSelection), typeof(TrackSelection), typeof(AlphaTabView), TrackSelection.First,
        validateValue: (_, v) => v != null,
        propertyChanged: (b, _, _) => ((AlphaTabView)b).ApplySource());

    /// <summary>The bindable property of <see cref="Api"/>.</summary>
    public static readonly BindableProperty ApiProperty = BindableProperty.Create(nameof(Api),
        typeof(AlphaTabApi), typeof(AlphaTabView), null,
        propertyChanged: (b, o, n) => ((AlphaTabView)b).OnApiChanged((AlphaTabApi?)o, (AlphaTabApi?)n));

    /// <summary>The bindable property of <see cref="Settings"/>.</summary>
    public static readonly BindableProperty SettingsProperty = BindableProperty.Create(nameof(Settings),
        typeof(Settings), typeof(AlphaTabView),
        validateValue: (_, v) => v != null,
        propertyChanged: (b, _, n) => ((AlphaTabView)b).OnSettingsChanged((Settings)n),
        defaultValueCreator: _ => ControlDefaults.CreateSettings());

    /// <summary>The bindable property of <see cref="BarCursorColor"/>.</summary>
    public static readonly BindableProperty BarCursorColorProperty = BindableProperty.Create(
        nameof(BarCursorColor), typeof(Color), typeof(AlphaTabView), Color.FromRgba(255, 242, 0, 64));

    /// <summary>The bindable property of <see cref="BeatCursorColor"/>.</summary>
    public static readonly BindableProperty BeatCursorColorProperty = BindableProperty.Create(
        nameof(BeatCursorColor), typeof(Color), typeof(AlphaTabView), Color.FromRgba(64, 64, 255, 191));

    /// <summary>The bindable property of <see cref="SelectionColor"/>.</summary>
    public static readonly BindableProperty SelectionColorProperty = BindableProperty.Create(
        nameof(SelectionColor), typeof(Color), typeof(AlphaTabView), Color.FromRgba(64, 64, 255, 25));

    /// <summary>The bindable property of <see cref="PauseOnBackground"/>.</summary>
    public static readonly BindableProperty PauseOnBackgroundProperty = BindableProperty.Create(
        nameof(PauseOnBackground), typeof(bool), typeof(AlphaTabView),
#if ANDROID
        true
#else
        false
#endif
    );

    /// <summary>The bindable property of <see cref="HandleAudioFocus"/>.</summary>
    public static readonly BindableProperty HandleAudioFocusProperty = BindableProperty.Create(
        nameof(HandleAudioFocus), typeof(bool), typeof(AlphaTabView), true,
        propertyChanged: (b, _, _) => ((AlphaTabView)b).ApplyHandleAudioFocus());

    private static readonly BindablePropertyKey StatePropertyKey = BindableProperty.CreateReadOnly(
        nameof(State), typeof(AlphaTabState), typeof(AlphaTabView), null);

    /// <summary>The bindable property of <see cref="State"/>.</summary>
    public static readonly BindableProperty StateProperty = StatePropertyKey.BindableProperty;

    private AlphaTabApi? _ownedApi;
    private Action? _offScoreLoaded;
    private string? _description;
    private Window? _window;
    private bool _isWindowDestroyed;
    private bool _isSourcePending;

    /// <summary>
    /// The score to display: a file URI, an app package file (<see cref="AlphaTabSource.Asset"/>, or a
    /// relative URI in XAML), bytes, alphaTex, a loaded score or a stream. <c>null</c> keeps the score
    /// loaded through the engine. Errors are reported through <see cref="AlphaTabState.Error"/>.
    /// </summary>
    public AlphaTabSource? Source
    {
        get => (AlphaTabSource?)GetValue(SourceProperty);
        set => SetValue(SourceProperty, value);
    }

    /// <summary>The tracks to render; <see cref="AlphaTab.TrackSelection.First"/> by default.</summary>
    public TrackSelection TrackSelection
    {
        get => (TrackSelection)GetValue(TrackSelectionProperty);
        set => SetValue(TrackSelectionProperty, value);
    }

    /// <summary>
    /// The engine the view displays: one the app set or bound, or the engine the view created while it
    /// has a handler and no engine was given. See the remarks of <see cref="AlphaTabView"/>.
    /// </summary>
    public AlphaTabApi? Api
    {
        get => (AlphaTabApi?)GetValue(ApiProperty);
        set => SetValue(ApiProperty, value);
    }

    /// <summary>
    /// The settings of the engine the view creates, by default <see cref="ControlDefaults.CreateSettings"/>.
    /// Assigning new settings applies them to the displayed engine and renders the score again; to change
    /// single settings use <see cref="AlphaTabApiExtensions.UpdateSettings{TSettings}"/> on the engine.
    /// </summary>
    public Settings Settings
    {
        get => (Settings)GetValue(SettingsProperty);
        set => SetValue(SettingsProperty, value);
    }

    /// <summary>The fill of the bar cursor; supports <c>AppThemeBinding</c>.</summary>
    public Color BarCursorColor
    {
        get => (Color)GetValue(BarCursorColorProperty);
        set => SetValue(BarCursorColorProperty, value);
    }

    /// <summary>The fill of the beat cursor; supports <c>AppThemeBinding</c>.</summary>
    public Color BeatCursorColor
    {
        get => (Color)GetValue(BeatCursorColorProperty);
        set => SetValue(BeatCursorColorProperty, value);
    }

    /// <summary>The fill of the playback range selection; supports <c>AppThemeBinding</c>.</summary>
    public Color SelectionColor
    {
        get => (Color)GetValue(SelectionColorProperty);
        set => SetValue(SelectionColorProperty, value);
    }

    /// <summary>
    /// Whether playback pauses when the window of the view stops (the app goes to the background);
    /// <c>true</c> on Android and <c>false</c> on Windows by default.
    /// </summary>
    public bool PauseOnBackground
    {
        get => (bool)GetValue(PauseOnBackgroundProperty);
        set => SetValue(PauseOnBackgroundProperty, value);
    }

    /// <summary>
    /// Whether the engine handles the audio focus (Android), see <see cref="AlphaTabApi.HandleAudioFocus"/>.
    /// Applied to the engine the view creates, and to an engine of the app once set explicitly.
    /// </summary>
    public bool HandleAudioFocus
    {
        get => (bool)GetValue(HandleAudioFocusProperty);
        set => SetValue(HandleAudioFocusProperty, value);
    }

    /// <summary>The observable state of the displayed engine, <c>null</c> while there is none.</summary>
    public AlphaTabState? State => (AlphaTabState?)GetValue(StateProperty);

    /// <summary>
    /// Raised when the user taps or clicks a beat. Not raised for the long press starting a playback
    /// range selection.
    /// </summary>
    public event EventHandler<Beat>? BeatClicked;

    /// <summary>
    /// Raised when the user taps or clicks a note. Not raised for the long press starting a playback
    /// range selection.
    /// </summary>
    public event EventHandler<Note>? NoteClicked;

    void IAlphaTabView.OnBeatClicked(Beat beat)
    {
        BeatClicked?.Invoke(this, beat);
    }

    void IAlphaTabView.OnNoteClicked(Note note)
    {
        NoteClicked?.Invoke(this, note);
    }

    /// <inheritdoc />
    protected override void OnHandlerChanged()
    {
        base.OnHandlerChanged();
        if (Handler != null)
        {
            if (Api == null && !_isWindowDestroyed)
            {
                CreateOwnedApi();
            }
        }
        else if (_ownedApi != null)
        {
            SetApiFromView(null);
        }
    }

    /// <inheritdoc />
    protected override void OnPropertyChanged(string? propertyName = null)
    {
        base.OnPropertyChanged(propertyName);
        if (propertyName == WindowProperty.PropertyName)
        {
            WatchWindow(Window);
        }
    }

    private void CreateOwnedApi()
    {
        var api = new AlphaTabApi(Settings);
        _ownedApi = api;
        SetApiFromView(api);
    }

    /// <summary>Sets <see cref="Api"/> without removing a binding of the app.</summary>
    private void SetApiFromView(AlphaTabApi? api)
    {
        ((IElementController)this).SetValueFromRenderer(ApiProperty, api);
    }

    private void OnApiChanged(AlphaTabApi? oldApi, AlphaTabApi? newApi)
    {
        _offScoreLoaded?.Invoke();
        _offScoreLoaded = null;
        if (oldApi != null && ReferenceEquals(oldApi, _ownedApi))
        {
            _ownedApi = null;
            oldApi.Destroy();
        }

        if (newApi == null)
        {
            SetValue(StatePropertyKey, null);
            UpdateDescription(null);
            if (Handler != null && !_isWindowDestroyed)
            {
                CreateOwnedApi();
            }

            return;
        }

        SetValue(StatePropertyKey, newApi.State);
        _offScoreLoaded = newApi.ScoreLoaded.On(UpdateDescription);
        UpdateDescription(newApi.Score);
        ApplyHandleAudioFocus();
        ApplySource();
    }

    private void OnSettingsChanged(Settings settings)
    {
        var api = Api;
        if (api == null || ReferenceEquals(api.Settings, settings))
        {
            return;
        }

        api.Settings = settings;
        api.UpdateSettings();
        if (api.Score != null)
        {
            api.Render();
        }
    }

    /// <summary>
    /// Applies <see cref="Source"/> and <see cref="TrackSelection"/> once the current UI turn ends, so
    /// properties set together (e.g. in XAML, in any order) reach the engine as one combination.
    /// </summary>
    private void ApplySource()
    {
        if (_isSourcePending)
        {
            return;
        }

        var dispatcher = Dispatcher;
        _isSourcePending = true;
        if (dispatcher == null || !dispatcher.Dispatch(ApplySourceNow))
        {
            ApplySourceNow();
        }
    }

    private void ApplySourceNow()
    {
        _isSourcePending = false;
        Api?.Facade.ApplySource(Source, TrackSelection);
    }

    private void ApplyHandleAudioFocus()
    {
        var api = Api;
        if (api != null && (ReferenceEquals(api, _ownedApi) || IsSet(HandleAudioFocusProperty)))
        {
            api.HandleAudioFocus = HandleAudioFocus;
        }
    }

    /// <summary>Describes the score for screen readers, unless the app set a description itself.</summary>
    private void UpdateDescription(Score? score)
    {
        var description = score == null
            ? null
            : string.IsNullOrEmpty(score.Artist)
                ? score.Title
                : $"{score.Title} – {score.Artist}";
        var current = SemanticProperties.GetDescription(this);
        if (current == null || current == _description)
        {
            SemanticProperties.SetDescription(this, description);
        }

        _description = description;
    }

    private void WatchWindow(Window? window)
    {
        if (_window != null)
        {
            _window.Stopped -= OnWindowStopped;
            _window.Destroying -= OnWindowDestroying;
        }

        _window = window;
        _isWindowDestroyed = false;
        if (window != null)
        {
            window.Stopped += OnWindowStopped;
            window.Destroying += OnWindowDestroying;
        }
    }

    /// <summary>A closed window may keep the handlers of its views: the owned engine ends with the window.</summary>
    private void OnWindowDestroying(object? sender, EventArgs e)
    {
        _isWindowDestroyed = true;
        if (_ownedApi != null)
        {
            SetApiFromView(null);
        }
    }

    private void OnWindowStopped(object? sender, EventArgs e)
    {
        if (PauseOnBackground)
        {
            Api?.Pause();
        }
    }
}

using System;
using System.Diagnostics;
using Avalonia;
using Avalonia.Automation.Peers;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Controls.Metadata;
using Avalonia.Controls.Primitives;
using Avalonia.Controls.Templates;
using Avalonia.Data;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Media.Immutable;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Hosted;

namespace AlphaTab.Avalonia;

/// <summary>
/// Displays and plays a score: the alphaTab control for Avalonia.
/// </summary>
/// <remarks>
/// <para>
/// Set <see cref="Source"/> and <see cref="TrackSelection"/> (in XAML a string such as
/// <c>avares://MyApp/Assets/song.gp</c> and <c>"all"</c> or <c>"0,2"</c>), bind <see cref="State"/> for
/// the player state, and change settings through <c>Api.ApplySettings(s =&gt; …)</c>.
/// </para>
/// <para>
/// The engine either comes from the app or belongs to the view. An engine set as <see cref="Api"/>
/// (an <see cref="AlphaTabApi"/>, typically kept in a view model) is attached while the view is in the
/// visual tree and never destroyed by it; a later view attaches to the same engine without reloading
/// the score. Without one, the view creates its own engine with <see cref="ControlDefaults.CreateSettings"/>
/// when it is first shown, and destroys it when its window closes or the application exits. A second
/// view attaching an engine takes it over, and the first one goes blank.
/// </para>
/// <para>
/// The control works without its theme (<c>avares://AlphaTab.Avalonia/Themes/AlphaTab.axaml</c>), with
/// a built-in template and the web colours for the cursors. The theme adds the colours of the light
/// and dark theme variants and can be restyled; a template must contain an <see cref="AlphaTabSurfacePresenter"/>
/// named <c>PART_Surface</c> inside a <see cref="ScrollViewer"/> named <c>PART_ScrollViewer</c>.
/// </para>
/// </remarks>
/// <since>1.10.0</since>
[TemplatePart(ScrollViewerPart, typeof(ScrollViewer))]
[TemplatePart(SurfacePart, typeof(AlphaTabSurfacePresenter))]
public class AlphaTabView : TemplatedControl
{
    private const string ScrollViewerPart = "PART_ScrollViewer";
    private const string SurfacePart = "PART_Surface";

    private static IBrush BrushOf(Model.Color color)
    {
        return new ImmutableSolidColorBrush(Color.FromArgb((byte)color.A, (byte)color.R, (byte)color.G,
            (byte)color.B));
    }

    /// <summary>Defines the <see cref="BarCursorBrush"/> property.</summary>
    public static readonly StyledProperty<IBrush?> BarCursorBrushProperty =
        AvaloniaProperty.Register<AlphaTabView, IBrush?>(nameof(BarCursorBrush),
            BrushOf(ControlDefaults.BarCursorColor));

    /// <summary>Defines the <see cref="BeatCursorBrush"/> property.</summary>
    public static readonly StyledProperty<IBrush?> BeatCursorBrushProperty =
        AvaloniaProperty.Register<AlphaTabView, IBrush?>(nameof(BeatCursorBrush),
            BrushOf(ControlDefaults.BeatCursorColor));

    /// <summary>Defines the <see cref="SelectionBrush"/> property.</summary>
    public static readonly StyledProperty<IBrush?> SelectionBrushProperty =
        AvaloniaProperty.Register<AlphaTabView, IBrush?>(nameof(SelectionBrush),
            BrushOf(ControlDefaults.SelectionColor));

    /// <summary>Defines the <see cref="Source"/> property.</summary>
    public static readonly DirectProperty<AlphaTabView, AlphaTabSource?> SourceProperty =
        AvaloniaProperty.RegisterDirect<AlphaTabView, AlphaTabSource?>(nameof(Source), o => o.Source,
            (o, v) => o.Source = v);

    /// <summary>Defines the <see cref="TrackSelection"/> property.</summary>
    public static readonly DirectProperty<AlphaTabView, TrackSelection> TrackSelectionProperty =
        AvaloniaProperty.RegisterDirect<AlphaTabView, TrackSelection>(nameof(TrackSelection),
            o => o.TrackSelection, (o, v) => o.TrackSelection = v, TrackSelection.First);

    /// <summary>Defines the <see cref="Api"/> property.</summary>
    public static readonly DirectProperty<AlphaTabView, AlphaTabApi?> ApiProperty =
        AvaloniaProperty.RegisterDirect<AlphaTabView, AlphaTabApi?>(nameof(Api), o => o.Api,
            (o, v) => o.Api = v);

    /// <summary>Defines the <see cref="Settings"/> property.</summary>
    public static readonly DirectProperty<AlphaTabView, Settings> SettingsProperty =
        AvaloniaProperty.RegisterDirect<AlphaTabView, Settings>(nameof(Settings), o => o.Settings,
            (o, v) => o.Settings = v);

    /// <summary>Defines the <see cref="State"/> property.</summary>
    public static readonly DirectProperty<AlphaTabView, AlphaTabState?> StateProperty =
        AvaloniaProperty.RegisterDirect<AlphaTabView, AlphaTabState?>(nameof(State), o => o.State);

    private static readonly FuncControlTemplate<AlphaTabView> DefaultTemplate = new((_, scope) =>
    {
        var surface = new AlphaTabSurfacePresenter
        {
            Name = SurfacePart,
            [!MarginProperty] = new TemplateBinding(PaddingProperty),
            [!AlphaTabSurfacePresenter.BarCursorBrushProperty] = new TemplateBinding(BarCursorBrushProperty),
            [!AlphaTabSurfacePresenter.BeatCursorBrushProperty] = new TemplateBinding(BeatCursorBrushProperty),
            [!AlphaTabSurfacePresenter.SelectionBrushProperty] = new TemplateBinding(SelectionBrushProperty)
        };
        var scrollViewer = new ScrollViewer
        {
            Name = ScrollViewerPart,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            Content = surface,
            [!BackgroundProperty] = new TemplateBinding(BackgroundProperty)
        };
        surface.RegisterInNameScope(scope);
        scrollViewer.RegisterInNameScope(scope);
        return scrollViewer;
    });

    private readonly ViewScrollPort _port;
    private readonly SurfaceConnection _connection;
    private AlphaTabApi? _attachedApi;
    private AlphaTabSource? _source;
    private TrackSelection _trackSelection = TrackSelection.First;
    private AlphaTabApi? _api;
    private bool _ownsApi;
    private Settings? _settings;
    private AlphaTabState? _state;
    private ScrollViewer? _scrollViewer;
    private AlphaTabSurfacePresenter? _presenter;
    private TopLevel? _topLevel;
    private TopLevel? _ownerTopLevel;
    private IControlledApplicationLifetime? _lifetime;
    private double _scale = 1;

    static AlphaTabView()
    {
        TemplateProperty.OverrideDefaultValue<AlphaTabView>(DefaultTemplate);
        FocusableProperty.OverrideDefaultValue<AlphaTabView>(true);
    }

    /// <summary>Creates a view; its engine is created when it is first shown, unless one is set.</summary>
    public AlphaTabView()
    {
        _port = new ViewScrollPort(this);
        _connection = new SurfaceConnection(_port, _port, new AvaloniaImageAdapter())
        {
            Connected = OnConnected,
            ContentChanged = (_, _) => _presenter?.OnContentChanged(),
            CursorsChanged = _ => _presenter?.OnCursorsChanged(),
            Disconnected = OnDisconnected
        };
    }

    /// <summary>The fill of the bar cursor, below the notation.</summary>
    public IBrush? BarCursorBrush
    {
        get => GetValue(BarCursorBrushProperty);
        set => SetValue(BarCursorBrushProperty, value);
    }

    /// <summary>The fill of the beat cursor, below the notation.</summary>
    public IBrush? BeatCursorBrush
    {
        get => GetValue(BeatCursorBrushProperty);
        set => SetValue(BeatCursorBrushProperty, value);
    }

    /// <summary>The fill of the playback range selection, below the notation.</summary>
    public IBrush? SelectionBrush
    {
        get => GetValue(SelectionBrushProperty);
        set => SetValue(SelectionBrushProperty, value);
    }

    /// <summary>
    /// The score to display. A new source is loaded, one equal to the source of the displayed score is
    /// ignored, and <c>null</c> keeps the displayed score. The source and <see cref="TrackSelection"/> are applied together once the current
    /// UI turn ends. <c>avares:</c>, <c>file:</c> and <c>http(s):</c> URIs, relative URIs and
    /// <see cref="AlphaTabSource.Asset"/> paths (resources of the entry assembly) are read on the thread
    /// pool. Errors are reported through the <c>Error</c> event of the engine and <see cref="State"/>.
    /// </summary>
    public AlphaTabSource? Source
    {
        get => _source;
        set
        {
            if (SetAndRaise(SourceProperty, ref _source, value))
            {
                ApplySource();
            }
        }
    }

    /// <summary>
    /// The tracks to render. A change re-renders the score of <see cref="Source"/>; without source the
    /// displayed score, also one loaded through the engine. A load in progress renders the selection current
    /// when it completes.
    /// </summary>
    public TrackSelection TrackSelection
    {
        get => _trackSelection;
        set
        {
            if (SetAndRaise(TrackSelectionProperty, ref _trackSelection, value ?? TrackSelection.First))
            {
                ApplySource();
            }
        }
    }

    /// <summary>
    /// The engine displayed by the view. Setting an engine attaches it while the view is in the visual
    /// tree; the view never destroys it. Without one, this is the engine the view created itself once
    /// it was shown (<c>null</c> before), which the view destroys at the end of its window; setting
    /// another engine destroys that one at once.
    /// </summary>
    public AlphaTabApi? Api
    {
        get => _api;
        set
        {
            if (ReferenceEquals(value, _api))
            {
                return;
            }

            var previous = _api;
            var ownedPrevious = _ownsApi;
            DetachEngine();
            _ownsApi = false;
            SetApi(value);
            if (ownedPrevious && previous != null && !ReferenceEquals(previous, value))
            {
                previous.Destroy();
                UnsubscribeOwnerEnd();
            }

            AttachEngine();
        }
    }

    /// <summary>
    /// The settings of the engine. Before the view created its engine these are the settings it will
    /// be created with (<see cref="ControlDefaults.CreateSettings"/> unless set). Assigning settings
    /// while an engine is displayed applies them to it and renders again; to change single values use
    /// <c>Api.ApplySettings(s =&gt; …)</c>.
    /// </summary>
    public Settings Settings
    {
        get => _api?.Settings ?? (_settings ??= ControlDefaults.CreateSettings());
        set
        {
            var previous = Settings;
            if (ReferenceEquals(previous, value))
            {
                return;
            }

            var api = _api;
            if (api != null)
            {
                api.Settings = value;
                api.UpdateSettings();
                api.Render();
            }
            else
            {
                _settings = value;
            }

            RaisePropertyChanged(SettingsProperty, previous, value);
        }
    }

    /// <summary>The observable state of the engine, <c>null</c> while the view has no engine.</summary>
    public AlphaTabState? State => _state;

    private void SetApi(AlphaTabApi? api)
    {
        SetAndRaise(ApiProperty, ref _api, api);
        SetAndRaise(StateProperty, ref _state, api?.State);
    }

    /// <inheritdoc />
    protected override void OnApplyTemplate(TemplateAppliedEventArgs e)
    {
        base.OnApplyTemplate(e);
        DetachEngine();
        if (_presenter != null)
        {
            _presenter.EffectiveViewportChanged -= OnEffectiveViewportChanged;
        }

        if (_scrollViewer != null)
        {
            _scrollViewer.RemoveHandler(PointerWheelChangedEvent, OnPointerWheel);
        }

        _scrollViewer = e.NameScope.Find<ScrollViewer>(ScrollViewerPart);
        _presenter = e.NameScope.Find<AlphaTabSurfacePresenter>(SurfacePart);
        if (_scrollViewer == null || _presenter == null)
        {
            Trace.TraceWarning("AlphaTabView: the template has no {0} named {1} and {2} named {3}; nothing is displayed.",
                nameof(ScrollViewer), ScrollViewerPart, nameof(AlphaTabSurfacePresenter), SurfacePart);
            _scrollViewer = null;
            _presenter = null;
            return;
        }

        _presenter.EffectiveViewportChanged += OnEffectiveViewportChanged;
        _scrollViewer.AddHandler(PointerWheelChangedEvent, OnPointerWheel, RoutingStrategies.Tunnel, true);
        AttachEngine();
    }

    /// <inheritdoc />
    protected override void OnAttachedToVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnAttachedToVisualTree(e);
        _topLevel = TopLevel.GetTopLevel(this);
        if (_topLevel != null)
        {
            _topLevel.ScalingChanged += OnScalingChanged;
            _scale = _topLevel.RenderScaling;
            _port.Scale = _scale;
        }

        AttachEngine();
    }

    /// <inheritdoc />
    protected override void OnDetachedFromVisualTree(VisualTreeAttachmentEventArgs e)
    {
        DetachEngine();
        if (_topLevel != null)
        {
            _topLevel.ScalingChanged -= OnScalingChanged;
            _topLevel = null;
        }

        base.OnDetachedFromVisualTree(e);
    }

    /// <summary>Attaches the engine once the view is in the visual tree and its template is applied.</summary>
    private void AttachEngine()
    {
        if (_topLevel == null || _presenter == null || Design.IsDesignMode)
        {
            return;
        }

        var api = _api;
        if (api == null)
        {
            api = new AlphaTabApi(_settings ?? ControlDefaults.CreateSettings());
            _settings = null;
            SetApi(api);
            _ownsApi = true;
        }

        if (_ownsApi)
        {
            SubscribeOwnerEnd(_topLevel);
        }

        if (ReferenceEquals(_connection.Surface, api.Surface))
        {
            return;
        }

        if (!_connection.Connect(api.Surface, _scale, _scale))
        {
            return;
        }

        _attachedApi = api;
        api.PlatformFacade.Sources.Apply(_source, _trackSelection);
    }

    /// <summary>Detaches the displayed engine; it keeps running and keeps its score.</summary>
    private void DetachEngine()
    {
        _connection.Disconnect();
    }

    private void OnConnected()
    {
        _presenter?.Show(_connection.Surface, _scale);
    }

    private void OnDisconnected()
    {
        _attachedApi = null;
        _port.StopScrolling();
        _presenter?.Show(null, _scale);
    }

    private void ApplySource()
    {
        _attachedApi?.PlatformFacade.Sources.Apply(_source, _trackSelection);
    }

    private void OnEffectiveViewportChanged(object? sender, EffectiveViewportChangedEventArgs e)
    {
        if (_scrollViewer == null)
        {
            return;
        }

        _port.Update(e.EffectiveViewport, _scrollViewer.Offset);
        _connection.Surface?.ViewportChanged();
    }

    private void OnScalingChanged(object? sender, EventArgs e)
    {
        var topLevel = _topLevel;
        if (topLevel == null || topLevel.RenderScaling == _scale)
        {
            return;
        }

        _scale = topLevel.RenderScaling;
        _port.Scale = _scale;
        _connection.Rescale(_scale, _scale);
    }

    private void OnPointerWheel(object? sender, PointerWheelEventArgs e)
    {
        _port.StopScrolling();
    }

    /// <inheritdoc />
    protected override void OnPointerPressed(PointerPressedEventArgs e)
    {
        base.OnPointerPressed(e);
        Focus();
    }

    private void SubscribeOwnerEnd(TopLevel topLevel)
    {
        if (!ReferenceEquals(_ownerTopLevel, topLevel))
        {
            if (_ownerTopLevel != null)
            {
                _ownerTopLevel.Closed -= OnOwnerClosed;
            }

            _ownerTopLevel = topLevel;
            topLevel.Closed += OnOwnerClosed;
        }

        if (_lifetime == null && Application.Current?.ApplicationLifetime is IControlledApplicationLifetime lifetime)
        {
            _lifetime = lifetime;
            lifetime.Exit += OnApplicationExit;
        }
    }

    private void UnsubscribeOwnerEnd()
    {
        if (_ownerTopLevel != null)
        {
            _ownerTopLevel.Closed -= OnOwnerClosed;
            _ownerTopLevel = null;
        }

        if (_lifetime != null)
        {
            _lifetime.Exit -= OnApplicationExit;
            _lifetime = null;
        }
    }

    private void OnOwnerClosed(object? sender, EventArgs e)
    {
        // The view may already show its engine in another window.
        if (_topLevel == null || ReferenceEquals(_topLevel, sender))
        {
            DestroyOwnedApi();
        }
    }

    private void OnApplicationExit(object? sender, ControlledApplicationLifetimeExitEventArgs e)
    {
        DestroyOwnedApi();
    }

    private void DestroyOwnedApi()
    {
        UnsubscribeOwnerEnd();
        var api = _api;
        if (!_ownsApi || api == null)
        {
            return;
        }

        DetachEngine();
        _ownsApi = false;
        SetApi(null);
        api.Destroy();
    }

    /// <inheritdoc />
    protected override AutomationPeer OnCreateAutomationPeer()
    {
        return new AlphaTabViewAutomationPeer(this);
    }

    /// <summary>
    /// The viewport of the view's <see cref="ScrollViewer"/> in device pixels, from the effective
    /// viewport of the presenter, which is the content area. It is also the root: the score is laid out for
    /// the width of the viewport.
    /// </summary>
    private sealed class ViewScrollPort : IHostRoot, IScrollPort
    {
        private readonly AlphaTabView _view;
        private readonly ScrollAnimation _x = new();
        private readonly ScrollAnimation _y = new();
        private Rect _viewport;
        private Vector _offset;
        private bool _isFrameRequested;

        public ViewScrollPort(AlphaTabView view)
        {
            _view = view;
        }

        // the padding scrolls with the score: the score is laid out to fit between it
        public double Width => ViewportWidth;
        public double Height => ViewportHeight;
        public bool IsVisible => ViewportWidth > 0;
        public double ViewportWidth => Math.Max(0, Math.Round((_viewport.Width - Padding.Left - Padding.Right) * Scale));
        public double ViewportHeight => Math.Max(0, Math.Round((_viewport.Height - Padding.Top - Padding.Bottom) * Scale));
        public double ScrollX => Math.Round(_offset.X * Scale);
        public double ScrollY => Math.Round(_offset.Y * Scale);
        public double ContentLeft => Math.Round((_offset.X - _viewport.X) * Scale);
        public double ContentTop => Math.Round((_offset.Y - _viewport.Y) * Scale);

        /// <summary>Device pixels per device independent pixel.</summary>
        public double Scale { get; set; } = 1;

        /// <summary>The space between the scrollable area and the score: the margin of the presenter.</summary>
        private Thickness Padding => _view._presenter?.Margin ?? default;

        public void Update(Rect viewport, Vector offset)
        {
            _viewport = viewport;
            _offset = offset;
        }

        public void ScrollToX(double offset, double durationMs)
        {
            ScrollTo(_x, Math.Round(offset) / Scale, (int)durationMs);
        }

        public void ScrollToY(double offset, double durationMs)
        {
            ScrollTo(_y, Math.Round(offset) / Scale, (int)durationMs);
        }

        public void StopScrolling()
        {
            _x.IsActive = false;
            _y.IsActive = false;
        }

        private void ScrollTo(ScrollAnimation axis, double target, int durationMs)
        {
            var scrollViewer = _view._scrollViewer;
            if (scrollViewer == null)
            {
                return;
            }

            var current = ReferenceEquals(axis, _x) ? scrollViewer.Offset.X : scrollViewer.Offset.Y;
            // a tween shorter than 10 ms shows no motion
            if (durationMs < 10)
            {
                axis.IsActive = false;
                SetOffset(scrollViewer, axis, target);
                return;
            }

            axis.Start(current, target, durationMs);
            RequestFrame();
        }

        private void RequestFrame()
        {
            if (_isFrameRequested)
            {
                return;
            }

            var topLevel = _view._topLevel;
            if (topLevel == null)
            {
                StopScrolling();
                return;
            }

            _isFrameRequested = true;
            topLevel.RequestAnimationFrame(_ => OnFrame());
        }

        private void OnFrame()
        {
            _isFrameRequested = false;
            var scrollViewer = _view._scrollViewer;
            if (scrollViewer == null)
            {
                StopScrolling();
                return;
            }

            var now = Stopwatch.GetTimestamp();
            Step(scrollViewer, _x, scrollViewer.Offset.X, now);
            Step(scrollViewer, _y, scrollViewer.Offset.Y, now);
            if (_x.IsActive || _y.IsActive)
            {
                RequestFrame();
            }
        }

        private void Step(ScrollViewer scrollViewer, ScrollAnimation axis, double current, long now)
        {
            if (!axis.IsActive)
            {
                return;
            }

            // Scrolling by the user (wheel, scroll bar, keyboard) takes over.
            if (Math.Abs(current - axis.LastSet) > 0.5)
            {
                axis.IsActive = false;
                return;
            }

            var value = axis.ValueAt(now);
            if (!axis.IsActive)
            {
                value = axis.To;
            }

            SetOffset(scrollViewer, axis, value);
        }

        private void SetOffset(ScrollViewer scrollViewer, ScrollAnimation axis, double value)
        {
            var offset = scrollViewer.Offset;
            scrollViewer.Offset = ReferenceEquals(axis, _x)
                ? new Vector(value, offset.Y)
                : new Vector(offset.X, value);
            axis.LastSet = ReferenceEquals(axis, _x) ? scrollViewer.Offset.X : scrollViewer.Offset.Y;
        }
    }

    /// <summary>A linear scroll animation of one axis, timed by <see cref="Stopwatch"/>.</summary>
    private sealed class ScrollAnimation
    {
        private long _start;
        private double _durationTicks;

        public bool IsActive { get; set; }
        public double From { get; private set; }
        public double To { get; private set; }
        public double LastSet { get; set; }

        public void Start(double from, double to, int durationMs)
        {
            From = from;
            To = to;
            LastSet = from;
            _start = Stopwatch.GetTimestamp();
            _durationTicks = durationMs * (double)Stopwatch.Frequency / 1000;
            IsActive = true;
        }

        /// <summary>The offset at <paramref name="timestamp"/>; ends the animation at its target.</summary>
        public double ValueAt(long timestamp)
        {
            var progress = (timestamp - _start) / _durationTicks;
            if (progress >= 1)
            {
                IsActive = false;
                return To;
            }

            return From + (To - From) * Math.Max(0, progress);
        }
    }

    private sealed class AlphaTabViewAutomationPeer : ControlAutomationPeer
    {
        public AlphaTabViewAutomationPeer(AlphaTabView owner) : base(owner)
        {
        }

        protected override AutomationControlType GetAutomationControlTypeCore()
        {
            return AutomationControlType.Document;
        }

        protected override string GetNameCore()
        {
            var name = base.GetNameCore();
            if (!string.IsNullOrEmpty(name))
            {
                return name;
            }

            var score = ((AlphaTabView)Owner).Api?.Score;
            if (score == null)
            {
                return "alphaTab";
            }

            return string.IsNullOrEmpty(score.Artist) ? score.Title : $"{score.Title} – {score.Artist}";
        }
    }
}

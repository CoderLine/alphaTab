using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.ComponentModel;
using System.Diagnostics;
using System.Linq;
using System.Windows;
using System.Windows.Automation.Peers;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using AlphaTab.Model;
using AlphaTab.Platform.CSharp;
using Color = System.Windows.Media.Color;
using HostSurface = AlphaTab.Platform.CSharp.AlphaTabSurface;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// A WPF control displaying alphaTab: a scrollable score with playback cursors, seek by click and
    /// playback range selection by dragging.
    /// </summary>
    /// <remarks>
    /// <para>
    /// The engine behind <see cref="Api"/> outlives the control instance:
    /// </para>
    /// <list type="number">
    /// <item>An engine set or bound to <see cref="Api"/> (created with <see cref="CreateApi"/>, e.g. by a view
    /// model) is displayed as is and never destroyed by the control.</item>
    /// <item>Otherwise the control creates its own engine when its template is applied, with
    /// <see cref="Settings"/>, and destroys it when its window closes (or the hosting
    /// <see cref="HwndSource"/> is disposed, or the dispatcher shuts down).</item>
    /// </list>
    /// <para>
    /// Unloading the control only detaches it from the engine: playback continues, and the control shows
    /// the score again without reloading it when it is loaded again. When several controls display the
    /// same engine, the one loaded last shows it.
    /// </para>
    /// <para>
    /// The score is set through <see cref="Source"/> and <see cref="TrackSelection"/>, or through
    /// <see cref="Tracks"/>. <see cref="State"/> provides the player state and commands for data binding.
    /// No engine is created in the designer.
    /// </para>
    /// </remarks>
    [TemplatePart(Name = ScrollViewerPart, Type = typeof(ScrollViewer))]
    [TemplatePart(Name = CursorLayerPart, Type = typeof(Canvas))]
    [TemplatePart(Name = SurfacePart, Type = typeof(AlphaTabSurface))]
    public class AlphaTab : Control
    {
        private const string ScrollViewerPart = "PART_ScrollViewer";
        private const string LegacyScrollViewerPart = "PART_ScrollView";
        private const string CursorLayerPart = "PART_CursorLayer";
        private const string SurfacePart = "PART_Surface";

        static AlphaTab()
        {
            DefaultStyleKeyProperty.OverrideMetadata(typeof(AlphaTab),
                new FrameworkPropertyMetadata(typeof(AlphaTab)));
            FocusableProperty.OverrideMetadata(typeof(AlphaTab), new FrameworkPropertyMetadata(true));
        }

        private readonly Settings _defaultSettings = ControlDefaults.CreateSettings();
        private ScrollViewer? _scrollViewer;
        private AlphaTabSurface? _surface;
        private WpfCursorLayer? _cursorLayer;
        private WpfScrollPort? _port;
        private HostSurface? _attachedSurface;
        private readonly List<Action> _attachment = new();
        private readonly List<Action> _engineSubscriptions = new();
        private bool _ownsApi;
        private bool _isCreatingOwnApi;
        private bool _isWritingBackTracks;
        private Window? _ownerWindow;
        private HwndSource? _ownerSource;
        private bool _isPointerDown;
        private Point _lastPointer;

        #region Tracks

        /// <summary>
        /// Identifies the <see cref="Tracks"/> dependency property.
        /// </summary>
        public static readonly DependencyProperty TracksProperty =
            DependencyProperty.Register(nameof(Tracks), typeof(IEnumerable<Track>), typeof(AlphaTab),
                new PropertyMetadata(null, OnTracksChanged));

        private static void OnTracksChanged(DependencyObject d,
            DependencyPropertyChangedEventArgs e)
        {
            var control = (AlphaTab)d;
            if (e.OldValue is INotifyCollectionChanged oldCollection)
            {
                oldCollection.CollectionChanged -= control.OnTracksChanged;
            }

            if (e.NewValue is INotifyCollectionChanged newCollection)
            {
                newCollection.CollectionChanged += control.OnTracksChanged;
            }

            var api = control.Api;
            if (control._isWritingBackTracks || api == null ||
                ControlTracks.AreRendered(api, (IEnumerable<Track>?)e.NewValue))
            {
                return;
            }

            control.RenderTracks();
        }

        private void OnTracksChanged(object? sender, NotifyCollectionChangedEventArgs e)
        {
            RenderTracks();
        }

        /// <summary>
        /// The tracks to render. Setting it renders the given tracks of their score; after every render it
        /// holds the rendered tracks, also those of scores loaded through <see cref="Source"/> or the engine.
        /// </summary>
        /// <remarks>
        /// Bindings are one-way by default: the rendered tracks are written back with
        /// <see cref="DependencyObject.SetCurrentValue"/>, which keeps the binding.
        /// </remarks>
        public IEnumerable<Track>? Tracks
        {
            get => (IEnumerable<Track>?)GetValue(TracksProperty);
            set => SetValue(TracksProperty, value);
        }

        #endregion

        #region Source and TrackSelection

        /// <summary>Identifies the <see cref="Source"/> dependency property.</summary>
        /// <since>1.10.0</since>
        public static readonly DependencyProperty SourceProperty =
            DependencyProperty.Register(nameof(Source), typeof(AlphaTabSource), typeof(AlphaTab),
                new PropertyMetadata(null, OnSourceChanged));

        /// <summary>
        /// The score to display. A new source is loaded and its <see cref="TrackSelection"/> rendered; an
        /// equal source does nothing, and <c>null</c> keeps the displayed score. Both are applied together
        /// once the current UI turn ends.
        /// </summary>
        /// <remarks>
        /// In XAML a string is a URI: an absolute <c>file:</c>, <c>http(s):</c> or <c>pack:</c> URI, or a
        /// path relative to the app, which is an application resource or else a file in the directory of
        /// the app. URIs are read and parsed on the thread pool; failures reach the <c>Error</c> event of
        /// the engine and <see cref="AlphaTabState.Error"/>.
        /// </remarks>
        /// <since>1.10.0</since>
        public AlphaTabSource? Source
        {
            get => (AlphaTabSource?)GetValue(SourceProperty);
            set => SetValue(SourceProperty, value);
        }

        /// <summary>Identifies the <see cref="TrackSelection"/> dependency property.</summary>
        /// <since>1.10.0</since>
        public static readonly DependencyProperty TrackSelectionProperty =
            DependencyProperty.Register(nameof(TrackSelection), typeof(TrackSelection), typeof(AlphaTab),
                new PropertyMetadata(TrackSelection.First, OnSourceChanged));

        /// <summary>
        /// The tracks of <see cref="Source"/> to render; a change renders the displayed score again, also
        /// one loaded through the engine. In XAML: <c>"all"</c> or track indexes like <c>"0,2"</c>.
        /// </summary>
        /// <since>1.10.0</since>
        public TrackSelection TrackSelection
        {
            get => (TrackSelection)GetValue(TrackSelectionProperty);
            set => SetValue(TrackSelectionProperty, value);
        }

        private static void OnSourceChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
        {
            ((AlphaTab)d).ApplySource();
        }

        private void ApplySource()
        {
            if (Api?.UiFacade is WpfUiFacade facade)
            {
                facade.ApplySource(Source, TrackSelection ?? TrackSelection.First);
            }
        }

        #endregion

        #region Settings

        /// <summary>
        /// Identifies the <see cref="Settings"/> dependency property.
        /// </summary>
        public static readonly DependencyProperty SettingsProperty = DependencyProperty.Register(
            nameof(Settings), typeof(Settings), typeof(AlphaTab),
            new PropertyMetadata(null, OnSettingsChanged, CoerceSettings));

        private static object CoerceSettings(DependencyObject d, object? value)
        {
            return value ?? ((AlphaTab)d)._defaultSettings;
        }

        private static void OnSettingsChanged(DependencyObject d,
            DependencyPropertyChangedEventArgs e)
        {
            var control = (AlphaTab)d;
            var settings = (Settings)e.NewValue;
            var api = control.Api;
            if (api != null && !ReferenceEquals(api.Settings, settings))
            {
                WindowsUiFacade<AlphaTab>.RejectUnsupportedEngine(settings);
                api.Settings = settings;
                api.UpdateSettings();
                api.Render();
            }

            control.SettingsChanged?.Invoke(settings);
        }

        /// <summary>
        /// The settings of the engine. Each control has its own default object: the player in
        /// <see cref="PlayerMode.EnabledAutomatic"/> with cursors, seek by click and playback range
        /// selection. Setting a new object applies it and renders the score again. To change single
        /// settings, use <c>Api.UpdateSettings(s => …)</c>.
        /// </summary>
        /// <remarks>With an engine set through <see cref="Api"/>, these are the settings of that engine.</remarks>
        /// <exception cref="NotSupportedException">The settings select the SVG engine, which the control
        /// cannot draw.</exception>
        public Settings Settings
        {
            get => (Settings)GetValue(SettingsProperty);
            set => SetValue(SettingsProperty, value);
        }

        #endregion

        #region BarCursorFill

        /// <summary>
        /// Identifies the <see cref="BarCursorFill"/> dependency property.
        /// </summary>
        public static readonly DependencyProperty BarCursorFillProperty =
            DependencyProperty.Register(
                nameof(BarCursorFill), typeof(Brush), typeof(AlphaTab),
                new FrameworkPropertyMetadata(Frozen(Color.FromArgb(64, 255, 242, 0)),
                    FrameworkPropertyMetadataOptions.AffectsRender));

        /// <summary>
        /// Gets or sets the brush used for filling the bar cursor.
        /// </summary>
        public Brush BarCursorFill
        {
            get => (Brush)GetValue(BarCursorFillProperty);
            set => SetValue(BarCursorFillProperty, value);
        }

        #endregion

        #region BeatCursorFill

        /// <summary>
        /// Identifies the <see cref="BeatCursorFill"/> dependency property.
        /// </summary>
        public static readonly DependencyProperty BeatCursorFillProperty =
            DependencyProperty.Register(
                nameof(BeatCursorFill), typeof(Brush), typeof(AlphaTab),
                new FrameworkPropertyMetadata(Frozen(Color.FromArgb(191, 64, 64, 255)),
                    FrameworkPropertyMetadataOptions.AffectsRender));

        /// <summary>
        /// Gets or sets the brush used for filling the beat cursor.
        /// </summary>
        public Brush BeatCursorFill
        {
            get => (Brush)GetValue(BeatCursorFillProperty);
            set => SetValue(BeatCursorFillProperty, value);
        }

        #endregion

        #region SelectionFill

        /// <summary>
        /// Identifies the <see cref="SelectionFill"/> dependency property.
        /// </summary>
        public static readonly DependencyProperty SelectionCursorFillProperty =
            DependencyProperty.Register(
                nameof(SelectionFill), typeof(Brush), typeof(AlphaTab),
                new FrameworkPropertyMetadata(Frozen(Color.FromArgb(25, 64, 64, 255)),
                    FrameworkPropertyMetadataOptions.AffectsRender));

        /// <summary>
        /// Gets or sets the brush used to fill the elements that highlight the selected area.
        /// </summary>
        public Brush SelectionFill
        {
            get => (Brush)GetValue(SelectionCursorFillProperty);
            set => SetValue(SelectionCursorFillProperty, value);
        }

        #endregion

        private static Brush Frozen(Color color)
        {
            var brush = new SolidColorBrush(color);
            brush.Freeze();
            return brush;
        }

        #region Api and State

        /// <summary>
        /// Identifies the <see cref="Api"/> property.
        /// </summary>
        public static readonly DependencyProperty ApiProperty =
            DependencyProperty.Register(
                nameof(Api),
                typeof(AlphaTabApiBase<AlphaTab>),
                typeof(AlphaTab),
                new FrameworkPropertyMetadata(null, OnApiChanged));

        /// <summary>
        /// The engine displayed by the control, see the class documentation for its lifetime. Set or bind
        /// an engine created with <see cref="CreateApi"/> to keep it beyond the control, e.g. in a view
        /// model; the control then never destroys it. Without one, this is the engine the control creates
        /// when its template is applied (<c>null</c> before).
        /// </summary>
        /// <exception cref="ArgumentException">The engine was not created with <see cref="CreateApi"/>.</exception>
        public AlphaTabApiBase<AlphaTab>? Api
        {
            get => GetValue(ApiProperty) as AlphaTabApiBase<AlphaTab>;
            set => SetValue(ApiProperty, value);
        }

        private static readonly DependencyPropertyKey StatePropertyKey =
            DependencyProperty.RegisterReadOnly(nameof(State), typeof(AlphaTabState), typeof(AlphaTab),
                new PropertyMetadata(null));

        /// <summary>Identifies the <see cref="State"/> dependency property.</summary>
        /// <since>1.10.0</since>
        public static readonly DependencyProperty StateProperty = StatePropertyKey.DependencyProperty;

        /// <summary>
        /// The observable state of <see cref="Api"/> (score, player state and position, readiness, errors)
        /// with commands for player buttons; <c>null</c> without engine.
        /// </summary>
        /// <since>1.10.0</since>
        public AlphaTabState? State => (AlphaTabState?)GetValue(StateProperty);

        /// <summary>
        /// Creates an engine for this control, e.g. to keep it in a view model and set it as
        /// <see cref="Api"/>. The caller owns the engine and destroys it with
        /// <see cref="AlphaTabApiBase{TSettings}.Destroy"/>. The engine raises its events on the calling
        /// thread.
        /// </summary>
        /// <param name="settings">The settings of the engine, e.g. from
        /// <see cref="ControlDefaults.CreateSettings"/>.</param>
        /// <exception cref="InvalidOperationException">Called on a thread that is no UI (STA) thread.</exception>
        /// <exception cref="NotSupportedException">The settings select the SVG engine.</exception>
        /// <since>1.10.0</since>
        public static AlphaTabApiBase<AlphaTab> CreateApi(Settings settings)
        {
            return new AlphaTabApiBase<AlphaTab>(WpfUiFacade.Create(settings), null!);
        }

        private static void OnApiChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
        {
            ((AlphaTab)d).OnApiChanged((AlphaTabApiBase<AlphaTab>?)e.OldValue,
                (AlphaTabApiBase<AlphaTab>?)e.NewValue);
        }

        private void OnApiChanged(AlphaTabApiBase<AlphaTab>? previous, AlphaTabApiBase<AlphaTab>? api)
        {
            if (api != null && api.UiFacade is not WpfUiFacade)
            {
                throw new ArgumentException(
                    "The engine of the WPF control must be created with AlphaTab.CreateApi.", nameof(Api));
            }

            var ownedPrevious = _ownsApi ? previous : null;
            Unbind();
            _ownsApi = _isCreatingOwnApi;
            ownedPrevious?.Destroy();
            if (api != null)
            {
                Bind(api);
            }

            ApiChanged?.Invoke(this, EventArgs.Empty);
        }

        /// <summary>Raised after <see cref="Api"/> changed.</summary>
        /// <since>1.10.0</since>
        public event EventHandler? ApiChanged;

        #endregion

        /// <summary>
        /// Initializes a new instance of the <see cref="AlphaTab"/> class.
        /// </summary>
        public AlphaTab()
        {
            SnapsToDevicePixels = true;
            CoerceValue(SettingsProperty);
            Loaded += OnLoaded;
            Unloaded += OnUnloaded;
        }

        private bool IsDesignMode => DesignerProperties.GetIsInDesignMode(this);

        /// <inheritdoc />
        public override void OnApplyTemplate()
        {
            base.OnApplyTemplate();
            Detach();
            if (_scrollViewer != null)
            {
                _scrollViewer.ScrollChanged -= OnScrollChanged;
            }

            if (_surface != null)
            {
                _surface.MouseLeftButtonDown -= OnSurfaceMouseDown;
                _surface.MouseMove -= OnSurfaceMouseMove;
                _surface.MouseLeftButtonUp -= OnSurfaceMouseUp;
                _surface.LostMouseCapture -= OnSurfaceLostMouseCapture;
            }

            _scrollViewer = (GetTemplateChild(ScrollViewerPart) ?? GetTemplateChild(LegacyScrollViewerPart)) as
                ScrollViewer;
            _surface = GetTemplateChild(SurfacePart) as AlphaTabSurface;
            _cursorLayer = GetTemplateChild(CursorLayerPart) is Canvas cursorCanvas
                ? new WpfCursorLayer(cursorCanvas, this)
                : null;
            _port = null;
            if (_scrollViewer == null || _surface == null)
            {
                Trace.TraceWarning(
                    $"alphaTab: the template of the WPF control has no {ScrollViewerPart} or {SurfacePart}; nothing is rendered.");
            }
            else
            {
                _port = new WpfScrollPort(_scrollViewer, _surface);
                _scrollViewer.ScrollChanged += OnScrollChanged;
                _surface.MouseLeftButtonDown += OnSurfaceMouseDown;
                _surface.MouseMove += OnSurfaceMouseMove;
                _surface.MouseLeftButtonUp += OnSurfaceMouseUp;
                _surface.LostMouseCapture += OnSurfaceLostMouseCapture;
            }

            EnsureApi();
            Attach();
        }

        /// <summary>Creates the own engine unless one is set or bound, or the designer runs.</summary>
        private void EnsureApi()
        {
            if (Api != null || IsDesignMode || BindingOperations.IsDataBound(this, ApiProperty))
            {
                return;
            }

            _isCreatingOwnApi = true;
            try
            {
                SetCurrentValue(ApiProperty, CreateApi(Settings));
            }
            finally
            {
                _isCreatingOwnApi = false;
            }
        }

        private void OnLoaded(object sender, RoutedEventArgs e)
        {
            if (_port != null)
            {
                EnsureApi();
            }

            Attach();
        }

        private void OnUnloaded(object sender, RoutedEventArgs e)
        {
            Detach();
        }

        private void Bind(AlphaTabApiBase<AlphaTab> api)
        {
            var facade = (WpfUiFacade)api.UiFacade;
            SetValue(StatePropertyKey, facade.State);
            _engineSubscriptions.Add(api.RenderStarted.On(_ => WriteBackTracks(api)));
            if (!ReferenceEquals(Settings, api.Settings))
            {
                SetCurrentValue(SettingsProperty, api.Settings);
            }

            if (_ownsApi)
            {
                Dispatcher.ShutdownStarted += OnOwnerClosed;
                _engineSubscriptions.Add(() => Dispatcher.ShutdownStarted -= OnOwnerClosed);
            }

            if (Source == null && Tracks != null)
            {
                if (!ControlTracks.AreRendered(api, Tracks))
                {
                    RenderTracks();
                }
            }
            else
            {
                ApplySource();
            }

            Attach();
        }

        private void Unbind()
        {
            Detach();
            foreach (var unsubscribe in _engineSubscriptions)
            {
                unsubscribe();
            }

            _engineSubscriptions.Clear();
            WatchOwner(null, null);
            SetValue(StatePropertyKey, null);
        }

        private void WriteBackTracks(AlphaTabApiBase<AlphaTab> api)
        {
            if (ControlTracks.AreRendered(api, Tracks))
            {
                return;
            }

            _isWritingBackTracks = true;
            try
            {
                SetCurrentValue(TracksProperty, api.Tracks.ToArray());
            }
            finally
            {
                _isWritingBackTracks = false;
            }
        }

        /// <summary>
        /// Follows the end of life of the own engine: the window of the control closes, or the
        /// <see cref="HwndSource"/> hosting the control outside a window is disposed.
        /// </summary>
        private void WatchOwner(Window? window, HwndSource? source)
        {
            if (!ReferenceEquals(window, _ownerWindow))
            {
                if (_ownerWindow != null)
                {
                    _ownerWindow.Closed -= OnOwnerClosed;
                }

                _ownerWindow = window;
                if (window != null)
                {
                    window.Closed += OnOwnerClosed;
                }
            }

            if (!ReferenceEquals(source, _ownerSource))
            {
                if (_ownerSource != null)
                {
                    _ownerSource.Disposed -= OnOwnerClosed;
                }

                _ownerSource = source;
                if (source != null)
                {
                    source.Disposed += OnOwnerClosed;
                }
            }
        }

        private void OnOwnerClosed(object? sender, EventArgs e)
        {
            if (_ownsApi && Api != null)
            {
                SetCurrentValue(ApiProperty, null);
            }
        }

        private void Attach()
        {
            var api = Api;
            if (api == null || _port == null || _surface == null || !IsLoaded)
            {
                return;
            }

            if (_ownsApi)
            {
                var window = Window.GetWindow(this);
                WatchOwner(window, window == null ? PresentationSource.FromVisual(this) as HwndSource : null);
            }

            var surface = ((WpfUiFacade)api.UiFacade).Surface;
            if (!ReferenceEquals(_attachedSurface, surface))
            {
                Detach();
            }

            var scale = VisualTreeHelper.GetDpi(this).DpiScaleX;
            _port.Scale = scale;
            surface.Attach(_port, scale);
            if (_attachedSurface == null)
            {
                // after attaching: taking the engine from another host notifies the listeners
                _attachedSurface = surface;
                _attachment.Add(surface.RenderSurface.AddChangeListener(OnRenderSurfaceChanged));
                _attachment.Add(surface.Cursors.AddChangeListener(OnCursorsChanged));
            }

            OnRenderSurfaceChanged();
            OnCursorsChanged();
        }

        private void Detach()
        {
            var surface = _attachedSurface;
            if (surface == null)
            {
                return;
            }

            _attachedSurface = null;
            foreach (var unsubscribe in _attachment)
            {
                unsubscribe();
            }

            _attachment.Clear();
            if (_port != null)
            {
                surface.Detach(_port);
            }

            _surface?.Clear();
            _cursorLayer?.Clear();
            _isPointerDown = false;
        }

        /// <summary>Whether this control still shows the engine; another host may have taken it over.</summary>
        private bool HoldsEngine()
        {
            if (_attachedSurface == null)
            {
                return false;
            }

            if (ReferenceEquals(_attachedSurface.Port, _port))
            {
                return true;
            }

            Detach();
            return false;
        }

        private void OnRenderSurfaceChanged()
        {
            if (HoldsEngine())
            {
                _surface!.Update(_attachedSurface!.RenderSurface, _port!.Scale);
            }
        }

        private void OnCursorsChanged()
        {
            if (HoldsEngine())
            {
                _cursorLayer?.Update(_attachedSurface!.Cursors, _port!.Scale);
            }
        }

        private void OnScrollChanged(object sender, ScrollChangedEventArgs e)
        {
            _port?.OnScrollChanged(e);
            if (HoldsEngine())
            {
                _attachedSurface!.ViewportChanged();
            }
        }

        /// <inheritdoc />
        protected override void OnDpiChanged(DpiScale oldDpi, DpiScale newDpi)
        {
            base.OnDpiChanged(oldDpi, newDpi);
            if (HoldsEngine())
            {
                _port!.Scale = newDpi.DpiScaleX;
                _attachedSurface!.Attach(_port, newDpi.DpiScaleX);
            }
        }

        private void OnSurfaceMouseDown(object sender, MouseButtonEventArgs e)
        {
            Focus();
            if (!HoldsEngine())
            {
                return;
            }

            _lastPointer = ToContent(e);
            _isPointerDown = true;
            _surface!.CaptureMouse();
            if (_attachedSurface!.PointerDown(_lastPointer.X, _lastPointer.Y))
            {
                e.Handled = true;
            }
        }

        private void OnSurfaceMouseMove(object sender, MouseEventArgs e)
        {
            if (_isPointerDown && HoldsEngine())
            {
                _lastPointer = ToContent(e);
                _attachedSurface!.PointerMove(_lastPointer.X, _lastPointer.Y);
            }
        }

        private void OnSurfaceMouseUp(object sender, MouseButtonEventArgs e)
        {
            if (!_isPointerDown)
            {
                return;
            }

            _lastPointer = ToContent(e);
            EndPointer();
            _surface!.ReleaseMouseCapture();
        }

        private void OnSurfaceLostMouseCapture(object sender, MouseEventArgs e)
        {
            EndPointer();
        }

        private void EndPointer()
        {
            if (!_isPointerDown)
            {
                return;
            }

            _isPointerDown = false;
            if (HoldsEngine())
            {
                _attachedSurface!.PointerUp(_lastPointer.X, _lastPointer.Y);
            }
        }

        private Point ToContent(MouseEventArgs e)
        {
            var p = e.GetPosition(_surface);
            return new Point(p.X * _port!.Scale, p.Y * _port.Scale);
        }

        /// <inheritdoc />
        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            var sv = _scrollViewer;
            if (e.Handled || sv == null)
            {
                return;
            }

            e.Handled = true;
            switch (e.Key)
            {
                case Key.Up:
                    sv.LineUp();
                    break;
                case Key.Down:
                    sv.LineDown();
                    break;
                case Key.Left:
                    sv.LineLeft();
                    break;
                case Key.Right:
                    sv.LineRight();
                    break;
                case Key.PageUp:
                    sv.PageUp();
                    break;
                case Key.PageDown:
                    sv.PageDown();
                    break;
                case Key.Home:
                    sv.ScrollToHome();
                    break;
                case Key.End:
                    sv.ScrollToEnd();
                    break;
                default:
                    e.Handled = false;
                    break;
            }
        }

        /// <inheritdoc />
        protected override AutomationPeer OnCreateAutomationPeer()
        {
            return new AlphaTabAutomationPeer(this);
        }

        internal ScrollViewer? ScrollViewerPartElement => _scrollViewer;
        internal AlphaTabSurface? SurfacePartElement => _surface;
        internal WpfCursorLayer? CursorLayer => _cursorLayer;
        internal WpfScrollPort? Port => _port;
        internal bool OwnsApi => _ownsApi;

        /// <summary>
        /// Renders <see cref="Tracks"/>; does nothing without engine or tracks.
        /// </summary>
        public void RenderTracks()
        {
            var api = Api;
            if (api != null)
            {
                ControlTracks.Render(api, Tracks);
            }
        }

        /// <summary>
        /// Fired when the settings object changed.
        /// </summary>
        /// <remarks>
        /// Only fires when the whole object changes but not if individual properties changed.
        /// </remarks>
        public event Action<Settings>? SettingsChanged;
    }
}

using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.ComponentModel;
using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Windows.Forms;
using AlphaTab.Model;
using Color = System.Drawing.Color;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Hosted;
using HostedBounds = AlphaTab.Rendering.Utils.Bounds;
using HostedSurface = AlphaTab.Platform.Hosted.AlphaTabSurface;
using HostedCursorModel = AlphaTab.Platform.Hosted.CursorModel;

namespace AlphaTab.WinForms
{
    /// <summary>
    /// A WinForms control displaying alphaTab: a scrollable score with playback cursors, seek by click
    /// and playback range selection by dragging.
    /// </summary>
    /// <remarks>
    /// <para>
    /// The engine behind <see cref="Api"/> outlives the window handle of the control:
    /// </para>
    /// <list type="number">
    /// <item>An engine set to <see cref="Api"/> (created with <see cref="CreateApi"/>, e.g. by a
    /// presenter) is displayed as is and never destroyed by the control.</item>
    /// <item>Otherwise the control creates its own engine on first use of <see cref="Api"/>,
    /// <see cref="State"/> or the tracks, or when its handle is created, with <see cref="Settings"/>,
    /// and destroys it when the control is disposed. Forms shown with <see cref="Form.ShowDialog()"/> must
    /// be disposed for this.</item>
    /// </list>
    /// <para>
    /// Destroying the handle only detaches the control from the engine; a new handle shows the score
    /// again without reloading it. The control draws the partials, the cursors and the selection in one
    /// paint pass and scrolls through <see cref="ScrollableControl.AutoScrollMinSize"/>. No engine is
    /// created in the designer.
    /// </para>
    /// </remarks>
    public sealed class AlphaTabControl : Panel
    {
        private const int AnimationInterval = 15;

        private const double BeatCursorWidthFactor = 3;

        private readonly WinFormsScrollPort _port;
        private readonly SurfaceConnection _connection;
        private readonly HostedBounds _bounds = new();
        private readonly Timer _animationTimer;
        private readonly List<Action> _engineSubscriptions = new();
        private AlphaTabApiBase<AlphaTabControl>? _api;
        private bool _ownsApi;
        private IEnumerable<Track>? _tracks;
        private AlphaTabSource? _source;
        private TrackSelection _trackSelection = TrackSelection.First;
        private Settings _settings = ControlDefaults.CreateSettings();
        private Color _notationBackColor = DefaultNotationBackColor;
        private Color _barCursorFillColor = DefaultBarCursorFillColor;
        private Color _beatCursorFillColor = DefaultBeatCursorFillColor;
        private Color _selectionFillColor = DefaultSelectionFillColor;
        private Rectangle _paintedBeatCursor;
        private bool _isPointerDown;
        private Point _lastPointer;
        private bool _isDisposed;

        private static readonly Color DefaultNotationBackColor = Color.LightGray;
        private static readonly Color DefaultBarCursorFillColor = ToColor(ControlDefaults.BarCursorColor);
        private static readonly Color DefaultBeatCursorFillColor = ToColor(ControlDefaults.BeatCursorColor);
        private static readonly Color DefaultSelectionFillColor = ToColor(ControlDefaults.SelectionColor);

        private static Color ToColor(Model.Color color)
        {
            return Color.FromArgb((int)color.A, (int)color.R, (int)color.G, (int)color.B);
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="AlphaTabControl"/> class.
        /// </summary>
        public AlphaTabControl()
        {
            _port = new WinFormsScrollPort(this);
            _connection = new SurfaceConnection(_port, _port, new WinFormsImageAdapter())
            {
                Connected = OnConnected,
                ContentChanged = (_, _) => OnRenderSurfaceChanged(),
                CursorsChanged = _ => OnCursorsChanged(),
                Disconnected = OnDisconnected
            };
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
                     ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw |
                     ControlStyles.Selectable, true);
            AutoScroll = true;
            TabStop = true;
            _animationTimer = new Timer { Interval = AnimationInterval };
            _animationTimer.Tick += OnAnimationTick;
        }

        private bool IsDesignMode => DesignMode || LicenseManager.UsageMode == LicenseUsageMode.Designtime;

        #region Tracks, Source and TrackSelection

        /// <summary>
        /// The tracks to render. Setting it renders the given tracks of their score; after every render it
        /// holds the rendered tracks, also those of scores loaded through <see cref="Source"/> or the engine.
        /// </summary>
        /// <remarks>Can be set before the control has a handle.</remarks>
        [Browsable(false)]
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public IEnumerable<Track>? Tracks
        {
            get => _tracks;
            set
            {
                if (Equals(_tracks, value))
                {
                    return;
                }

                SetTracks(value);
                var api = Api;
                if (api != null && !ControlTracks.AreRendered(api, value))
                {
                    RenderTracks();
                }
            }
        }

        private void SetTracks(IEnumerable<Track>? value)
        {
            if (_tracks is INotifyCollectionChanged observable)
            {
                observable.CollectionChanged -= OnTracksChanged;
            }

            _tracks = value;

            if (_tracks is INotifyCollectionChanged observable2)
            {
                observable2.CollectionChanged += OnTracksChanged;
            }

            TracksChanged?.Invoke(this, EventArgs.Empty);
        }

        /// <summary>Raised after <see cref="Tracks"/> changed, also when a render writes back its tracks.</summary>
        /// <since>1.10.0</since>
        public event EventHandler? TracksChanged;

        /// <summary>
        /// The score to display. A new source is loaded and its <see cref="TrackSelection"/> rendered; a source
        /// equal to the one of the displayed score does nothing, and <c>null</c> keeps the displayed score. Both
        /// are applied together once the current UI turn ends.
        /// </summary>
        /// <remarks>
        /// URIs (absolute <c>file:</c> and <c>http(s):</c> URIs, or paths relative to the directory of the
        /// app) are read and parsed on the thread pool; failures reach the <c>Error</c> event of the engine
        /// and <see cref="AlphaTabState.Error"/>.
        /// </remarks>
        /// <since>1.10.0</since>
        [Browsable(false)]
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public AlphaTabSource? Source
        {
            get => _source;
            set
            {
                if (ReferenceEquals(_source, value))
                {
                    return;
                }

                _source = value;
                ApplySource();
                SourceChanged?.Invoke(this, EventArgs.Empty);
            }
        }

        /// <summary>Raised after <see cref="Source"/> changed.</summary>
        /// <since>1.10.0</since>
        public event EventHandler? SourceChanged;

        /// <summary>
        /// The tracks of <see cref="Source"/> to render; a change renders its score again. Without source it
        /// renders the displayed score again, also one loaded through the engine.
        /// </summary>
        /// <since>1.10.0</since>
        [Browsable(false)]
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public TrackSelection TrackSelection
        {
            get => _trackSelection;
            set
            {
                value ??= TrackSelection.First;
                if (_trackSelection.IsSameAs(value))
                {
                    return;
                }

                _trackSelection = value;
                ApplySource();
                TrackSelectionChanged?.Invoke(this, EventArgs.Empty);
            }
        }

        /// <summary>Raised after <see cref="TrackSelection"/> changed.</summary>
        /// <since>1.10.0</since>
        public event EventHandler? TrackSelectionChanged;

        private void ApplySource()
        {
            if (Api?.Platform is WinFormsPlatformFacade platform)
            {
                platform.Sources.Apply(_source, _trackSelection);
            }
        }

        private void OnTracksChanged(object? sender, NotifyCollectionChangedEventArgs e)
        {
            RenderTracks();
        }

        /// <summary>
        /// Renders <see cref="Tracks"/>; does nothing without tracks.
        /// </summary>
        public void RenderTracks()
        {
            var api = Api;
            if (api != null)
            {
                ControlTracks.Render(api, Tracks);
            }
        }

        private void WriteBackTracks(AlphaTabApiBase<AlphaTabControl> api)
        {
            if (!ControlTracks.AreRendered(api, _tracks))
            {
                SetTracks(api.Tracks.ToArray());
            }
        }

        #endregion

        #region Settings and colors

        /// <summary>
        /// The settings of the engine. Each control has its own default object: the player in
        /// <see cref="PlayerMode.EnabledAutomatic"/> with cursors, seek by click and playback range
        /// selection. Setting a new object applies it and renders the score again. To change single
        /// settings, use <c>Api.ApplySettings(s => …)</c>.
        /// </summary>
        /// <remarks>With an engine set through <see cref="Api"/>, these are the settings of that engine.</remarks>
        [Browsable(false)]
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public Settings Settings
        {
            get => _settings;
            set
            {
                if (_settings == value)
                {
                    return;
                }

                _settings = value;
                var api = _api;
                if (api != null && !ReferenceEquals(api.Settings, value))
                {
                    api.Settings = value;
                    api.UpdateSettings();
                    api.Render();
                }

                SettingsChanged?.Invoke(value);
            }
        }

        /// <summary>
        /// Fired when the settings object changed.
        /// </summary>
        /// <remarks>
        /// Only fires when the whole object changes but not if individual properties changed.
        /// </remarks>
        public event Action<Settings>? SettingsChanged;

        /// <summary>
        /// Gets or sets the color which the music notation has as background.
        /// </summary>
        /// <remarks>
        /// The control has an overall background on which the notation
        /// itself is placed in a page-style fashion depending on the chosen layout.
        /// The <see cref="Control.BackColor"/> property controls the background
        /// of the overall area background while this property controls the background of
        /// the part showing the notation.
        /// </remarks>
        [Browsable(true)]
        [Description("The color which the music notation has as background")]
        [Category("Appearance")]
        public Color NotationBackColor
        {
            get => _notationBackColor;
            set
            {
                _notationBackColor = value;
                Invalidate();
            }
        }

        private bool ShouldSerializeNotationBackColor() => _notationBackColor != DefaultNotationBackColor;

        private void ResetNotationBackColor() => NotationBackColor = DefaultNotationBackColor;

        /// <summary>The fill color of the cursor highlighting the played bar.</summary>
        /// <since>1.10.0</since>
        [Browsable(true)]
        [Description("The fill color of the cursor highlighting the played bar")]
        [Category("Appearance")]
        public Color BarCursorFillColor
        {
            get => _barCursorFillColor;
            set
            {
                _barCursorFillColor = value;
                Invalidate();
            }
        }

        private bool ShouldSerializeBarCursorFillColor() => _barCursorFillColor != DefaultBarCursorFillColor;

        private void ResetBarCursorFillColor() => BarCursorFillColor = DefaultBarCursorFillColor;

        /// <summary>The fill color of the cursor marking the played beat.</summary>
        /// <since>1.10.0</since>
        [Browsable(true)]
        [Description("The fill color of the cursor marking the played beat")]
        [Category("Appearance")]
        public Color BeatCursorFillColor
        {
            get => _beatCursorFillColor;
            set
            {
                _beatCursorFillColor = value;
                Invalidate();
            }
        }

        private bool ShouldSerializeBeatCursorFillColor() => _beatCursorFillColor != DefaultBeatCursorFillColor;

        private void ResetBeatCursorFillColor() => BeatCursorFillColor = DefaultBeatCursorFillColor;

        /// <summary>The fill color of the playback range selection.</summary>
        /// <since>1.10.0</since>
        [Browsable(true)]
        [Description("The fill color of the playback range selection")]
        [Category("Appearance")]
        public Color SelectionFillColor
        {
            get => _selectionFillColor;
            set
            {
                _selectionFillColor = value;
                Invalidate();
            }
        }

        private bool ShouldSerializeSelectionFillColor() => _selectionFillColor != DefaultSelectionFillColor;

        private void ResetSelectionFillColor() => SelectionFillColor = DefaultSelectionFillColor;

        #endregion

        #region Api and State

        /// <summary>
        /// The engine displayed by the control, see the class documentation for its lifetime. Set an
        /// engine created with <see cref="CreateApi"/> to keep it beyond the control; the control then
        /// never destroys it. Setting <c>null</c> returns to an engine of the control. <c>null</c> in the
        /// designer.
        /// </summary>
        /// <exception cref="ArgumentException">The engine was not created with <see cref="CreateApi"/>.</exception>
        [Browsable(false)]
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        [AllowNull]
        public AlphaTabApiBase<AlphaTabControl> Api
        {
            get => _api ?? CreateOwnApi()!;
            set
            {
                if (ReferenceEquals(_api, value))
                {
                    return;
                }

                if (value != null && value.Platform is not WinFormsPlatformFacade)
                {
                    throw new ArgumentException(
                        "The engine of the WinForms control must be created with AlphaTabControl.CreateApi.",
                        nameof(Api));
                }

                SetApi(value, false);
            }
        }

        /// <summary>Raised after <see cref="Api"/> changed.</summary>
        /// <since>1.10.0</since>
        public event EventHandler? ApiChanged;

        /// <summary>
        /// The observable state of <see cref="Api"/> (score, rendered tracks, player state, position and playback
        /// range, readiness, rendering, errors) with commands for player buttons, e.g.
        /// <c>button.Command = control.State.PlayPauseCommand</c>. <c>null</c> in the designer.
        /// </summary>
        /// <since>1.10.0</since>
        [Browsable(false)]
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public AlphaTabState? State => Api?.State;

        /// <summary>
        /// Creates an engine for this control, e.g. to keep it beyond the control and set it as
        /// <see cref="Api"/>. The caller owns the engine and destroys it with
        /// <see cref="AlphaTabApiBase{TSettings}.Destroy"/>. The engine raises its events on the calling
        /// thread.
        /// </summary>
        /// <param name="settings">The settings of the engine, e.g. from
        /// <see cref="ControlDefaults.CreateSettings"/>.</param>
        /// <exception cref="InvalidOperationException">Called on a thread that is no UI (STA) thread.</exception>
        /// <since>1.10.0</since>
        public static AlphaTabApiBase<AlphaTabControl> CreateApi(Settings settings)
        {
            return WinFormsPlatformFacade.CreateApi(settings);
        }

        private AlphaTabApiBase<AlphaTabControl>? CreateOwnApi()
        {
            if (_isDisposed || IsDesignMode)
            {
                return null;
            }

            SetApi(CreateApi(_settings), true);
            return _api;
        }

        private void SetApi(AlphaTabApiBase<AlphaTabControl>? api, bool owned)
        {
            var previous = _api;
            var ownedPrevious = _ownsApi ? previous : null;
            Unbind();
            _api = api;
            _ownsApi = owned && api != null;
            ownedPrevious?.Destroy();
            if (api != null)
            {
                Bind(api);
            }

            ApiChanged?.Invoke(this, EventArgs.Empty);
        }

        private void Bind(AlphaTabApiBase<AlphaTabControl> api)
        {
            _engineSubscriptions.Add(api.RenderStarted.On(_ => WriteBackTracks(api)));
            if (!ReferenceEquals(_settings, api.Settings))
            {
                _settings = api.Settings;
                SettingsChanged?.Invoke(_settings);
            }

            if (_source == null && _tracks != null)
            {
                if (!ControlTracks.AreRendered(api, _tracks))
                {
                    ControlTracks.Render(api, _tracks);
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
        }

        #endregion

        #region Attachment

        /// <summary>Device pixels per device independent pixel of the current monitor.</summary>
        internal double DisplayScale => DeviceDpi / 96.0;

        internal WinFormsScrollPort Port => _port;
        internal bool OwnsApi => _ownsApi;
        internal bool IsAnimating => _animationTimer.Enabled;

        private void Attach()
        {
            var api = _api;
            if (api == null || !IsHandleCreated || _isDisposed)
            {
                return;
            }

            _connection.Connect(api.Surface, DisplayScale, DisplayScale);
        }

        private void Detach()
        {
            _connection.Disconnect();
        }

        private void OnDisconnected()
        {
            _isPointerDown = false;
            UpdateAnimationTimer();
            if (!_isDisposed)
            {
                AutoScrollMinSize = Size.Empty;
                Invalidate();
            }
        }

        /// <summary>The surface this control shows, <c>null</c> once it is detached or another host took it.</summary>
        private HostedSurface? ShownSurface => _connection.Surface;

        internal bool IsShowingApi => ShownSurface != null;

        private void OnConnected()
        {
            OnRenderSurfaceChanged();
            OnCursorsChanged();
        }

        private void OnRenderSurfaceChanged()
        {
            var surface = ShownSurface;
            if (surface == null)
            {
                return;
            }

            var model = surface.RenderSurface;
            var size = new Size((int)model.ContentWidth + Padding.Horizontal,
                (int)model.ContentHeight + Padding.Vertical);
            if (AutoScrollMinSize != size)
            {
                AutoScrollMinSize = size;
                surface.ViewportChanged();
            }

            Invalidate();
        }

        private void OnCursorsChanged()
        {
            if (ShownSurface == null)
            {
                return;
            }

            Invalidate();
            UpdateAnimationTimer();
        }

        /// <summary>Tells the engine about a new viewport after scrolling or resizing.</summary>
        internal void OnViewportChanged()
        {
            ShownSurface?.ViewportChanged();
            Invalidate();
        }

        #endregion

        #region Lifecycle

        /// <inheritdoc />
        protected override void OnHandleCreated(EventArgs e)
        {
            if (_api == null)
            {
                CreateOwnApi();
            }
            else
            {
                Attach();
            }

            base.OnHandleCreated(e);
        }

        /// <inheritdoc />
        protected override void OnHandleDestroyed(EventArgs e)
        {
            if (!RecreatingHandle)
            {
                Detach();
            }

            base.OnHandleDestroyed(e);
        }

        /// <inheritdoc />
        protected override void OnDpiChangedAfterParent(EventArgs e)
        {
            base.OnDpiChangedAfterParent(e);
            _connection.Rescale(DisplayScale, DisplayScale);
        }

        /// <inheritdoc />
        protected override void Dispose(bool disposing)
        {
            if (disposing && !_isDisposed)
            {
                _isDisposed = true;
                var owned = _ownsApi ? _api : null;
                Unbind();
                _api = null;
                _ownsApi = false;
                owned?.Destroy();
                _animationTimer.Dispose();
                if (_tracks is INotifyCollectionChanged observable)
                {
                    observable.CollectionChanged -= OnTracksChanged;
                }
            }

            base.Dispose(disposing);
        }

        #endregion

        #region Painting and animation

        /// <inheritdoc />
        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            if (IsDesignMode)
            {
                PaintPlaceholder(e.Graphics);
                return;
            }

            var surface = ShownSurface;
            if (surface == null)
            {
                return;
            }

            var g = e.Graphics;
            var origin = ContentOrigin;
            var model = surface.RenderSurface;
            using (var back = new SolidBrush(_notationBackColor))
            {
                g.FillRectangle(back, origin.X, origin.Y, (float)model.ContentWidth, (float)model.ContentHeight);
            }

            var cursors = surface.Cursors;
            if (cursors.IsVisible)
            {
                using (var selection = new SolidBrush(_selectionFillColor))
                {
                    for (var i = 0; i < (int)cursors.SelectionCount; i++)
                    {
                        g.FillRectangle(selection, ToClient(cursors.SelectionInto(i, _bounds)));
                    }
                }

                if (cursors.BarCursorInto(_bounds))
                {
                    using var barBrush = new SolidBrush(_barCursorFillColor);
                    g.FillRectangle(barBrush, ToClient(_bounds));
                }

                _paintedBeatCursor = BeatCursorBounds(cursors);
                if (!_paintedBeatCursor.IsEmpty)
                {
                    using var beatBrush = new SolidBrush(_beatCursorFillColor);
                    g.FillRectangle(beatBrush, _paintedBeatCursor);
                }
            }

            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            var clip = e.ClipRectangle;
            for (var i = 0; i < model.Count; i++)
            {
                if (model.ImageAt(i) is not Bitmap bitmap)
                {
                    continue;
                }

                var bounds = model.BoundsInto(i, _bounds);
                var target = new Rectangle(origin.X + (int)System.Math.Round(bounds.X),
                    origin.Y + (int)System.Math.Round(bounds.Y), bitmap.Width, bitmap.Height);
                if (!target.IntersectsWith(clip))
                {
                    continue;
                }

                if (!model.IsImageStale(i))
                {
                    g.DrawImage(bitmap, target, 0, 0, bitmap.Width, bitmap.Height, GraphicsUnit.Pixel);
                    continue;
                }

                // a stale image keeps its pixel size and is cut to the placeholder
                var state = g.Save();
                g.SetClip(ToClient(bounds), CombineMode.Intersect);
                g.DrawImage(bitmap, target, 0, 0, bitmap.Width, bitmap.Height, GraphicsUnit.Pixel);
                g.Restore(state);
            }
        }

        private void PaintPlaceholder(Graphics g)
        {
            TextRenderer.DrawText(g, "alphaTab", Font, ClientRectangle, ForeColor,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }

        /// <summary>The client position of the score origin.</summary>
        private Point ContentOrigin => new(AutoScrollPosition.X + Padding.Left, AutoScrollPosition.Y + Padding.Top);

        private RectangleF ToClient(HostedBounds rect)
        {
            var origin = ContentOrigin;
            return new RectangleF(origin.X + (float)rect.X, origin.Y + (float)rect.Y, (float)rect.W, (float)rect.H);
        }

        private Rectangle BeatCursorBounds(HostedCursorModel cursors)
        {
            var beat = _bounds;
            if (!cursors.IsVisible || !cursors.BeatCursorInto(beat))
            {
                return Rectangle.Empty;
            }

            var origin = ContentOrigin;
            var x = cursors.BeatCursorX(cursors.CurrentTime);
            var width = System.Math.Max(1, beat.W * BeatCursorWidthFactor);
            return Rectangle.Round(new RectangleF((float)(origin.X + x - width / 2), (float)(origin.Y + beat.Y),
                (float)width, (float)beat.H));
        }

        private void UpdateAnimationTimer()
        {
            var cursors = ShownSurface?.Cursors;
            var animate = _port.IsAnimating ||
                          (cursors != null && cursors.IsVisible && cursors.IsBeatCursorAnimating(cursors.CurrentTime));
            if (animate != _animationTimer.Enabled && !_isDisposed)
            {
                _animationTimer.Enabled = animate;
            }
        }

        private void OnAnimationTick(object? sender, EventArgs e)
        {
            _port.Step(Stopwatch.GetTimestamp());
            var surface = ShownSurface;
            if (surface != null)
            {
                var next = BeatCursorBounds(surface.Cursors);
                if (next != _paintedBeatCursor)
                {
                    Invalidate(Rectangle.Union(_paintedBeatCursor, next));
                }
            }

            UpdateAnimationTimer();
        }

        internal void StartAnimation()
        {
            UpdateAnimationTimer();
        }

        #endregion

        #region Input and scrolling

        /// <inheritdoc />
        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            Focus();
            var surface = ShownSurface;
            if (e.Button != MouseButtons.Left || surface == null)
            {
                return;
            }

            _lastPointer = ToContent(e.Location);
            _isPointerDown = true;
            surface.PointerDown(_lastPointer.X, _lastPointer.Y, e);
        }

        /// <inheritdoc />
        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            var surface = ShownSurface;
            if (_isPointerDown && surface != null)
            {
                _lastPointer = ToContent(e.Location);
                surface.PointerMove(_lastPointer.X, _lastPointer.Y, e);
            }
        }

        /// <inheritdoc />
        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button == MouseButtons.Left && _isPointerDown)
            {
                _lastPointer = ToContent(e.Location);
                EndPointer(e);
            }
        }

        /// <inheritdoc />
        protected override void OnMouseCaptureChanged(EventArgs e)
        {
            base.OnMouseCaptureChanged(e);
            EndPointer(e);
        }

        private void EndPointer(EventArgs nativeEvent)
        {
            if (!_isPointerDown)
            {
                return;
            }

            _isPointerDown = false;
            ShownSurface?.PointerUp(_lastPointer.X, _lastPointer.Y, nativeEvent);
        }

        private Point ToContent(Point client)
        {
            var origin = ContentOrigin;
            return new Point(client.X - origin.X, client.Y - origin.Y);
        }

        /// <inheritdoc />
        protected override void OnScroll(ScrollEventArgs se)
        {
            base.OnScroll(se);
            _port.OnUserScroll(se.ScrollOrientation == ScrollOrientation.HorizontalScroll);
            OnViewportChanged();
        }

        /// <inheritdoc />
        protected override void OnMouseWheel(MouseEventArgs e)
        {
            base.OnMouseWheel(e);
            _port.OnUserScroll(null);
            OnViewportChanged();
        }

        /// <inheritdoc />
        protected override void OnLayout(LayoutEventArgs levent)
        {
            base.OnLayout(levent);
            OnViewportChanged();
        }

        /// <inheritdoc />
        protected override void OnPaddingChanged(EventArgs e)
        {
            base.OnPaddingChanged(e);
            OnRenderSurfaceChanged();
        }

        /// <inheritdoc />
        protected override bool IsInputKey(Keys keyData)
        {
            switch (keyData & Keys.KeyCode)
            {
                case Keys.Up:
                case Keys.Down:
                case Keys.Left:
                case Keys.Right:
                case Keys.PageUp:
                case Keys.PageDown:
                case Keys.Home:
                case Keys.End:
                    return true;
                default:
                    return base.IsInputKey(keyData);
            }
        }

        /// <inheritdoc />
        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.Handled)
            {
                return;
            }

            var line = (int)(40 * DisplayScale);
            var page = System.Math.Max(line, ClientSize.Height - line);
            var x = _port.ScrollX;
            var y = _port.ScrollY;
            switch (e.KeyCode)
            {
                case Keys.Up:
                    y -= line;
                    break;
                case Keys.Down:
                    y += line;
                    break;
                case Keys.Left:
                    x -= line;
                    break;
                case Keys.Right:
                    x += line;
                    break;
                case Keys.PageUp:
                    y -= page;
                    break;
                case Keys.PageDown:
                    y += page;
                    break;
                case Keys.Home:
                    y = 0;
                    break;
                case Keys.End:
                    y = AutoScrollMinSize.Height;
                    break;
                default:
                    return;
            }

            e.Handled = true;
            _port.OnUserScroll(null);
            _port.ScrollTo(x, y);
        }

        #endregion
    }
}

using System;
using System.Collections.Generic;
using System.Numerics;
using AlphaTab.Platform.CSharp;
using Microsoft.UI.Composition;
using Microsoft.UI.Input;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Hosting;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.UI.Xaml.Shapes;
using Windows.System;

namespace AlphaTab.Maui.Platforms.Windows;

/// <summary>
/// The Windows platform view of <see cref="AlphaTabView"/> (WinUI 3): a <see cref="ScrollView"/> over a
/// canvas holding one image per loaded partial, with the cursors in a layer below the notation.
/// </summary>
/// <remarks>
/// A mouse press seeks and raises the click events and a drag selects a playback range; with touch and
/// pen, a tap seeks and clicks and holding followed by a drag selects. Engine scrolls animate linearly
/// over the engine's duration, and the user's own scrolling interrupts them. The view attaches while
/// it is loaded and re-attaches when the rasterization scale of its window changes.
/// </remarks>
/// <since>1.10.0</since>
public sealed class AlphaTabWinUIView : UserControl
{
    private const double KeyboardLineStep = 48;

    /// <summary>The selecting pointer of a hold gesture, whose events carry no pointer id.</summary>
    private const uint HoldingPointer = uint.MaxValue;

    private readonly ScrollView _scroll;
    private readonly Canvas _content;
    private readonly Canvas _cursorLayer;
    private readonly Canvas _imageLayer;
    private readonly Rectangle _barCursor = new() { IsHitTestVisible = false };
    private readonly Rectangle _beatCursor = new() { IsHitTestVisible = false };
    private readonly List<Rectangle> _selection = new();
    private readonly Dictionary<object, Image> _images = new(ReferenceEqualityComparer.Instance);
    private readonly List<Action> _unsubscribe = new();
    private readonly ScrollPort _port;
    private readonly Dictionary<int, int> _scrollDurations = new();

    private Brush _selectionBrush = new SolidColorBrush(global::Windows.UI.Color.FromArgb(25, 64, 64, 255));
    private AlphaTabSurface? _surface;
    private XamlRoot? _xamlRoot;
    private double _scale = 1;
    private double? _targetX;
    private double? _targetY;
    private uint? _selectingPointer;
    private bool _isHolding;

    /// <summary>Creates the view.</summary>
    public AlphaTabWinUIView()
    {
        _cursorLayer = new Canvas { IsHitTestVisible = false };
        _imageLayer = new Canvas { IsHitTestVisible = false };
        _cursorLayer.Children.Add(_barCursor);
        _cursorLayer.Children.Add(_beatCursor);
        _content = new Canvas { Background = new SolidColorBrush(global::Windows.UI.Color.FromArgb(0, 0, 0, 0)) };
        _content.Children.Add(_cursorLayer);
        _content.Children.Add(_imageLayer);
        _scroll = new ScrollView
        {
            Content = _content,
            ContentOrientation = ScrollingContentOrientation.Both,
            HorizontalScrollMode = ScrollingScrollMode.Auto,
            VerticalScrollMode = ScrollingScrollMode.Auto,
            ZoomMode = ScrollingZoomMode.Disabled,
            HorizontalScrollBarVisibility = ScrollingScrollBarVisibility.Auto,
            VerticalScrollBarVisibility = ScrollingScrollBarVisibility.Auto,
            IsTabStop = false
        };
        Content = _scroll;
        IsTabStop = true;
        _port = new ScrollPort(this);
        ElementCompositionPreview.SetIsTranslationEnabled(_beatCursor, true);

        _scroll.ViewChanged += (_, _) => OnViewportChanged();
        _scroll.ScrollAnimationStarting += OnScrollAnimationStarting;
        _scroll.ScrollCompleted += (_, e) => OnScrollCompleted(e.CorrelationId);
        _scroll.SizeChanged += (_, _) => OnViewportChanged();
        _content.PointerPressed += OnPointerPressed;
        _content.PointerMoved += OnPointerMoved;
        _content.PointerReleased += OnPointerReleased;
        _content.PointerCanceled += OnPointerCanceled;
        _content.PointerCaptureLost += OnPointerCanceled;
        _content.Tapped += OnTapped;
        _content.Holding += OnHolding;
        Loaded += (_, _) => Connect();
        Unloaded += (_, _) => Disconnect();
    }

    /// <summary>
    /// Whether the engine handles the pointer down of a click or tap: mouse-down events of the engine raised
    /// now count as clicks, those of a touch or pen selection do not.
    /// </summary>
    internal bool IsTapping { get; private set; }

    /// <summary>The scroll viewer, for tests.</summary>
    internal ScrollView ScrollView => _scroll;

    /// <summary>The content canvas receiving the pointer input, for tests.</summary>
    internal Canvas ContentCanvas => _content;

    /// <summary>The images currently shown, for tests.</summary>
    internal int ImageCount => _imageLayer.Children.Count;

    internal void SetCursorBrushes(Brush bar, Brush beat, Brush selection)
    {
        _barCursor.Fill = bar;
        _beatCursor.Fill = beat;
        _selectionBrush = selection;
        foreach (var s in _selection)
        {
            s.Fill = selection;
        }
    }

    /// <summary>Shows <paramref name="surface"/>, or nothing for <c>null</c>.</summary>
    internal void Bind(AlphaTabSurface? surface)
    {
        if (ReferenceEquals(_surface, surface))
        {
            return;
        }

        Disconnect();
        _surface = surface;
        if (IsLoaded)
        {
            Connect();
        }

        UpdateImages();
        UpdateCursors();
    }

    private bool IsConnected => _unsubscribe.Count > 0;

    private void Connect()
    {
        var surface = _surface;
        if (surface == null || IsConnected || XamlRoot == null)
        {
            return;
        }

        _xamlRoot = XamlRoot;
        _xamlRoot.Changed += OnXamlRootChanged;
        _scale = _xamlRoot.RasterizationScale;
        _unsubscribe.Add(surface.RenderSurface.AddChangeListener(OnContentChanged));
        _unsubscribe.Add(surface.Cursors.AddChangeListener(UpdateCursors));
        surface.Attach(_port, _scale);
        OnContentChanged();
        UpdateCursors();
    }

    private void Disconnect()
    {
        if (!IsConnected)
        {
            return;
        }

        foreach (var u in _unsubscribe)
        {
            u();
        }

        _unsubscribe.Clear();
        if (_xamlRoot != null)
        {
            _xamlRoot.Changed -= OnXamlRootChanged;
            _xamlRoot = null;
        }

        _surface?.Detach(_port);
        UpdateImages();
    }

    private void OnXamlRootChanged(XamlRoot sender, XamlRootChangedEventArgs args)
    {
        var scale = sender.RasterizationScale;
        if (scale != _scale && _surface != null && IsConnected)
        {
            _scale = scale;
            _surface.Attach(_port, scale);
            OnContentChanged();
            UpdateCursors();
        }
    }

    private void OnViewportChanged()
    {
        if (IsConnected)
        {
            _surface?.ViewportChanged();
        }
    }

    private void OnContentChanged()
    {
        var model = _surface?.RenderSurface;
        _content.Width = (model?.ContentWidth ?? 0) / _scale;
        _content.Height = (model?.ContentHeight ?? 0) / _scale;
        UpdateImages();
    }

    /// <summary>Shows one image per loaded partial; evicted partials drop theirs.</summary>
    private void UpdateImages()
    {
        var shown = new HashSet<object>(ReferenceEqualityComparer.Instance);
        if (IsConnected && _surface != null)
        {
            _surface.RenderSurface.ForEachVisibleImage((image, bounds) =>
            {
                if (image is not WriteableBitmap bitmap)
                {
                    return;
                }

                shown.Add(bitmap);
                if (!_images.TryGetValue(bitmap, out var element))
                {
                    element = new Image { Source = bitmap, Stretch = Stretch.Fill, IsHitTestVisible = false };
                    _images[bitmap] = element;
                    _imageLayer.Children.Add(element);
                }

                Canvas.SetLeft(element, bounds.Left / _scale);
                Canvas.SetTop(element, bounds.Top / _scale);
                element.Width = bounds.Width / _scale;
                element.Height = bounds.Height / _scale;
            });
        }

        if (shown.Count == _images.Count)
        {
            return;
        }

        var removed = new List<object>();
        foreach (var (bitmap, element) in _images)
        {
            if (!shown.Contains(bitmap))
            {
                _imageLayer.Children.Remove(element);
                removed.Add(bitmap);
            }
        }

        foreach (var bitmap in removed)
        {
            _images.Remove(bitmap);
        }
    }

    private void UpdateCursors()
    {
        var cursors = _surface?.Cursors;
        var visible = IsConnected && cursors is { IsVisible: true };
        _cursorLayer.Visibility = visible ? Visibility.Visible : Visibility.Collapsed;
        if (!visible || cursors == null)
        {
            return;
        }

        var selection = cursors.Selection;
        while (_selection.Count < selection.Count)
        {
            var r = new Rectangle { Fill = _selectionBrush, IsHitTestVisible = false };
            _selection.Add(r);
            _cursorLayer.Children.Insert(0, r);
        }

        for (var i = 0; i < _selection.Count; i++)
        {
            var r = _selection[i];
            if (i < selection.Count)
            {
                Place(r, selection[i]);
                r.Visibility = Visibility.Visible;
            }
            else
            {
                r.Visibility = Visibility.Collapsed;
            }
        }

        if (cursors.BarCursor is { } bar)
        {
            Place(_barCursor, bar);
            _barCursor.Visibility = Visibility.Visible;
        }
        else
        {
            _barCursor.Visibility = Visibility.Collapsed;
        }

        _beatCursor.Visibility = cursors.HasBeatCursor ? Visibility.Visible : Visibility.Collapsed;
        if (cursors.HasBeatCursor)
        {
            var width = cursors.BeatCursorWidth / _scale;
            _beatCursor.Width = width;
            _beatCursor.Height = (cursors.BeatCursorBottom - cursors.BeatCursorTop) / _scale;
            Canvas.SetLeft(_beatCursor, -width / 2);
            Canvas.SetTop(_beatCursor, cursors.BeatCursorTop / _scale);
            AnimateBeatCursor(cursors);
        }
    }

    /// <summary>Moves the beat cursor on the compositor: a linear animation of its translation.</summary>
    private void AnimateBeatCursor(CursorModel cursors)
    {
        var visual = ElementCompositionPreview.GetElementVisual(_beatCursor);
        visual.StopAnimation("Translation.X");
        var now = cursors.CurrentTime;
        var x = cursors.BeatCursorX(now) / _scale;
        visual.Properties.InsertVector3("Translation", new Vector3((float)x, 0, 0));
        if (!cursors.IsBeatCursorAnimating(now))
        {
            return;
        }

        var remaining = cursors.BeatCursorTransitionStart + cursors.BeatCursorTransitionDuration - now;
        var compositor = visual.Compositor;
        var animation = compositor.CreateScalarKeyFrameAnimation();
        animation.InsertKeyFrame(0f, (float)x);
        animation.InsertKeyFrame(1f, (float)(cursors.BeatCursorTargetX / _scale), compositor.CreateLinearEasingFunction());
        animation.Duration = remaining;
        visual.StartAnimation("Translation.X", animation);
    }

    private void Place(FrameworkElement element, ContentRect rect)
    {
        Canvas.SetLeft(element, rect.Left / _scale);
        Canvas.SetTop(element, rect.Top / _scale);
        element.Width = Math.Max(0, rect.Width / _scale);
        element.Height = Math.Max(0, rect.Height / _scale);
    }

    private void ScrollTo(double? x, double? y, int durationMs)
    {
        var targetX = x ?? _targetX ?? _scroll.HorizontalOffset;
        var targetY = y ?? _targetY ?? _scroll.VerticalOffset;
        var animated = durationMs > 0;
        var id = _scroll.ScrollTo(targetX, targetY,
            new ScrollingScrollOptions(animated ? ScrollingAnimationMode.Enabled : ScrollingAnimationMode.Disabled,
                ScrollingSnapPointsMode.Ignore));
        if (animated)
        {
            _targetX = targetX;
            _targetY = targetY;
            _scrollDurations[id] = durationMs;
        }
        else
        {
            _targetX = null;
            _targetY = null;
        }
    }

    private void OnScrollAnimationStarting(ScrollView sender, ScrollingScrollAnimationStartingEventArgs args)
    {
        if (!_scrollDurations.TryGetValue(args.CorrelationId, out var durationMs))
        {
            return;
        }

        var compositor = args.Animation.Compositor;
        var animation = compositor.CreateVector3KeyFrameAnimation();
        animation.InsertKeyFrame(1f, new Vector3(args.EndPosition.X, args.EndPosition.Y, 0),
            compositor.CreateLinearEasingFunction());
        animation.Duration = TimeSpan.FromMilliseconds(durationMs);
        args.Animation = animation;
    }

    private void OnScrollCompleted(int correlationId)
    {
        if (_scrollDurations.Remove(correlationId) && _scrollDurations.Count == 0)
        {
            _targetX = null;
            _targetY = null;
        }
    }

    private void StopScrolling()
    {
        if (_scrollDurations.Count == 0)
        {
            return;
        }

        _scrollDurations.Clear();
        _targetX = null;
        _targetY = null;
        _scroll.ScrollTo(_scroll.HorizontalOffset, _scroll.VerticalOffset,
            new ScrollingScrollOptions(ScrollingAnimationMode.Disabled, ScrollingSnapPointsMode.Ignore));
    }

    private (double X, double Y) ContentPosition(PointerRoutedEventArgs e)
    {
        var p = e.GetCurrentPoint(_content).Position;
        return (p.X * _scale, p.Y * _scale);
    }

    private void OnPointerPressed(object sender, PointerRoutedEventArgs e)
    {
        var surface = IsConnected ? _surface : null;
        if (surface == null || e.Pointer.PointerDeviceType != PointerDeviceType.Mouse ||
            !e.GetCurrentPoint(_content).Properties.IsLeftButtonPressed)
        {
            return;
        }

        StopScrolling();
        Focus(FocusState.Pointer);
        var (x, y) = ContentPosition(e);
        IsTapping = true;
        bool handled;
        try
        {
            handled = surface.PointerDown(x, y);
        }
        finally
        {
            IsTapping = false;
        }

        _selectingPointer = e.Pointer.PointerId;
        _content.CapturePointer(e.Pointer);
        e.Handled = handled;
    }

    private void OnPointerMoved(object sender, PointerRoutedEventArgs e)
    {
        if (_selectingPointer == e.Pointer.PointerId && _surface != null)
        {
            var (x, y) = ContentPosition(e);
            _surface.PointerMove(x, y);
            e.Handled = true;
        }
    }

    private void OnPointerReleased(object sender, PointerRoutedEventArgs e)
    {
        if (_selectingPointer == e.Pointer.PointerId)
        {
            var (x, y) = ContentPosition(e);
            EndSelection(x, y);
            _content.ReleasePointerCapture(e.Pointer);
            e.Handled = true;
        }
    }

    private void OnPointerCanceled(object sender, PointerRoutedEventArgs e)
    {
        if (_selectingPointer == e.Pointer.PointerId)
        {
            var (x, y) = ContentPosition(e);
            EndSelection(x, y);
        }
    }

    private void EndSelection(double x, double y)
    {
        _selectingPointer = null;
        if (_isHolding)
        {
            _isHolding = false;
            _scroll.HorizontalScrollMode = ScrollingScrollMode.Auto;
            _scroll.VerticalScrollMode = ScrollingScrollMode.Auto;
        }

        _surface?.PointerUp(x, y);
    }

    private void OnTapped(object sender, TappedRoutedEventArgs e)
    {
        var surface = IsConnected ? _surface : null;
        if (surface == null || e.PointerDeviceType == PointerDeviceType.Mouse)
        {
            return;
        }

        StopScrolling();
        var p = e.GetPosition(_content);
        IsTapping = true;
        try
        {
            surface.PointerDown(p.X * _scale, p.Y * _scale);
        }
        finally
        {
            IsTapping = false;
        }

        surface.PointerUp(p.X * _scale, p.Y * _scale);
        e.Handled = true;
    }

    private void OnHolding(object sender, HoldingRoutedEventArgs e)
    {
        var surface = IsConnected ? _surface : null;
        if (surface == null || e.HoldingState != HoldingState.Started || _selectingPointer != null)
        {
            return;
        }

        // the scroll view would take the drag that follows as a pan
        _scroll.HorizontalScrollMode = ScrollingScrollMode.Disabled;
        _scroll.VerticalScrollMode = ScrollingScrollMode.Disabled;
        _isHolding = true;
        StopScrolling();
        var p = e.GetPosition(_content);
        surface.PointerDown(p.X * _scale, p.Y * _scale);
        _selectingPointer = HoldingPointer;
        e.Handled = true;
    }

    /// <inheritdoc />
    protected override void OnPointerMoved(PointerRoutedEventArgs e)
    {
        base.OnPointerMoved(e);
        if (_isHolding && _selectingPointer == HoldingPointer && _surface != null)
        {
            var (x, y) = ContentPosition(e);
            _surface.PointerMove(x, y);
        }
    }

    /// <inheritdoc />
    protected override void OnPointerReleased(PointerRoutedEventArgs e)
    {
        base.OnPointerReleased(e);
        if (_isHolding && _selectingPointer == HoldingPointer)
        {
            var (x, y) = ContentPosition(e);
            EndSelection(x, y);
        }
    }

    /// <inheritdoc />
    protected override void OnKeyDown(KeyRoutedEventArgs e)
    {
        base.OnKeyDown(e);
        double? dx = null;
        double? dy = null;
        switch (e.Key)
        {
            case VirtualKey.Left: dx = -KeyboardLineStep; break;
            case VirtualKey.Right: dx = KeyboardLineStep; break;
            case VirtualKey.Up: dy = -KeyboardLineStep; break;
            case VirtualKey.Down: dy = KeyboardLineStep; break;
            case VirtualKey.PageUp: dy = -_scroll.ViewportHeight; break;
            case VirtualKey.PageDown: dy = _scroll.ViewportHeight; break;
            case VirtualKey.Home: dy = -_scroll.VerticalOffset; break;
            case VirtualKey.End: dy = _scroll.ScrollableHeight - _scroll.VerticalOffset; break;
            default: return;
        }

        _scroll.ScrollBy(dx ?? 0, dy ?? 0);
        e.Handled = true;
    }

    /// <summary>The scroll offsets of the view in device pixels, as the engine sees them.</summary>
    private sealed class ScrollPort : IScrollPort
    {
        private readonly AlphaTabWinUIView _view;

        public ScrollPort(AlphaTabWinUIView view)
        {
            _view = view;
        }

        public int ViewportWidth => (int)(_view._scroll.ViewportWidth * _view._scale);
        public int ViewportHeight => (int)(_view._scroll.ViewportHeight * _view._scale);
        public int ScrollX => (int)(_view._scroll.HorizontalOffset * _view._scale);
        public int ScrollY => (int)(_view._scroll.VerticalOffset * _view._scale);
        public int ContentLeft => 0;
        public int ContentTop => 0;

        public void ScrollToX(int offset, int durationMs)
        {
            _view.ScrollTo(offset / _view._scale, null, durationMs);
        }

        public void ScrollToY(int offset, int durationMs)
        {
            _view.ScrollTo(null, offset / _view._scale, durationMs);
        }

        public void StopScrolling()
        {
            _view.StopScrolling();
        }
    }
}

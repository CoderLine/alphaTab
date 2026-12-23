using System;
using Avalonia;
using Avalonia.Animation.Easings;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Rendering;
using Avalonia.Rendering.Composition;
using Avalonia.Threading;
using AlphaTab.Platform.Hosted;
using AlphaTab.Rendering.Utils;

namespace AlphaTab.Avalonia;

/// <summary>
/// Draws the rendered partials and the cursors of an engine at their content positions, the
/// <c>PART_Surface</c> of the <see cref="AlphaTabView"/> template. Its desired size is the size of the
/// rendered score.
/// </summary>
/// <remarks>
/// The selection and the cursors are drawn below the notation. The partials are drawn as bitmaps
/// whose draw list is kept by the compositor, so scrolling draws nothing again; the beat cursor is a
/// composition visual moving in a linear keyframe animation of the compositor from the start to the target of
/// each transition. A click seeks and a drag with the mouse selects. With touch or a pen a tap seeks, holding and then
/// dragging selects, and any other drag is left to the scroll viewer.
/// </remarks>
/// <since>1.10.0</since>
public class AlphaTabSurfacePresenter : Control, ICustomHitTest
{
    /// <summary>Defines the <see cref="BarCursorBrush"/> property.</summary>
    public static readonly StyledProperty<IBrush?> BarCursorBrushProperty =
        AlphaTabView.BarCursorBrushProperty.AddOwner<AlphaTabSurfacePresenter>();

    /// <summary>Defines the <see cref="BeatCursorBrush"/> property.</summary>
    public static readonly StyledProperty<IBrush?> BeatCursorBrushProperty =
        AlphaTabView.BeatCursorBrushProperty.AddOwner<AlphaTabSurfacePresenter>();

    /// <summary>Defines the <see cref="SelectionBrush"/> property.</summary>
    public static readonly StyledProperty<IBrush?> SelectionBrushProperty =
        AlphaTabView.SelectionBrushProperty.AddOwner<AlphaTabSurfacePresenter>();

    private static readonly Easing LinearEasing = new LinearEasing();

    /// <summary>The hold time in milliseconds without <c>Player.TouchHoldTimeInMilliseconds</c>.</summary>
    private const double DefaultHoldTime = 500;

    /// <summary>The distance a finger or pen may move and still count as resting.</summary>
    private const double TouchSlop = 10;

    private readonly CursorLayer _cursorLayer;
    private readonly Control _beatCursorHost;
    private readonly NotationLayer _notation;
    private readonly Bounds _bounds = new();
    private CompositionCustomVisual? _beatCursor;
    private SurfaceConnection? _connection;
    private PointerPressedEventArgs? _touch;
    private IDisposable? _hold;
    private double _contentWidth;
    private double _contentHeight;
    private (double Start, double Target, double Begin, double Duration, double Width, double Y, double H)? _shownBeat;

    /// <summary>Creates a presenter showing nothing until a view connects an engine.</summary>
    public AlphaTabSurfacePresenter()
    {
        _cursorLayer = new CursorLayer(this);
        _beatCursorHost = new Control { IsHitTestVisible = false };
        _beatCursorHost.AttachedToVisualTree += (_, _) =>
        {
            _beatCursor = null;
            _shownBeat = null;
            UpdateBeatCursor();
        };
        _beatCursorHost.DetachedFromVisualTree += (_, _) => _beatCursor = null;
        _notation = new NotationLayer(this);
        RenderOptions.SetBitmapInterpolationMode(_notation, BitmapInterpolationMode.None);
        VisualChildren.Add(_cursorLayer);
        VisualChildren.Add(_beatCursorHost);
        VisualChildren.Add(_notation);
    }

    /// <summary>
    /// The composition visual of the beat cursor, offset to its position in device independent pixels; <c>null</c>
    /// while the presenter is not in a visual tree.
    /// </summary>
    internal CompositionVisual? BeatCursorVisual => _beatCursor;

    /// <summary>The fill of the bar cursor.</summary>
    public IBrush? BarCursorBrush
    {
        get => GetValue(BarCursorBrushProperty);
        set => SetValue(BarCursorBrushProperty, value);
    }

    /// <summary>The fill of the beat cursor.</summary>
    public IBrush? BeatCursorBrush
    {
        get => GetValue(BeatCursorBrushProperty);
        set => SetValue(BeatCursorBrushProperty, value);
    }

    /// <summary>The fill of the playback range selection.</summary>
    public IBrush? SelectionBrush
    {
        get => GetValue(SelectionBrushProperty);
        set => SetValue(SelectionBrushProperty, value);
    }

    /// <summary>
    /// Shows the models of the surface <paramref name="connection"/> shows and passes the pointer input to it, or
    /// shows nothing for <c>null</c>. The view calls <see cref="OnContentChanged"/> and
    /// <see cref="OnCursorsChanged"/> on every change of the models.
    /// </summary>
    internal void Show(SurfaceConnection? connection)
    {
        EndTouch();
        _connection = connection;
        _shownBeat = null;
        OnContentChanged();
        OnCursorsChanged();
        InvalidateMeasure();
    }

    internal AlphaTabSurface? Surface => _connection?.Surface;

    internal void OnContentChanged()
    {
        var model = Surface?.RenderSurface;
        var width = model?.ContentWidth ?? 0;
        var height = model?.ContentHeight ?? 0;
        if (width != _contentWidth || height != _contentHeight)
        {
            _contentWidth = width;
            _contentHeight = height;
            InvalidateMeasure();
        }

        _notation.InvalidateVisual();
    }

    internal void OnCursorsChanged()
    {
        _cursorLayer.InvalidateVisual();
        UpdateBeatCursor();
    }

    /// <summary>
    /// Places the beat cursor at the target of the transition and moves it there from its position now in a linear
    /// compositor animation of the remaining duration, or at once without transition. An unchanged placement keeps
    /// its animation.
    /// </summary>
    private void UpdateBeatCursor()
    {
        var visual = EnsureBeatCursorVisual();
        if (visual == null)
        {
            _shownBeat = null;
            return;
        }

        var cursors = Surface?.Cursors;
        var now = cursors?.CurrentTime ?? 0;
        if (cursors is not { IsVisible: true } || !cursors.PaintedBeatCursorInto(_bounds, now))
        {
            visual.StopAnimation(nameof(CompositionVisual.Offset));
            visual.Visible = false;
            _shownBeat = null;
            return;
        }

        visual.Visible = true;
        var beat = (cursors.BeatCursorStartX, cursors.BeatCursorTargetX, cursors.BeatCursorTransitionStart,
            cursors.BeatCursorTransitionDuration, _bounds.W, _bounds.Y, _bounds.H);
        if (_shownBeat == beat)
        {
            return;
        }

        _shownBeat = beat;
        visual.Size = new Vector(_bounds.W, _bounds.H);
        visual.SendHandlerMessage(new BrushMessage(BeatCursorBrush?.ToImmutable()));

        var start = new Vector3D(_bounds.X, _bounds.Y, 0);
        var end = cursors.BeatCursorTransitionStart + cursors.BeatCursorTransitionDuration;
        visual.StopAnimation(nameof(CompositionVisual.Offset));
        if (cursors.BeatCursorTransitionDuration <= 0 || end <= now)
        {
            visual.Offset = start;
            return;
        }

        cursors.PaintedBeatCursorInto(_bounds, end);
        var target = new Vector3D(_bounds.X, _bounds.Y, 0);
        visual.Offset = target;
        var animation = visual.Compositor.CreateVector3DKeyFrameAnimation();
        animation.InsertKeyFrame(0f, start, LinearEasing);
        animation.InsertKeyFrame(1f, target, LinearEasing);
        animation.Duration = TimeSpan.FromMilliseconds(end - now);
        visual.StartAnimation(nameof(CompositionVisual.Offset), animation);
    }

    private CompositionCustomVisual? EnsureBeatCursorVisual()
    {
        if (_beatCursor != null)
        {
            return _beatCursor;
        }

        var host = ElementComposition.GetElementVisual(_beatCursorHost);
        if (host == null)
        {
            return null;
        }

        var visual = host.Compositor.CreateCustomVisual(new BeatCursorHandler());
        visual.Visible = false;
        ElementComposition.SetElementChildVisual(_beatCursorHost, visual);
        _beatCursor = visual;
        return visual;
    }

    /// <inheritdoc />
    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)
    {
        base.OnPropertyChanged(change);
        if (change.Property == BeatCursorBrushProperty)
        {
            _beatCursor?.SendHandlerMessage(new BrushMessage(BeatCursorBrush?.ToImmutable()));
        }
        else if (change.Property == BarCursorBrushProperty || change.Property == SelectionBrushProperty)
        {
            _cursorLayer.InvalidateVisual();
        }
    }

    /// <inheritdoc />
    protected override Size MeasureOverride(Size availableSize)
    {
        var size = new Size(_contentWidth, _contentHeight);
        _cursorLayer.Measure(size);
        _beatCursorHost.Measure(size);
        _notation.Measure(size);
        return size;
    }

    /// <inheritdoc />
    protected override Size ArrangeOverride(Size finalSize)
    {
        var bounds = new Rect(finalSize);
        _cursorLayer.Arrange(bounds);
        _beatCursorHost.Arrange(bounds);
        _notation.Arrange(bounds);
        if (_beatCursor == null)
        {
            // the host gets its composition visual only once it is part of a rendered tree
            UpdateBeatCursor();
        }

        return finalSize;
    }

    /// <summary>The whole content area takes pointer input, also where nothing is drawn.</summary>
    public bool HitTest(Point point)
    {
        return new Rect(Bounds.Size).Contains(point);
    }

    /// <inheritdoc />
    protected override void OnPointerPressed(PointerPressedEventArgs e)
    {
        base.OnPointerPressed(e);
        var point = e.GetCurrentPoint(this);
        var connection = _connection;
        if (connection?.Surface == null || connection.IsPointerDown || !point.Properties.IsLeftButtonPressed)
        {
            return;
        }

        if (e.Pointer.Type != PointerType.Mouse)
        {
            // a second finger ends the touch of the first one
            var isFirst = _touch == null;
            EndTouch();
            if (isFirst)
            {
                _touch = e;
                var holdTime = Math.Max(0, connection.Surface.TouchHoldTime(DefaultHoldTime));
                _hold = DispatcherTimer.RunOnce(OnHold, TimeSpan.FromMilliseconds(holdTime), DispatcherPriority.Input);
            }

            return;
        }

        e.Pointer.Capture(this);
        if (connection.PointerDown(point.Position.X, point.Position.Y, e))
        {
            e.Handled = true;
        }
    }

    /// <summary>Starts a selection where the finger or pen rests.</summary>
    private void OnHold()
    {
        if (_touch != null)
        {
            var position = _touch.GetPosition(this);
            _connection?.PointerDown(position.X, position.Y, _touch);
        }
    }

    private void EndTouch()
    {
        _hold?.Dispose();
        _hold = null;
        _touch = null;
    }

    /// <inheritdoc />
    protected override void OnPointerMoved(PointerEventArgs e)
    {
        base.OnPointerMoved(e);
        if (_touch != null)
        {
            if (!ReferenceEquals(e.Pointer, _touch.Pointer))
            {
                return;
            }

            if (_connection is not { IsPointerDown: true })
            {
                if (Point.Distance(e.GetPosition(null), _touch.GetPosition(null)) > TouchSlop)
                {
                    EndTouch();
                }

                return;
            }

            // the scroll viewer would take the pointer and scroll
            e.PreventGestureRecognition();
        }

        var position = e.GetPosition(this);
        _connection?.PointerMove(position.X, position.Y, e);
    }

    /// <inheritdoc />
    protected override void OnPointerReleased(PointerReleasedEventArgs e)
    {
        base.OnPointerReleased(e);
        var position = e.GetPosition(this);
        if (_touch != null)
        {
            if (!ReferenceEquals(e.Pointer, _touch.Pointer))
            {
                return;
            }

            EndTouch();
            if (_connection is { IsPointerDown: false })
            {
                _connection.PointerDown(position.X, position.Y, e);
            }
        }

        _connection?.PointerUp(position.X, position.Y, e);
        if (ReferenceEquals(e.Pointer.Captured, this))
        {
            e.Pointer.Capture(null);
        }
    }

    /// <inheritdoc />
    protected override void OnPointerCaptureLost(PointerCaptureLostEventArgs e)
    {
        base.OnPointerCaptureLost(e);
        if (_touch != null && !ReferenceEquals(e.Pointer, _touch.Pointer))
        {
            return;
        }

        EndTouch();
        _connection?.PointerCancel(e);
    }

    private sealed class CursorLayer : Control
    {
        private readonly AlphaTabSurfacePresenter _owner;

        public CursorLayer(AlphaTabSurfacePresenter owner)
        {
            _owner = owner;
            IsHitTestVisible = false;
        }

        public override void Render(DrawingContext context)
        {
            var cursors = _owner.Surface?.Cursors;
            if (cursors is not { IsVisible: true })
            {
                return;
            }

            var bounds = _owner._bounds;
            var selection = _owner.SelectionBrush;
            if (selection != null)
            {
                for (var i = 0; i < (int)cursors.SelectionCount; i++)
                {
                    context.FillRectangle(selection, ToRect(cursors.SelectionInto(i, bounds)));
                }
            }

            if (_owner.BarCursorBrush is { } barBrush && cursors.BarCursorInto(bounds))
            {
                context.FillRectangle(barBrush, ToRect(bounds));
            }
        }
    }

    private sealed class NotationLayer : Control
    {
        private readonly AlphaTabSurfacePresenter _owner;

        public NotationLayer(AlphaTabSurfacePresenter owner)
        {
            _owner = owner;
            IsHitTestVisible = false;
        }

        public override void Render(DrawingContext context)
        {
            var model = _owner.Surface?.RenderSurface;
            if (model == null)
            {
                return;
            }

            for (var i = 0; i < model.Count; i++)
            {
                if (model.ImageAt(i) is not AvaloniaRenderedImage image)
                {
                    continue;
                }

                var bounds = model.BoundsInto(i, _owner._bounds);
                var target = new Rect(new Point(bounds.X, bounds.Y), image.Size);
                if (!model.IsImageStale(i))
                {
                    context.DrawImage(image.Bitmap, image.Source, target);
                    continue;
                }

                // a stale image keeps its size and is cut to the placeholder
                using (context.PushClip(ToRect(bounds)))
                {
                    context.DrawImage(image.Bitmap, image.Source, target);
                }
            }
        }
    }

    private sealed record BrushMessage(IImmutableBrush? Brush);

    /// <summary>Fills the beat cursor visual with its brush on the render thread.</summary>
    private sealed class BeatCursorHandler : CompositionCustomVisualHandler
    {
        private IImmutableBrush? _brush;

        public override void OnMessage(object message)
        {
            _brush = ((BrushMessage)message).Brush;
            Invalidate();
        }

        public override void OnRender(ImmediateDrawingContext drawingContext)
        {
            if (_brush != null)
            {
                var size = EffectiveSize;
                drawingContext.FillRectangle(_brush, new Rect(0, 0, size.X, size.Y));
            }
        }
    }

    private static Rect ToRect(Bounds rect)
    {
        return new Rect(rect.X, rect.Y, Math.Max(0, rect.W), Math.Max(0, rect.H));
    }
}

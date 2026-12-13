using System;
using Avalonia;
using Avalonia.Animation.Easings;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Rendering;
using Avalonia.Rendering.Composition;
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
/// each transition, three times as wide as placed. Pointer input on the presenter seeks and selects.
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

    private const double BeatCursorWidthFactor = 3;

    private static readonly Easing LinearEasing = new LinearEasing();

    private readonly CursorLayer _cursorLayer;
    private readonly Control _beatCursorHost;
    private readonly NotationLayer _notation;
    private readonly Bounds _bounds = new();
    private CompositionCustomVisual? _beatCursor;
    private AlphaTabSurface? _surface;
    private double _scale = 1;
    private double _contentWidth;
    private double _contentHeight;
    private (double Start, double Target, double Begin, double Duration, double Width, double Y, double H)? _shownBeat;
    private bool _isPointerDown;
    private Point _lastPointer;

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
    /// Shows the models of <paramref name="surface"/> at <paramref name="scale"/> device pixels per
    /// device independent pixel, or nothing for <c>null</c>. The view calls <see cref="OnContentChanged"/> and
    /// <see cref="OnCursorsChanged"/> on every change of the models.
    /// </summary>
    internal void Show(AlphaTabSurface? surface, double scale)
    {
        _surface = surface;
        _scale = scale;
        _isPointerDown = false;
        _shownBeat = null;
        OnContentChanged();
        OnCursorsChanged();
        InvalidateMeasure();
    }

    internal AlphaTabSurface? Surface => _surface;

    internal void OnContentChanged()
    {
        var model = _surface?.RenderSurface;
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

        var cursors = _surface?.Cursors;
        if (cursors is not { IsVisible: true } || !cursors.BeatCursorInto(_bounds))
        {
            visual.StopAnimation(nameof(CompositionVisual.Offset));
            visual.Visible = false;
            _shownBeat = null;
            return;
        }

        visual.Visible = true;
        var width = _bounds.W * BeatCursorWidthFactor;
        var beat = (cursors.BeatCursorStartX, cursors.BeatCursorTargetX, cursors.BeatCursorTransitionStart,
            cursors.BeatCursorTransitionDuration, width, _bounds.Y, _bounds.H);
        if (_shownBeat == beat)
        {
            return;
        }

        _shownBeat = beat;
        var y = _bounds.Y / _scale;
        visual.Size = new Vector(width / _scale, _bounds.H / _scale);
        visual.SendHandlerMessage(new BrushMessage(BeatCursorBrush?.ToImmutable()));

        var now = cursors.CurrentTime;
        var target = new Vector3D((cursors.BeatCursorTargetX - width / 2) / _scale, y, 0);
        visual.StopAnimation(nameof(CompositionVisual.Offset));
        visual.Offset = target;
        var remaining = cursors.BeatCursorTransitionStart + cursors.BeatCursorTransitionDuration - now;
        if (cursors.BeatCursorTransitionDuration <= 0 || remaining <= 0)
        {
            return;
        }

        var start = new Vector3D((cursors.BeatCursorX(now) - width / 2) / _scale, y, 0);
        var animation = visual.Compositor.CreateVector3DKeyFrameAnimation();
        animation.InsertKeyFrame(0f, start, LinearEasing);
        animation.InsertKeyFrame(1f, target, LinearEasing);
        animation.Duration = TimeSpan.FromMilliseconds(remaining);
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
        var size = new Size(_contentWidth / _scale, _contentHeight / _scale);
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
        if (_surface == null || _isPointerDown || !point.Properties.IsLeftButtonPressed)
        {
            return;
        }

        _isPointerDown = true;
        _lastPointer = point.Position;
        e.Pointer.Capture(this);
        if (_surface.PointerDown(point.Position.X * _scale, point.Position.Y * _scale, e))
        {
            e.Handled = true;
        }
    }

    /// <inheritdoc />
    protected override void OnPointerMoved(PointerEventArgs e)
    {
        base.OnPointerMoved(e);
        if (_isPointerDown && _surface != null)
        {
            _lastPointer = e.GetPosition(this);
            _surface.PointerMove(_lastPointer.X * _scale, _lastPointer.Y * _scale, e);
        }
    }

    /// <inheritdoc />
    protected override void OnPointerReleased(PointerReleasedEventArgs e)
    {
        base.OnPointerReleased(e);
        if (_isPointerDown)
        {
            _lastPointer = e.GetPosition(this);
            EndPointer(e);
            e.Pointer.Capture(null);
        }
    }

    /// <inheritdoc />
    protected override void OnPointerCaptureLost(PointerCaptureLostEventArgs e)
    {
        base.OnPointerCaptureLost(e);
        EndPointer(e);
    }

    private void EndPointer(EventArgs nativeEvent)
    {
        if (!_isPointerDown)
        {
            return;
        }

        _isPointerDown = false;
        _surface?.PointerUp(_lastPointer.X * _scale, _lastPointer.Y * _scale, nativeEvent);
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
            var cursors = _owner._surface?.Cursors;
            if (cursors is not { IsVisible: true })
            {
                return;
            }

            var scale = _owner._scale;
            var bounds = _owner._bounds;
            var selection = _owner.SelectionBrush;
            if (selection != null)
            {
                for (var i = 0; i < (int)cursors.SelectionCount; i++)
                {
                    context.FillRectangle(selection, ToRect(cursors.SelectionInto(i, bounds), scale));
                }
            }

            if (_owner.BarCursorBrush is { } barBrush && cursors.BarCursorInto(bounds))
            {
                context.FillRectangle(barBrush, ToRect(bounds, scale));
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
            var model = _owner._surface?.RenderSurface;
            if (model == null)
            {
                return;
            }

            var scale = _owner._scale;
            for (var i = 0; i < model.Count; i++)
            {
                if (model.ImageAt(i) is not WriteableBitmap bitmap)
                {
                    continue;
                }

                var bounds = model.BoundsInto(i, _owner._bounds);
                var size = bitmap.PixelSize;
                var source = new Rect(0, 0, size.Width, size.Height);
                var target = new Rect(bounds.X / scale, bounds.Y / scale, size.Width / scale, size.Height / scale);
                if (!model.IsImageStale(i))
                {
                    context.DrawImage(bitmap, source, target);
                    continue;
                }

                // a stale image keeps its pixel size and is cut to the placeholder
                using (context.PushClip(ToRect(bounds, scale)))
                {
                    context.DrawImage(bitmap, source, target);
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

    private static Rect ToRect(Bounds rect, double scale)
    {
        return new Rect(rect.X / scale, rect.Y / scale, Math.Max(0, rect.W) / scale, Math.Max(0, rect.H) / scale);
    }
}

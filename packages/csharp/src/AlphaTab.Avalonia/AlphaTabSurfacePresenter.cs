using System;
using Avalonia;
using Avalonia.Animation.Easings;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Rendering;
using Avalonia.Rendering.Composition;
using AlphaTab.Platform.CSharp;

namespace AlphaTab.Avalonia;

/// <summary>
/// Draws the rendered partials and the cursors of an engine at their content positions, the
/// <c>PART_Surface</c> of the <see cref="AlphaTabView"/> template. Its desired size is the size of the
/// rendered score.
/// </summary>
/// <remarks>
/// The selection and the cursors are drawn below the notation. The partials are drawn as bitmaps
/// whose draw list is kept by the compositor, so scrolling draws nothing again; the beat cursor moves
/// in a linear compositor animation. Pointer input on the presenter seeks and selects.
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

    private readonly CursorLayer _cursorLayer;
    private readonly Border _beatCursor;
    private readonly NotationLayer _notation;
    private AlphaTabSurface? _surface;
    private Action? _unsubscribeRender;
    private Action? _unsubscribeCursors;
    private double _scale = 1;
    private int _contentWidth;
    private int _contentHeight;
    private TimeSpan _beatCursorAnimation;
    private bool _isPointerDown;
    private Point _lastPointer;

    /// <summary>Creates a presenter showing nothing until a view connects an engine.</summary>
    public AlphaTabSurfacePresenter()
    {
        _cursorLayer = new CursorLayer(this);
        _beatCursor = new Border { IsHitTestVisible = false, IsVisible = false };
        _notation = new NotationLayer(this);
        RenderOptions.SetBitmapInterpolationMode(_notation, BitmapInterpolationMode.None);
        VisualChildren.Add(_cursorLayer);
        VisualChildren.Add(_beatCursor);
        VisualChildren.Add(_notation);
    }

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
    /// device independent pixel, or nothing for <c>null</c>.
    /// </summary>
    internal void Connect(AlphaTabSurface? surface, double scale)
    {
        if (!ReferenceEquals(surface, _surface))
        {
            _unsubscribeRender?.Invoke();
            _unsubscribeCursors?.Invoke();
            _unsubscribeRender = null;
            _unsubscribeCursors = null;
            _surface = surface;
            if (surface != null)
            {
                _unsubscribeRender = surface.RenderSurface.AddChangeListener(OnRenderSurfaceChanged);
                _unsubscribeCursors = surface.Cursors.AddChangeListener(OnCursorsChanged);
            }
        }

        _scale = scale;
        OnRenderSurfaceChanged();
        OnCursorsChanged();
        InvalidateMeasure();
    }

    internal AlphaTabSurface? Surface => _surface;

    private void OnRenderSurfaceChanged()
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

    private void OnCursorsChanged()
    {
        _cursorLayer.InvalidateVisual();
        var cursors = _surface?.Cursors;
        _beatCursor.IsVisible = cursors is { IsVisible: true, HasBeatCursor: true };
        SetBeatCursorAnimation(cursors?.BeatCursorTransitionDuration ?? TimeSpan.Zero);
        InvalidateArrange();
    }

    /// <summary>
    /// Moves the beat cursor to its next arranged position in a linear compositor animation of
    /// <paramref name="duration"/>, or at once for <see cref="TimeSpan.Zero"/>.
    /// </summary>
    private void SetBeatCursorAnimation(TimeSpan duration)
    {
        var visual = ElementComposition.GetElementVisual(_beatCursor);
        if (visual == null)
        {
            return;
        }

        if (duration <= TimeSpan.Zero)
        {
            if (_beatCursorAnimation > TimeSpan.Zero)
            {
                visual.ImplicitAnimations = null;
                _beatCursorAnimation = TimeSpan.Zero;
            }

            return;
        }

        if (duration == _beatCursorAnimation && visual.ImplicitAnimations != null)
        {
            return;
        }

        var compositor = visual.Compositor;
        var offset = compositor.CreateVector3DKeyFrameAnimation();
        offset.Target = "Offset";
        offset.InsertExpressionKeyFrame(1f, "this.FinalValue", new LinearEasing());
        offset.Duration = duration;
        var animations = compositor.CreateImplicitAnimationCollection();
        animations["Offset"] = offset;
        visual.ImplicitAnimations = animations;
        _beatCursorAnimation = duration;
    }

    /// <inheritdoc />
    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)
    {
        base.OnPropertyChanged(change);
        if (change.Property == BeatCursorBrushProperty)
        {
            _beatCursor.Background = BeatCursorBrush;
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
        _beatCursor.Measure(size);
        _notation.Measure(size);
        return size;
    }

    /// <inheritdoc />
    protected override Size ArrangeOverride(Size finalSize)
    {
        var bounds = new Rect(finalSize);
        _cursorLayer.Arrange(bounds);
        _notation.Arrange(bounds);
        var cursors = _surface?.Cursors;
        if (cursors is { HasBeatCursor: true })
        {
            var width = cursors.BeatCursorWidth;
            _beatCursor.Arrange(new Rect(
                (cursors.BeatCursorTargetX - width / 2) / _scale,
                cursors.BeatCursorTop / _scale,
                width / _scale,
                (cursors.BeatCursorBottom - cursors.BeatCursorTop) / _scale));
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
        if (_surface.PointerDown(point.Position.X * _scale, point.Position.Y * _scale))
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
            _surface.PointerMove(_lastPointer.X * _scale, _lastPointer.Y * _scale);
        }
    }

    /// <inheritdoc />
    protected override void OnPointerReleased(PointerReleasedEventArgs e)
    {
        base.OnPointerReleased(e);
        if (_isPointerDown)
        {
            _lastPointer = e.GetPosition(this);
            EndPointer();
            e.Pointer.Capture(null);
        }
    }

    /// <inheritdoc />
    protected override void OnPointerCaptureLost(PointerCaptureLostEventArgs e)
    {
        base.OnPointerCaptureLost(e);
        EndPointer();
    }

    private void EndPointer()
    {
        if (!_isPointerDown)
        {
            return;
        }

        _isPointerDown = false;
        _surface?.PointerUp(_lastPointer.X * _scale, _lastPointer.Y * _scale);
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
            var selection = _owner.SelectionBrush;
            if (selection != null)
            {
                foreach (var block in cursors.Selection)
                {
                    context.FillRectangle(selection, ToRect(block, scale));
                }
            }

            if (cursors.BarCursor is { } bar && _owner.BarCursorBrush is { } barBrush)
            {
                context.FillRectangle(barBrush, ToRect(bar, scale));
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
            model.ForEachVisibleImage((image, bounds) =>
            {
                var bitmap = (WriteableBitmap)image;
                var size = bitmap.PixelSize;
                context.DrawImage(bitmap, new Rect(0, 0, size.Width, size.Height), ToRect(bounds, scale));
            });
        }
    }

    private static Rect ToRect(ContentRect rect, double scale)
    {
        return new Rect(rect.Left / scale, rect.Top / scale, rect.Width / scale, rect.Height / scale);
    }
}

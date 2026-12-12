using System;
using System.Threading;
using Avalonia;
using Avalonia.Animation;
using Avalonia.Animation.Easings;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Rendering;
using Avalonia.Styling;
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
/// whose draw list is kept by the compositor, so scrolling draws nothing again; the beat cursor moves
/// in a linear keyframe animation from the start to the target of each transition, three times as wide as
/// placed. Pointer input on the presenter seeks and selects.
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

    private readonly CursorLayer _cursorLayer;
    private readonly Border _beatCursor;
    private readonly TranslateTransform _beatCursorX = new();
    private readonly NotationLayer _notation;
    private AlphaTabSurface? _surface;
    private double _scale = 1;
    private double _contentWidth;
    private double _contentHeight;
    private (double Start, double Target, double Begin, double Duration, double Width)? _shownBeat;
    private CancellationTokenSource? _beatAnimation;
    private bool _isPointerDown;
    private Point _lastPointer;

    /// <summary>Creates a presenter showing nothing until a view connects an engine.</summary>
    public AlphaTabSurfacePresenter()
    {
        _cursorLayer = new CursorLayer(this);
        _beatCursor = new Border { IsHitTestVisible = false, IsVisible = false, RenderTransform = _beatCursorX };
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
    /// device independent pixel, or nothing for <c>null</c>. The view calls <see cref="OnContentChanged"/> and
    /// <see cref="OnCursorsChanged"/> on every change of the models.
    /// </summary>
    internal void Show(AlphaTabSurface? surface, double scale)
    {
        _surface = surface;
        _scale = scale;
        _isPointerDown = false;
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
        var cursors = _surface?.Cursors;
        _beatCursor.IsVisible = cursors is { IsVisible: true, HasBeatCursor: true };
        UpdateBeatCursorAnimation(cursors);
        InvalidateArrange();
    }

    /// <summary>
    /// Moves the beat cursor from its position now to the target of the transition in a linear animation of the
    /// remaining duration, or at once without transition. An unchanged transition keeps its animation.
    /// </summary>
    private void UpdateBeatCursorAnimation(CursorModel? cursors)
    {
        var placed = cursors?.BeatCursor;
        if (cursors == null || placed == null)
        {
            StopBeatCursorAnimation();
            _shownBeat = null;
            return;
        }

        var width = placed.W * BeatCursorWidthFactor;
        var beat = (cursors.BeatCursorStartX, cursors.BeatCursorTargetX, cursors.BeatCursorTransitionStart,
            cursors.BeatCursorTransitionDuration, width);
        if (_shownBeat == beat)
        {
            return;
        }

        _shownBeat = beat;
        StopBeatCursorAnimation();
        var now = cursors.CurrentTime;
        var target = (cursors.BeatCursorTargetX - width / 2) / _scale;
        _beatCursorX.X = target;
        var remaining = cursors.BeatCursorTransitionStart + cursors.BeatCursorTransitionDuration - now;
        if (cursors.BeatCursorTransitionDuration <= 0 || remaining <= 0)
        {
            return;
        }

        var start = (cursors.BeatCursorX(now) - width / 2) / _scale;
        var animation = new Animation
        {
            Duration = TimeSpan.FromMilliseconds(remaining),
            Easing = new LinearEasing(),
            Children =
            {
                new KeyFrame { Cue = new Cue(0), Setters = { new Setter(TranslateTransform.XProperty, start) } },
                new KeyFrame { Cue = new Cue(1), Setters = { new Setter(TranslateTransform.XProperty, target) } }
            }
        };
        var cancellation = new CancellationTokenSource();
        _beatAnimation = cancellation;
        animation.RunAsync(_beatCursor, cancellation.Token);
    }

    private void StopBeatCursorAnimation()
    {
        var running = _beatAnimation;
        if (running != null)
        {
            _beatAnimation = null;
            running.Cancel();
            running.Dispose();
        }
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
        if (_surface?.Cursors.BeatCursor is { } beat)
        {
            _beatCursor.Arrange(new Rect(0, beat.Y / _scale, beat.W * BeatCursorWidthFactor / _scale,
                beat.H / _scale));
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
            for (var i = 0; i < model.Count; i++)
            {
                if (model.ImageAt(i) is not WriteableBitmap bitmap)
                {
                    continue;
                }

                var bounds = model.BoundsAt(i);
                var size = bitmap.PixelSize;
                // a stale image keeps its pixel size and is cut to the placeholder
                using (context.PushClip(ToRect(bounds, scale)))
                {
                    context.DrawImage(bitmap, new Rect(0, 0, size.Width, size.Height),
                        new Rect(bounds.X / scale, bounds.Y / scale, size.Width / scale, size.Height / scale));
                }
            }
        }
    }

    private static Rect ToRect(Bounds rect, double scale)
    {
        return new Rect(rect.X / scale, rect.Y / scale, Math.Max(0, rect.W) / scale, Math.Max(0, rect.H) / scale);
    }
}

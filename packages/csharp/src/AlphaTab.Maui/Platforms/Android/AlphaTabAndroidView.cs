using System;
using System.Collections.Generic;
using Android.Animation;
using Android.Content;
using Android.Content.Res;
using Android.Graphics;
using Android.Views;
using Android.Views.Animations;
using Android.Widget;
using AlphaTab.Platform.CSharp;
using AndroidX.Core.View;

namespace AlphaTab.Maui.Platforms.Android;

/// <summary>
/// The Android platform view of <see cref="AlphaTabView"/>: a two-dimensional scroller drawing the
/// <see cref="AlphaTabSurface"/> models. Dragging scrolls (cooperating with nested scrolling parents),
/// a tap seeks, and a long press followed by a drag selects a playback range.
/// </summary>
/// <remarks>
/// The view attaches to its surface while it is attached to a window, and re-attaches with the new
/// display density on configuration changes, which MAUI apps handle without recreating the activity.
/// </remarks>
/// <since>1.10.0</since>
public sealed class AlphaTabAndroidView : View, INestedScrollingChild3
{
    private readonly List<Action> _unsubscribe = new();
    private readonly OverScroller _scroller;
    private readonly NestedScrollingChildHelper _nested;
    private readonly GestureDetector _gestures;
    private readonly ScrollPort _port;
    private readonly int[] _consumed = new int[2];
    private readonly int[] _offsetInWindow = new int[2];
    private readonly RectF _rect = new();
    private readonly Paint _barCursorPaint = new();
    private readonly Paint _beatCursorPaint = new();
    private readonly Paint _selectionPaint = new();

    private AlphaTabSurface? _surface;
    private AndroidBitmapAdapter? _bitmaps;
    private ValueAnimator? _scrollAnimationX;
    private ValueAnimator? _scrollAnimationY;
    private bool _isSelecting;

    /// <summary>Creates the view.</summary>
    public AlphaTabAndroidView(Context context) : base(context)
    {
        _scroller = new OverScroller(context);
        _nested = new NestedScrollingChildHelper(this);
        _gestures = new GestureDetector(context, new GestureListener(this));
        _port = new ScrollPort(this);
        NestedScrollingEnabled = true;
        HorizontalScrollBarEnabled = true;
        VerticalScrollBarEnabled = true;
        SetWillNotDraw(false);
    }

    /// <summary>
    /// Whether the engine handles the pointer down of a tap: mouse-down events of the engine raised now
    /// count as clicks, those of a long-press selection do not.
    /// </summary>
    internal bool IsTapping { get; private set; }

    internal void SetCursorColors(Color bar, Color beat, Color selection)
    {
        _barCursorPaint.Color = bar;
        _beatCursorPaint.Color = beat;
        _selectionPaint.Color = selection;
        Invalidate();
    }

    /// <summary>Shows <paramref name="surface"/>, or nothing for <c>null</c>.</summary>
    internal void Bind(AlphaTabSurface? surface, AndroidBitmapAdapter? bitmaps)
    {
        if (ReferenceEquals(_surface, surface))
        {
            return;
        }

        Disconnect();
        _surface = surface;
        _bitmaps = bitmaps;
        if (surface != null && IsAttachedToWindow)
        {
            Connect(surface);
        }

        Invalidate();
    }

    private float Density => Resources?.DisplayMetrics?.Density ?? 1f;

    private void Connect(AlphaTabSurface surface)
    {
        _unsubscribe.Add(surface.RenderSurface.AddChangeListener(OnContentChanged));
        _unsubscribe.Add(surface.Cursors.AddChangeListener(PostInvalidateOnAnimation));
        surface.Attach(_port, Density);
        OnContentChanged();
    }

    private void Disconnect()
    {
        if (_unsubscribe.Count == 0)
        {
            return;
        }

        foreach (var u in _unsubscribe)
        {
            u();
        }

        _unsubscribe.Clear();
        StopScrollAnimations();
        _scroller.ForceFinished(true);
        _surface?.Detach(_port);
        _bitmaps?.Trim();
    }

    /// <inheritdoc />
    protected override void OnAttachedToWindow()
    {
        base.OnAttachedToWindow();
        if (_surface != null)
        {
            Connect(_surface);
        }
    }

    /// <inheritdoc />
    protected override void OnDetachedFromWindow()
    {
        Disconnect();
        base.OnDetachedFromWindow();
    }

    /// <inheritdoc />
    protected override void OnConfigurationChanged(Configuration? newConfig)
    {
        base.OnConfigurationChanged(newConfig);
        if (_surface != null && _unsubscribe.Count > 0)
        {
            _surface.Attach(_port, Density);
        }
    }

    /// <inheritdoc />
    protected override void OnSizeChanged(int w, int h, int oldw, int oldh)
    {
        base.OnSizeChanged(w, h, oldw, oldh);
        ScrollClamped(ScrollX, ScrollY);
        if (_unsubscribe.Count > 0)
        {
            _surface?.ViewportChanged();
        }
    }

    /// <inheritdoc />
    protected override void OnScrollChanged(int l, int t, int oldl, int oldt)
    {
        base.OnScrollChanged(l, t, oldl, oldt);
        if (_unsubscribe.Count > 0)
        {
            _surface?.ViewportChanged();
        }
    }

    private void OnContentChanged()
    {
        ScrollClamped(ScrollX, ScrollY);
        PostInvalidateOnAnimation();
    }

    private int ContentWidth => _surface?.RenderSurface.ContentWidth ?? 0;

    private int ContentHeight => _surface?.RenderSurface.ContentHeight ?? 0;

    private int MaxScrollX => Math.Max(0, ContentWidth + PaddingLeft + PaddingRight - Width);

    private int MaxScrollY => Math.Max(0, ContentHeight + PaddingTop + PaddingBottom - Height);

    private void ScrollClamped(int x, int y)
    {
        var cx = Math.Min(Math.Max(0, x), MaxScrollX);
        var cy = Math.Min(Math.Max(0, y), MaxScrollY);
        if (cx != ScrollX || cy != ScrollY)
        {
            ScrollTo(cx, cy);
        }
    }

    private ValueAnimator? AnimateScroll(int from, int to, int durationMs, Action<int> apply)
    {
        if (durationMs <= 0 || from == to)
        {
            apply(to);
            return null;
        }

        var animator = ValueAnimator.OfInt(from, to)!;
        animator.SetDuration(durationMs);
        animator.SetInterpolator(new LinearInterpolator());
        animator.Update += (_, e) => apply((int)e.Animation.AnimatedValue!);
        animator.Start();
        return animator;
    }

    private void StopScrollAnimations()
    {
        _scrollAnimationX?.Cancel();
        _scrollAnimationX = null;
        _scrollAnimationY?.Cancel();
        _scrollAnimationY = null;
    }

    /// <inheritdoc />
    public override void ComputeScroll()
    {
        if (_scroller.ComputeScrollOffset())
        {
            ScrollClamped(_scroller.CurrX, _scroller.CurrY);
            PostInvalidateOnAnimation();
        }
    }

    /// <inheritdoc />
    protected override int ComputeHorizontalScrollRange() => ContentWidth + PaddingLeft + PaddingRight;

    /// <inheritdoc />
    protected override int ComputeHorizontalScrollExtent() => Width;

    /// <inheritdoc />
    protected override int ComputeHorizontalScrollOffset() => ScrollX;

    /// <inheritdoc />
    protected override int ComputeVerticalScrollRange() => ContentHeight + PaddingTop + PaddingBottom;

    /// <inheritdoc />
    protected override int ComputeVerticalScrollExtent() => Height;

    /// <inheritdoc />
    protected override int ComputeVerticalScrollOffset() => ScrollY;

    /// <inheritdoc />
    protected override void OnDraw(Canvas canvas)
    {
        base.OnDraw(canvas);
        var surface = _surface;
        if (surface == null)
        {
            return;
        }

        canvas.Save();
        // the render area extends beyond the viewport, and MAUI layouts do not clip their children
        canvas.ClipRect(ScrollX, ScrollY, ScrollX + Width, ScrollY + Height);
        canvas.Translate(PaddingLeft, PaddingTop);

        // the cursors lie below the notation, which stays crisp on top of the translucent fills
        var cursors = surface.Cursors;
        if (cursors.IsVisible)
        {
            foreach (var s in cursors.Selection)
            {
                canvas.DrawRect(s.Left, s.Top, s.Right, s.Bottom, _selectionPaint);
            }

            if (cursors.BarCursor is { } bar)
            {
                canvas.DrawRect(bar.Left, bar.Top, bar.Right, bar.Bottom, _barCursorPaint);
            }

            if (cursors.HasBeatCursor)
            {
                var now = cursors.CurrentTime;
                var x = cursors.BeatCursorX(now);
                var half = cursors.BeatCursorWidth / 2;
                canvas.DrawRect(x - half, cursors.BeatCursorTop, x + half, cursors.BeatCursorBottom, _beatCursorPaint);
                if (cursors.IsBeatCursorAnimating(now))
                {
                    PostInvalidateOnAnimation();
                }
            }
        }

        surface.RenderSurface.ForEachVisibleImage((image, bounds) =>
        {
            if (image is Bitmap { IsRecycled: false } bitmap)
            {
                _rect.Set(bounds.Left, bounds.Top, bounds.Right, bounds.Bottom);
                canvas.DrawBitmap(bitmap, null, _rect, null);
            }
        });

        canvas.Restore();
    }

    private float ContentX(MotionEvent e) => e.GetX() + ScrollX - PaddingLeft;

    private float ContentY(MotionEvent e) => e.GetY() + ScrollY - PaddingTop;

    /// <inheritdoc />
    public override bool OnTouchEvent(MotionEvent? e)
    {
        if (e == null)
        {
            return false;
        }

        var surface = _unsubscribe.Count > 0 ? _surface : null;
        switch (e.ActionMasked)
        {
            case MotionEventActions.Down:
                _scroller.ForceFinished(true);
                StopScrollAnimations();
                _isSelecting = false;
                StartNestedScroll(ScrollAxis.Horizontal | ScrollAxis.Vertical, ViewCompat.TypeTouch);
                break;
            case MotionEventActions.Move when _isSelecting:
                surface?.PointerMove(ContentX(e), ContentY(e));
                return true;
            case MotionEventActions.Up:
            case MotionEventActions.Cancel:
                StopNestedScroll(ViewCompat.TypeTouch);
                if (_isSelecting)
                {
                    _isSelecting = false;
                    surface?.PointerUp(ContentX(e), ContentY(e));
                    return true;
                }

                break;
        }

        _gestures.OnTouchEvent(e);
        return true;
    }

    private void Tap(MotionEvent e)
    {
        var surface = _unsubscribe.Count > 0 ? _surface : null;
        if (surface == null)
        {
            return;
        }

        IsTapping = true;
        try
        {
            surface.PointerDown(ContentX(e), ContentY(e));
        }
        finally
        {
            IsTapping = false;
        }

        surface.PointerUp(ContentX(e), ContentY(e));
        PerformClick();
    }

    private void StartSelection(MotionEvent e)
    {
        var surface = _unsubscribe.Count > 0 ? _surface : null;
        if (surface == null)
        {
            return;
        }

        StopNestedScroll(ViewCompat.TypeTouch);
        Parent?.RequestDisallowInterceptTouchEvent(true);
        _isSelecting = true;
        surface.PointerDown(ContentX(e), ContentY(e));
    }

    private void DragBy(float distanceX, float distanceY)
    {
        var dx = (int)distanceX;
        var dy = (int)distanceY;
        if (DispatchNestedPreScroll(dx, dy, _consumed, _offsetInWindow, ViewCompat.TypeTouch))
        {
            dx -= _consumed[0];
            dy -= _consumed[1];
        }

        var oldX = ScrollX;
        var oldY = ScrollY;
        ScrollClamped(oldX + dx, oldY + dy);
        var consumedX = ScrollX - oldX;
        var consumedY = ScrollY - oldY;
        if (consumedX != 0 || consumedY != 0)
        {
            Parent?.RequestDisallowInterceptTouchEvent(true);
        }

        _consumed[0] = 0;
        _consumed[1] = 0;
        DispatchNestedScroll(consumedX, consumedY, dx - consumedX, dy - consumedY, _offsetInWindow,
            ViewCompat.TypeTouch, _consumed);
    }

    private void Fling(float velocityX, float velocityY)
    {
        var vx = -velocityX;
        var vy = -velocityY;
        if (DispatchNestedPreFling(vx, vy))
        {
            return;
        }

        var canScroll = MaxScrollX > 0 || MaxScrollY > 0;
        DispatchNestedFling(vx, vy, canScroll);
        if (canScroll)
        {
            _scroller.Fling(ScrollX, ScrollY, (int)vx, (int)vy, 0, MaxScrollX, 0, MaxScrollY);
            PostInvalidateOnAnimation();
        }
    }

    /// <summary>The scroll offsets of the view as the engine sees them.</summary>
    private sealed class ScrollPort : IScrollPort
    {
        private readonly AlphaTabAndroidView _view;

        public ScrollPort(AlphaTabAndroidView view)
        {
            _view = view;
        }

        public int ViewportWidth => _view.Width;
        public int ViewportHeight => _view.Height;
        public int ScrollX => _view.ScrollX;
        public int ScrollY => _view.ScrollY;
        public int ContentLeft => _view.PaddingLeft;
        public int ContentTop => _view.PaddingTop;

        public void ScrollToX(int offset, int durationMs)
        {
            _view._scrollAnimationX?.Cancel();
            _view._scrollAnimationX = _view.AnimateScroll(_view.ScrollX, offset, durationMs,
                x => _view.ScrollClamped(x, _view.ScrollY));
        }

        public void ScrollToY(int offset, int durationMs)
        {
            _view._scrollAnimationY?.Cancel();
            _view._scrollAnimationY = _view.AnimateScroll(_view.ScrollY, offset, durationMs,
                y => _view.ScrollClamped(_view.ScrollX, y));
        }

        public void StopScrolling()
        {
            _view.StopScrollAnimations();
        }
    }

    private sealed class GestureListener : GestureDetector.SimpleOnGestureListener
    {
        private readonly AlphaTabAndroidView _view;

        public GestureListener(AlphaTabAndroidView view)
        {
            _view = view;
        }

        public override bool OnDown(MotionEvent e) => true;

        public override bool OnScroll(MotionEvent? e1, MotionEvent e2, float distanceX, float distanceY)
        {
            _view.DragBy(distanceX, distanceY);
            return true;
        }

        public override bool OnFling(MotionEvent? e1, MotionEvent e2, float velocityX, float velocityY)
        {
            _view.Fling(velocityX, velocityY);
            return true;
        }

        public override bool OnSingleTapConfirmed(MotionEvent e)
        {
            _view.Tap(e);
            return true;
        }

        public override void OnLongPress(MotionEvent e)
        {
            _view.StartSelection(e);
        }
    }

    // INestedScrollingChild3

    /// <inheritdoc />
    public override bool NestedScrollingEnabled
    {
        get => _nested.NestedScrollingEnabled;
        set => _nested.NestedScrollingEnabled = value;
    }

    /// <inheritdoc />
    public override bool StartNestedScroll(ScrollAxis axes) => _nested.StartNestedScroll((int)axes);

    /// <inheritdoc />
    public bool StartNestedScroll(ScrollAxis axes, int type) => _nested.StartNestedScroll((int)axes, type);

    /// <inheritdoc />
    public override void StopNestedScroll() => _nested.StopNestedScroll();

    /// <inheritdoc />
    public void StopNestedScroll(int type) => _nested.StopNestedScroll(type);

    /// <inheritdoc />
    public override bool HasNestedScrollingParent => _nested.HasNestedScrollingParent;

    /// <inheritdoc />
    public bool InvokeHasNestedScrollingParent(int type) => _nested.InvokeHasNestedScrollingParent(type);

    /// <inheritdoc />
    public void DispatchNestedScroll(int dxConsumed, int dyConsumed, int dxUnconsumed, int dyUnconsumed,
        int[]? offsetInWindow, int type, int[]? consumed) =>
        _nested.DispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow, type,
            consumed);

    /// <inheritdoc />
    public bool DispatchNestedScroll(int dxConsumed, int dyConsumed, int dxUnconsumed, int dyUnconsumed,
        int[]? offsetInWindow, int type) =>
        _nested.DispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow, type);

    /// <inheritdoc />
    public override bool DispatchNestedScroll(int dxConsumed, int dyConsumed, int dxUnconsumed,
        int dyUnconsumed, int[]? offsetInWindow) =>
        _nested.DispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow);

    /// <inheritdoc />
    public bool DispatchNestedPreScroll(int dx, int dy, int[]? consumed, int[]? offsetInWindow, int type) =>
        _nested.DispatchNestedPreScroll(dx, dy, consumed, offsetInWindow, type);

    /// <inheritdoc />
    public override bool DispatchNestedPreScroll(int dx, int dy, int[]? consumed, int[]? offsetInWindow) =>
        _nested.DispatchNestedPreScroll(dx, dy, consumed, offsetInWindow);

    /// <inheritdoc />
    public override bool DispatchNestedFling(float velocityX, float velocityY, bool consumed) =>
        _nested.DispatchNestedFling(velocityX, velocityY, consumed);

    /// <inheritdoc />
    public override bool DispatchNestedPreFling(float velocityX, float velocityY) =>
        _nested.DispatchNestedPreFling(velocityX, velocityY);
}

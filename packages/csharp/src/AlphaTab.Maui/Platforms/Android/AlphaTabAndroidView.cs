using System;
using System.Collections.Generic;
using Android.Animation;
using Android.Content;
using Android.Content.Res;
using Android.Graphics;
using Android.OS;
using Android.Views;
using Android.Views.Animations;
using Android.Widget;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Hosted;
using AlphaTab.Rendering.Utils;
using AndroidX.Core.View;

namespace AlphaTab.Maui.Platforms.Android;

/// <summary>
/// The Android platform view of <see cref="AlphaTabView"/>: a two-dimensional scroller drawing the
/// models of the surface of its API object. Dragging scrolls (cooperating with nested scrolling parents),
/// a tap seeks, and a long press followed by a drag selects a playback range.
/// </summary>
/// <remarks>
/// The view attaches to its surface while it is attached to a window, and re-attaches with the new
/// display density on configuration changes, which MAUI apps handle without recreating the activity.
/// </remarks>
/// <since>1.10.0</since>
public sealed class AlphaTabAndroidView : View, INestedScrollingChild3
{
    private readonly AndroidBitmapAdapter _bitmaps = new();
    private readonly SurfaceConnection _connection;
    private readonly OverScroller _scroller;
    private readonly NestedScrollingChildHelper _nested;
    private readonly GestureDetector _gestures;
    private readonly Java.Lang.Runnable _hold;
    private readonly ScrollPort _port;
    private readonly int[] _consumed = new int[2];
    private readonly int[] _offsetInWindow = new int[2];
    private readonly RectF _rect = new();
    private readonly Bounds _bounds = new();
    private readonly Paint _barCursorPaint = new();
    private readonly Paint _beatCursorPaint = new();
    private readonly Paint _selectionPaint = new();

    private AlphaTabSurface? _surface;
    private float _touchX;
    private float _touchY;
    private ValueAnimator? _scrollAnimationX;
    private ValueAnimator? _scrollAnimationY;

    /// <summary>Creates the view.</summary>
    public AlphaTabAndroidView(Context context) : base(context)
    {
        _scroller = new OverScroller(context);
        _nested = new NestedScrollingChildHelper(this);
        // the time of the long press of the detector cannot be changed
        _gestures = new GestureDetector(context, new GestureListener(this)) { IsLongpressEnabled = false };
        _hold = new Java.Lang.Runnable(StartSelection);
        _port = new ScrollPort(this);
        _connection = new SurfaceConnection(_port, _bitmaps)
        {
            Connected = OnConnected,
            ContentChanged = (_, _) => OnContentChanged(),
            CursorsChanged = _ => PostInvalidateOnAnimation(),
            Disconnected = OnDisconnected
        };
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
    internal void Bind(AlphaTabSurface? surface)
    {
        if (ReferenceEquals(_surface, surface))
        {
            return;
        }

        Disconnect();
        _surface = surface;
        if (surface != null && IsAttachedToWindow)
        {
            _connection.Connect(surface, Density);
        }

        Invalidate();
    }

    /// <summary>The surface this view shows, <c>null</c> while detached or after another host took it.</summary>
    internal AlphaTabSurface? ShownSurface => _connection.Surface;

    private float Density => Resources?.DisplayMetrics?.Density ?? 1f;

    private void Disconnect()
    {
        _connection.Disconnect();
    }

    private void OnConnected()
    {
        OnContentChanged();
    }

    private void OnDisconnected()
    {
        StopScrollAnimations();
        _scroller.ForceFinished(true);
        _bitmaps.Trim();
        Invalidate();
    }

    /// <inheritdoc />
    protected override void OnAttachedToWindow()
    {
        base.OnAttachedToWindow();
        if (_surface != null)
        {
            _connection.Connect(_surface, Density);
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
        _connection.Rescale(Density);
    }

    /// <inheritdoc />
    protected override void OnSizeChanged(int w, int h, int oldw, int oldh)
    {
        base.OnSizeChanged(w, h, oldw, oldh);
        ScrollClamped(ScrollX, ScrollY);
        _connection.ViewportChanged();
    }

    /// <inheritdoc />
    protected override void OnScrollChanged(int l, int t, int oldl, int oldt)
    {
        base.OnScrollChanged(l, t, oldl, oldt);
        _connection.ViewportChanged();
    }

    private void OnContentChanged()
    {
        ScrollClamped(ScrollX, ScrollY);
        PostInvalidateOnAnimation();
    }

    private int ContentWidth => (int)(ShownSurface?.RenderSurface.ContentWidth ?? 0);

    private int ContentHeight => (int)(ShownSurface?.RenderSurface.ContentHeight ?? 0);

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
        // a tween shorter than 10 ms shows no motion
        if (durationMs < 10 || from == to)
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
        var surface = ShownSurface;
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
            for (var i = 0; i < (int)cursors.SelectionCount; i++)
            {
                DrawRect(canvas, cursors.SelectionInto(i, _bounds), _selectionPaint);
            }

            if (cursors.BarCursorInto(_bounds))
            {
                DrawRect(canvas, _bounds, _barCursorPaint);
            }

            var now = cursors.CurrentTime;
            if (cursors.PaintedBeatCursorInto(_bounds, now))
            {
                DrawRect(canvas, _bounds, _beatCursorPaint);
                if (cursors.IsBeatCursorAnimating(now))
                {
                    PostInvalidateOnAnimation();
                }
            }
        }

        var model = surface.RenderSurface;
        for (var i = 0; i < model.Count; i++)
        {
            if (model.ImageAt(i) is not Bitmap { IsRecycled: false } bitmap)
            {
                continue;
            }

            var bounds = model.BoundsInto(i, _bounds);
            _rect.Set((float)bounds.X, (float)bounds.Y, (float)bounds.X + bitmap.Width, (float)bounds.Y + bitmap.Height);
            if (!model.IsImageStale(i))
            {
                canvas.DrawBitmap(bitmap, null, _rect, null);
                continue;
            }

            // a stale image keeps its pixel size and is cut to the placeholder
            canvas.Save();
            canvas.ClipRect((float)bounds.X, (float)bounds.Y, (float)(bounds.X + bounds.W), (float)(bounds.Y + bounds.H));
            canvas.DrawBitmap(bitmap, null, _rect, null);
            canvas.Restore();
        }

        canvas.Restore();
    }

    private void DrawRect(Canvas canvas, Bounds b, Paint paint)
    {
        canvas.DrawRect((float)b.X, (float)b.Y, (float)(b.X + b.W), (float)(b.Y + b.H), paint);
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

        switch (e.ActionMasked)
        {
            case MotionEventActions.Down:
                _scroller.ForceFinished(true);
                StopScrollAnimations();
                StartNestedScroll(ScrollAxis.Horizontal | ScrollAxis.Vertical, ViewCompat.TypeTouch);
                _touchX = e.GetX();
                _touchY = e.GetY();
                RemoveCallbacks(_hold);
                if (ShownSurface is { } surface)
                {
                    PostDelayed(_hold, (long)surface.TouchHoldTime(ViewConfiguration.LongPressTimeout));
                }

                break;
            case MotionEventActions.PointerDown:
                RemoveCallbacks(_hold);
                break;
            case MotionEventActions.Move when _connection.IsPointerDown:
                _connection.PointerMove(ContentX(e), ContentY(e));
                return true;
            case MotionEventActions.Up:
            case MotionEventActions.Cancel:
                RemoveCallbacks(_hold);
                StopNestedScroll(ViewCompat.TypeTouch);
                if (_connection.IsPointerDown)
                {
                    if (e.ActionMasked == MotionEventActions.Up)
                    {
                        _connection.PointerUp(ContentX(e), ContentY(e));
                    }
                    else
                    {
                        _connection.PointerCancel();
                    }

                    return true;
                }

                break;
        }

        _gestures.OnTouchEvent(e);
        return true;
    }

    private void Tap(MotionEvent e)
    {
        if (ShownSurface == null)
        {
            return;
        }

        IsTapping = true;
        try
        {
            _connection.PointerDown(ContentX(e), ContentY(e));
        }
        finally
        {
            IsTapping = false;
        }

        _connection.PointerUp(ContentX(e), ContentY(e));
        PerformClick();
    }

    /// <summary>Starts a selection where the finger or pen rests; the touch is no tap, scroll or fling anymore.</summary>
    private void StartSelection()
    {
        if (ShownSurface == null)
        {
            return;
        }

        var now = SystemClock.UptimeMillis();
        var cancel = MotionEvent.Obtain(now, now, MotionEventActions.Cancel, _touchX, _touchY, 0)!;
        _gestures.OnTouchEvent(cancel);
        StopNestedScroll(ViewCompat.TypeTouch);
        Parent?.RequestDisallowInterceptTouchEvent(true);
        _connection.PointerDown(ContentX(cancel), ContentY(cancel));
        cancel.Recycle();
    }

    private void DragBy(float distanceX, float distanceY)
    {
        RemoveCallbacks(_hold);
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

        public double CoordinateScale => _view.Density;
        public double ViewportWidth => _view.Width;
        public double ViewportHeight => _view.Height;
        public double ScrollX => _view.ScrollX;
        public double ScrollY => _view.ScrollY;
        public double ContentLeft => _view.PaddingLeft;
        public double ContentTop => _view.PaddingTop;

        public void ScrollToX(double offset, double durationMs)
        {
            _view._scrollAnimationX?.Cancel();
            _view._scrollAnimationX = _view.AnimateScroll(_view.ScrollX, (int)Math.Round(offset), (int)durationMs,
                x => _view.ScrollClamped(x, _view.ScrollY));
        }

        public void ScrollToY(double offset, double durationMs)
        {
            _view._scrollAnimationY?.Cancel();
            _view._scrollAnimationY = _view.AnimateScroll(_view.ScrollY, (int)Math.Round(offset), (int)durationMs,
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

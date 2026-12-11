using System;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The part of an engine a host displays: the models to draw, the attachment of the host's
/// <see cref="IScrollPort"/> and the pointer input of the host.
/// </summary>
/// <remarks>
/// An engine outlives its hosts: a host attaches when it is shown and detaches when it goes away, and a
/// later host attaches to the same engine without reloading or re-rendering the score. Only one host is
/// attached at a time; attaching another one takes the engine from the previous host.
///
/// All members are used on the UI thread.
/// </remarks>
/// <since>1.10.0</since>
public sealed class AlphaTabSurface
{
    private readonly Action<Action> _uiInvoke;
    private readonly Action<Action> _uiPost;
    private IScrollPort? _port;
    private int _viewportWidth;
    private int _viewportHeight;

    internal AlphaTabSurface(IRenderImageAdapter images, Action<Action> uiInvoke, Action<Action> uiPost,
        Func<TimeSpan>? clock = null)
    {
        _uiInvoke = uiInvoke;
        _uiPost = uiPost;
        RenderSurface = new RenderSurfaceModel(images);
        Cursors = new CursorModel(clock);
        RootContainer = new HostedRootContainer(this);
        CanvasContainer = new HostedCanvasContainer(this);
        Scale = Environment.HighDpiFactor;
    }

    /// <summary>The rendered partials to draw.</summary>
    public RenderSurfaceModel RenderSurface { get; }

    /// <summary>The cursors and the selection to draw.</summary>
    public CursorModel Cursors { get; }

    /// <summary>Whether a host is attached.</summary>
    public bool IsAttached => _port != null;

    /// <summary>Called after <see cref="Attach"/> changed <c>Environment.HighDpiFactor</c>.</summary>
    internal Action DensityChanged { get; set; } = () => { };

    internal HostedRootContainer RootContainer { get; }
    internal HostedCanvasContainer CanvasContainer { get; }
    internal IScrollPort? Port => _port;

    internal double Scale
    {
        get => RenderSurface.Scale;
        private set
        {
            RenderSurface.Scale = value;
            Cursors.Scale = value;
        }
    }

    /// <summary>
    /// Attaches the host owning <paramref name="port"/>, taking the engine from a previously attached
    /// host. <paramref name="scale"/> is the display scale of the host (device pixels per device
    /// independent pixel); when it differs from the scale of the last render it becomes
    /// <c>Environment.HighDpiFactor</c> and the score is rendered again. Attaching the attached
    /// port again applies a new scale.
    /// </summary>
    public void Attach(IScrollPort port, double scale)
    {
        var previous = _port;
        if (previous != null && !ReferenceEquals(previous, port))
        {
            Detach(previous);
        }

        _port = port;
        if (scale > 0 && scale != Environment.HighDpiFactor)
        {
            Environment.HighDpiFactor = scale;
            Scale = scale;
            DensityChanged();
        }
        else
        {
            Scale = Environment.HighDpiFactor;
        }

        ViewportChanged();
    }

    /// <summary>
    /// Detaches the host owning <paramref name="port"/> and releases the images drawn by it. Does nothing
    /// when another host took the engine in the meantime.
    /// </summary>
    public void Detach(IScrollPort port)
    {
        if (_port == null || !ReferenceEquals(_port, port))
        {
            return;
        }

        port.StopScrolling();
        _port = null;
        RenderSurface.ClearViewport();
    }

    /// <summary>Detaches whichever host is attached.</summary>
    internal void DetachAny()
    {
        if (_port != null)
        {
            Detach(_port);
        }
    }

    /// <summary>
    /// Tells the engine that the viewport size or the scroll offsets of the attached host changed.
    /// </summary>
    public void ViewportChanged()
    {
        var port = _port;
        if (port == null)
        {
            return;
        }

        var width = port.ViewportWidth;
        var height = port.ViewportHeight;
        if (width != _viewportWidth || height != _viewportHeight)
        {
            _viewportWidth = width;
            _viewportHeight = height;
            RootContainer.RaiseResize();
        }

        if (RootContainer.IsVisible)
        {
            RootContainer.RaiseBecameVisible();
        }

        RenderSurface.SetViewport(
            port.ScrollX - port.ContentLeft,
            port.ScrollY - port.ContentTop,
            width,
            height
        );
    }

    /// <summary>
    /// A pointer went down at the given content position (device pixels). This starts a seek-to-click or
    /// a playback range selection, depending on the player settings. Every <see cref="PointerDown"/> must
    /// be followed by exactly one <see cref="PointerUp"/>.
    /// </summary>
    /// <returns>Whether the engine handles the gesture (the default of the host is prevented).</returns>
    public bool PointerDown(double x, double y)
    {
        var args = new HostedMouseEventArgs(x / Scale, y / Scale, this);
        ((EventEmitterOfT<IMouseEventArgs>)CanvasContainer.MouseDown).Trigger(args);
        return args.DefaultPrevented;
    }

    /// <summary>The pointer of the current gesture moved to the given content position (device pixels).</summary>
    public void PointerMove(double x, double y)
    {
        ((EventEmitterOfT<IMouseEventArgs>)CanvasContainer.MouseMove)
            .Trigger(new HostedMouseEventArgs(x / Scale, y / Scale, this));
    }

    /// <summary>The pointer of the current gesture went up at the given content position (device pixels).</summary>
    public void PointerUp(double x, double y)
    {
        ((EventEmitterOfT<IMouseEventArgs>)CanvasContainer.MouseUp)
            .Trigger(new HostedMouseEventArgs(x / Scale, y / Scale, this));
    }

    internal IContainer CreateCursorWrapper()
    {
        return new HostedContainer();
    }

    internal IContainer CreateBarCursor()
    {
        return new DelegatingContainer
        {
            OnBounds = (x, y, w, h) => _uiInvoke(() => Cursors.PlaceBarCursor(x, y, w, h))
        };
    }

    internal IContainer CreateBeatCursor()
    {
        return new DelegatingContainer
        {
            OnBounds = (x, y, w, h) => _uiInvoke(() => Cursors.PlaceBeatCursor(x, y, w, h)),
            OnTransitionToX = (duration, x) => _uiInvoke(() => Cursors.TransitionBeatCursorTo(duration, x)),
            OnStopAnimation = () => _uiInvoke(Cursors.StopBeatCursor)
        };
    }

    internal IContainer CreateSelectionWrapper()
    {
        return new DelegatingContainer
        {
            OnAppendChild = child =>
            {
                var b = ((HostedContainer)child).Bounds;
                var x = b[0];
                var y = b[1];
                var w = b[2];
                var h = b[3];
                _uiInvoke(() => Cursors.AddSelection(x, y, w, h));
            },
            OnClear = () => _uiInvoke(Cursors.ClearSelection)
        };
    }

    internal IContainer CreateSelectionElement()
    {
        return new HostedContainer();
    }

    /// <summary>The container alphaTab sees as its root: the viewport of the attached host.</summary>
    internal sealed class HostedRootContainer : HostedContainer
    {
        private readonly AlphaTabSurface _surface;
        private EventEmitter _becameVisible = new();

        public HostedRootContainer(AlphaTabSurface surface)
        {
            _surface = surface;
            RootContainerBecameVisible = new BecameVisibleEmitter(this);
        }

        /// <summary>Calls a listener at once if the root is visible, otherwise once when it becomes visible.</summary>
        public IEventEmitter RootContainerBecameVisible { get; }

        public void RaiseResize()
        {
            ((EventEmitter)Resize).Trigger();
        }

        /// <summary>Calls the listeners waiting for visibility once and forgets them.</summary>
        public void RaiseBecameVisible()
        {
            var listeners = _becameVisible;
            _becameVisible = new EventEmitter();
            listeners.Trigger();
        }

        public override double Width
        {
            get => _surface._viewportWidth / _surface.Scale;
            set { }
        }

        public override double Height
        {
            get => _surface._viewportHeight / _surface.Scale;
            set { }
        }

        public override bool IsVisible => _surface._port != null && _surface._viewportWidth > 0;

        public override double ScrollLeft
        {
            get => (_surface._port?.ScrollX ?? 0) / _surface.Scale;
            set
            {
                var offset = (int)(value * _surface.Scale);
                _surface._uiInvoke(() => _surface._port?.ScrollToX(offset, 0));
            }
        }

        public override double ScrollTop
        {
            get => (_surface._port?.ScrollY ?? 0) / _surface.Scale;
            set
            {
                var offset = (int)(value * _surface.Scale);
                _surface._uiInvoke(() => _surface._port?.ScrollToY(offset, 0));
            }
        }

        public double ContentLeft => (_surface._port?.ContentLeft ?? 0) / _surface.Scale;

        public double ContentTop => (_surface._port?.ContentTop ?? 0) / _surface.Scale;

        private sealed class BecameVisibleEmitter : IEventEmitter
        {
            private readonly HostedRootContainer _root;

            public BecameVisibleEmitter(HostedRootContainer root)
            {
                _root = root;
            }

            public Action On(Action value)
            {
                if (_root.IsVisible)
                {
                    value();
                    return () => { };
                }

                _root._becameVisible.On(value);
                return () => Off(value);
            }

            public void Off(Action value)
            {
                _root._becameVisible.Off(value);
            }
        }
    }

    /// <summary>
    /// The container of the rendered partials, in content space. Its size is the final size of a render
    /// and applies after the partials of that render, which are posted to the UI thread and report the
    /// previous size while a resize is laid out.
    /// </summary>
    internal sealed class HostedCanvasContainer : HostedContainer
    {
        private readonly AlphaTabSurface _surface;
        private double _width;
        private double _height;

        public HostedCanvasContainer(AlphaTabSurface surface)
        {
            _surface = surface;
        }

        public override double Width
        {
            get => _width;
            set
            {
                _width = value;
                PostTotalSize();
            }
        }

        public override double Height
        {
            get => _height;
            set
            {
                _height = value;
                PostTotalSize();
            }
        }

        public override bool IsVisible => _surface.RootContainer.IsVisible;

        private void PostTotalSize()
        {
            _surface._uiPost(() => _surface.RenderSurface.SetTotalSize(_width, _height));
        }
    }
}

/// <summary>
/// A container without a UI element of its own: it remembers its bounds and leaves their display to a
/// model.
/// </summary>
internal class HostedContainer : IContainer
{
    /// <summary>The last bounds passed to <see cref="SetBounds"/>: x, y, width and height.</summary>
    public double[] Bounds { get; } = new double[4];

    public void SetBounds(double x, double y, double w, double h)
    {
        // NaN keeps the previous value, as on the web.
        if (!double.IsNaN(x)) Bounds[0] = x;
        if (!double.IsNaN(y)) Bounds[1] = y;
        if (!double.IsNaN(w)) Bounds[2] = w;
        if (!double.IsNaN(h)) Bounds[3] = h;
        ApplyBounds(Bounds[0], Bounds[1], Bounds[2], Bounds[3]);
    }

    protected virtual void ApplyBounds(double x, double y, double w, double h)
    {
    }

    public virtual double Width { get; set; }
    public virtual double Height { get; set; }
    public virtual bool IsVisible => true;
    public virtual double ScrollLeft { get; set; }
    public virtual double ScrollTop { get; set; }

    public virtual void AppendChild(IContainer child)
    {
    }

    public virtual void StopAnimation()
    {
    }

    public virtual void TransitionToX(double duration, double x)
    {
    }

    public virtual void Clear()
    {
    }

    public IEventEmitter Resize { get; set; } = new EventEmitter();
    public IEventEmitterOfT<IMouseEventArgs> MouseDown { get; set; } = new EventEmitterOfT<IMouseEventArgs>();
    public IEventEmitterOfT<IMouseEventArgs> MouseMove { get; set; } = new EventEmitterOfT<IMouseEventArgs>();
    public IEventEmitterOfT<IMouseEventArgs> MouseUp { get; set; } = new EventEmitterOfT<IMouseEventArgs>();
}

/// <summary>A <see cref="HostedContainer"/> forwarding its bounds, children and animations to a model.</summary>
internal sealed class DelegatingContainer : HostedContainer
{
    public Action<double, double, double, double>? OnBounds { get; set; }
    public Action<double, double>? OnTransitionToX { get; set; }
    public Action? OnStopAnimation { get; set; }
    public Action<IContainer>? OnAppendChild { get; set; }
    public Action? OnClear { get; set; }

    protected override void ApplyBounds(double x, double y, double w, double h)
    {
        OnBounds?.Invoke(x, y, w, h);
    }

    public override void TransitionToX(double duration, double x)
    {
        OnTransitionToX?.Invoke(duration, x);
    }

    public override void StopAnimation()
    {
        OnStopAnimation?.Invoke();
    }

    public override void AppendChild(IContainer child)
    {
        OnAppendChild?.Invoke(child);
    }

    public override void Clear()
    {
        OnClear?.Invoke();
    }
}

/// <summary>A pointer event at a content position given by the host (alphaTab units).</summary>
internal sealed class HostedMouseEventArgs : IMouseEventArgs
{
    private readonly double _x;
    private readonly double _y;
    private readonly AlphaTabSurface _surface;

    public HostedMouseEventArgs(double x, double y, AlphaTabSurface surface)
    {
        _x = x;
        _y = y;
        _surface = surface;
    }

    public bool DefaultPrevented { get; private set; }

    public bool IsLeftMouseButton => true;

    public double GetX(IContainer relativeTo)
    {
        var root = _surface.RootContainer;
        return ReferenceEquals(relativeTo, root) ? _x + root.ContentLeft - root.ScrollLeft : _x;
    }

    public double GetY(IContainer relativeTo)
    {
        var root = _surface.RootContainer;
        return ReferenceEquals(relativeTo, root) ? _y + root.ContentTop - root.ScrollTop : _y;
    }

    public void PreventDefault()
    {
        DefaultPrevented = true;
    }
}

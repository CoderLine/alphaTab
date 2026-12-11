using System;
using System.Collections.Generic;
using AlphaTab.Rendering;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// A rectangle in content space: device pixels, relative to the top left corner of the rendered score.
/// </summary>
/// <since>1.10.0</since>
public readonly record struct ContentRect(float Left, float Top, float Right, float Bottom)
{
    /// <summary>The width of the rectangle.</summary>
    public float Width => Right - Left;

    /// <summary>The height of the rectangle.</summary>
    public float Height => Bottom - Top;

    internal bool Intersects(float left, float top, float right, float bottom)
    {
        return Left < right && left < Right && Top < bottom && top < Bottom;
    }
}

/// <summary>
/// Converts the rendered partials of an engine into the images of a host, implemented by the host.
/// </summary>
/// <remarks>Both members are called on the UI thread.</remarks>
/// <since>1.10.0</since>
public interface IRenderImageAdapter
{
    /// <summary>
    /// Creates the image the host draws for a rendered partial, or <c>null</c> when the host cannot draw
    /// this kind of result.
    /// </summary>
    /// <param name="renderResult">The result of the render engine, e.g. an <c>AlphaSkiaImage</c>. It is
    /// disposed after this call unless it is returned as the image.</param>
    object? Create(object renderResult);

    /// <summary>Frees an image returned by <see cref="Create"/> which is no longer drawn.</summary>
    void Release(object image);
}

internal enum RenderPlaceholderState
{
    LayoutDone,
    RenderRequested,
    RenderDone
}

internal sealed class RenderPlaceholder
{
    public RenderPlaceholder(string resultId, ContentRect bounds)
    {
        ResultId = resultId;
        Bounds = bounds;
    }

    public string ResultId { get; }
    public ContentRect Bounds { get; }
    public RenderPlaceholderState State { get; set; } = RenderPlaceholderState.LayoutDone;
    public object? Image { get; set; }
}

/// <summary>
/// The rendered partials of an engine, as a host displays them.
/// </summary>
/// <remarks>
/// The engine adds a placeholder for every partial once it is laid out. The image of a partial is
/// rendered only while the partial intersects the render area of the attached host: its viewport
/// extended by one viewport width to the left and right and one viewport height above and below, so
/// partials are ready before they scroll into view. The image is released again when the partial
/// leaves that area or the host detaches. A host draws the images from
/// <see cref="ForEachVisibleImage"/> at their content position, shifted by its scroll offsets, and
/// redraws when a listener of <see cref="AddChangeListener"/> is called.
///
/// All members are used on the UI thread.
/// </remarks>
/// <since>1.10.0</since>
public sealed class RenderSurfaceModel
{
    private readonly List<RenderPlaceholder> _placeholders = new();
    private readonly Dictionary<string, RenderPlaceholder> _resultIdToPlaceholder = new();
    private readonly List<Action> _listeners = new();
    private readonly IRenderImageAdapter _images;

    private double _totalWidth;
    private double _totalHeight;
    private double _overflowX;
    private double _overflowY;

    private bool _hasViewport;
    private float _viewportLeft;
    private float _viewportTop;
    private float _viewportRight;
    private float _viewportBottom;

    internal RenderSurfaceModel(IRenderImageAdapter images)
    {
        _images = images;
    }

    /// <summary>Asks the renderer for the partial with the given result id.</summary>
    internal Action<string> RequestRender { get; set; } = _ => { };

    /// <summary>Device pixels per alphaTab unit, applied to partials added after a change.</summary>
    internal double Scale { get; set; } = 1.0;

    /// <summary>
    /// The width of the scrollable content in device pixels: the score plus the overflow some scroll
    /// modes need to scroll the last bars to their scroll offset.
    /// </summary>
    public int ContentWidth => (int)System.Math.Ceiling((_totalWidth + _overflowX) * Scale);

    /// <summary>The height of the scrollable content in device pixels, see <see cref="ContentWidth"/>.</summary>
    public int ContentHeight => (int)System.Math.Ceiling((_totalHeight + _overflowY) * Scale);

    /// <summary>
    /// Registers a listener called after the content size, the placeholders or the images changed.
    /// </summary>
    /// <returns>An action removing the listener again.</returns>
    public Action AddChangeListener(Action listener)
    {
        _listeners.Add(listener);
        return () => _listeners.Remove(listener);
    }

    /// <summary>
    /// Calls <paramref name="action"/> for every image created by the <see cref="IRenderImageAdapter"/>
    /// with its position in content space, in the order the partials were laid out.
    /// </summary>
    public void ForEachVisibleImage(Action<object, ContentRect> action)
    {
        foreach (var p in _placeholders)
        {
            if (p.State == RenderPlaceholderState.RenderDone && p.Image != null)
            {
                action(p.Image, p.Bounds);
            }
        }
    }

    internal int PlaceholderCount => _placeholders.Count;

    /// <summary>The result ids whose partials are rendered and held, in layout order.</summary>
    internal IList<string> RenderedResultIds
    {
        get
        {
            var ids = new List<string>();
            foreach (var p in _placeholders)
            {
                if (p.State == RenderPlaceholderState.RenderDone)
                {
                    ids.Add(p.ResultId);
                }
            }

            return ids;
        }
    }

    internal void Clear()
    {
        foreach (var p in _placeholders)
        {
            Release(p);
        }

        _placeholders.Clear();
        _resultIdToPlaceholder.Clear();
        NotifyChanged();
    }

    internal void Add(RenderFinishedEventArgs result)
    {
        _totalWidth = result.TotalWidth;
        _totalHeight = result.TotalHeight;
        var bounds = new ContentRect(
            (float)(result.X * Scale),
            (float)(result.Y * Scale),
            (float)((result.X + result.Width) * Scale),
            (float)((result.Y + result.Height) * Scale)
        );
        var placeholder = new RenderPlaceholder(result.Id, bounds);
        _placeholders.Add(placeholder);
        _resultIdToPlaceholder[result.Id] = placeholder;
        if (IsInRenderArea(placeholder))
        {
            Request(placeholder);
        }

        NotifyChanged();
    }

    /// <summary>
    /// Takes the rendered partial of <paramref name="result"/>. A result of an unknown placeholder (an
    /// older render) or of one outside the render area is disposed without being converted.
    /// </summary>
    internal void Fill(RenderFinishedEventArgs result)
    {
        var renderResult = result.RenderResult;
        result.RenderResult = null;
        if (!_resultIdToPlaceholder.TryGetValue(result.Id, out var placeholder) || !IsInRenderArea(placeholder))
        {
            (renderResult as IDisposable)?.Dispose();
            if (placeholder != null)
            {
                placeholder.State = RenderPlaceholderState.LayoutDone;
            }

            return;
        }

        object? image = null;
        if (renderResult != null)
        {
            image = _images.Create(renderResult);
            if (!ReferenceEquals(image, renderResult))
            {
                (renderResult as IDisposable)?.Dispose();
            }
        }

        var previous = placeholder.Image;
        if (previous != null && !ReferenceEquals(previous, image))
        {
            _images.Release(previous);
        }

        placeholder.Image = image;
        placeholder.State = RenderPlaceholderState.RenderDone;
        NotifyChanged();
    }

    internal void SetTotalSize(double width, double height)
    {
        if (width != _totalWidth || height != _totalHeight)
        {
            _totalWidth = width;
            _totalHeight = height;
            NotifyChanged();
        }
    }

    internal void SetOverflow(double overflow, bool isVertical)
    {
        if (overflow == 0)
        {
            _overflowX = 0;
            _overflowY = 0;
        }
        else if (isVertical)
        {
            _overflowY = overflow;
        }
        else
        {
            _overflowX = overflow;
        }

        NotifyChanged();
    }

    /// <summary>
    /// Sets the visible part of the content (device pixels): requests the partials coming into the
    /// render area and releases the images of those leaving it.
    /// </summary>
    internal void SetViewport(float left, float top, float width, float height)
    {
        _hasViewport = true;
        _viewportLeft = left;
        _viewportTop = top;
        _viewportRight = left + width;
        _viewportBottom = top + height;

        var changed = false;
        foreach (var p in _placeholders)
        {
            if (IsInRenderArea(p))
            {
                Request(p);
            }
            else if (p.State != RenderPlaceholderState.LayoutDone)
            {
                changed = changed || p.State == RenderPlaceholderState.RenderDone;
                Release(p);
            }
        }

        if (changed)
        {
            NotifyChanged();
        }
    }

    /// <summary>Releases all images; partials are requested again once a viewport is set.</summary>
    internal void ClearViewport()
    {
        _hasViewport = false;
        foreach (var p in _placeholders)
        {
            Release(p);
        }

        NotifyChanged();
    }

    private bool IsInRenderArea(RenderPlaceholder p)
    {
        var width = _viewportRight - _viewportLeft;
        var height = _viewportBottom - _viewportTop;
        return _hasViewport && p.Bounds.Intersects(
            _viewportLeft - width,
            _viewportTop - height,
            _viewportRight + width,
            _viewportBottom + height
        );
    }

    private void Request(RenderPlaceholder p)
    {
        if (p.State == RenderPlaceholderState.LayoutDone)
        {
            p.State = RenderPlaceholderState.RenderRequested;
            RequestRender(p.ResultId);
        }
    }

    private void Release(RenderPlaceholder p)
    {
        var image = p.Image;
        if (image != null)
        {
            _images.Release(image);
            p.Image = null;
        }

        p.State = RenderPlaceholderState.LayoutDone;
    }

    private void NotifyChanged()
    {
        foreach (var l in _listeners.ToArray())
        {
            l();
        }
    }
}

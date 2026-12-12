using System;
using AlphaTab.Platform.Hosted;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The attachment of the host of a .NET control to the surface of an API object: attaches the port, follows the
/// models while attached and tells the control once it no longer shows the surface.
/// </summary>
/// <remarks>
/// The port is the root and the scrolling viewport of the host, in device pixels: the render and the coordinate
/// scale are both the device pixels per device independent pixel. All members are used on the UI thread.
/// </remarks>
internal sealed class SurfaceConnection
{
    private readonly IHostRoot _root;
    private readonly IScrollPort _port;
    private readonly IRenderImageAdapter _images;
    private readonly Action _contentChanged;
    private readonly Action _cursorsChanged;
    private readonly Action _disconnected;
    private Action? _unsubscribe;

    /// <param name="contentChanged">Called on every change of the rendered partials.</param>
    /// <param name="cursorsChanged">Called on every change of the cursors.</param>
    /// <param name="disconnected">Called once the host no longer shows the surface: after <see cref="Disconnect"/>,
    /// when another host took the surface, or when the API object was destroyed.</param>
    public SurfaceConnection(IHostRoot root, IScrollPort port, IRenderImageAdapter images, Action contentChanged,
        Action cursorsChanged, Action disconnected)
    {
        _root = root;
        _port = port;
        _images = images;
        _contentChanged = contentChanged;
        _cursorsChanged = cursorsChanged;
        _disconnected = disconnected;
    }

    /// <summary>The surface the host shows, <c>null</c> while disconnected.</summary>
    public AlphaTabSurface? Surface { get; private set; }

    /// <summary>
    /// Shows <paramref name="surface"/> at <paramref name="scale"/> device pixels per device independent pixel;
    /// connecting the shown surface again applies a new scale. Notifies both listeners afterwards.
    /// </summary>
    public void Connect(AlphaTabSurface surface, double scale)
    {
        if (Surface != null && !ReferenceEquals(Surface, surface))
        {
            Disconnect();
        }

        surface.Attach(_root, _port, _images, scale, scale, OnLost);
        if (Surface == null)
        {
            // after attaching: the release of the images of the previous host is no change of ours
            Surface = surface;
            var unsubscribeContent = surface.RenderSurface.AddChangeListener((_, _) => _contentChanged());
            var unsubscribeCursors = surface.Cursors.AddChangeListener(_ => _cursorsChanged());
            _unsubscribe = () =>
            {
                unsubscribeContent();
                unsubscribeCursors();
            };
        }

        _contentChanged();
        _cursorsChanged();
    }

    /// <summary>Detaches the host; the API object keeps its layout and its score.</summary>
    public void Disconnect()
    {
        var surface = Surface;
        if (surface == null)
        {
            return;
        }

        Release();
        surface.Detach(_port);
        _disconnected();
    }

    private void OnLost()
    {
        Release();
        _disconnected();
    }

    private void Release()
    {
        Surface = null;
        var unsubscribe = _unsubscribe;
        _unsubscribe = null;
        unsubscribe?.Invoke();
    }
}

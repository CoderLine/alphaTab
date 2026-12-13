using System;
using AlphaTab.Platform.Hosted;
using AlphaTab.Rendering;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The image adapter of a .NET control: converts the raw render result into the image the control draws and
/// disposes the raw result unless it is the image itself. Images of placeholders out of view are released at once.
/// </summary>
internal abstract class RenderImageAdapter : IRenderImageAdapter
{
    public object? Create(RenderFinishedEventArgs result)
    {
        var raw = result.RenderResult;
        result.RenderResult = null;
        if (raw == null)
        {
            return null;
        }

        var image = Convert(raw, result.RenderScale);
        if (!ReferenceEquals(image, raw))
        {
            (raw as IDisposable)?.Dispose();
        }

        return image;
    }

    public virtual void Release(object? image)
    {
        (image as IDisposable)?.Dispose();
    }

    /// <summary>
    /// The image to draw for <paramref name="raw"/>, rendered at <paramref name="renderScale"/> pixels per alphaTab
    /// unit, or <c>null</c> when the control cannot draw it.
    /// </summary>
    protected abstract object? Convert(object raw, double renderScale);
}

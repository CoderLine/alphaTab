using Avalonia;
using Avalonia.Media.Imaging;
using Avalonia.Platform;
using AlphaTab.Platform.CSharp;
using AlphaSkiaImage = AlphaTab.Platform.Skia.AlphaSkiaBridge.AlphaSkiaImage;
using SkiaCanvas = AlphaSkia.AlphaSkiaCanvas;
using SkiaColorType = AlphaSkia.AlphaSkiaColorType;

namespace AlphaTab.Avalonia;

/// <summary>
/// Converts the partials of the Skia render engine into premultiplied <see cref="WriteableBitmap"/>s
/// with the pixel layout of alphaSkia, copied once. Other render results (SVG, GDI) are not drawn.
/// </summary>
internal sealed class AvaloniaImageAdapter : RenderImageAdapter
{
    private static readonly Vector Dpi = new(96, 96);

    protected override object? Convert(object raw)
    {
        if (raw is not AlphaSkiaImage skia)
        {
            return null;
        }

        var image = skia.Image;
        var format = SkiaCanvas.ColorType == SkiaColorType.Rgba888 ? PixelFormat.Rgba8888 : PixelFormat.Bgra8888;
        var bitmap = new WriteableBitmap(new PixelSize(image.Width, image.Height), Dpi, format, AlphaFormat.Premul);
        using (var buffer = bitmap.Lock())
        {
            image.ReadPixels(buffer.Address, (ulong)buffer.RowBytes);
        }

        return bitmap;
    }

    public override void Release(object? image)
    {
        (image as WriteableBitmap)?.Dispose();
    }
}

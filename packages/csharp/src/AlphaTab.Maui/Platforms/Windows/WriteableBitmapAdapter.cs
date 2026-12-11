using System;
using System.Runtime.InteropServices;
using AlphaTab.Platform.CSharp;
using Microsoft.UI.Xaml.Media.Imaging;
using WinRT;
using SkiaImage = AlphaTab.Platform.Skia.AlphaSkiaBridge.AlphaSkiaImage;

namespace AlphaTab.Maui.Platforms.Windows;

/// <summary>
/// Converts rendered partials into <see cref="WriteableBitmap"/>s, reading the pixels once into the
/// bitmap's buffer (premultiplied BGRA).
/// </summary>
internal sealed class WriteableBitmapAdapter : IRenderImageAdapter
{
    public object? Create(object renderResult)
    {
        if (renderResult is not SkiaImage { Image: var image } || image.Width <= 0 || image.Height <= 0)
        {
            return null;
        }

        var bitmap = new WriteableBitmap(image.Width, image.Height);
        var buffer = bitmap.PixelBuffer;
        var rowBytes = image.Width * 4;
        var length = (int)buffer.Capacity;
        var pixels = buffer.As<IBufferByteAccess>().Buffer();
        if (!image.ReadPixels(pixels, (ulong)rowBytes, (ulong)length))
        {
            throw new InvalidOperationException("alphaSkia could not read the pixels of a rendered partial.");
        }

        if (AlphaSkia.AlphaSkiaCanvas.ColorType != AlphaSkia.AlphaSkiaColorType.Bgra888)
        {
            SwapRedAndBlue(pixels, length);
        }

        buffer.Length = (uint)length;
        bitmap.Invalidate();
        return bitmap;
    }

    public void Release(object image)
    {
    }

    private static void SwapRedAndBlue(IntPtr pixels, int length)
    {
        var bytes = new byte[length];
        Marshal.Copy(pixels, bytes, 0, length);
        for (var i = 0; i + 3 < length; i += 4)
        {
            (bytes[i], bytes[i + 2]) = (bytes[i + 2], bytes[i]);
        }

        Marshal.Copy(bytes, 0, pixels, length);
    }

    [ComImport]
    [Guid("905a0fef-bc53-11df-8c49-001e4fc686da")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IBufferByteAccess
    {
        IntPtr Buffer();
    }
}

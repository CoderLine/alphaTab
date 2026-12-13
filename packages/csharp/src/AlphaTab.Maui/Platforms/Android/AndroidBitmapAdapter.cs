using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Android.Graphics;
using AlphaTab.Platform.CSharp;
using SkiaImage = AlphaTab.Platform.Skia.AlphaSkiaBridge.AlphaSkiaImage;

namespace AlphaTab.Maui.Platforms.Android;

/// <summary>
/// Converts rendered partials into <see cref="Bitmap"/>s with one copy of the pixels, reusing the bitmaps
/// of evicted partials.
/// </summary>
/// <remarks>
/// Java holds the pixels of a bitmap outside the managed heap, so discarded bitmaps are recycled and
/// disposed instead of being left to the garbage collector.
/// </remarks>
internal sealed class AndroidBitmapAdapter : RenderImageAdapter
{
    /// <summary>Released bitmaps kept for reuse; about the partials of one screen.</summary>
    private const int PoolCapacity = 8;

    private readonly List<Bitmap> _pool = new();

    internal int PooledCount => _pool.Count;

    protected override object? Convert(object raw, double renderScale)
    {
        if (raw is not SkiaImage { Image: var image } || image.Width <= 0 || image.Height <= 0)
        {
            return null;
        }

        var bitmap = TakeFromPool(image.Width, image.Height) ??
                     Bitmap.CreateBitmap(image.Width, image.Height, Bitmap.Config.Argb8888!)!;
        Fill(bitmap, image);
        return bitmap;
    }

    public override void Release(object? image)
    {
        if (image is not Bitmap bitmap)
        {
            return;
        }

        if (_pool.Count < PoolCapacity && !bitmap.IsRecycled)
        {
            _pool.Add(bitmap);
        }
        else
        {
            Discard(bitmap);
        }
    }

    /// <summary>Frees the bitmaps kept for reuse.</summary>
    internal void Trim()
    {
        foreach (var bitmap in _pool)
        {
            Discard(bitmap);
        }

        _pool.Clear();
    }

    private Bitmap? TakeFromPool(int width, int height)
    {
        var bytes = width * height * 4;
        for (var i = 0; i < _pool.Count; i++)
        {
            var bitmap = _pool[i];
            if (bitmap.AllocationByteCount >= bytes)
            {
                _pool.RemoveAt(i);
                bitmap.Reconfigure(width, height, Bitmap.Config.Argb8888!);
                return bitmap;
            }
        }

        return null;
    }

    private static void Fill(Bitmap bitmap, AlphaSkia.AlphaSkiaImage image)
    {
        var rowBytes = bitmap.RowBytes;
        var length = rowBytes * image.Height;
        var pixels = bitmap.LockPixels();
        try
        {
            if (!image.ReadPixels(pixels, (ulong)rowBytes, (ulong)length))
            {
                throw new InvalidOperationException("alphaSkia could not read the pixels of a rendered partial.");
            }

            // ARGB_8888 holds the bytes R, G, B, A in memory: the layout of alphaSkia's Rgba888
            if (AlphaSkia.AlphaSkiaCanvas.ColorType != AlphaSkia.AlphaSkiaColorType.Rgba888)
            {
                SwapRedAndBlue(pixels, length);
            }
        }
        finally
        {
            bitmap.UnlockPixels();
        }
    }

    private static void SwapRedAndBlue(IntPtr pixels, int length)
    {
        var buffer = new byte[length];
        Marshal.Copy(pixels, buffer, 0, length);
        for (var i = 0; i + 3 < length; i += 4)
        {
            (buffer[i], buffer[i + 2]) = (buffer[i + 2], buffer[i]);
        }

        Marshal.Copy(buffer, 0, pixels, length);
    }

    private static void Discard(Bitmap bitmap)
    {
        if (!bitmap.IsRecycled)
        {
            bitmap.Recycle();
        }

        bitmap.Dispose();
    }
}

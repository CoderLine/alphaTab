using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AlphaTab.Platform.Skia.AlphaSkiaBridge;

namespace AlphaTab.Wpf
{
    internal static class AlphaSkiaImageSource
    {
        /// <summary>A frozen copy of <paramref name="imageBridge"/>; its DPI is its render scale, so its size is in device independent pixels.</summary>
        public static BitmapSource Create(AlphaSkiaImage imageBridge, double renderScale)
        {
            var image = imageBridge.Image;
            var dpi = 96 * renderScale;
            var bitmap = new WriteableBitmap(image.Width, image.Height, dpi, dpi, PixelFormats.Pbgra32, null);
            bitmap.Lock();
            // copy
            image.ReadPixels(bitmap.BackBuffer, (ulong)bitmap.BackBufferStride);
            bitmap.AddDirtyRect(new Int32Rect(0, 0, image.Width, image.Height));
            bitmap.Unlock();
            bitmap.Freeze();
            return bitmap;
        }
    }
}

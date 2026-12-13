using System.Drawing;
using System.Drawing.Imaging;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace AlphaTab.Wpf
{
    internal static class GdiImageSource
    {
        /// <summary>A frozen copy of <paramref name="image"/>; its DPI is its render scale, so its size is in device independent pixels.</summary>
        public static BitmapSource Create(Bitmap image, double renderScale)
        {
            var dpi = 96 * renderScale;
            var bitmapData = image.LockBits(new Rectangle(0, 0, image.Width, image.Height),
                ImageLockMode.ReadOnly,
                image.PixelFormat);

            var bitmapSource = BitmapSource.Create(
                bitmapData.Width, bitmapData.Height, dpi, dpi, PixelFormats.Pbgra32, null,
                bitmapData.Scan0, bitmapData.Stride * bitmapData.Height, bitmapData.Stride);

            image.UnlockBits(bitmapData);
            bitmapSource.Freeze();
            return bitmapSource;
        }
    }
}

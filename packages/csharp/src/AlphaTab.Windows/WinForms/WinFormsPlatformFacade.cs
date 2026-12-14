using System;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Shim;
using AlphaTab.Platform.Skia.AlphaSkiaBridge;

namespace AlphaTab.WinForms
{
    /// <summary>
    /// The services of the API objects displayed by the WinForms control: posts to the
    /// <see cref="WindowsFormsSynchronizationContext"/> of the thread creating the API object.
    /// </summary>
    internal sealed class WinFormsPlatformFacade : WindowsPlatformFacade<AlphaTabControl>
    {
        private WinFormsPlatformFacade(SynchronizationContext context)
            : base(action => context.Post(_ => action(), null))
        {
        }

        /// <summary>Creates an API object with <paramref name="settings"/> on the current UI thread.</summary>
        /// <exception cref="InvalidOperationException">The current thread is no UI (STA) thread.</exception>
        public static AlphaTabApiBase<AlphaTabControl> CreateApi(Settings settings)
        {
            if (Thread.CurrentThread.GetApartmentState() != ApartmentState.STA)
            {
                throw new InvalidOperationException(
                    "alphaTab engines for the WinForms control must be created on the UI thread.");
            }

            var context = SynchronizationContext.Current as WindowsFormsSynchronizationContext ??
                          new WindowsFormsSynchronizationContext();
            var platform = new WinFormsPlatformFacade(context);
            return new AlphaTabApiBase<AlphaTabControl>(new PlatformBinding<AlphaTabControl>(platform, _ => settings),
                null!);
        }
    }

    /// <summary>Converts rendered partials into GDI+ bitmaps with premultiplied alpha.</summary>
    internal sealed class WinFormsImageAdapter : RenderImageAdapter
    {
        protected override object? Convert(object raw, double renderScale)
        {
            return raw switch
            {
                AlphaSkiaImage skia => AlphaSkiaUtil.ToBitmap(skia),
                Bitmap gdi => gdi,
                _ => null
            };
        }
    }
}

using System;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Skia.AlphaSkiaBridge;

namespace AlphaTab.WinForms
{
    /// <summary>
    /// The facade of engines displayed by the WinForms control: posts to the
    /// <see cref="WindowsFormsSynchronizationContext"/> of the thread creating the engine.
    /// </summary>
    internal sealed class WinFormsUiFacade : WindowsUiFacade<AlphaTabControl>
    {
        private WinFormsUiFacade(Settings settings, SynchronizationContext context)
            : base(settings, new WinFormsImageAdapter(), action => context.Post(_ => action(), null))
        {
        }

        /// <summary>Creates the facade of an engine on the current UI thread.</summary>
        /// <exception cref="InvalidOperationException">The current thread is no UI (STA) thread.</exception>
        public static WinFormsUiFacade Create(Settings settings)
        {
            if (Thread.CurrentThread.GetApartmentState() != ApartmentState.STA)
            {
                throw new InvalidOperationException(
                    "alphaTab engines for the WinForms control must be created on the UI thread.");
            }

            var context = SynchronizationContext.Current as WindowsFormsSynchronizationContext ??
                          new WindowsFormsSynchronizationContext();
            return new WinFormsUiFacade(settings, context);
        }
    }

    /// <summary>Converts rendered partials into GDI+ bitmaps with premultiplied alpha.</summary>
    internal sealed class WinFormsImageAdapter : IRenderImageAdapter
    {
        public object? Create(object renderResult)
        {
            return renderResult switch
            {
                AlphaSkiaImage skia => AlphaSkiaUtil.ToBitmap(skia),
                Bitmap gdi => gdi,
                _ => null
            };
        }

        public void Release(object image)
        {
            (image as IDisposable)?.Dispose();
        }
    }
}

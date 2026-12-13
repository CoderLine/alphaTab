using System;
using System.IO;
using System.IO.Packaging;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Shim;
using AlphaTab.Platform.Skia.AlphaSkiaBridge;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// The services of the API objects displayed by the WPF control: posts to the dispatcher of the thread
    /// creating the API object and reads <c>pack:</c> URIs and WPF resources.
    /// </summary>
    internal sealed class WpfPlatformFacade : WindowsPlatformFacade<AlphaTab>
    {
        private WpfPlatformFacade(Dispatcher dispatcher) : base(action => dispatcher.BeginInvoke(action))
        {
        }

        /// <summary>Creates an API object with <paramref name="settings"/> on the current UI thread.</summary>
        /// <exception cref="InvalidOperationException">The current thread is no UI (STA) thread.</exception>
        public static AlphaTabApiBase<AlphaTab> CreateApi(Settings settings)
        {
            if (Thread.CurrentThread.GetApartmentState() != ApartmentState.STA)
            {
                throw new InvalidOperationException(
                    "alphaTab engines for the WPF control must be created on the UI thread.");
            }

            var platform = new WpfPlatformFacade(Dispatcher.CurrentDispatcher);
            return new AlphaTabApiBase<AlphaTab>(new PlatformBinding<AlphaTab>(platform, _ => settings), null!);
        }

        /// <summary><c>pack:</c> URIs are WPF resources; relative URIs are app resources or files.</summary>
        protected override Func<CancellationToken, Task<Stream>>? ResolveUri(Uri uri)
        {
            if (uri.IsAbsoluteUri && uri.Scheme == PackUriHelper.UriSchemePack)
            {
                return _ => Task.FromResult(OpenResource(uri) ??
                                            throw new FileNotFoundException($"The resource {uri} does not exist."));
            }

            return base.ResolveUri(uri);
        }

        /// <summary>
        /// Assets are resources of the application (<c>pack://application:,,,/</c>), or files relative to
        /// the directory of the app.
        /// </summary>
        protected override Func<CancellationToken, Task<Stream>>? ResolveAsset(string path)
        {
            var file = base.ResolveAsset(path)!;
            var resource = new Uri(PackUriHelper.UriSchemePack + "://application:,,,/" + path.TrimStart('/', '\\'));
            return token =>
            {
                var stream = Application.ResourceAssembly != null ? OpenResource(resource) : null;
                return stream != null ? Task.FromResult(stream) : file(token);
            };
        }

        private static Stream? OpenResource(Uri uri)
        {
            try
            {
                return Application.GetResourceStream(uri)?.Stream;
            }
            catch (IOException)
            {
                return null;
            }
        }
    }

    /// <summary>Converts rendered partials into frozen bitmaps sized in device independent pixels.</summary>
    internal sealed class WpfImageAdapter : RenderImageAdapter
    {
        protected override object? Convert(object raw, double renderScale)
        {
            return raw switch
            {
                AlphaSkiaImage skia => AlphaSkiaImageSource.Create(skia, renderScale),
                System.Drawing.Bitmap gdi => GdiImageSource.Create(gdi, renderScale),
                _ => null
            };
        }

        public override void Release(object? image)
        {
        }
    }
}

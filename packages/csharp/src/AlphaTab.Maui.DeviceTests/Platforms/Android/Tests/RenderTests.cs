using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Android.Graphics;
using AlphaTab.Importer;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Hosted;
using AlphaTab.Rendering;
using AlphaTab.Rendering.Utils;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using SkiaImage = AlphaTab.Platform.Skia.AlphaSkiaBridge.AlphaSkiaImage;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class RenderTests
{
    [TestMethod]
    public void AlphaSkiaRendersInThisProcess()
    {
        var settings = new Settings();
        settings.Core.Engine = "skia";
        settings.Core.EnableLazyLoading = false;
        var renderer = new ScoreRenderer(settings) { Width = 800 };
        var visible = 0L;
        renderer.PartialRenderFinished.On(e =>
        {
            using var image = (SkiaImage)e.RenderResult!;
            var pixels = image.Image.ReadPixels()!;
            for (var i = 3; i < pixels.Length; i += 4)
            {
                if (pixels[i] != 0)
                {
                    visible++;
                }
            }
        });
        renderer.RenderScore(ScoreLoader.LoadAlphaTex("3.3 5.3 7.3 8.3", settings), new List<double> { 0 });
        Assert.IsTrue(visible > 1000, $"visible pixels: {visible}");
    }

    private static AlphaTabView NewView(int bars)
    {
        var settings = ControlDefaults.CreateSettings();
        settings.Player.PlayerMode = PlayerMode.Disabled;
        return new AlphaTabView { Settings = settings, Source = AlphaTabSource.Tex(Ui.LongTex(bars)) };
    }

    private static int VisibleImages(AlphaTabApi api)
    {
        return LifecycleTests.VisibleImages(api);
    }

    /// <summary>
    /// Waits until the whole score is laid out and the engine placed its cursor, which scrolls to the
    /// start of the song once.
    /// </summary>
    private static async Task WaitForLayout(AlphaTabView view, AlphaTabApi api)
    {
        await Ui.WaitFor(() => api, () => api.Renderer.BoundsLookup?.IsFinished == true &&
                                          api.Surface.RenderSurface.ContentHeight > Ui.PlatformView(view).Height * 4,
            "a long laid out score");
        await Task.Delay(500);
    }

    /// <summary>The bounds of the placeholders showing the image of the current layout.</summary>
    private static List<(double X, double Y, double W, double H)> VisibleBounds(AlphaTabApi api)
    {
        var model = api.Surface.RenderSurface;
        var bounds = new List<(double X, double Y, double W, double H)>();
        for (var i = 0; i < model.Count; i++)
        {
            if (model.ImageAt(i) != null && !model.IsImageStale(i))
            {
                var b = model.BoundsInto(i, new Bounds());
                bounds.Add((b.X, b.Y, b.W, b.H));
            }
        }

        return bounds;
    }

    [TestMethod]
    public async Task RendersVisiblePixels()
    {
        var view = NewView(8);
        await Ui.Show(view);
        await Ui.WaitFor(() => view.Api!, () => VisibleImages(view.Api!) > 0, "rendered partials");
        var painted = await Ui.Run(() =>
        {
            var platformView = Ui.PlatformView(view);
            using var bitmap = Bitmap.CreateBitmap(platformView.Width, platformView.Height, Bitmap.Config.Argb8888!)!;
            using var canvas = new Canvas(bitmap);
            platformView.Draw(canvas);
            var pixels = new int[bitmap.Width * bitmap.Height];
            bitmap.GetPixels(pixels, 0, bitmap.Width, 0, 0, bitmap.Width, bitmap.Height);
            return pixels.Count(p => (uint)p >> 24 != 0);
        });
        Assert.IsTrue(painted > 1000, $"painted pixels: {painted}");
    }

    [TestMethod]
    public async Task DrawsOnlyWithinItsBounds()
    {
        var view = NewView(200);
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await WaitForLayout(view, api);
        await Ui.Run(() =>
        {
            var platformView = Ui.PlatformView(view);
            platformView.ScrollTo(0, platformView.Height);
        });
        await Ui.WaitFor(() => api, () => VisibleBounds(api).Any(b => b.Y < Ui.PlatformView(view).ScrollY),
            "rendered partials above the viewport");

        var outside = await Ui.Run(() =>
        {
            var platformView = Ui.PlatformView(view);
            var width = platformView.Width;
            var height = platformView.Height;
            using var bitmap = Bitmap.CreateBitmap(width, height * 3, Bitmap.Config.Argb8888!)!;
            using var canvas = new Canvas(bitmap);
            // as a parent without clipping, like the MAUI layouts, draws the view: one view height down, shifted by its scroll offsets
            canvas.Translate(-platformView.ScrollX, height - platformView.ScrollY);
            platformView.Draw(canvas);
            var pixels = new int[bitmap.Width * bitmap.Height];
            bitmap.GetPixels(pixels, 0, bitmap.Width, 0, 0, bitmap.Width, bitmap.Height);
            var count = 0;
            for (var i = 0; i < pixels.Length; i++)
            {
                var y = i / width;
                if ((y < height || y >= height * 2) && (uint)pixels[i] >> 24 != 0)
                {
                    count++;
                }
            }

            return count;
        });
        Assert.AreEqual(0, outside, "pixels painted outside the bounds of the view");
    }

    [TestMethod]
    public async Task ScrollingRequestsAndEvictsPartials()
    {
        var view = NewView(200);
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await WaitForLayout(view, api);
        await Ui.WaitFor(() => api, () => VisibleImages(api) > 0, "rendered partials");
        var first = await Ui.Run(() => VisibleBounds(api));

        await Ui.Run(() =>
        {
            // beyond the partials kept within one viewport height around the first viewport
            var platformView = Ui.PlatformView(view);
            platformView.ScrollTo(0, platformView.Height * 4);
        });
        await Ui.WaitFor(() => api, () =>
        {
            var bounds = VisibleBounds(api);
            return bounds.Count > 0 && bounds.All(b => !first.Contains(b));
        }, "partials of the new viewport", () =>
        {
            var platformView = Ui.PlatformView(view);
            return $"scrollY={platformView.ScrollY} viewport={platformView.Width}x{platformView.Height} " +
                   $"content={api.Surface.RenderSurface.ContentWidth}x{api.Surface.RenderSurface.ContentHeight} " +
                   $"first=[{string.Join(";", first)}] now=[{string.Join(";", VisibleBounds(api))}]";
        });
    }

    [TestMethod]
    public async Task FlingKeepsScrolling()
    {
        var view = NewView(200);
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await WaitForLayout(view, api);
        var (x, top, bottom) = await Ui.Run(() =>
        {
            var location = new int[2];
            var platformView = Ui.PlatformView(view);
            platformView.GetLocationOnScreen(location);
            return (location[0] + platformView.Width / 2f, location[1] + platformView.Height * 0.3f,
                location[1] + platformView.Height * 0.7f);
        });
        var distance = bottom - top;
        Input.Swipe(x, bottom, x, top, 60);
        await Task.Delay(1500);
        var scrollY = await Ui.Run(() => Ui.PlatformView(view).ScrollY);
        Assert.IsTrue(scrollY > distance * 1.2, $"scrolled {scrollY} px after a swipe of {distance} px");
    }

    [TestMethod]
    public async Task EngineScrollsAreLinearAndStopOnTouch()
    {
        var view = NewView(200);
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await WaitForLayout(view, api);
        var facade = api.UiFacade;
        var scale = await Ui.Run(() => Ui.PlatformView(view).Resources!.DisplayMetrics!.Density);
        await Ui.Run(() => Ui.PlatformView(view).ScrollTo(0, 100));

        // 300 alphaTab units in 400 ms, sampled on the UI thread
        await Ui.Run(() => facade.ScrollToY(facade.GetScrollContainer(), 400, 400));
        var samples = new List<int>();
        var trace = new List<string>();
        for (var i = 0; i < 40; i++)
        {
            var (offset, content, height) = await Ui.Run(() => (Ui.PlatformView(view).ScrollY,
                api.Surface.RenderSurface.ContentHeight, Ui.PlatformView(view).Height));
            samples.Add(offset);
            trace.Add($"{offset}/{content}/{height}");
            await Task.Delay(15);
        }

        Ui.Report("engine scroll samples scrollY/contentHeight/height: " + string.Join(" ", trace));

        var target = (int)(400 * scale);
        for (var i = 1; i < samples.Count; i++)
        {
            Assert.IsTrue(samples[i] >= samples[i - 1], $"monotonic: {string.Join(",", samples)}");
        }

        Assert.IsTrue(samples[0] >= 100, $"starts at the current offset: {string.Join(",", samples)}");
        Assert.IsTrue(samples.Distinct().Count() > 5, $"animated: {string.Join(",", samples)}");
        Assert.AreEqual(target, samples[^1]);

        await Ui.Run(() => facade.ScrollToY(facade.GetScrollContainer(), 2000, 2000));
        await Task.Delay(200);
        var (x, y) = await Ui.Run(() =>
        {
            var location = new int[2];
            var platformView = Ui.PlatformView(view);
            platformView.GetLocationOnScreen(location);
            return (location[0] + platformView.Width / 2f, location[1] + platformView.Height / 2f);
        });
        var down = Android.OS.SystemClock.UptimeMillis();
        using (var e = Android.Views.MotionEvent.Obtain(down, down, Android.Views.MotionEventActions.Down, x, y, 0)!)
        {
            TestInstrumentation.Current.SendPointerSync(e);
        }

        var stopped = await Ui.Run(() => Ui.PlatformView(view).ScrollY);
        await Task.Delay(300);
        Assert.AreEqual(stopped, await Ui.Run(() => Ui.PlatformView(view).ScrollY), "a touch stops engine scrolls");
        using (var e = Android.Views.MotionEvent.Obtain(down, Android.OS.SystemClock.UptimeMillis(),
                   Android.Views.MotionEventActions.Cancel, x, y, 0)!)
        {
            TestInstrumentation.Current.SendPointerSync(e);
        }
    }
}

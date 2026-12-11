using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Threading.Tasks;
using AlphaTab.Platform.CSharp;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Controls;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Point = Windows.Foundation.Point;
using Window = Microsoft.Maui.Controls.Window;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class WinUITests
{
    private const string Tex = "\\title \"Clicks\" . 3.3.2 5.3.2 7.3.2 8.3.2 | 3.3.2 5.3.2 7.3.2 8.3.2";

    private static AlphaTabView NewView(string tex, PlayerMode mode = PlayerMode.Disabled)
    {
        var settings = ControlDefaults.CreateSettings();
        settings.Player.PlayerMode = mode;
        return new AlphaTabView { Settings = settings, Source = new AlphaTabSource.Tex(tex) };
    }

    private static List<ContentRect> VisibleBounds(AlphaTabApi api)
    {
        var bounds = new List<ContentRect>();
        api.Surface.RenderSurface.ForEachVisibleImage((_, b) => bounds.Add(b));
        return bounds;
    }

    private static async Task<AlphaTabApi> ShowAndRender(AlphaTabView view)
    {
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await Ui.WaitFor(() => api, () => api.Renderer.BoundsLookup?.IsFinished == true &&
                                          LifecycleTests.VisibleImages(api) > 0, "the rendered score");
        // the engine scrolls to its cursor once after the render
        await Task.Delay(500);
        return api;
    }

    [TestMethod]
    public async Task RendersVisiblePixels()
    {
        var view = NewView(Ui.LongTex(8));
        await ShowAndRender(view);
        var painted = await MainThread.InvokeOnMainThreadAsync(async () =>
        {
            var target = new RenderTargetBitmap();
            await target.RenderAsync(Ui.PlatformView(view));
            var pixels = (await target.GetPixelsAsync()).ToArray();
            var count = 0;
            for (var i = 0; i + 3 < pixels.Length; i += 4)
            {
                // dark notation on the transparent canvas
                if (pixels[i + 3] > 128 && pixels[i] < 128 && pixels[i + 1] < 128 && pixels[i + 2] < 128)
                {
                    count++;
                }
            }

            return count;
        });
        Assert.IsTrue(painted > 1000, $"notation pixels: {painted}");
        await Ui.Run(() => Assert.IsTrue(Ui.PlatformView(view).ImageCount > 0));
    }

    [TestMethod]
    public async Task ViewportChangesRequestPartials()
    {
        var view = NewView(Ui.LongTex(200));
        var api = await ShowAndRender(view);
        var first = await Ui.Run(() => VisibleBounds(api));
        await Ui.Run(() =>
        {
            // beyond the partials kept within one viewport height around the first viewport
            var scroll = Ui.PlatformView(view).ScrollView;
            scroll.ScrollTo(0, scroll.ViewportHeight * 4,
                new ScrollingScrollOptions(ScrollingAnimationMode.Disabled, ScrollingSnapPointsMode.Ignore));
        });
        await Ui.WaitFor(() => api, () =>
        {
            var bounds = VisibleBounds(api);
            return bounds.Count > 0 && bounds.All(b => !first.Contains(b));
        }, "partials of the new viewport");
        await Ui.Run(() => Assert.AreEqual(VisibleBounds(api).Count, Ui.PlatformView(view).ImageCount,
            "one image per loaded partial"));
    }

    [TestMethod]
    public async Task EngineScrollToIsLinearWithoutJumps()
    {
        var view = NewView(Ui.LongTex(200));
        var api = await ShowAndRender(view);
        var samples = new List<double>();
        var done = new TaskCompletionSource();
        await Ui.Run(() =>
        {
            var scroll = Ui.PlatformView(view).ScrollView;
            scroll.ScrollTo(0, 100, new ScrollingScrollOptions(ScrollingAnimationMode.Disabled, ScrollingSnapPointsMode.Ignore));
        });
        await Ui.Idle();
        var started = DateTime.UtcNow;
        await Ui.Run(() =>
        {
            var scroll = Ui.PlatformView(view).ScrollView;
            void OnFrame(object? sender, object e)
            {
                samples.Add(scroll.VerticalOffset);
                if (DateTime.UtcNow - started > TimeSpan.FromMilliseconds(1200))
                {
                    CompositionTarget.Rendering -= OnFrame;
                    done.TrySetResult();
                }
            }

            CompositionTarget.Rendering += OnFrame;
            api.UiFacade.ScrollToY(api.UiFacade.GetScrollContainer(), 600, 600);
        });
        await done.Task.WaitAsync(Ui.Timeout);
        Ui.Report("engine scroll samples: " + string.Join(" ", samples.Select(s => s.ToString("F0"))));
        Assert.IsTrue(samples.Min() >= 99.5, $"never below the start: {string.Join(",", samples)}");
        for (var i = 1; i < samples.Count; i++)
        {
            Assert.IsTrue(samples[i] >= samples[i - 1] - 0.5, $"monotonic: {string.Join(",", samples)}");
        }

        Assert.IsTrue(samples.Distinct().Count() > 5, $"animated: {string.Join(",", samples)}");
        Assert.AreEqual(600, samples[^1], 1, "reaches the target");
    }

    [DllImport("user32.dll")]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll")]
    private static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);

    [DllImport("user32.dll")]
    private static extern bool ClientToScreen(IntPtr hWnd, ref NativePoint point);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [StructLayout(LayoutKind.Sequential)]
    private struct NativePoint
    {
        public int X;
        public int Y;
    }

    [TestMethod]
    public async Task MousePressReachesBeatMouseDown()
    {
        var view = NewView(Tex, PlayerMode.EnabledSynthesizer);
        var clicked = new TaskCompletionSource<Model.Beat>();
        view.BeatClicked += (_, beat) => clicked.TrySetResult(beat);
        var api = await ShowAndRender(view);
        var mouseDown = new TaskCompletionSource<Model.Beat>();
        await Ui.Run(() => api.BeatMouseDown.On(beat => mouseDown.TrySetResult(beat)));
        var (x, y, expected) = await Ui.Run(() =>
        {
            var beat = api.Score!.Tracks[0].Staves[0].Bars[0].Voices[0].Beats[2];
            var bounds = api.Renderer.BoundsLookup!.FindBeat(beat)!.VisualBounds;
            var platformView = Ui.PlatformView(view);
            var scale = platformView.XamlRoot!.RasterizationScale;
            // alphaTab units are device independent pixels of the content canvas
            var client = platformView.ContentCanvas.TransformToVisual(null)
                .TransformPoint(new Point(bounds.X + bounds.W / 2, bounds.Y + bounds.H / 2));
            var window = (Microsoft.UI.Xaml.Window)Ui.Window.Handler!.PlatformView!;
            var hwnd = WinRT.Interop.WindowNative.GetWindowHandle(window);
            SetForegroundWindow(hwnd);
            var point = new NativePoint { X = (int)(client.X * scale), Y = (int)(client.Y * scale) };
            ClientToScreen(hwnd, ref point);
            return (point.X, point.Y, beat);
        });
        SetCursorPos(x, y);
        mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
        mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
        Assert.AreSame(expected, await mouseDown.Task.WaitAsync(Ui.Timeout));
        Assert.AreSame(expected, await clicked.Task.WaitAsync(Ui.Timeout), "a mouse press counts as a click");
    }

    private static async Task<Window> OpenWindow(AlphaTabView view)
    {
        var window = await Ui.Run(() =>
        {
            var w = new Window(new ContentPage { Content = view });
            Microsoft.Maui.Controls.Application.Current!.OpenWindow(w);
            return w;
        });
        return window;
    }

    [TestMethod]
    public async Task ClosingTheWindowDestroysTheOwnedEngine()
    {
        var view = await Ui.Run(() => NewView(Ui.LongTex(8)));
        var window = await OpenWindow(view);
        await Ui.WaitFor(() => view.Api!, () => LifecycleTests.VisibleImages(view.Api!) > 0, "the rendered score");
        var owned = await Ui.Run(() => view.Api!);
        await Ui.Run(() => Microsoft.Maui.Controls.Application.Current!.CloseWindow(window));
        await Ui.Idle();
        await Ui.Run(() =>
        {
            Assert.IsTrue(owned.IsDestroyed);
            Assert.IsNull(view.Api);
        });
    }

    [TestMethod]
    public async Task ClosingTheWindowKeepsAnInjectedEngine()
    {
        var api = await Ui.Run(() =>
        {
            var settings = ControlDefaults.CreateSettings();
            settings.Player.PlayerMode = PlayerMode.Disabled;
            return new AlphaTabApi(settings);
        });
        try
        {
            var view = await Ui.Run(() => new AlphaTabView { Api = api, Source = new AlphaTabSource.Tex(Ui.LongTex(8)) });
            var window = await OpenWindow(view);
            await Ui.WaitFor(() => api, () => LifecycleTests.VisibleImages(api) > 0, "the rendered score");
            await Ui.Run(() => Microsoft.Maui.Controls.Application.Current!.CloseWindow(window));
            await Ui.Idle();
            await Ui.Run(() =>
            {
                Assert.IsFalse(api.IsDestroyed);
                Assert.IsFalse(api.Surface.IsAttached);
                Assert.AreEqual(0, LifecycleTests.VisibleImages(api));
            });
        }
        finally
        {
            await Ui.Run(api.Destroy);
        }
    }

    [TestMethod]
    public async Task PlaysWithCursorsBelowTheNotation()
    {
        var view = new AlphaTabView { Source = new AlphaTabSource.Asset("canon.gp5") };
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await Ui.WaitFor(() => api, () => api.State.IsReadyForPlayback, "readiness for playback");
        await Ui.Run(api.Play);
        await Ui.WaitFor(() => api, () => api.State.PlayerState == Synth.PlayerState.Playing &&
                                          api.State.Position?.CurrentTime > 3000, "3 s of playback");
        await MainThread.InvokeOnMainThreadAsync(async () =>
        {
            var target = new RenderTargetBitmap();
            await target.RenderAsync((Microsoft.UI.Xaml.UIElement)Ui.Window.Page!.Handler!.PlatformView!);
            var pixels = (await target.GetPixelsAsync()).ToArray();
            var path = Path.Combine(TestRunner.ResultsDirectory ?? ".", "playback.png");
            await using var file = File.Create(path);
            var encoder = await global::Windows.Graphics.Imaging.BitmapEncoder.CreateAsync(
                global::Windows.Graphics.Imaging.BitmapEncoder.PngEncoderId, file.AsRandomAccessStream());
            encoder.SetPixelData(global::Windows.Graphics.Imaging.BitmapPixelFormat.Bgra8,
                global::Windows.Graphics.Imaging.BitmapAlphaMode.Premultiplied, (uint)target.PixelWidth,
                (uint)target.PixelHeight, 96, 96, pixels);
            await encoder.FlushAsync();
            var cursors = api.Surface.Cursors;
            Assert.IsTrue(cursors.IsVisible && cursors.HasBeatCursor && cursors.BarCursor != null);
            Ui.Report($"playback position {api.State.Position!.CurrentTime:F0} ms, beat cursor at {cursors.BeatCursorX(cursors.CurrentTime):F0}");
            api.Stop();
        });
    }

    [TestMethod]
    public void AlphaSkiaIsDeployedWithTheApp()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "libalphaskia.dll");
        Assert.IsTrue(File.Exists(path), $"{path} exists");
    }
}

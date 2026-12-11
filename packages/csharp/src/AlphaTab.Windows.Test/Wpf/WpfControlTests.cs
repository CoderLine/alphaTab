using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AlphaTab.Model;
using AlphaTab.Synth;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using WpfControl = AlphaTab.Wpf.AlphaTab;

namespace AlphaTab.Wpf.Test;

[TestClass]
public class WpfControlTests
{
    public TestContext TestContext { get; set; } = null!;

    private readonly List<Window> _windows = new();

    [TestCleanup]
    public void TearDown()
    {
        foreach (var window in _windows)
        {
            window.Close();
        }

        Ui.PumpWpfFor(50);
        Ui.ResetDpi();
    }

    private Window Show(UIElement content, int width = 900, int height = 600, bool onScreen = false)
    {
        var window = new Window
        {
            Width = width,
            Height = height,
            Content = content,
            Background = Brushes.White,
            WindowStyle = WindowStyle.None,
            ResizeMode = ResizeMode.NoResize,
            ShowInTaskbar = false,
            ShowActivated = onScreen,
            Topmost = onScreen,
            WindowStartupLocation = WindowStartupLocation.Manual,
            Left = onScreen ? 0 : -20000,
            Top = 0
        };
        _windows.Add(window);
        window.Show();
        return window;
    }

    private static WpfControl CreateControl(string tex)
    {
        return new WpfControl
        {
            Background = Brushes.White,
            Source = new AlphaTabSource.Tex(tex)
        };
    }

    private static void WaitForPartials(WpfControl control)
    {
        Ui.PumpWpf(() => control.SurfacePartElement is { Images.Count: > 0 }, "rendered partials", describe: () => Describe(control));
    }

    private static string Describe(WpfControl control)
    {
        var api = control.Api;
        if (api == null)
        {
            return "no engine";
        }

        var surface = ((WpfUiFacade)api.UiFacade).Surface;
        var model = surface.RenderSurface;
        var port = control.Port;
        return $"loaded={control.IsLoaded} attached={surface.IsAttached} ours={ReferenceEquals(surface.Port, port)} " +
               $"placeholders={model.PlaceholderCount} rendered={model.RenderedResultIds.Count} " +
               $"content={model.ContentWidth}x{model.ContentHeight} " +
               $"viewport={port?.ViewportWidth}x{port?.ViewportHeight} scroll={port?.ScrollX},{port?.ScrollY} " +
               $"contentOrigin={port?.ContentLeft},{port?.ContentTop} images={control.SurfacePartElement?.Images.Count}";
    }

    private static void WaitForPlayer(WpfControl control)
    {
        Ui.PumpWpf(() => control.State?.IsReadyForPlayback == true, "player ready");
    }

    private RenderTargetBitmap Capture(FrameworkElement element, string name)
    {
        element.UpdateLayout();
        var dpi = VisualTreeHelper.GetDpi(element);
        var bitmap = new RenderTargetBitmap((int)System.Math.Ceiling(element.ActualWidth * dpi.DpiScaleX),
            (int)System.Math.Ceiling(element.ActualHeight * dpi.DpiScaleY), dpi.PixelsPerInchX, dpi.PixelsPerInchY,
            PixelFormats.Pbgra32);
        bitmap.Render(element);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bitmap));
        var path = Path.Combine(Ui.OutputDirectory(TestContext), name + ".png");
        using (var file = File.Create(path))
        {
            encoder.Save(file);
        }

        TestContext.WriteLine($"screenshot {path}");
        return bitmap;
    }

    private static Pixels PixelsOf(BitmapSource bitmap)
    {
        var data = new byte[bitmap.PixelWidth * bitmap.PixelHeight * 4];
        bitmap.CopyPixels(data, bitmap.PixelWidth * 4, 0);
        return new Pixels(data, bitmap.PixelWidth, bitmap.PixelHeight);
    }

    /// <summary>The rectangle of a content rect within the captured control, in pixels of the capture.</summary>
    private static Int32Rect InControl(WpfControl control, Platform.CSharp.ContentRect rect, double scale)
    {
        var origin = control.SurfacePartElement!.TranslatePoint(new Point(), control);
        return new Int32Rect((int)(origin.X * scale + rect.Left), (int)(origin.Y * scale + rect.Top),
            (int)rect.Width, (int)rect.Height);
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void RendersPartialsWithCursorAndSelectionBelowTheNotation()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control);
        WaitForPartials(control);
        WaitForPlayer(control);

        var api = control.Api!;
        var masterBars = api.Score!.MasterBars;
        api.PlaybackRange = new PlaybackRange { StartTick = masterBars[0].Start, EndTick = masterBars[1].Start + 10 };
        api.TickPosition = masterBars[2].Start + 10;
        var cursors = control.CursorLayer!;
        Ui.PumpWpf(() => cursors.ShownSelection.Count > 0 && cursors.Canvas.Visibility == Visibility.Visible,
            "selection and cursors");
        Ui.PumpWpfFor(100);

        var surface = ((WpfUiFacade)api.UiFacade).Surface;
        var bar = surface.Cursors.BarCursor!.Value;
        var selection = surface.Cursors.Selection[0];
        var pixels = PixelsOf(Capture(control, "wpf-cursor-selection"));
        var barRect = InControl(control, bar, control.Port!.Scale);
        var selectionRect = InControl(control, selection, control.Port!.Scale);

        var barTinted = pixels.Count(barRect.X, barRect.Y, barRect.Width, barRect.Height, Pixels.IsBarCursorTint);
        var selectionTinted = pixels.Count(selectionRect.X, selectionRect.Y, selectionRect.Width,
            selectionRect.Height, Pixels.IsSelectionTint);
        var ink = pixels.Count(0, 0, pixels.Width, pixels.Height, Pixels.IsInk);
        TestContext.WriteLine($"bar {barRect} tinted={barTinted}; selection {selectionRect} tinted={selectionTinted}; ink={ink}");
        Assert.IsGreaterThan(1000, ink, "notation drawn");
        Assert.IsGreaterThan(barRect.Width * barRect.Height / 4, barTinted, "bar cursor drawn");
        Assert.IsGreaterThan(selectionRect.Width * selectionRect.Height / 4, selectionTinted, "selection drawn");

        // the notation stays black above the cursor
        var inkInBar = pixels.Count(barRect.X, barRect.Y, barRect.Width, barRect.Height, Pixels.IsInk);
        Assert.IsGreaterThan(10, inkInBar, "notation above the bar cursor");
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void LazyRenderingRequestsOnlyVisiblePartialsAndScrollingRequestsMore()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control, 900, 250);
        WaitForPartials(control);
        Ui.PumpWpfFor(200);

        var model = ((WpfUiFacade)control.Api!.UiFacade).Surface.RenderSurface;
        var placeholders = model.PlaceholderCount;
        var before = model.RenderedResultIds.ToList();
        Assert.IsLessThan(placeholders, before.Count, "only visible partials are rendered");

        control.ScrollViewerPartElement!.ScrollToVerticalOffset(control.ScrollViewerPartElement.ScrollableHeight);
        Ui.PumpWpf(() => model.RenderedResultIds.Except(before).Any(), "partials of the new viewport");
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void LayoutWidthExcludesTheVerticalScrollBar()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control, 900, 250);
        WaitForPartials(control);
        Ui.PumpWpfFor(200);

        var sv = control.ScrollViewerPartElement!;
        Assert.AreEqual(Visibility.Visible, sv.ComputedVerticalScrollBarVisibility);
        Assert.AreEqual(sv.ViewportWidth, control.Api!.Renderer.Width, 1, "renderer width is the viewport width");
        Assert.AreEqual(Visibility.Collapsed, sv.ComputedHorizontalScrollBarVisibility, "no horizontal overflow");
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void DpiChangeRendersAgainAtTheNewScale()
    {
        var control = CreateControl(TestScores.Tex);
        var window = Show(control);
        WaitForPartials(control);
        var renders = 0;
        control.Api!.RenderFinished.On(_ => renders++);
        var firstWidth = ((BitmapSource)control.SurfacePartElement!.Images[0]).PixelWidth;

        VisualTreeHelper.SetRootDpi(window, new DpiScale(2, 2));
        Ui.PumpWpf(() => renders > 0 && control.SurfacePartElement.Images.Count > 0 &&
                         ((BitmapSource)control.SurfacePartElement.Images[0]).PixelWidth > firstWidth * 1.5,
            "render at 2x");
        Assert.AreEqual(2, Environment.HighDpiFactor);
        Assert.AreEqual(2, control.Port!.Scale);
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void OwnedEngineIsDestroyedWithTheWindowAndInjectedEngineSurvives()
    {
        var owned = CreateControl(TestScores.Tex);
        var ownedWindow = Show(owned);
        WaitForPartials(owned);
        var ownedApi = owned.Api!;
        Assert.IsTrue(owned.OwnsApi);

        var injectedApi = WpfControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            var injected = new WpfControl { Api = injectedApi, Source = new AlphaTabSource.Tex(TestScores.Tex) };
            var injectedWindow = Show(injected);
            WaitForPartials(injected);
            Assert.IsFalse(injected.OwnsApi);

            ownedWindow.Close();
            injectedWindow.Close();
            Ui.PumpWpfFor(100);

            Assert.IsNull(ownedApi.Score, "owned engine destroyed");
            Assert.IsNull(owned.Api);
            Assert.IsNotNull(injectedApi.Score, "injected engine kept");
            Assert.AreSame(injectedApi, injected.Api);
        }
        finally
        {
            injectedApi.Destroy();
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void InjectedEngineMovesBetweenHostsWithoutReloading()
    {
        var api = WpfControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            var loads = 0;
            api.ScoreLoaded.On(_ => loads++);
            var first = new WpfControl { Api = api, Source = new AlphaTabSource.Tex(TestScores.Tex) };
            var firstWindow = Show(first);
            WaitForPartials(first);

            var second = new WpfControl { Api = api, Source = new AlphaTabSource.Tex(TestScores.Tex) };
            Show(second);
            WaitForPartials(second);
            Ui.PumpWpfFor(100);
            Assert.AreEqual(0, first.SurfacePartElement!.Images.Count, "first host went blank");

            // the host that lost the engine leaving does not detach the new one
            firstWindow.Close();
            Ui.PumpWpfFor(200);
            Assert.IsGreaterThan(0, second.SurfacePartElement!.Images.Count);
            Assert.IsTrue(((WpfUiFacade)api.UiFacade).Surface.IsAttached);
            Assert.AreEqual(1, loads, "the score loaded once");
        }
        finally
        {
            api.Destroy();
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void ScoreIsLaidOutBetweenThePadding()
    {
        var control = CreateControl(TestScores.Tex);
        control.Padding = new Thickness(10);
        Show(control, 700, 300);
        WaitForPartials(control);
        Ui.PumpWpfFor(200);
        var scrollViewer = (ScrollViewer)control.Template.FindName("PART_ScrollViewer", control);
        Assert.IsLessThanOrEqualTo(scrollViewer.ViewportWidth + 0.5, scrollViewer.ExtentWidth,
            $"no horizontal scrolling: extent {scrollViewer.ExtentWidth}, viewport {scrollViewer.ViewportWidth}");
        Assert.AreEqual(scrollViewer.ViewportWidth, control.Api!.Renderer.Width, 1, "the viewport excludes the padding");
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void RecreatedControlsOfAnEngineLoadItsSourceOnce()
    {
        var api = WpfControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            var loads = 0;
            api.ScoreLoaded.On(_ => loads++);
            for (var i = 0; i < 3; i++)
            {
                // the engine is attached before the control gets its source, as with bindings resolved one by one
                var control = new WpfControl { Api = api };
                var window = Show(control);
                Ui.PumpWpfFor(100);
                control.Source = new AlphaTabSource.Tex(TestScores.Tex);
                WaitForPartials(control);
                window.Close();
                Ui.PumpWpfFor(50);
            }

            Assert.AreEqual(1, loads);
        }
        finally
        {
            api.Destroy();
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void TracksAreWrittenBackAndTrackSelectionRendersAgain()
    {
        var control = CreateControl(TestScores.TwoTracks);
        Show(control);
        WaitForPartials(control);
        Assert.AreEqual(1, control.Tracks!.Count());
        Assert.AreEqual(0, control.Tracks!.First().Index);

        control.TrackSelection = TrackSelection.All;
        Ui.PumpWpf(() => control.Tracks!.Count() == 2, "both tracks rendered");

        var score = control.Api!.Score!;
        control.Tracks = new[] { score.Tracks[1] };
        Ui.PumpWpf(() => control.Api.Tracks.Count == 1 && control.Api.Tracks[0].Index == 1, "second track rendered");
    }

    private sealed class EngineViewModel : System.ComponentModel.INotifyPropertyChanged
    {
        private AlphaTabApiBase<WpfControl>? _engine;

        public event System.ComponentModel.PropertyChangedEventHandler? PropertyChanged;

        public AlphaTabApiBase<WpfControl>? Engine
        {
            get => _engine;
            set
            {
                _engine = value;
                PropertyChanged?.Invoke(this, new System.ComponentModel.PropertyChangedEventArgs(nameof(Engine)));
            }
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void BoundApiIsDisplayedAndNoOwnEngineIsCreated()
    {
        var viewModel = new EngineViewModel();
        var control = new WpfControl { Source = new AlphaTabSource.Tex(TestScores.Tex) };
        control.SetBinding(WpfControl.ApiProperty, new System.Windows.Data.Binding(nameof(EngineViewModel.Engine)) { Source = viewModel });
        Show(control);
        Ui.PumpWpfFor(100);
        Assert.IsNull(control.Api, "no own engine while Api is bound");

        var api = WpfControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            viewModel.Engine = api;
            Assert.AreSame(api, control.Api);
            Assert.AreSame(((WpfUiFacade)api.UiFacade).State, control.State);
            WaitForPartials(control);
            Assert.IsFalse(control.OwnsApi);
        }
        finally
        {
            api.Destroy();
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void MarginIsAppliedOnceAndTheAutomationPeerNamesTheSong()
    {
        var control = CreateControl(TestScores.Tex);
        control.Margin = new Thickness(30);
        Show(control);
        WaitForPartials(control);
        var origin = control.ScrollViewerPartElement!.TranslatePoint(new Point(), control);
        Assert.AreEqual(new Point(0, 0), origin, "the template does not apply the margin again");

        var peer = System.Windows.Automation.Peers.UIElementAutomationPeer.CreatePeerForElement(control);
        Assert.AreEqual(System.Windows.Automation.Peers.AutomationControlType.Document, peer.GetAutomationControlType());
        Assert.AreEqual("Windows – alphaTab", peer.GetName());
        Assert.IsNotNull(peer.GetPattern(System.Windows.Automation.Peers.PatternInterface.Scroll));
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void SvgEngineIsRejected()
    {
        var settings = new Settings();
        settings.Core.Engine = "svg";
        var error = Assert.ThrowsExactly<NotSupportedException>(() => WpfControl.CreateApi(settings));
        Assert.AreEqual(ControlDefaults.SvgEngineMessage, error.Message);

        var control = new WpfControl();
        Assert.ThrowsExactly<NotSupportedException>(() =>
        {
            Show(control);
            control.Settings = settings;
        });

        var errors = new List<Exception>();
        control.Api!.Error.On(e => errors.Add(e));
        control.Api.UpdateSettings(s => s.Core.Engine = "svg");
        Ui.PumpWpfFor(50);
        Assert.AreEqual(1, errors.Count);
        Assert.AreEqual(ControlDefaults.SvgEngineMessage, errors[0].Message);
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void TheStateOfACreatedEngineIsTheStateOfItsControls()
    {
        var api = WpfControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            var state = api.GetState();
            var control = new WpfControl { Api = api };
            Assert.AreSame(state, control.State);
        }
        finally
        {
            api.Destroy();
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void ClosingTheWindowStopsAllAlphaTabThreads()
    {
        // warm up: thread pool, GC, DirectSound and the renderer statics
        RunWindowCycle();
        Ui.PumpWpfFor(500);
        var baseline = Ui.ThreadCount();

        for (var i = 0; i < 3; i++)
        {
            RunWindowCycle();
        }

        var deadline = DateTime.UtcNow.AddSeconds(10);
        int count;
        do
        {
            Ui.PumpWpfFor(100);
            count = Ui.ThreadCount();
        } while (count > baseline + 2 && DateTime.UtcNow < deadline);

        TestContext.WriteLine($"threads: baseline={baseline} after 3 window cycles={count}");
        Assert.IsLessThanOrEqualTo(baseline + 2, count, "threads left running after closing windows");
    }

    private void RunWindowCycle()
    {
        var control = CreateControl(TestScores.Tex);
        var window = Show(control);
        WaitForPartials(control);
        WaitForPlayer(control);
        window.Close();
        _windows.Remove(window);
        Ui.PumpWpfFor(50);
    }

    [STATestMethod]
    [TestCategory(Category.Interactive)]
    public void ClickOnAPartialReachesBeatMouseDown()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control, onScreen: true);
        WaitForPartials(control);
        Beat? clicked = null;
        control.Api!.BeatMouseDown.On(b => clicked = b);
        Ui.PumpWpf(() => control.Api.Renderer.BoundsLookup?.IsFinished == true, "bounds");

        var beatBounds = control.Api.Renderer.BoundsLookup!.StaffSystems[0].Bars[0].Bars[0].Beats[1];
        var x = beatBounds.RealBounds.X + beatBounds.RealBounds.W / 2;
        var y = beatBounds.RealBounds.Y + beatBounds.RealBounds.H / 2;
        var screen = control.SurfacePartElement!.PointToScreen(new Point(x, y));
        Ui.Click((int)screen.X, (int)screen.Y);

        Ui.PumpWpf(() => clicked != null, "beatMouseDown");
        Assert.AreSame(beatBounds.Beat, clicked);
    }

    [STATestMethod]
    [TestCategory(Category.Interactive)]
    public void SmoothScrollNeverVisitsOffsetZero()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control, 900, 250, onScreen: true);
        WaitForPartials(control);
        var sv = control.ScrollViewerPartElement!;
        Ui.PumpWpf(() => sv.ScrollableHeight > 300, "scrollable content");

        var port = control.Port!;
        port.ScrollToY(100, 0);
        Ui.PumpWpf(() => System.Math.Abs(sv.VerticalOffset - 100) < 1, "jump");

        var offsets = new List<double>();
        sv.ScrollChanged += (_, e) => offsets.Add(e.VerticalOffset);
        port.ScrollToY(300, 300);
        Ui.PumpWpf(() => !port.IsAnimating, "animation end", 5000);
        Ui.PumpWpfFor(50);
        TestContext.WriteLine($"offsets: {string.Join(", ", offsets.Select(o => o.ToString("0")))}");
        Assert.IsGreaterThan(2, offsets.Count, "animated in steps");
        Assert.IsGreaterThanOrEqualTo(100, offsets.Min());
        Assert.AreEqual(300, sv.VerticalOffset, 1);

        // stopping keeps the reached offset
        offsets.Clear();
        port.ScrollToY(0, 400);
        Ui.PumpWpfFor(150);
        port.StopScrolling();
        Ui.PumpWpfFor(100);
        var stoppedAt = sv.VerticalOffset;
        TestContext.WriteLine($"stopped at {stoppedAt}");
        Assert.IsTrue(stoppedAt > 10 && stoppedAt < 290, $"stopped between start and target, at {stoppedAt}");
    }
}

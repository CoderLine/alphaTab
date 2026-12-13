using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Markup.Xaml.Styling;
using Avalonia.Media;
using Avalonia.VisualTree;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Hosted;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static AlphaTab.Avalonia.Test.TestHelpers;

namespace AlphaTab.Avalonia.Test;

/// <summary>
/// The control in a headless Avalonia session with real Skia drawing: rendering, virtualisation,
/// engine ownership and the cursor animation.
/// </summary>
[TestClass]
public class AlphaTabViewTests
{
    [TestMethod]
    public void TexLoadCapturesNonBlankFrame()
    {
        HeadlessSession.Run(() =>
        {
            var view = new AlphaTabView { Settings = SilentSettings(), Source = AlphaTabSource.Tex(ShortTex) };
            var window = ShowWindow(view);
            HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
            WaitForPartials(view.Api!);

            var frame = Capture(window);
            Assert.IsTrue(frame.DarkPixelCount() > 500, "the notation is drawn");
            window.Close();
        });
    }

    [TestMethod]
    public void ScrollingRequestsNewPartials()
    {
        HeadlessSession.Run(() =>
        {
            var view = new AlphaTabView { Settings = SilentSettings(), Source = AlphaTabSource.Tex(LongTex) };
            var window = ShowWindow(view, 800, 400);
            HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
            var api = view.Api!;
            var rendered = new List<string>();
            api.Renderer.PartialRenderFinished.On(r => rendered.Add(r.Id));
            WaitForPartials(api);
            HeadlessSession.PumpFor(200);
            var initial = api.Surface.RenderSurface.RenderedResultIds().ToList();
            Assert.IsTrue(api.Surface.RenderSurface.Count > initial.Count,
                "partials outside the viewport are not rendered");

            var scrollViewer = view.GetVisualDescendants().OfType<ScrollViewer>().First();
            Assert.IsTrue(scrollViewer.Extent.Height > scrollViewer.Viewport.Height * 2, "the score is taller than the view");
            rendered.Clear();
            scrollViewer.Offset = new Vector(0, scrollViewer.Extent.Height - scrollViewer.Viewport.Height);
            HeadlessSession.PumpUntil(() => rendered.Any(id => !initial.Contains(id)), "partials scrolled into view");
            HeadlessSession.PumpFor(200);

            var afterScroll = api.Surface.RenderSurface.RenderedResultIds();
            Assert.IsFalse(afterScroll.Any(initial.Contains), "partials scrolled out are released");
            window.Close();
        });
    }

    [TestMethod]
    public void TheScoreIsLaidOutBetweenThePadding()
    {
        HeadlessSession.Run(() =>
        {
            var view = new AlphaTabView
            {
                Settings = SilentSettings(), Padding = new Thickness(10), Source = AlphaTabSource.Tex(LongTex)
            };
            var window = ShowWindow(view, 800, 400);
            HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
            WaitForPartials(view.Api!);
            HeadlessSession.PumpFor(200);

            var scrollViewer = view.GetVisualDescendants().OfType<ScrollViewer>().First();
            Assert.AreEqual(scrollViewer.Viewport.Width - 20, view.Api!.Renderer.Width, 1);
            Assert.IsTrue(scrollViewer.Extent.Width <= scrollViewer.Viewport.Width + 0.5,
                $"no horizontal scrolling: extent {scrollViewer.Extent}, viewport {scrollViewer.Viewport}");
            window.Close();
        });
    }

    [TestMethod]
    public void ClosingTheWindowDestroysTheOwnedEngine()
    {
        HeadlessSession.Run(() =>
        {
            var view = new AlphaTabView { Settings = SilentSettings(), Source = AlphaTabSource.Tex(ShortTex) };
            var window = ShowWindow(view);
            HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
            var api = view.Api!;
            WaitForPartials(api);
            Assert.IsNotNull(api.Score);

            window.Close();
            HeadlessSession.PumpFor(50);

            Assert.IsNull(view.Api, "the view forgets its destroyed engine");
            Assert.IsNull(view.State);
            Assert.IsNull(api.Score, "the engine is destroyed");
            Assert.IsFalse(api.Surface.IsAttached);
        });
    }

    [TestMethod]
    public void InjectedEngineMovesIntoASecondWindow()
    {
        HeadlessSession.Run(() =>
        {
            var api = new AlphaTabApi(SilentSettings());
            var scoresLoaded = 0;
            api.ScoreLoaded.On(_ => scoresLoaded++);
            var source = AlphaTabSource.Tex(ShortTex);

            var first = new AlphaTabView { Api = api, Source = source };
            var firstWindow = ShowWindow(first);
            WaitForPartials(api, "the first window");
            firstWindow.Close();
            HeadlessSession.PumpFor(50);
            Assert.AreSame(api, first.Api, "an injected engine stays set");
            Assert.IsNotNull(api.Score, "closing the window keeps an injected engine");
            Assert.IsFalse(api.Surface.IsAttached);

            var second = new AlphaTabView { Api = api, Source = source };
            var secondWindow = ShowWindow(second);
            WaitForPartials(api, "the second window");

            Assert.AreEqual(1, scoresLoaded, "the second view shows the loaded score");
            Assert.IsTrue(Capture(secondWindow).DarkPixelCount() > 500, "the second window draws the notation");
            secondWindow.Close();
            api.Destroy();
        });
    }

    [TestMethod]
    public void RecreatedViewsOfAnEngineLoadItsSourceOnce()
    {
        HeadlessSession.Run(() =>
        {
            var api = new AlphaTabApi(SilentSettings());
            var scoresLoaded = 0;
            api.ScoreLoaded.On(_ => scoresLoaded++);
            for (var i = 0; i < 3; i++)
            {
                // the engine is attached before the view gets its source, as with bindings resolved one by one
                var view = new AlphaTabView { Api = api };
                var window = ShowWindow(view);
                HeadlessSession.PumpFor(100);
                view.Source = AlphaTabSource.Tex(ShortTex);
                WaitForPartials(api, $"window {i + 1}");
                window.Close();
                HeadlessSession.PumpFor(50);
            }

            Assert.AreEqual(1, scoresLoaded);
            api.Destroy();
        });
    }

    [TestMethod]
    public void SvgEngineReportsOneError()
    {
        HeadlessSession.Run(() =>
        {
            var settings = SilentSettings();
            settings.Core.Engine = "svg";
            var api = new AlphaTabApi(settings);
            var errors = new List<Exception>();
            api.Error.On(e => errors.Add(e));
            var view = new AlphaTabView { Api = api, Source = AlphaTabSource.Tex(ShortTex) };
            var window = ShowWindow(view);
            HeadlessSession.PumpUntil(() => errors.Count > 0, "the error of the SVG engine");
            HeadlessSession.PumpFor(200);
            Assert.AreEqual(1, errors.Count);
            StringAssert.Contains(errors[0].Message, "\"svg\"");
            Assert.AreEqual(0, api.Surface.RenderSurface.RenderedResultIds().Count);
            window.Close();
            api.Destroy();
        });
    }

    [TestMethod]
    public void TheStateOfAnEngineIsTheStateOfItsViews()
    {
        HeadlessSession.Run(() =>
        {
            var api = new AlphaTabApi(SilentSettings());
            var view = new AlphaTabView { Api = api };
            Assert.AreSame(api.State, api.GetState());
            Assert.AreSame(api.State, view.State);
            api.Destroy();
        });
    }

    [TestMethod]
    public void DetachingAHostThatLostTheEngineKeepsTheNewHost()
    {
        HeadlessSession.Run(() =>
        {
            var api = new AlphaTabApi(SilentSettings());
            var first = new AlphaTabView { Api = api, Source = AlphaTabSource.Tex(ShortTex) };
            var firstWindow = ShowWindow(first);
            WaitForPartials(api, "the first window");

            var second = new AlphaTabView { Api = api };
            var secondWindow = ShowWindow(second);
            HeadlessSession.PumpFor(200);
            WaitForPartials(api, "the second window");

            firstWindow.Content = null;
            firstWindow.Close();
            HeadlessSession.PumpFor(200);

            Assert.IsTrue(api.Surface.IsAttached, "the second view keeps the engine");
            Assert.IsTrue(VisibleImageCount(api) > 0, "the second view keeps its partials");
            Assert.IsTrue(Capture(secondWindow).DarkPixelCount() > 500);
            secondWindow.Close();
            api.Destroy();
        });
    }

    [TestMethod]
    public void WorksWithoutAndWithTheTheme()
    {
        HeadlessSession.Run(() =>
        {
            var plain = new AlphaTabView();
            Assert.AreEqual(Color.FromArgb(191, 64, 64, 255), ((ISolidColorBrush)plain.BeatCursorBrush!).Color);

            var themed = new AlphaTabView { Settings = SilentSettings(), Source = AlphaTabSource.Tex(ShortTex) };
            var window = new Window { Width = 800, Height = 600 };
            window.Resources.MergedDictionaries.Add(new ResourceInclude(new Uri("avares://AlphaTab.Avalonia.Test/"))
            {
                Source = new Uri("avares://AlphaTab.Avalonia/Themes/AlphaTab.axaml")
            });
            window.Content = themed;
            window.Show();
            HeadlessSession.PumpUntil(() => themed.Api != null, "the owned engine");
            WaitForPartials(themed.Api!);

            Assert.IsInstanceOfType<SolidColorBrush>(themed.BeatCursorBrush, "the brushes come from the theme");
            Assert.IsNotNull(themed.Background, "the theme sets the background");
            Assert.IsTrue(Capture(window).DarkPixelCount() > 500, "the themed template draws the notation");
            window.Close();
        });
    }

    [TestMethod]
    public void ForcedRenderTicksDriveTheCursor()
    {
        HeadlessSession.Run(() =>
        {
            var settings = SilentSettings();
            settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
            settings.Player.EnableCursor = true;
            settings.Player.EnableAnimatedBeatCursor = true;
            settings.Player.ScrollMode = ScrollMode.Off;
            var api = new AlphaTabApi(settings, (sink, rate) => new HeadlessDevice(sink, rate));
            var view = new AlphaTabView
            {
                Api = api,
                Source = AlphaTabSource.Tex("\\tempo 30 . C4.1 | D4.1 | E4.1 | F4.1"),
                BeatCursorBrush = Brushes.Red,
                BarCursorBrush = Brushes.Transparent
            };
            var window = ShowWindow(view);
            WaitForPartials(api);
            HeadlessSession.PumpUntil(() => api.IsReadyForPlayback, "the player", 60000);

            api.Play();
            var cursors = api.Surface.Cursors;
            HeadlessSession.PumpUntil(() => cursors.BeatCursorTransitionDuration > 0, "a beat cursor transition");

            static bool IsRed((byte R, byte G, byte B, byte A) p) => p.R > 200 && p.G < 80 && p.B < 80;
            var start = Capture(window).MeanX(IsRed);
            Assert.IsNotNull(start, "the beat cursor is drawn");
            AvaloniaHeadlessPlatform.ForceRenderTimerTick(30);
            HeadlessSession.PumpFor(300);
            AvaloniaHeadlessPlatform.ForceRenderTimerTick(30);
            var moved = Capture(window).MeanX(IsRed);

            Assert.IsNotNull(moved);
            Assert.IsTrue(moved > start + 2, $"the beat cursor moves with the render ticks ({start} -> {moved})");
            api.Stop();
            window.Close();
            api.Destroy();
        });
    }

    [TestMethod]
    public void TheBeatCursorAnimatesOnTheCompositorAndJumpsAtALineWrap()
    {
        HeadlessSession.Run(() =>
        {
            var api = new AlphaTabApi(SilentSettings());
            var view = new AlphaTabView
            {
                Api = api,
                Source = AlphaTabSource.Tex(ShortTex),
                BeatCursorBrush = Brushes.Red,
                BarCursorBrush = Brushes.Transparent,
                SelectionBrush = Brushes.Transparent
            };
            var window = ShowWindow(view);
            WaitForPartials(api);

            static bool IsRed((byte R, byte G, byte B, byte A) p) => p.R > 200 && p.G < 80 && p.B < 80;

            double? Frame()
            {
                AvaloniaHeadlessPlatform.ForceRenderTimerTick(1);
                HeadlessSession.Pump();
                return Capture(window).MeanX(IsRed);
            }

            var cursors = api.Surface.Cursors;
            cursors.Show();
            cursors.SetBeatCursorBounds(50, 20, 2, 60);
            var atStart = Frame();
            Assert.IsNotNull(atStart, "the beat cursor is drawn");

            cursors.SetBeatCursorBounds(300, 20, 2, 60);
            cursors.TransitionToX(1000, 600);
            var begin = Frame();
            AvaloniaHeadlessPlatform.ForceRenderTimerTick(30);
            HeadlessSession.PumpFor(300);
            var moving = Frame();
            Assert.IsNotNull(begin);
            Assert.IsNotNull(moving);
            Assert.IsTrue(begin >= atStart + 240, $"the transition starts at its start ({atStart} -> {begin})");
            Assert.IsTrue(moving > begin + 2 && moving < atStart + 560,
                $"the beat cursor moves towards the target ({begin} -> {moving})");

            // the next system: placed at once, without gliding back from the transition
            cursors.SetBeatCursorBounds(50, 120, 2, 60);
            var wrapped = Frame();
            Assert.IsNotNull(wrapped);
            Assert.AreEqual(atStart!.Value, wrapped!.Value, 1.5, "the beat cursor jumps to the next system");
            Assert.IsNotNull(view.FindDescendantOfType<AlphaTabSurfacePresenter>()!.BeatCursorVisual);

            window.Close();
            api.Destroy();
        });
    }
}

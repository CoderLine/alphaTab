using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Input;
using Avalonia.VisualTree;
using AlphaTab.Model;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static AlphaTab.Avalonia.Test.TestHelpers;

namespace AlphaTab.Avalonia.Test;

/// <summary>Scrolling, display scale and pointer input of the control.</summary>
[TestClass]
public class InteractionTests
{
    [TestMethod]
    public void SmoothScrollingStartsAtTheCurrentOffsetAndYieldsToTheUser()
    {
        HeadlessSession.Run(() =>
        {
            var view = new AlphaTabView { Settings = SilentSettings(), Source = AlphaTabSource.Tex(LongTex) };
            var window = ShowWindow(view, 800, 400);
            HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
            var api = view.Api!;
            WaitForPartials(api);
            var scrollViewer = view.GetVisualDescendants().OfType<ScrollViewer>().First();
            scrollViewer.Offset = new Vector(0, 200);
            HeadlessSession.PumpFor(50);

#pragma warning disable CS0618
            api.UiFacade.ScrollToY(api.UiFacade.GetScrollContainer(), 800, 400);
#pragma warning restore CS0618
            var offsets = new List<double>();
            HeadlessSession.PumpUntil(() =>
            {
                offsets.Add(scrollViewer.Offset.Y);
                return scrollViewer.Offset.Y >= 800;
            }, "the end of the scroll animation", 5000);

            Assert.IsTrue(offsets.All(o => o >= 200 && o <= 800), string.Join(",", offsets));
            Assert.IsTrue(offsets.Zip(offsets.Skip(1)).All(p => p.Second >= p.First), "the offset only grows");
            Assert.IsTrue(offsets.Distinct().Count() >= 4, "the scroll is animated: " + string.Join(",", offsets));

#pragma warning disable CS0618
            api.UiFacade.ScrollToY(api.UiFacade.GetScrollContainer(), 1600, 400);
#pragma warning restore CS0618
            HeadlessSession.Pump();
            HeadlessSession.Pump();
            scrollViewer.Offset = new Vector(0, 100);
            HeadlessSession.PumpFor(600);
            Assert.AreEqual(100, scrollViewer.Offset.Y, "scrolling by the user stops the animation");
            window.Close();
        });
    }

    [TestMethod]
    public void AScalingChangeRendersAtTheNewScale()
    {
        HeadlessSession.Run(() =>
        {
            var view = new AlphaTabView { Settings = SilentSettings(), Source = AlphaTabSource.Tex(ShortTex) };
            var window = ShowWindow(view);
            HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
            var api = view.Api!;
            WaitForPartials(api);
            var width = api.Surface.RenderSurface.ContentWidth;

            window.SetRenderScaling(2);
            HeadlessSession.PumpUntil(() => api.Surface.RenderScale == 2, "the render at scale 2");
            WaitForPartials(api, "the partials at scale 2");

            Assert.AreEqual(width, api.Surface.RenderSurface.ContentWidth, 1,
                "the layout in device independent pixels is kept");
            Assert.IsTrue(Capture(window).DarkPixelCount() > 2000, "the notation is drawn at scale 2");
            window.Close();
        });
    }

    [TestMethod]
    public void AClickOnABeatRaisesBeatClicked()
    {
        HeadlessSession.Run(() =>
        {
            var settings = SilentSettings();
            var api = new AlphaTabApi(settings);
            var clicked = new List<Beat>();
            api.BeatClicked.On(b => clicked.Add(b));
            var view = new AlphaTabView { Api = api, Source = AlphaTabSource.Tex(ShortTex) };
            var window = ShowWindow(view);
            WaitForPartials(api);
            HeadlessSession.PumpUntil(() => api.Renderer.BoundsLookup?.StaffSystems.Count > 0, "the bounds lookup");

            var beat = api.Renderer.BoundsLookup!.StaffSystems[0].Bars[0].Bars[0].Beats[1];
            var bounds = beat.VisualBounds;
            var point = view.TranslatePoint(new Point(bounds.X + bounds.W / 2, bounds.Y + bounds.H / 2), window)!.Value;
            window.MouseDown(point, MouseButton.Left);
            window.MouseUp(point, MouseButton.Left);
            HeadlessSession.PumpFor(50);

            Assert.AreEqual(1, clicked.Count);
            Assert.AreSame(beat.Beat, clicked[0]);
            window.Close();
            api.Destroy();
        });
    }

    /// <summary>
    /// Runs <paramref name="test"/> with a long score, its scroll viewer and the log of the pointer gestures the
    /// engine receives.
    /// </summary>
    private static void WithTouchedScore(Action<Window, AlphaTabApi, ScrollViewer, List<string>> test)
    {
        HeadlessSession.Run(() =>
        {
            var view = new AlphaTabView { Settings = SilentSettings(), Source = AlphaTabSource.Tex(LongTex) };
            var window = ShowWindow(view, 800, 400);
            HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
            var api = view.Api!;
            WaitForPartials(api);
            HeadlessSession.Pump();
            var log = new List<string>();
            api.Surface.PointerPressed.On(e => log.Add($"down {e.X:0},{e.Y:0}"));
            api.Surface.PointerMoved.On(e => log.Add($"move {e.X:0},{e.Y:0}"));
            api.Surface.PointerReleased.On(e => log.Add($"up {e.X:0},{e.Y:0}"));
            test(window, api, view.GetVisualDescendants().OfType<ScrollViewer>().First(), log);
            window.Close();
        });
    }

    [TestMethod]
    public void ASwipeScrollsAndDoesNotSeek()
    {
        WithTouchedScore((window, _, scrollViewer, log) =>
        {
            var touch = window.TouchBegin(new Point(400, 300));
            for (var y = 290; y >= 100; y -= 10)
            {
                window.TouchMove(touch, new Point(400, y));
            }

            window.TouchEnd(touch, new Point(400, 100));
            HeadlessSession.RunFor(600);

            Assert.IsTrue(scrollViewer.Offset.Y > 0, "the score scrolls");
            CollectionAssert.AreEqual(new List<string>(), log, string.Join(" | ", log));
        });
    }

    [TestMethod]
    public void ATapSeeksOnRelease()
    {
        WithTouchedScore((window, _, _, log) =>
        {
            var touch = window.TouchBegin(new Point(400, 200));
            CollectionAssert.AreEqual(new List<string>(), log);
            window.TouchEnd(touch, new Point(400, 200));
            HeadlessSession.RunFor(600);
            CollectionAssert.AreEqual(new List<string> { "down 400,200", "up 400,200" }, log, string.Join(" | ", log));
        });
    }

    [TestMethod]
    public void HoldingAndDraggingSelectsWithoutScrolling()
    {
        WithTouchedScore((window, api, scrollViewer, log) =>
        {
            foreach (var (setting, before, after) in new (double?, int, int)[] { (null, 250, 500), (100, 0, 200) })
            {
                log.Clear();
                api.Settings.Player.TouchHoldTimeInMilliseconds = setting;
                var touch = window.TouchBegin(new Point(200, 300));
                HeadlessSession.RunFor(before);
                CollectionAssert.AreEqual(new List<string>(), log);
                HeadlessSession.RunFor(after);
                CollectionAssert.AreEqual(new List<string> { "down 200,300" }, log);

                window.TouchMove(touch, new Point(300, 200));
                window.TouchMove(touch, new Point(400, 100));
                window.TouchEnd(touch, new Point(400, 100));
                CollectionAssert.AreEqual(
                    new List<string> { "down 200,300", "move 300,200", "move 400,100", "up 400,100" }, log,
                    string.Join(" | ", log));
                Assert.AreEqual(0, scrollViewer.Offset.Y);
            }
        });
    }

    [TestMethod]
    public void HoldingWithoutMovingIsNoClick()
    {
        WithTouchedScore((window, api, _, _) =>
        {
            var canClick = new List<bool>();
            api.Surface.PointerReleased.On(e => canClick.Add(e.CanClick));
            foreach (var time in new[] { 750, 0 })
            {
                var touch = window.TouchBegin(new Point(400, 200));
                HeadlessSession.RunFor(time);
                window.TouchEnd(touch, new Point(400, 200));
                HeadlessSession.RunFor(600);
            }

            CollectionAssert.AreEqual(new List<bool> { false, true }, canClick);
        });
    }

    [TestMethod]
    public void ASecondFingerNeitherTapsNorSelects()
    {
        WithTouchedScore((window, _, _, log) =>
        {
            var first = window.TouchBegin(new Point(200, 200));
            var second = window.TouchBegin(new Point(400, 200));
            HeadlessSession.RunFor(600);
            window.TouchEnd(first, new Point(200, 200));
            window.TouchEnd(second, new Point(400, 200));
            CollectionAssert.AreEqual(new List<string>(), log, string.Join(" | ", log));
        });
    }

    [TestMethod]
    public void TheMouseSelectsAtOnce()
    {
        WithTouchedScore((window, _, _, log) =>
        {
            window.MouseDown(new Point(200, 200), MouseButton.Left);
            window.MouseMove(new Point(300, 200), RawInputModifiers.LeftMouseButton);
            window.MouseUp(new Point(300, 200), MouseButton.Left);
            CollectionAssert.AreEqual(new List<string> { "down 200,200", "move 300,200", "up 300,200" }, log,
                string.Join(" | ", log));
        });
    }
}

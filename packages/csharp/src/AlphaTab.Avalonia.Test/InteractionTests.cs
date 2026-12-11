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
            var view = new AlphaTabView { Settings = SilentSettings(), Source = new AlphaTabSource.Tex(LongTex) };
            var window = ShowWindow(view, 800, 400);
            HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
            var api = view.Api!;
            WaitForPartials(api);
            var scrollViewer = view.GetVisualDescendants().OfType<ScrollViewer>().First();
            scrollViewer.Offset = new Vector(0, 200);
            HeadlessSession.PumpFor(50);

            api.Facade.ScrollToY(api.Facade.GetScrollContainer(), 800, 400);
            var offsets = new List<double>();
            HeadlessSession.PumpUntil(() =>
            {
                offsets.Add(scrollViewer.Offset.Y);
                return scrollViewer.Offset.Y >= 800;
            }, "the end of the scroll animation", 5000);

            Assert.IsTrue(offsets.All(o => o >= 200 && o <= 800), string.Join(",", offsets));
            Assert.IsTrue(offsets.Zip(offsets.Skip(1)).All(p => p.Second >= p.First), "the offset only grows");
            Assert.IsTrue(offsets.Distinct().Count() >= 4, "the scroll is animated: " + string.Join(",", offsets));

            api.Facade.ScrollToY(api.Facade.GetScrollContainer(), 1600, 400);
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
            try
            {
                var view = new AlphaTabView { Settings = SilentSettings(), Source = new AlphaTabSource.Tex(ShortTex) };
                var window = ShowWindow(view);
                HeadlessSession.PumpUntil(() => view.Api != null, "the owned engine");
                var api = view.Api!;
                WaitForPartials(api);
                var width = api.Surface.RenderSurface.ContentWidth;

                window.SetRenderScaling(2);
                HeadlessSession.PumpUntil(() => api.Surface.RenderSurface.ContentWidth > width * 1.8,
                    "the render at scale 2");
                WaitForPartials(api, "the partials at scale 2");

                Assert.AreEqual(2, Environment.HighDpiFactor);
                Assert.IsTrue(Capture(window).DarkPixelCount() > 2000, "the notation is drawn at scale 2");
                window.Close();
            }
            finally
            {
                Environment.HighDpiFactor = 1;
            }
        });
    }

    [TestMethod]
    public void AClickOnABeatRaisesBeatMouseDown()
    {
        HeadlessSession.Run(() =>
        {
            var settings = SilentSettings();
            var api = new AlphaTabApi(settings);
            var clicked = new List<Beat>();
            api.BeatMouseDown.On(b => clicked.Add(b));
            var view = new AlphaTabView { Api = api, Source = new AlphaTabSource.Tex(ShortTex) };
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
}

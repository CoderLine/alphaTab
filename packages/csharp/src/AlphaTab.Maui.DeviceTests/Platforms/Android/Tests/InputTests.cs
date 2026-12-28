using System.Collections.Generic;
using System.Threading.Tasks;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Hosted;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class InputTests
{
    private const string Tex = "\\title \"Taps\" . 3.3.2 5.3.2 7.3.2 8.3.2 | 3.3.2 5.3.2 7.3.2 8.3.2";

    private static async Task<(AlphaTabView View, AlphaTabApi Api, List<Model.Beat> Clicks)> Show()
    {
        var settings = ControlDefaults.CreateSettings();
        settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
        var view = new AlphaTabView { Settings = settings, Source = AlphaTabSource.Tex(Tex) };
        var clicks = new List<Model.Beat>();
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await Ui.Run(() => api.BeatClicked.On(beat => clicks.Add(beat)));
        await Ui.WaitFor(() => api, () =>
        {
            return LifecycleTests.VisibleImages(api) > 0 && api.Renderer.BoundsLookup?.IsFinished == true;
        }, "rendered partials with bounds");
        return (view, api, clicks);
    }

    /// <summary>The screen position of the centre of beat <paramref name="index"/> of the first voice.</summary>
    private static Task<(float X, float Y)> BeatOnScreen(AlphaTabView view, AlphaTabApi api, int index) => Ui.Run(() =>
    {
        var beat = api.Score!.Tracks[0].Staves[0].Bars[0].Voices[0].Beats[index];
        var bounds = api.Renderer.BoundsLookup!.FindBeat(beat)!.VisualBounds;
        var platformView = Ui.PlatformView(view);
        var location = new int[2];
        platformView.GetLocationOnScreen(location);
        var scale = platformView.Resources!.DisplayMetrics!.Density;
        return ((float)(location[0] + platformView.PaddingLeft - platformView.ScrollX + (bounds.X + bounds.W / 2) * scale),
            (float)(location[1] + platformView.PaddingTop - platformView.ScrollY + (bounds.Y + bounds.H / 2) * scale));
    });

    [TestMethod]
    public async Task TapRaisesBeatClicked()
    {
        var (view, api, clicks) = await Show();
        var (x, y) = await BeatOnScreen(view, api, 1);
        Input.Tap(x, y);
        // a single tap is confirmed after the double-tap timeout
        await Task.Delay(800);
        var expected = await Ui.Run(() => api.Score!.Tracks[0].Staves[0].Bars[0].Voices[0].Beats[1]);
        await Ui.Run(() => CollectionAssert.AreEqual(new[] { expected }, clicks));
    }

    [TestMethod]
    public async Task LongPressSelectsWithoutBeatClicked()
    {
        var (view, api, clicks) = await Show();
        var (x, y) = await BeatOnScreen(view, api, 0);
        var (toX, toY) = await BeatOnScreen(view, api, 3);
        Input.LongPressDrag(x, y, toX, toY, 900);
        await Ui.WaitFor(() => api, () => api.Surface.Cursors.SelectionCount > 0, "a playback range selection");
        await Ui.Run(() => Assert.AreEqual(0, clicks.Count));
    }

    [TestMethod]
    public async Task TheHoldTimeOfTheSettingsStartsTheSelection()
    {
        var (view, api, clicks) = await Show();
        var (x, y) = await BeatOnScreen(view, api, 0);
        var (toX, toY) = await BeatOnScreen(view, api, 3);
        await Ui.Run(() => api.Settings.Player.TouchHoldTimeInMilliseconds = 3000);
        Input.LongPressDrag(x, y, toX, toY, 900);
        await Task.Delay(500);
        await Ui.Run(() => Assert.AreEqual(0, (int)api.Surface.Cursors.SelectionCount));

        await Ui.Run(() => api.Settings.Player.TouchHoldTimeInMilliseconds = 100);
        (x, y) = await BeatOnScreen(view, api, 0);
        (toX, toY) = await BeatOnScreen(view, api, 3);
        Input.LongPressDrag(x, y, toX, toY, 250);
        await Ui.WaitFor(() => api, () => api.Surface.Cursors.SelectionCount > 0, "a playback range selection");
        await Ui.Run(() => Assert.AreEqual(0, clicks.Count));
    }
}

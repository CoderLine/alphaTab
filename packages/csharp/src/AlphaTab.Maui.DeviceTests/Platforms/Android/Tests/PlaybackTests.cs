using System.Threading.Tasks;
using Android.Content;
using Android.Content.PM;
using AlphaTab.Synth;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class PlaybackTests
{
    private static async Task<(AlphaTabView View, AlphaTabApi Api)> Play()
    {
        var view = new AlphaTabView { Source = new AlphaTabSource.Asset("canon.gp5") };
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await Ui.WaitFor(() => api, () => api.State.IsReadyForPlayback, "readiness for playback");
        await Ui.Run(() => api.Play());
        await Ui.WaitFor(() => api, () => api.State.PlayerState == PlayerState.Playing &&
                                          api.State.Position?.CurrentTime > 500, "playback");
        return (view, api);
    }

    [TestMethod]
    public async Task RotationKeepsPlayingWithTheCursor()
    {
        var (view, api) = await Play();
        Ui.Screenshot("playback-portrait");
        var activity = TestInstrumentation.Current.MainActivity;
        try
        {
            await Ui.Run(() => activity.RequestedOrientation = ScreenOrientation.Landscape);
            await Ui.WaitFor(() => api, () =>
            {
                var platformView = Ui.PlatformView(view);
                return platformView.Width > platformView.Height && api.Surface.Cursors.HasBeatCursor &&
                       api.Surface.Cursors.BarCursor != null;
            }, "the landscape layout with its cursors");
            Ui.Screenshot("playback-landscape");
            var before = await Ui.Run(() => api.State.Position!.CurrentTime);
            await Ui.WaitFor(() => api, () => api.State.Position!.CurrentTime > before + 500, "playback after rotating");
            await Ui.Run(() =>
            {
                Assert.AreSame(api, view.Api, "the engine survives the configuration change");
                Assert.AreEqual(PlayerState.Playing, api.State.PlayerState);
                var cursors = api.Surface.Cursors;
                Assert.IsTrue(cursors.IsVisible);
                var x = cursors.BeatCursorX(cursors.CurrentTime);
                var bar = cursors.BarCursor!.Value;
                // the beat cursor may already move towards the next bar: it stays in the system of the bar cursor
                Assert.IsTrue(cursors.BeatCursorTop >= bar.Top - 1 && cursors.BeatCursorBottom <= bar.Bottom + 1,
                    $"beat cursor {cursors.BeatCursorTop}..{cursors.BeatCursorBottom} in the system {bar.Top}..{bar.Bottom}");
                Assert.IsTrue(x >= bar.Left - 1 && bar.Right <= api.Surface.RenderSurface.ContentWidth + 1,
                    $"cursors at {x} and {bar.Left}..{bar.Right} in the new layout of width {api.Surface.RenderSurface.ContentWidth}");
            });
        }
        finally
        {
            await Ui.Run(() =>
            {
                activity.RequestedOrientation = ScreenOrientation.Portrait;
                api.Stop();
            });
            await Ui.WaitFor(() => api, () =>
            {
                var platformView = Ui.PlatformView(view);
                return platformView.Height > platformView.Width;
            }, "the portrait layout");
        }
    }

    [TestMethod]
    public async Task BackgroundPausesPlayback()
    {
        var (_, api) = await Play();
        var context = TestInstrumentation.Current.Context!;
        var home = new Intent(Intent.ActionMain);
        home.AddCategory(Intent.CategoryHome);
        home.AddFlags(ActivityFlags.NewTask);
        context.StartActivity(home);
        try
        {
            await Ui.WaitFor(() => api, () => api.State.PlayerState == PlayerState.Paused, "the pause");
        }
        finally
        {
            var back = new Intent(TestInstrumentation.Current.TargetContext!, typeof(MainActivity));
            back.AddFlags(ActivityFlags.NewTask | ActivityFlags.ReorderToFront);
            TestInstrumentation.Current.TargetContext!.StartActivity(back);
            TestInstrumentation.Current.WaitForIdleSync();
        }
    }
}

using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Importer;
using AlphaTab.Maui.Platforms.Android;
using AlphaTab.Synth;
using Microsoft.Maui.Storage;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>The audio file of a song in the media player of the device.</summary>
[TestClass]
public class BackingTrackTests
{
    private const string File = "backing-track.gp";

    [TestMethod]
    public async Task ASongWithAudioPlaysInTheView()
    {
        var view = new AlphaTabView { Source = AlphaTabSource.Asset(File) };
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await Ui.WaitFor(() => api, () => api.State.IsReadyForPlayback, "readiness for playback");
        await Ui.Run(() => Assert.AreEqual(PlayerMode.EnabledBackingTrack, api.ActualPlayerMode));
        await Ui.Run(() => api.Play());
        await Ui.WaitFor(() => api, () => api.State.PlayerState == PlayerState.Playing &&
                                          api.State.Position?.CurrentTime > 500, "playback");
        await Ui.Run(() => api.Stop());
    }

    [TestMethod]
    public async Task TheSpeedIsKeptAndDoesNotStartThePlayback()
    {
        await using var asset = await FileSystem.OpenAppPackageFileAsync(File);
        using var data = new MemoryStream();
        await asset.CopyToAsync(data);
        var backingTrack = ScoreLoader.LoadScoreFromBytes(new Uint8Array(data.ToArray())).BackingTrack!;

        var output = new AndroidBackingTrackSynthOutput(TestInstrumentation.Current.TargetContext!, a => a());
        var times = new BlockingCollection<double>();
        output.TimeUpdate.On(times.Add);

        double WaitFor(double time)
        {
            while (times.TryTake(out var t, TimeSpan.FromSeconds(10)))
            {
                if (t >= time)
                {
                    return t;
                }
            }

            throw new TimeoutException($"No time after {time} ms");
        }

        try
        {
            output.PlaybackRate = 0.5;
            output.LoadBackingTrack(backingTrack);
            Assert.AreEqual(0.5, output.PlaybackRate);

            output.Play();
            var from = WaitFor(200);
            var watch = Stopwatch.StartNew();
            var to = WaitFor(from + 750);
            Assert.AreEqual(0.5, (to - from) / watch.ElapsedMilliseconds, 0.1);

            output.Pause();
            while (times.TryTake(out _))
            {
            }

            output.PlaybackRate = 2;
            Thread.Sleep(1000);
            output.Play();
            Assert.AreEqual(to, WaitFor(0), 200);
        }
        finally
        {
            output.Destroy();
        }
    }
}

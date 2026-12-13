using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Importer;
using AlphaTab.Midi;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using Microsoft.Maui.Storage;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>
/// Time from <c>Play()</c> to the first non-silent frame and the memory after playing, for the embedded
/// default SoundFont (SF3) and the Sonivox SF2 test bank, with <c>canon.gp5</c> on a device pulling
/// frames at the real-time rate. Run one SoundFont per process:
/// <c>-e filter "TestCategory=Measurement" -e soundfont sf2</c>.
/// </summary>
[TestClass]
public class SoundFontMeasurement
{
    public TestContext TestContext { get; set; } = null!;

    [TestMethod]
    [TestCategory("Measurement")]
    public async Task TimeToFirstNote()
    {
        var kind = TestInstrumentation.Current.Arguments?.GetString("soundfont") ?? "sf3";
        byte[] soundFont;
        await using (var stream = kind == "sf2"
                         ? await FileSystem.OpenAppPackageFileAsync("sonivox.sf2")
                         : typeof(SoundFontMeasurement).Assembly.GetManifestResourceStream("AlphaTab.SoundFont.default.sf3")!)
        {
            using var ms = new MemoryStream();
            await stream.CopyToAsync(ms);
            soundFont = ms.ToArray();
        }

        byte[] song;
        await using (var stream = await FileSystem.OpenAppPackageFileAsync("canon.gp5"))
        {
            using var ms = new MemoryStream();
            await stream.CopyToAsync(ms);
            song = ms.ToArray();
        }

        var settings = new Settings();
        settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
        var score = ScoreLoader.LoadScoreFromBytes(new Uint8Array(song), settings);
        var midi = new MidiFile();
        new MidiFileGenerator(score, settings, new AlphaSynthMidiFileHandler(midi)).Generate();

        CaptureDevice? device = null;
        var player = AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice(settings, (sink, rate) => device = new CaptureDevice(sink, rate));
        var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        player.ReadyForPlayback.On(() => ready.TrySetResult());
        player.Ready.On(() =>
        {
            player.LoadSoundFont(new Uint8Array(soundFont), false);
            player.LoadMidiFile(midi);
        });
        await ready.Task.WaitAsync(TimeSpan.FromSeconds(60));

        var start = System.Diagnostics.Stopwatch.GetTimestamp();
        device!.Started = start;
        player.Play();
        var firstNote = await device.FirstNote.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var ms2 = (firstNote - start) * 1000.0 / System.Diagnostics.Stopwatch.Frequency;

        await Task.Delay(TimeSpan.FromSeconds(30));
        var rss = ReadRss();
        var managed = GC.GetTotalMemory(false);
        player.Destroy();
        Ui.Report(
            $"MEASURE {kind}: play to first non-silent frame {ms2:F0} ms; after 30 s playback RSS {rss / 1024.0:F1} MiB, managed heap {managed / 1024.0 / 1024.0:F1} MiB");
    }

    private static long ReadRss()
    {
        var line = File.ReadLines("/proc/self/status").First(l => l.StartsWith("VmRSS:"));
        return long.Parse(line.Split(' ', StringSplitOptions.RemoveEmptyEntries)[1]);
    }

    /// <summary>Pulls quanta from the ring at the real-time rate and notes the first non-silent one.</summary>
    private sealed class CaptureDevice : ISynthAudioDevice
    {
        private const int QuantumFrames = 512;
        private readonly SpscAudioSink _sink;
        private readonly Thread _thread;
        private volatile bool _stopped;

        public CaptureDevice(SpscAudioSink sink, int sampleRate)
        {
            _sink = sink;
            _thread = new Thread(() => Pull(sampleRate)) { IsBackground = true };
            _thread.Start();
        }

        public long Started { get; set; }

        public TaskCompletionSource<long> FirstNote { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        private void Pull(int sampleRate)
        {
            var buffer = new float[QuantumFrames * 2];
            var quantum = TimeSpan.FromSeconds(QuantumFrames / (double)sampleRate);
            var next = DateTime.UtcNow;
            while (!_stopped)
            {
                _sink.Read(buffer, 0, QuantumFrames);
                if (Started != 0 && !FirstNote.Task.IsCompleted && buffer.Any(s => s != 0))
                {
                    FirstNote.TrySetResult(System.Diagnostics.Stopwatch.GetTimestamp());
                }

                next += quantum;
                var wait = next - DateTime.UtcNow;
                if (wait > TimeSpan.Zero)
                {
                    Thread.Sleep(wait);
                }
            }
        }

        public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices() =>
            Task.FromResult<IList<ISynthOutputDevice>>(new List<ISynthOutputDevice>());

        public Task SetOutputDevice(ISynthOutputDevice? device) => Task.CompletedTask;

        public Task<ISynthOutputDevice?> GetOutputDevice() => Task.FromResult<ISynthOutputDevice?>(null);

        public void Dispose()
        {
            _stopped = true;
            _thread.Join();
        }
    }
}

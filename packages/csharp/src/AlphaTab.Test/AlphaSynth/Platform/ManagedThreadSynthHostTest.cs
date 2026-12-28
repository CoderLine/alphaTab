using System;
using Math = System.Math;
using System.Threading;
using AlphaTab.AlphaSynth.Platform.Windows;
using AlphaTab.AlphaSynth.Player;
using AlphaTab.AlphaSynth.TestHelpers;
using AlphaTab.Platform.CSharp;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClassAttribute = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethodAttribute = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;
using SynthAudioSink = AlphaTab.Synth.SynthAudioSink;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace AlphaTab.AlphaSynth.Platform
{
    [TestClass]
    public class ManagedThreadSynthHostTest
    {
        private const int SampleRate = 44100;

        /// <summary>
        /// A player whose timeline host runs on the main loop and follows a renderer on a managed
        /// worker thread, pulled by a headless real-time output.
        /// </summary>
        private sealed class Host : IDisposable
        {
            public readonly MainThreadLoop Main = new();
            public readonly ManagedThreadSynthOutput Output;
            public readonly TimelinePlayerOutput Timeline;
            public readonly HeadlessAudioOutput Device;
            public readonly SynthPlayer Player = new();
            public readonly PlayerProbe Probe;
            public float Peak;
            public Exception? WorkerError;

            public Host()
            {
                Output = new ManagedThreadSynthOutput(SampleRate, 200, Main.Post);
                Output.Worker.Error += e => WorkerError ??= e;
                Device = new HeadlessAudioOutput(Output.Sink, SampleRate, 441);
                Device.QuantumRendered = (buffer, frames) =>
                {
                    var peak = 0f;
                    for (var i = 0; i < frames * 2; i++)
                    {
                        peak = Math.Max(peak, Math.Abs(buffer[i]));
                    }

                    if (peak > Volatile.Read(ref Peak))
                    {
                        Volatile.Write(ref Peak, peak);
                    }
                };
                Probe = new PlayerProbe(Player);
                var renderer = new ManagedSynthPlayerOutput(Output, null);
                Timeline = new TimelinePlayerOutput(false, SampleRate, null, () => renderer, true);
                Player.Connect(Timeline);
                Device.Start();
            }

            public void LoadSong()
            {
                Player.LoadSoundFont(TestData.LoadArrayBuffer("test-data/core/sonivox.sf2"));
                Assert.IsTrue(Main.RunUntil(() => Probe.BankLoaded, 20000), "bank loaded");
                var midi = MidiParser.Parse(TestData.LoadArrayBuffer("test-data/core/C3.mid"));
                Player.LoadMidi(midi.Events, midi.TempoMap, midi.TimeSigMap, midi.TicksPerBeat, midi.DurationTicks);
                Assert.IsTrue(Main.RunUntil(() => Probe.MidiLoaded, 5000), "midi loaded");
                Assert.IsTrue(Probe.Ready, "ready");
            }

            public void Dispose()
            {
                Device.Dispose();
                Output.Dispose();
            }
        }

        [TestMethod]
        [Timeout(60000)]
        public void PlaysAMidiFileInRealTimeWithTransportCommands()
        {
            using var host = new Host();
            var probe = host.Probe;
            var main = host.Main;
            host.LoadSong();

            // play: C3.mid is four quarter notes at 120 BPM (2 s, 3840 ticks).
            Assert.IsTrue(host.Player.Play());
            Assert.IsTrue(main.RunUntil(() => probe.State == PlayerState.Playing, 2000), "playing");
            var first = probe.PositionCount;
            Assert.IsTrue(main.RunUntil(() => probe.LastTimeMs >= 1300, 5000), "position advances");
            var startIndex = first + 1;
            var endIndex = probe.PositionCount - 1;
            var songMs = probe.PositionTimeMs[endIndex] - probe.PositionTimeMs[startIndex];
            var wallMs = probe.PositionWallMs[endIndex] - probe.PositionWallMs[startIndex];
            var rate = songMs / wallMs;
            System.Console.WriteLine($"[FX12] C# real-time rate {rate:F4} over {wallMs:F0} ms wall, {endIndex - startIndex} reports");
            Assert.IsTrue(Math.Abs(rate - 1) <= 0.05, $"position rate {rate:F4}");
            Assert.IsTrue(Volatile.Read(ref host.Peak) > 0.01f, "audible output");

            // pause: playback stops, the position stays put.
            host.Player.Pause();
            Assert.IsTrue(main.RunUntil(() => probe.State == PlayerState.Paused, 2000), "paused");
            main.RunFor(100);
            var pausedAt = probe.LastTimeMs;
            main.RunFor(300);
            Assert.AreEqual(pausedAt, probe.LastTimeMs, 1e-9, "no position change while paused");
            Assert.IsTrue(pausedAt >= 1300 && pausedAt < 1600, $"paused at {pausedAt}");

            // seek while paused: reported at once, stays paused.
            host.Player.Seek(1920);
            Assert.IsTrue(main.RunUntil(() => Math.Abs(probe.LastTick - 1920) < 1, 2000), "seek reported");
            Assert.AreEqual(PlayerState.Paused, probe.State);

            // play to the end: finished once, stopped at the start.
            Assert.IsTrue(host.Player.Play());
            Assert.IsTrue(main.RunUntil(() => probe.Finished == 1, 5000), "finished");
            Assert.IsTrue(main.RunUntil(() => probe.State == PlayerState.Paused && probe.Stopped, 2000), "stopped after finish");
            main.RunFor(100);
            Assert.AreEqual(0, probe.LastTick, 1e-9, "back at the start");

            // stop during playback.
            Assert.IsTrue(host.Player.Play());
            Assert.IsTrue(main.RunUntil(() => probe.State == PlayerState.Playing && probe.LastTimeMs > 300, 3000));
            host.Player.Stop();
            Assert.IsTrue(main.RunUntil(() => probe.State == PlayerState.Paused && probe.Stopped, 2000), "stopped");
            main.RunFor(150);
            Assert.AreEqual(0, probe.LastTick, 1e-9);
            Assert.AreEqual(1, probe.Finished);

            Assert.AreEqual(0, host.Output.Worker.ErrorCount, host.WorkerError?.ToString());
            Assert.AreEqual(0, host.Output.Sink.DroppedReports);
        }

        [TestMethod]
        [Timeout(60000)]
        public void CommandsFromOtherThreadsWhilePlayingAreSafe()
        {
            using var host = new Host();
            var probe = host.Probe;
            var main = host.Main;
            host.LoadSong();
            host.Player.IsLooping = true;
            Assert.IsTrue(host.Player.Play());
            Assert.IsTrue(main.RunUntil(() => probe.State == PlayerState.Playing, 2000));

            var posters = new Thread[2];
            for (var t = 0; t < posters.Length; t++)
            {
                posters[t] = new Thread(() =>
                {
                    for (var i = 0; i < 500; i++)
                    {
                        host.Output.SendMessage(new AlphaSynthWorkerMessageSetMasterVolume
                        {
                            Cmd = "alphasynth.setMasterVolume",
                            Volume = (i % 10) / 10.0
                        }, new AlphaTab.Collections.List<AlphaTab.Core.EcmaScript.ArrayBuffer>());
                    }
                });
                posters[t].Start();
            }

            var random = new Random(5);
            for (var i = 0; i < 1000; i++)
            {
                switch (i % 5)
                {
                    case 0:
                        host.Player.SetVolume(i % 16, random.NextDouble());
                        break;
                    case 1:
                        host.Player.Seek(random.Next(0, 3840));
                        break;
                    case 2:
                        host.Player.SetMasterVolume(random.NextDouble());
                        break;
                    case 3:
                        if (i % 100 == 3)
                        {
                            host.Player.Pause();
                            main.RunFor(5);
                            host.Player.Play();
                        }

                        break;
                    default:
                        main.RunFor(0);
                        break;
                }
            }

            foreach (var t in posters)
            {
                t.Join();
            }

            var worker = host.Output.Worker;
            Assert.IsTrue(main.RunUntil(() => worker.MessagesHandled == worker.MessagesPosted, 10000), "all messages handled");
            Assert.AreEqual(0, worker.ErrorCount, host.WorkerError?.ToString());

            // Still a working player: it settles on playing and the position advances.
            host.Player.SetMasterVolume(1);
            host.Player.Seek(0);
            main.RunFor(300);
            if (probe.State != PlayerState.Playing)
            {
                host.Player.Play();
            }

            Assert.IsTrue(main.RunUntil(() => probe.State == PlayerState.Playing, 2000), "playing");
            var before = probe.LastTimeMs;
            main.RunFor(400);
            Assert.IsTrue(probe.LastTimeMs - before > 200, $"position advances: {before} -> {probe.LastTimeMs}");
            host.Player.Stop();
            Assert.IsTrue(main.RunUntil(() => probe.Stopped, 2000));
            Assert.AreEqual(0, worker.ErrorCount, host.WorkerError?.ToString());
        }

        [TestMethod]
        public void NAudioProviderPullsInterleavedStereoFromTheSink()
        {
            var sink = new SynthAudioSink(SampleRate, 50);
            sink.Write(SinkTestData.Constant(300, 0.5f), 300);
            var provider = new NAudioSynthAudioProvider(sink, SampleRate);
            Assert.AreEqual(WaveFormatEncoding.IeeeFloat, provider.WaveFormat.Encoding);
            Assert.AreEqual(2, provider.WaveFormat.Channels);
            Assert.AreEqual(SampleRate, provider.WaveFormat.SampleRate);
            var buffer = new float[1000];
            Assert.AreEqual(800, provider.Read(buffer, 100, 800));
            Assert.AreEqual(0f, buffer[99]);
            Assert.AreEqual(0.5f, buffer[100]);
            Assert.AreEqual(0.5f, buffer[100 + 599]);
            Assert.AreEqual(0f, buffer[100 + 600], "silence after the queued audio");
            Assert.IsTrue(sink.TryTakeReport(out _, out var played));
            Assert.AreEqual(300, played);
            Assert.AreEqual(0, sink.OutputLatencyFrames);
        }

        [TestMethod]
        public void NAudioProviderFillsTheByteBuffersOfNAudioPlayers()
        {
            // NAudio's players read through SampleToWaveProvider, which hands over a byte[] reinterpreted as float[]
            var sink = new SynthAudioSink(SampleRate, 50);
            sink.Write(SinkTestData.Constant(300, 0.5f), 300);
            var player = new SampleToWaveProvider(new NAudioSynthAudioProvider(sink, SampleRate));
            var bytes = new byte[8 * 400];
            Assert.AreEqual(bytes.Length, player.Read(bytes, 0, bytes.Length));
            Assert.AreEqual(0.5f, BitConverter.ToSingle(bytes, 0));
            Assert.AreEqual(0.5f, BitConverter.ToSingle(bytes, 4 * 599));
            Assert.AreEqual(0f, BitConverter.ToSingle(bytes, 4 * 600), "silence after the queued audio");
            Assert.AreEqual(0f, BitConverter.ToSingle(bytes, bytes.Length - 4));
        }

        [TestMethod]
        public void NAudioProviderSetsTheDeviceLatencyOnTheSink()
        {
            var sink = new SynthAudioSink(44100, 50);
            new NAudioSynthAudioProvider(sink, 44100, 40);
            Assert.AreEqual(1764, sink.OutputLatencyFrames);
            Assert.AreEqual(1920, NAudioSynthAudioProvider.LatencyFrames(40, 48000));
            Assert.AreEqual(441, NAudioSynthAudioProvider.LatencyFrames(10, 44100));
            Assert.AreEqual(0, NAudioSynthAudioProvider.LatencyFrames(-10, 44100));
        }
    }
}

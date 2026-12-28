using System;
using Math = System.Math;
using System.Collections.Concurrent;
using System.Diagnostics;
using AlphaTab.AlphaSynth.Player;
using AlphaTab.Core.EcmaScript;
using SynthAudioSink = AlphaTab.Synth.SynthAudioSink;

namespace AlphaTab.AlphaSynth.Platform
{
    /// <summary>
    /// A main-thread event loop for tests: actions posted from other threads run on the test thread
    /// while it pumps.
    /// </summary>
    internal sealed class MainThreadLoop
    {
        private readonly BlockingCollection<Action> _queue = new();

        public void Post(Action action)
        {
            _queue.Add(action);
        }

        /// <summary>Runs posted actions until <paramref name="condition"/> holds or the timeout expires.</summary>
        public bool RunUntil(Func<bool> condition, int timeoutMs)
        {
            var clock = Stopwatch.StartNew();
            while (!condition())
            {
                var left = timeoutMs - (int)clock.ElapsedMilliseconds;
                if (left <= 0)
                {
                    return false;
                }

                if (_queue.TryTake(out var action, Math.Min(left, 20)))
                {
                    action();
                }
            }

            return true;
        }

        /// <summary>Runs posted actions for <paramref name="ms"/> milliseconds.</summary>
        public void RunFor(int ms)
        {
            RunUntil(() => false, ms);
        }
    }

    /// <summary>Sample buffers for the ring tests.</summary>
    internal static class SinkTestData
    {
        public static Float32Array Constant(int frames, float value)
        {
            var data = new float[frames * 2];
            for (var i = 0; i < data.Length; i++)
            {
                data[i] = value;
            }

            return new Float32Array(data);
        }

        public static void WriteAll(SynthAudioSink sink, Float32Array samples, int frames)
        {
            sink.Write(samples, frames);
        }
    }

    /// <summary>Records <see cref="SynthPlayer"/> events with wall-clock timestamps.</summary>
    internal sealed class PlayerProbe
    {
        private readonly Stopwatch _clock = Stopwatch.StartNew();

        public bool Ready;
        public bool BankLoaded;
        public bool MidiLoaded;
        public int Finished;
        public PlayerState State = PlayerState.Paused;
        public bool Stopped;
        public int StateChanges;
        public readonly System.Collections.Generic.List<double> PositionWallMs = new();
        public readonly System.Collections.Generic.List<double> PositionTimeMs = new();
        public readonly System.Collections.Generic.List<double> PositionTick = new();
        public readonly System.Collections.Generic.List<bool> PositionIsSeek = new();

        public PlayerProbe(SynthPlayer player)
        {
            player.Ready.On(() => Ready = true);
            player.BankLoaded.On(() => BankLoaded = true);
            player.MidiLoaded.On(_ => MidiLoaded = true);
            player.PlaybackEnded.On(() => Finished++);
            player.StateChanged.On(e =>
            {
                State = e.State;
                Stopped = e.Stopped;
                StateChanges++;
            });
            player.PositionChanged.On(p =>
            {
                PositionWallMs.Add(_clock.Elapsed.TotalMilliseconds);
                PositionTimeMs.Add(p.CurrentTime);
                PositionTick.Add(p.CurrentTick);
                PositionIsSeek.Add(p.IsSeek);
            });
        }

        public int PositionCount => PositionTimeMs.Count;

        public double LastTimeMs => PositionTimeMs.Count == 0 ? -1 : PositionTimeMs[PositionTimeMs.Count - 1];

        public double LastTick => PositionTick.Count == 0 ? -1 : PositionTick[PositionTick.Count - 1];
    }
}

using System;
using System.Diagnostics;
using System.Threading;
using AlphaTab.Synth;

namespace AlphaTab.AlphaSynth.Platform
{
    /// <summary>
    /// Device-less audio output: a thread that pulls fixed quanta from a <see cref="SynthAudioSink"/>
    /// at the real-time rate of the sample rate, as an audio callback would.
    /// </summary>
    /// <remarks>
    /// Quanta are scheduled against a monotonic clock, so the long-term consumption rate is exact
    /// whatever the sleep granularity; after a stall of more than 100 ms the schedule restarts
    /// instead of catching up in a burst. Used by tests and by hosts without an audio device
    /// (servers, CI). The pulled audio can be observed through <see cref="QuantumRendered"/>.
    /// </remarks>
    internal sealed class HeadlessAudioOutput : IDisposable
    {
        private readonly SynthAudioSink _sink;
        private readonly double _sampleRate;
        private readonly int _quantumFrames;
        private readonly float[] _buffer;
        private Thread? _thread;
        private volatile bool _stopped;
        private long _framesPulled;

        /// <param name="sink">Ring to pull from.</param>
        /// <param name="sampleRate">Frames per second of wall-clock time.</param>
        /// <param name="quantumFrames">Frames per simulated callback.</param>
        public HeadlessAudioOutput(SynthAudioSink sink, double sampleRate, int quantumFrames)
        {
            _sink = sink;
            _sampleRate = sampleRate;
            _quantumFrames = quantumFrames;
            _buffer = new float[quantumFrames * 2];
        }

        /// <summary>
        /// Called on the output thread with every pulled quantum (interleaved stereo, valid until the
        /// callback returns).
        /// </summary>
        public Action<float[], int>? QuantumRendered { get; set; }

        /// <summary>Frames pulled so far, including silence.</summary>
        public long FramesPulled => Interlocked.Read(ref _framesPulled);

        /// <summary>Starts pulling.</summary>
        public void Start()
        {
            if (_thread != null)
            {
                return;
            }

            _stopped = false;
            _thread = new Thread(Run)
            {
                IsBackground = true,
                Name = "alphaSynth headless output",
                Priority = ThreadPriority.Highest
            };
            _thread.Start();
        }

        /// <summary>Stops pulling and waits for the output thread to exit.</summary>
        public void Dispose()
        {
            _stopped = true;
            _thread?.Join();
            _thread = null;
        }

        private void Run()
        {
            var clock = Stopwatch.StartNew();
            var quantumSeconds = _quantumFrames / _sampleRate;
            long quanta = 0;
            var origin = 0.0;
            while (!_stopped)
            {
                var now = clock.Elapsed.TotalSeconds;
                var due = origin + quanta * quantumSeconds;
                if (now - due > 0.1)
                {
                    origin = now;
                    quanta = 0;
                    due = now;
                }

                if (now >= due)
                {
                    _sink.Read(_buffer, 0, _quantumFrames);
                    Interlocked.Add(ref _framesPulled, _quantumFrames);
                    QuantumRendered?.Invoke(_buffer, _quantumFrames);
                    quanta++;
                    continue;
                }

                var waitMs = (int)((due - now) * 1000);
                Thread.Sleep(waitMs > 1 ? waitMs - 1 : 0);
            }
        }
    }
}

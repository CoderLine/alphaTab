using System;
using AlphaTab.AlphaSynth.Platform;
using NAudio.Wave;

namespace AlphaTab.AlphaSynth.Platform.Windows
{
    /// <summary>
    /// NAudio sample provider that pulls the synthesizer's audio from a <see cref="SpscAudioSink"/>.
    /// </summary>
    /// <remarks>
    /// Hand it to any NAudio player running a pull callback, e.g. <c>DirectSoundOut</c>,
    /// <c>WasapiPlayer</c> or <c>AlsaOut</c>. Keep the device playing for the lifetime of the player:
    /// pause, stop and seek are realised by the sink (fade, epoch), and position reports only advance
    /// while the device pulls. Pass the device's latency setting as <c>outputLatencyMilliseconds</c>
    /// (or set <see cref="SpscAudioSink.OutputLatencyFrames"/> once the device knows it): the sink then
    /// holds position reports back until the device has played the reported frames. NAudio calls
    /// <c>Read</c> on its playback thread.
    ///
    /// Linked as source into every package playing through NAudio; it compiles against NAudio 2.x
    /// (array reads) and 3.x (span reads).
    /// </remarks>
    internal sealed class NAudioSynthAudioProvider : ISampleProvider
    {
        private readonly SpscAudioSink _sink;
        private float[] _spanBuffer = new float[0];

        /// <param name="sink">Ring of the synthesis worker.</param>
        /// <param name="sampleRate">Sample rate the worker renders at; the device is opened with it.</param>
        /// <param name="outputLatencyMilliseconds">The device's buffer (e.g. the <c>desiredLatency</c>
        /// of <c>DirectSoundOut</c>), set as <see cref="SpscAudioSink.OutputLatencyFrames"/>.</param>
        public NAudioSynthAudioProvider(SpscAudioSink sink, int sampleRate, int outputLatencyMilliseconds = 0)
        {
            _sink = sink;
            WaveFormat = WaveFormat.CreateIeeeFloatWaveFormat(sampleRate, 2);
            sink.OutputLatencyFrames = LatencyFrames(outputLatencyMilliseconds, sampleRate);
        }

        /// <summary>Frames of <paramref name="milliseconds"/> at <paramref name="sampleRate"/>, rounded to the nearest frame.</summary>
        public static int LatencyFrames(int milliseconds, int sampleRate)
        {
            return (int)System.Math.Round(System.Math.Max(0, milliseconds) * (double)sampleRate / 1000.0);
        }

        /// <inheritdoc />
        public WaveFormat WaveFormat { get; }

        /// <summary>Fills <paramref name="count"/> interleaved stereo samples; never short of data (silence on underrun).</summary>
        public int Read(float[] buffer, int offset, int count)
        {
            _sink.Read(buffer, offset, count / 2);
            if ((count & 1) != 0)
            {
                buffer[offset + count - 1] = 0;
            }

            return count;
        }

        /// <summary>
        /// Fills <paramref name="buffer"/> with interleaved stereo samples; never short of data. The
        /// samples are copied through a buffer of this provider, which grows only when a device asks
        /// for more samples than before.
        /// </summary>
        public int Read(Span<float> buffer)
        {
            if (_spanBuffer.Length < buffer.Length)
            {
                _spanBuffer = new float[buffer.Length];
            }

            var count = Read(_spanBuffer, 0, buffer.Length);
            _spanBuffer.AsSpan(0, count).CopyTo(buffer);
            return count;
        }
    }
}

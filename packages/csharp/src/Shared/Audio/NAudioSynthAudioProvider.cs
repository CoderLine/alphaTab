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
    /// Compiled into the .NET 10 build of AlphaTab against NAudio 3 (span reads) and into AlphaTab.Windows
    /// and its tests against NAudio 2 (array reads).
    /// </remarks>
    internal sealed class NAudioSynthAudioProvider : ISampleProvider
    {
        private readonly SpscAudioSink _sink;
        private float[] _scratch = System.Array.Empty<float>();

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
        /// <remarks>
        /// NAudio's players pass byte buffers reinterpreted as <c>float[]</c> (<c>WaveBuffer</c>), on which
        /// <c>Array.Copy</c> and <c>Array.Clear</c> fail or work on bytes. The ring is therefore read into
        /// a buffer of the provider and copied byte-wise; it grows once to the largest request.
        /// </remarks>
        public int Read(float[] buffer, int offset, int count)
        {
            Fill(count);
            Buffer.BlockCopy(_scratch, 0, buffer, offset * sizeof(float), count * sizeof(float));
            return count;
        }

        /// <summary>Fills <paramref name="buffer"/> with interleaved stereo samples; never short of data.</summary>
        public int Read(Span<float> buffer)
        {
            var count = buffer.Length;
            Fill(count);
            _scratch.AsSpan(0, count).CopyTo(buffer);
            return count;
        }

        private void Fill(int count)
        {
            if (_scratch.Length < count)
            {
                _scratch = new float[count];
            }

            _sink.Read(_scratch, 0, count / 2);
            if ((count & 1) != 0)
            {
                _scratch[count - 1] = 0;
            }
        }
    }
}

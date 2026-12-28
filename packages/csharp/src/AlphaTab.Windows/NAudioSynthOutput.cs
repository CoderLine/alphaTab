using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Synth;
using NAudio.Wave;

namespace AlphaTab
{
    /// <summary>
    /// A <see cref="ISynthOutput"/> implementation that uses NAudio to play the
    /// sound via DirectSound.
    /// </summary>
    /// <remarks>
    /// The output requests samples through <see cref="SampleRequest"/> and plays what it receives through
    /// <see cref="AddSamples"/>, as a constructed <see cref="AlphaTab.Synth.AlphaSynth"/> expects:
    /// <c>new AlphaSynth(new NAudioSynthOutput(), 500)</c>. DirectSound reads on its own thread, which
    /// raises <see cref="SampleRequest"/> and <see cref="SamplesPlayed"/> there.
    /// </remarks>
    [Obsolete("Use AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice(settings, AlphaTab.Synth.DirectSoundSynthDevice.Open), which synthesizes on a thread of its own and plays through DirectSound.")]
    public class NAudioSynthOutput : WaveProvider32, ISynthOutput, IDisposable
    {
        private const int BufferSize = 4096;
        private const int PreferredSampleRate = 44100;
        private const int DirectSoundLatency = 40;

        private readonly object _lock = new object();
        private DirectSoundOut? _context;
        private float[] _ring = new float[0];
        private int _readPosition;
        private int _writePosition;
        private int _count;
        private int _bufferCount;
        private int _requestedBufferCount;
        private ISynthOutputDevice? _device;

        /// <inheritdoc />
        public double SampleRate => PreferredSampleRate;

        /// <summary>
        /// Initializes a new instance of the <see cref="NAudioSynthOutput"/> class.
        /// </summary>
        public NAudioSynthOutput()
            : base(PreferredSampleRate, 2)
        {
        }

        /// <inheritdoc />
        public void Activate()
        {
        }

        /// <inheritdoc />
        public void Open(double bufferTimeInMilliseconds)
        {
            _context = new DirectSoundOut(DirectSoundLatency);
            _context.Init(this);

            // NAudio buffers on its own as well; keeping more samples avoids running dry
            _bufferCount = (int)(
                (bufferTimeInMilliseconds * PreferredSampleRate) /
                1000 /
                BufferSize
            ) * 4;
            lock (_lock)
            {
                _ring = new float[BufferSize * _bufferCount];
                ClearRing();
            }

            ((EventEmitter)Ready).Trigger();
        }

        /// <inheritdoc />
        public void Destroy()
        {
            Dispose();
        }

        /// <inheritdoc />
        public void Dispose()
        {
            Close();
        }

        /// <summary>
        /// Closes the synth output and disposes all resources.
        /// </summary>
        public void Close()
        {
            var context = _context;
            _context = null;
            if (context != null)
            {
                context.Stop();
                context.Dispose();
            }

            lock (_lock)
            {
                ClearRing();
            }
        }

        /// <inheritdoc />
        public void Play()
        {
            RequestBuffers();
            _context?.Play();
        }

        /// <inheritdoc />
        public void Pause()
        {
            var context = _context;
            if (context != null && context.PlaybackState == PlaybackState.Playing)
            {
                context.Pause();
            }
        }

        /// <inheritdoc />
        public void AddSamples(Float32Array f)
        {
            lock (_lock)
            {
                var length = (int)f.Length;
                var free = _ring.Length - _count;
                if (length > free)
                {
                    length = free;
                }

                for (var i = 0; i < length; i++)
                {
                    _ring[_writePosition] = (float)f[i];
                    _writePosition = (_writePosition + 1) % _ring.Length;
                }

                _count += length;
                _requestedBufferCount--;
            }
        }

        /// <inheritdoc />
        public void ResetSamples()
        {
            lock (_lock)
            {
                ClearRing();
            }
        }

        private void ClearRing()
        {
            _readPosition = 0;
            _writePosition = 0;
            _count = 0;
            System.Array.Clear(_ring, 0, _ring.Length);
        }

        private void RequestBuffers()
        {
            // when less than half of the buffers are filled or requested, request another half
            var halfBufferCount = _bufferCount / 2;
            var halfSamples = halfBufferCount * BufferSize;
            int bufferedSamples;
            lock (_lock)
            {
                bufferedSamples = _count + _requestedBufferCount * BufferSize;
            }

            if (bufferedSamples < halfSamples)
            {
                for (var i = 0; i < halfBufferCount; i++)
                {
                    lock (_lock)
                    {
                        _requestedBufferCount++;
                    }

                    ((EventEmitter)SampleRequest).Trigger();
                }
            }
        }

        /// <inheritdoc />
        public override int Read(float[] buffer, int offset, int count)
        {
            int samplesFromBuffer;
            lock (_lock)
            {
                samplesFromBuffer = System.Math.Min(count, _count);
                for (var i = 0; i < samplesFromBuffer; i++)
                {
                    buffer[offset + i] = _ring[_readPosition];
                    _readPosition = (_readPosition + 1) % _ring.Length;
                }

                _count -= samplesFromBuffer;
            }

            System.Array.Clear(buffer, offset + samplesFromBuffer, count - samplesFromBuffer);

            ((EventEmitterOfT<double>)SamplesPlayed).Trigger(samplesFromBuffer / 2);

            RequestBuffers();

            return count;
        }

        /// <inheritdoc />
        public IEventEmitter Ready { get; } = new EventEmitter();

        /// <inheritdoc />
        public IEventEmitterOfT<double> SamplesPlayed { get; } = new EventEmitterOfT<double>();

        /// <inheritdoc />
        public IEventEmitter SampleRequest { get; } = new EventEmitter();

        /// <inheritdoc />
        public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
        {
            return Task.FromResult(DirectSoundSynthDevice.EnumerateDirectSoundOutputDevices());
        }

        /// <inheritdoc />
        public Task SetOutputDevice(ISynthOutputDevice? device)
        {
            if (_context != null)
            {
                _context.Stop();
                lock (_lock)
                {
                    ClearRing();
                }

                _context.Dispose();
            }

            _context = new DirectSoundOut(DirectSoundSynthDevice.DeviceGuid(device), DirectSoundLatency);
            _device = device;
            _context.Init(this);

            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task<ISynthOutputDevice?> GetOutputDevice()
        {
            return Task.FromResult(_device);
        }
    }
}

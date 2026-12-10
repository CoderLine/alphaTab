using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Model;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace AlphaTab
{
    /// <summary>
    /// Plays the backing track of a score through Media Foundation (decoding) and DirectSound (output).
    /// </summary>
    /// <remarks>
    /// The volume is applied to the samples, because DirectSound only accepts full volume. Positions are
    /// the decoder's position, so they follow seeks. All members are called on the UI thread; position
    /// updates and the media end are posted to it.
    /// </remarks>
    internal class NAudioBackingTrackOutput : IBackingTrackSynthOutput, IBackingTrackMediaEnd, IDisposable
    {
        private readonly Action<Action> _invokeUi;
        private readonly Action<Exception> _onError;
        private const int PreferredSampleRate = 44100;
        private const int DirectSoundLatency = 40;
        private const int TimeUpdateInterval = 50;

        /// <inheritdoc />
        public double SampleRate => PreferredSampleRate;

        private ISynthOutputDevice? _device;
        private StreamMediaFoundationReader? _audioFileReader;
        private VolumeSampleProvider? _volume;
        private DirectSoundOut? _context;
        private CancellationTokenSource? _timeUpdates;
        private bool _isPlaying;
        private double _masterVolume = 1;

        public double MasterVolume
        {
            get => _masterVolume;
            set
            {
                _masterVolume = value;
                if (_volume != null)
                {
                    _volume.Volume = (float)value;
                }
            }
        }

        /// <param name="invokeUi">Posts an action to the UI thread.</param>
        /// <param name="onError">Reports a backing track that cannot be played (called on the UI thread).</param>
        public NAudioBackingTrackOutput(Action<Action> invokeUi, Action<Exception> onError)
        {
            _invokeUi = invokeUi;
            _onError = onError;
        }

        public double BackingTrackDuration => _audioFileReader?.TotalTime.TotalMilliseconds ?? 0;

        // not yet supported, NAudio is a bit tricky here, maybe we migrate to another lib?
        public double PlaybackRate { get; set; }

        public void SeekTo(double time)
        {
            if (_audioFileReader != null)
            {
                _audioFileReader.CurrentTime = TimeSpan.FromMilliseconds(time);
            }
        }

        public void LoadBackingTrack(BackingTrack backingTrack)
        {
            var wasPlaying = _isPlaying;
            Pause();
            DisposeContext();
            _audioFileReader?.Dispose();

            _audioFileReader = null;
            _volume = null;
            try
            {
                _audioFileReader = new StreamMediaFoundationReader(new System.IO.MemoryStream(
                    backingTrack.RawAudioFile!.Buffer.Raw,
                    (int)backingTrack.RawAudioFile!.ByteOffset,
                    (int)backingTrack.RawAudioFile.Length
                ));
            }
            catch (Exception e)
            {
                _onError(new AlphaTabError(AlphaTabErrorType.General,
                    "Media Foundation cannot decode the backing track (e.g. Ogg Vorbis without a codec installed).",
                    e));
                return;
            }

            _volume = new VolumeSampleProvider(_audioFileReader.ToSampleProvider())
            {
                Volume = (float)_masterVolume
            };

            OpenContext(new DirectSoundOut(DirectSoundSynthDevice.DeviceGuid(_device), DirectSoundLatency));
            if (wasPlaying)
            {
                Play();
            }
        }

        private void OpenContext(DirectSoundOut context)
        {
            _context = context;
            context.PlaybackStopped += OnPlaybackStopped;
            if (_volume != null)
            {
                context.Init(_volume);
            }
        }

        private void DisposeContext()
        {
            var context = _context;
            if (context != null)
            {
                // stops requested here are no media end
                context.PlaybackStopped -= OnPlaybackStopped;
                context.Stop();
                context.Dispose();
                _context = null;
            }
        }

        private void OnPlaybackStopped(object? sender, StoppedEventArgs e)
        {
            // DirectSoundOut stops on its own only when the reader is exhausted (or on a device error)
            if (sender == _context && e.Exception == null)
            {
                _invokeUi(() =>
                {
                    if (sender == _context)
                    {
                        _isPlaying = false;
                        StopTimeUpdates();
                        ((EventEmitter)MediaEnded).Trigger();
                    }
                });
            }
        }

        public void Open(double bufferTimeInMilliseconds)
        {
            ((EventEmitter)Ready).Trigger();
        }

        public void Destroy()
        {
            Dispose();
        }

        public void Dispose()
        {
            _isPlaying = false;
            StopTimeUpdates();
            // the device reads from the reader until it is stopped
            DisposeContext();
            _audioFileReader?.Dispose();
            _audioFileReader = null;
            _volume = null;
        }

        public void Play()
        {
            var context = _context;
            if (context == null || _volume == null)
            {
                return;
            }

            context.Play();
            _isPlaying = true;
            StartTimeUpdates();
        }

        public void Pause()
        {
            // a device stopped at the media end stays stopped, so Play restarts its playback thread
            if (_context != null && _context.PlaybackState == PlaybackState.Playing)
            {
                _context.Pause();
            }

            _isPlaying = false;
            StopTimeUpdates();
        }

        private void StartTimeUpdates()
        {
            StopTimeUpdates();
            var updates = new CancellationTokenSource();
            _timeUpdates = updates;
            var token = updates.Token;
            _ = Task.Run(async () =>
            {
                while (!token.IsCancellationRequested)
                {
                    var reader = _audioFileReader;
                    double position;
                    try
                    {
                        position = reader?.CurrentTime.TotalMilliseconds ?? -1;
                    }
                    catch (ObjectDisposedException)
                    {
                        return;
                    }

                    if (position >= 0)
                    {
                        _invokeUi(() =>
                        {
                            if (!token.IsCancellationRequested)
                            {
                                ((EventEmitterOfT<double>)TimeUpdate).Trigger(position);
                            }
                        });
                    }

                    try
                    {
                        await Task.Delay(TimeUpdateInterval, token);
                    }
                    catch (OperationCanceledException)
                    {
                        return;
                    }
                }
            });
        }

        /// <summary>Stops the position updates; an update already posted is dropped.</summary>
        private void StopTimeUpdates()
        {
            var updates = _timeUpdates;
            if (updates != null)
            {
                _timeUpdates = null;
                updates.Cancel();
                updates.Dispose();
            }
        }

        public void AddSamples(Float32Array samples)
        {
        }

        public void ResetSamples()
        {
        }

        public void Activate()
        {
        }

        /// <inheritdoc />
        public IEventEmitter Ready { get; } = new EventEmitter();

        /// <inheritdoc />
        public IEventEmitterOfT<double> SamplesPlayed { get; } = new EventEmitterOfT<double>();

        /// <inheritdoc />
        public IEventEmitterOfT<double> TimeUpdate { get; } = new EventEmitterOfT<double>();

        /// <inheritdoc />
        public IEventEmitter MediaEnded { get; } = new EventEmitter();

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
            var wasPlaying = _isPlaying;
            Pause();
            DisposeContext();

            _device = device;
            OpenContext(new DirectSoundOut(DirectSoundSynthDevice.DeviceGuid(device), DirectSoundLatency));
            if (wasPlaying)
            {
                Play();
            }

            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task<ISynthOutputDevice?> GetOutputDevice()
        {
            return Task.FromResult(_device);
        }
    }
}

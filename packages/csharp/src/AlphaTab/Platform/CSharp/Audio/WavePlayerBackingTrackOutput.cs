using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Model;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace AlphaTab.AlphaSynth.Platform.Windows
{
    /// <summary>
    /// The opening of the NAudio players and readers a <see cref="WavePlayerBackingTrackOutput"/> plays
    /// the backing track with.
    /// </summary>
    internal interface IWavePlayerBackend
    {
        /// <summary>
        /// Opens the player on the output device with <paramref name="deviceId"/>, or the default device
        /// for <c>null</c>.
        /// </summary>
        IWavePlayer OpenPlayer(string? deviceId);

        /// <summary>The selectable output devices.</summary>
        IList<ISynthOutputDevice> EnumerateDevices();

        /// <summary>Opens a reader for the audio file in <paramref name="data"/>, which is not Ogg Vorbis.</summary>
        /// <exception cref="Exception">The format is not supported.</exception>
        WaveStream OpenReader(Stream data);
    }

    /// <summary>
    /// The output of <see cref="PlayerMode.EnabledBackingTrack"/> on NAudio 3: plays the audio file of
    /// the backing track on a player of an <see cref="IWavePlayerBackend"/>. Ogg Vorbis files are decoded
    /// by <see cref="BackingTrackReaders"/>, all others by the reader of the backend.
    /// </summary>
    /// <remarks>
    /// Ogg Vorbis is decoded on the thread pool: until it is, the duration is 0, and play, pause and seek
    /// are kept and applied once the track is ready.
    /// The volume is applied to the samples, so every player supports it. The reported time is the
    /// reader position minus the player's latency, so it follows the audible audio and is right after a
    /// seek. Reads, seeks and position queries are serialised, as NAudio readers are not thread-safe.
    /// Changing the output device keeps the position and the pause state. Created and called on the UI
    /// thread; <see cref="TimeUpdate"/> and <see cref="MediaEnded"/> are raised there.
    /// </remarks>
    internal sealed class WavePlayerBackingTrackOutput : IBackingTrackSynthOutput, IBackingTrackMediaEnd,
        IDisposable
    {
        private const int TimeUpdateIntervalMilliseconds = 50;

        private readonly object _readLock = new object();
        private readonly IWavePlayerBackend _backend;
        private readonly BackingTrackReaders _readers;
        private readonly Action<Action> _postToUi;
        private readonly Action<Exception> _onError;
        private WaveStream? _reader;
        private VolumeSampleProvider? _volume;
        private IWavePlayer? _player;
        private ISynthOutputDevice? _device;
        private Timer? _timeUpdates;
        private bool _isPlaying;
        private bool _playerStarted;
        private double _masterVolume = 1;
        private double _pendingSeek;

        /// <param name="backend">Opens the players and readers.</param>
        /// <param name="postToUi">Runs an action on the UI thread, asynchronously.</param>
        /// <param name="onError">Receives the errors of loading and playing, on the UI thread.</param>
        public WavePlayerBackingTrackOutput(IWavePlayerBackend backend, Action<Action> postToUi,
            Action<Exception> onError)
        {
            _backend = backend;
            _readers = new BackingTrackReaders(backend.OpenReader, postToUi);
            _postToUi = postToUi;
            _onError = onError;
        }

        /// <inheritdoc />
        public double SampleRate => 44100;

        /// <inheritdoc />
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

        /// <inheritdoc />
        public double BackingTrackDuration => _reader?.TotalTime.TotalMilliseconds ?? 0;

        /// <summary>Playback rates other than 1 are not supported; the value is kept only.</summary>
        public double PlaybackRate { get; set; } = 1;

        /// <inheritdoc />
        public void SeekTo(double time)
        {
            var reader = _reader;
            if (reader == null)
            {
                _pendingSeek = time;
                return;
            }

            lock (_readLock)
            {
                reader.CurrentTime = TimeSpan.FromMilliseconds(System.Math.Max(0, time));
            }
        }

        /// <inheritdoc />
        public void LoadBackingTrack(BackingTrack backingTrack)
        {
            ClosePlayer();
            CloseReader();
            _readers.Cancel();
            _pendingSeek = 0;
            var file = backingTrack.RawAudioFile;
            if (file == null)
            {
                return;
            }

            _readers.Open(file, OnReaderOpened, e => _onError(new AlphaTabError(AlphaTabErrorType.BackingTrack,
                "The backing track cannot be decoded: its audio format is not supported.", e)));
        }

        private void OnReaderOpened(WaveStream reader)
        {
            try
            {
                _reader = reader;
                _volume = new VolumeSampleProvider(new LockedSampleProvider(reader.ToSampleProvider(), _readLock))
                {
                    Volume = (float)_masterVolume
                };
                OpenPlayer();
            }
            catch (Exception e)
            {
                ClosePlayer();
                CloseReader();
                _onError(e);
                return;
            }

            if (_pendingSeek > 0)
            {
                SeekTo(_pendingSeek);
            }

            if (_isPlaying)
            {
                Play();
            }
        }

        private void OpenPlayer()
        {
            var player = _backend.OpenPlayer(_device?.DeviceId);
            try
            {
                player.Init(_volume!.ToWaveProvider());
            }
            catch
            {
                player.Dispose();
                throw;
            }

            player.PlaybackStopped += OnPlaybackStopped;
            _player = player;
            _playerStarted = false;
        }

        private void OnPlaybackStopped(object? sender, StoppedEventArgs e)
        {
            // A player stops on its own at the end of the reader or on a device error; stops requested
            // here unsubscribe first.
            var exception = e.Exception;
            _postToUi(() =>
            {
                if (!ReferenceEquals(sender, _player))
                {
                    return;
                }

                StopTimeUpdates();
                _isPlaying = false;
                if (exception != null)
                {
                    _onError(exception);
                }
                else
                {
                    ((EventEmitter)MediaEnded).Trigger();
                }
            });
        }

        /// <inheritdoc />
        public void Open(double bufferTimeInMilliseconds)
        {
            ((EventEmitter)Ready).Trigger();
        }

        /// <inheritdoc />
        public void Play()
        {
            if (_player == null)
            {
                _isPlaying = true;
                return;
            }

            // Not every player restarts after it stopped on its own (ALSA drains and closes its stream).
            if (_playerStarted && _player.PlaybackState == PlaybackState.Stopped)
            {
                try
                {
                    ClosePlayer();
                    OpenPlayer();
                }
                catch (Exception e)
                {
                    _onError(e);
                    return;
                }
            }

            _isPlaying = true;
            _playerStarted = true;
            _player!.Play();
            StartTimeUpdates();
        }

        /// <inheritdoc />
        public void Pause()
        {
            _isPlaying = false;
            StopTimeUpdates();
            if (_player is { PlaybackState: PlaybackState.Playing } player)
            {
                player.Pause();
            }

            ReportTime();
        }

        private void StartTimeUpdates()
        {
            _timeUpdates ??= new Timer(_ => _postToUi(() =>
            {
                if (_isPlaying)
                {
                    ReportTime();
                }
            }), null, 0, TimeUpdateIntervalMilliseconds);
        }

        private void StopTimeUpdates()
        {
            _timeUpdates?.Dispose();
            _timeUpdates = null;
        }

        private void ReportTime()
        {
            var reader = _reader;
            if (reader == null)
            {
                return;
            }

            TimeSpan position;
            lock (_readLock)
            {
                position = reader.CurrentTime;
            }

            if (_isPlaying && _player is IWaveLatency latency)
            {
                position -= latency.CurrentLatency;
            }

            ((EventEmitterOfT<double>)TimeUpdate).Trigger(System.Math.Max(0, position.TotalMilliseconds));
        }

        /// <inheritdoc />
        public void Destroy()
        {
            Dispose();
        }

        /// <summary>Stops playing and closes the backing track; the player stops before its reader.</summary>
        public void Dispose()
        {
            _isPlaying = false;
            _readers.Cancel();
            StopTimeUpdates();
            ClosePlayer();
            CloseReader();
        }

        private void ClosePlayer()
        {
            var player = _player;
            if (player != null)
            {
                player.PlaybackStopped -= OnPlaybackStopped;
                _player = null;
                player.Stop();
                player.Dispose();
            }
        }

        private void CloseReader()
        {
            var reader = _reader;
            _reader = null;
            _volume = null;
            if (reader != null)
            {
                lock (_readLock)
                {
                    reader.Dispose();
                }
            }
        }

        /// <inheritdoc />
        public void AddSamples(Float32Array samples)
        {
        }

        /// <inheritdoc />
        public void ResetSamples()
        {
        }

        /// <inheritdoc />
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
            return Task.FromResult(_backend.EnumerateDevices());
        }

        /// <inheritdoc />
        public Task SetOutputDevice(ISynthOutputDevice? device)
        {
            var wasPlaying = _isPlaying;
            Pause();
            ClosePlayer();
            _device = device;
            if (_reader != null)
            {
                try
                {
                    OpenPlayer();
                    if (wasPlaying)
                    {
                        Play();
                    }
                }
                catch (Exception e)
                {
                    _onError(e);
                }
            }

            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task<ISynthOutputDevice?> GetOutputDevice()
        {
            return Task.FromResult(_device);
        }

        /// <summary>Reads its source under a lock shared with seeks and position queries.</summary>
        private sealed class LockedSampleProvider : ISampleProvider
        {
            private readonly ISampleProvider _source;
            private readonly object _lock;

            public LockedSampleProvider(ISampleProvider source, object sync)
            {
                _source = source;
                _lock = sync;
            }

            public WaveFormat WaveFormat => _source.WaveFormat;

            public int Read(Span<float> buffer)
            {
                lock (_lock)
                {
                    return _source.Read(buffer);
                }
            }
        }
    }
}

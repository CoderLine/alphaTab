using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Android.Content;
using Android.Media;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Model;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;

namespace AlphaTab.Maui.Platforms.Android;

/// <summary>The output of <see cref="PlayerMode.EnabledBackingTrack"/>: the audio file in a <see cref="MediaPlayer"/>.</summary>
internal sealed class AndroidBackingTrackSynthOutput : IBackingTrackSynthOutput, IBackingTrackMediaEnd
{
    private const int PreferredSampleRate = 44100;
    private const int TimeUpdateIntervalMs = 50;

    private readonly Context _context;
    private readonly Action<Action> _invoke;
    private readonly MediaPlayer _player;
    private readonly Timer _timeUpdates;
    private double _masterVolume = 1.0;
    private double _playbackRate = 1.0;
    private ISynthOutputDevice? _device;

    /// <param name="context">Lists the output devices.</param>
    /// <param name="invoke">Runs the event handlers on the thread of the player.</param>
    public AndroidBackingTrackSynthOutput(Context context, Action<Action> invoke)
    {
        _context = context;
        _invoke = invoke;
        _player = OperatingSystem.IsAndroidVersionAtLeast(34) ? new MediaPlayer(context) : new MediaPlayer();
        _player.Completion += (_, _) => _invoke(() => ((EventEmitter)MediaEnded).Trigger());
        _timeUpdates = new Timer(_ => UpdatePosition());
    }

    public IEventEmitter MediaEnded { get; } = new EventEmitter();

    public double SampleRate => PreferredSampleRate;

    public double MasterVolume
    {
        get => _masterVolume;
        set
        {
            _masterVolume = value;
            _player.SetVolume((float)value, (float)value);
        }
    }

    public double BackingTrackDuration => _player.Duration;

    // the media player has no speed before a file is loaded, and setting one starts it
    public double PlaybackRate
    {
        get => _playbackRate;
        set
        {
            _playbackRate = value;
            if (_player.IsPlaying)
            {
                ApplyPlaybackRate();
            }
        }
    }

    private void ApplyPlaybackRate()
    {
        _player.PlaybackParams = _player.PlaybackParams!.SetSpeed((float)_playbackRate)!;
    }

    public void SeekTo(double time)
    {
        _player.SeekTo((int)time);
    }

    public void LoadBackingTrack(BackingTrack backingTrack)
    {
        _player.Reset();
        _player.SetAudioAttributes(new AudioAttributes.Builder()
            .SetContentType(AudioContentType.Music)!
            .SetUsage(AudioUsageKind.Media)!
            .Build()!);
        _player.SetDataSource(new BytesMediaDataSource(backingTrack.RawAudioFile!));
        _player.Prepare();
    }

    public void Open(double bufferTimeInMilliseconds)
    {
        ((EventEmitter)Ready).Trigger();
    }

    public void Destroy()
    {
        _timeUpdates.Dispose();
        _player.Reset();
        _player.Release();
        _player.Dispose();
    }

    private void UpdatePosition()
    {
        double time = _player.CurrentPosition;
        _invoke(() => ((EventEmitterOfT<double>)TimeUpdate).Trigger(time));
    }

    public void Play()
    {
        _player.Start();
        ApplyPlaybackRate();
        _timeUpdates.Change(0, TimeUpdateIntervalMs);
    }

    public void Pause()
    {
        _player.Pause();
        _timeUpdates.Change(Timeout.Infinite, Timeout.Infinite);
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

    public IEventEmitter Ready { get; } = new EventEmitter();
    public IEventEmitterOfT<double> SamplesPlayed { get; } = new EventEmitterOfT<double>();
    public IEventEmitterOfT<double> TimeUpdate { get; } = new EventEmitterOfT<double>();
    public IEventEmitter SampleRequest { get; } = new EventEmitter();

    public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
    {
        var audioManager = _context.GetSystemService(Context.AudioService) as AudioManager;
        IList<ISynthOutputDevice> devices = audioManager?.GetDevices(GetDevicesTargets.Outputs)?
            .Where(d => d.IsSink)
            .Select(d => (ISynthOutputDevice)new MediaPlayerOutputDevice(d))
            .ToList() ?? new List<ISynthOutputDevice>();
        return Task.FromResult(devices);
    }

    public Task SetOutputDevice(ISynthOutputDevice? device)
    {
        _player.SetPreferredDevice((device as MediaPlayerOutputDevice)?.Device);
        _device = device;
        return Task.CompletedTask;
    }

    public Task<ISynthOutputDevice?> GetOutputDevice()
    {
        return Task.FromResult(_device);
    }

    private sealed class BytesMediaDataSource : MediaDataSource
    {
        private readonly Uint8Array _data;

        public BytesMediaDataSource(Uint8Array data)
        {
            _data = data;
        }

        public override long Size => (long)_data.Length;

        public override int ReadAt(long position, byte[]? buffer, int offset, int size)
        {
            var length = (long)_data.Length;
            if (buffer == null || position >= length)
            {
                return -1;
            }

            var count = (int)System.Math.Min(size, length - position);
            System.Array.Copy(_data.Buffer.Raw, (long)_data.ByteOffset + position, buffer, offset, count);
            return count;
        }

        public override void Close()
        {
        }
    }

    private sealed class MediaPlayerOutputDevice : ISynthOutputDevice
    {
        public MediaPlayerOutputDevice(AudioDeviceInfo device)
        {
            Device = device;
        }

        public AudioDeviceInfo Device { get; }
        public string DeviceId => Device.Id.ToString();
        public string Label => Device.ProductName ?? "";
        public bool IsDefault => false;
    }
}

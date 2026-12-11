using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Android.Content;
using Android.Media;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using Encoding = Android.Media.Encoding;

namespace AlphaTab.Maui.Platforms.Android;

/// <summary>
/// The Android device of the synthesizer player: a float <see cref="AudioTrack"/> (usage media) playing
/// the ring of the synthesis thread, routable to the output devices of the <see cref="AudioManager"/>.
/// The <see cref="AlphaTabView"/> plays through it; <see cref="Open"/> gives it to
/// <see cref="AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice"/>.
/// </summary>
/// <remarks>
/// The device plays from creation to disposal: pause, stop and seek are handled in the ring. A writer
/// thread at audio priority pulls one quantum at a time and hands it to a blocking write, which paces
/// it at the device rate. After every write the frames pulled but not yet presented become the ring's
/// output latency, so reported positions follow the audible audio.
/// </remarks>
/// <example>
/// <code>
/// var player = AlphaSynth.CreateWithAudioDevice(settings, AudioTrackSynthDevice.Open);
/// </code>
/// </example>
/// <since>1.10.0</since>
public sealed class AudioTrackSynthDevice : ISynthAudioDevice
{
    private const int QuantumFrames = 512;

    private readonly Context _context;
    private readonly SpscAudioSink _sink;
    private readonly int _sampleRate;
    private readonly AudioTrack _track;
    private readonly Thread _thread;
    private readonly object _lock = new();
    private volatile bool _stopped;
    private ISynthOutputDevice? _selected;

    /// <summary>
    /// Opens a device on the application context, pulling interleaved stereo frames from
    /// <paramref name="sink"/> at <paramref name="sampleRate"/> (Hz).
    /// </summary>
    public static ISynthAudioDevice Open(SpscAudioSink sink, int sampleRate)
    {
        return new AudioTrackSynthDevice(global::Android.App.Application.Context, sink, sampleRate);
    }

    /// <summary>
    /// Opens a device pulling interleaved stereo frames from <paramref name="sink"/> at
    /// <paramref name="sampleRate"/> (Hz); <paramref name="context"/> lists the output devices.
    /// </summary>
    public AudioTrackSynthDevice(Context context, SpscAudioSink sink, int sampleRate)
    {
        _context = context;
        _sink = sink;
        _sampleRate = sampleRate;
        var minBytes = AudioTrack.GetMinBufferSize(sampleRate, ChannelOut.Stereo, Encoding.PcmFloat);
        _track = new AudioTrack.Builder()
            .SetAudioAttributes(new AudioAttributes.Builder()
                .SetUsage(AudioUsageKind.Media)!
                .SetContentType(AudioContentType.Music)!
                .Build()!)
            .SetAudioFormat(new AudioFormat.Builder()
                .SetSampleRate(sampleRate)!
                .SetEncoding(Encoding.PcmFloat)!
                .SetChannelMask(ChannelOut.Stereo)!
                .Build()!)
            .SetBufferSizeInBytes(Math.Max(minBytes, QuantumFrames * 2 * 4))
            .SetTransferMode(AudioTrackMode.Stream)
            .Build();
        _track.Play();
        _thread = new Thread(WriteLoop) { Name = "alphaSynth AudioTrack output", IsBackground = true };
        _thread.Start();
    }

    /// <inheritdoc />
    public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
    {
        IList<ISynthOutputDevice> devices = Devices()
            .Select(d => (ISynthOutputDevice)new AudioTrackOutputDevice(d.Id.ToString(), d.ProductName ?? ""))
            .ToList();
        return Task.FromResult(devices);
    }

    /// <inheritdoc />
    public Task SetOutputDevice(ISynthOutputDevice? device)
    {
        var info = device == null ? null : Devices().FirstOrDefault(d => d.Id.ToString() == device.DeviceId);
        lock (_lock)
        {
            if (!_stopped)
            {
                _track.SetPreferredDevice(info);
                _selected = device;
            }
        }

        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task<ISynthOutputDevice?> GetOutputDevice()
    {
        return Task.FromResult(_selected);
    }

    /// <inheritdoc />
    public void Dispose()
    {
        lock (_lock)
        {
            if (_stopped)
            {
                return;
            }

            _stopped = true;
        }

        _track.Pause();
        _track.Flush();
        _thread.Join();
        _track.Stop();
        _track.Release();
        _track.Dispose();
    }

    private IEnumerable<AudioDeviceInfo> Devices()
    {
        var audioManager = _context.GetSystemService(Context.AudioService) as AudioManager;
        return audioManager?.GetDevices(GetDevicesTargets.Outputs)?.Where(d => d.IsSink) ??
               Enumerable.Empty<AudioDeviceInfo>();
    }

    private void WriteLoop()
    {
        global::Android.OS.Process.SetThreadPriority(global::Android.OS.ThreadPriority.Audio);
        const int floats = QuantumFrames * 2;
        var buffer = new float[floats];
        var timestamp = new AudioTimestamp();
        long framesRead = 0;
        while (!_stopped)
        {
            _sink.Read(buffer, 0, QuantumFrames);
            framesRead += QuantumFrames;
            var offset = 0;
            while (offset < floats && !_stopped)
            {
                var written = _track.Write(buffer, offset, floats - offset, WriteMode.Blocking);
                if (written < 0)
                {
                    // track error (e.g. the device is gone): back off instead of draining the ring
                    Thread.Sleep(10);
                    break;
                }

                if (written == 0)
                {
                    break;
                }

                offset += written;
            }

            _sink.OutputLatencyFrames = _track.GetTimestamp(timestamp)
                ? PendingFrames(framesRead, timestamp.FramePosition, timestamp.NanoTime,
                    Java.Lang.JavaSystem.NanoTime(), _sampleRate)
                : _track.BufferSizeInFrames + QuantumFrames;
        }
    }

    /// <summary>
    /// Frames pulled from the ring that the device has not presented at <paramref name="nowNanos"/>:
    /// <paramref name="framesRead"/> minus the presented frames extrapolated from a timestamp; at least 0.
    /// </summary>
    internal static int PendingFrames(long framesRead, long presentedFrames, long presentedNanos, long nowNanos,
        int sampleRate)
    {
        var presented = presentedFrames + (nowNanos - presentedNanos) * sampleRate / 1_000_000_000L;
        return (int)Math.Max(0L, Math.Min(framesRead - presented, int.MaxValue));
    }

    private sealed class AudioTrackOutputDevice : ISynthOutputDevice
    {
        public AudioTrackOutputDevice(string deviceId, string label)
        {
            DeviceId = deviceId;
            Label = label;
        }

        public string DeviceId { get; }
        public string Label { get; }
        public bool IsDefault => false;
    }
}

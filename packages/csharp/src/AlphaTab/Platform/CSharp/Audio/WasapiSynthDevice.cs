using System;
using System.Collections.Generic;
using System.Runtime.Versioning;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.AlphaSynth.Platform.Windows;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace AlphaTab
{
    /// <summary>
    /// The WASAPI device of the synthesizer player on Windows (NAudio): plays the ring of the synthesis
    /// thread in shared mode, event driven, on the default or a selected playback device.
    /// </summary>
    /// <remarks>
    /// The device plays from creation to disposal; pause, stop and seek are handled in the ring. Its
    /// buffer is the ring's output latency, so reported positions follow the audible audio. Without a
    /// selected device it follows the system default: when the user picks another default playback
    /// device, the output moves there. When the selected device disappears, the output falls back to
    /// the default device. The Avalonia and MAUI controls play through it on Windows; <see cref="Open"/>
    /// gives it to <see cref="AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice"/>.
    ///
    /// Available in the .NET 10 build of <c>AlphaTab</c>. It plays through NAudio 3, which the package
    /// does not bring in: apps without the Avalonia or MAUI package reference <c>NAudio.Wasapi</c> 3.
    /// </remarks>
    [SupportedOSPlatform("windows")]
    public sealed class WasapiSynthDevice : ISynthAudioDevice
    {
        private const int LatencyMilliseconds = 40;

        private readonly object _lock = new object();
        private readonly SpscAudioSink _sink;
        private readonly int _sampleRate;
        private readonly IWaveProvider _source;
        private readonly MMDeviceEnumerator _enumerator;
        private readonly MMDeviceNotificationClient _notifications;
        private WasapiPlayer? _player;
        private MMDevice? _device;
        private ISynthOutputDevice? _selected;
        private bool _disposed;

        /// <summary>
        /// Opens the default WASAPI playback device, pulling interleaved stereo frames from
        /// <paramref name="sink"/> at <paramref name="sampleRate"/> (Hz). The audio engine converts to
        /// the device format.
        /// </summary>
        /// <exception cref="System.Runtime.InteropServices.COMException">There is no playback device.</exception>
        /// <example>
        /// <code>
        /// var settings = new Settings();
        /// settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
        /// var player = AlphaSynth.CreateWithAudioDevice(settings, WasapiSynthDevice.Open);
        /// </code>
        /// </example>
        public static ISynthAudioDevice Open(SpscAudioSink sink, int sampleRate)
        {
            return new WasapiSynthDevice(sink, sampleRate);
        }

        private WasapiSynthDevice(SpscAudioSink sink, int sampleRate)
        {
            _sink = sink;
            _sampleRate = sampleRate;
            _source = new NAudioSynthAudioProvider(sink, sampleRate).ToWaveProvider();
            _enumerator = new MMDeviceEnumerator();
            try
            {
                Start(null);
                // Raised on the audio service thread, which must not be blocked by re-creating the output.
                _notifications = _enumerator.CreateNotificationClient(useSynchronizationContext: false);
                _notifications.DefaultDeviceChanged += OnDefaultDeviceChanged;
            }
            catch
            {
                DisposePlayer();
                _enumerator.Dispose();
                throw;
            }
        }

        /// <summary>Starts the output on the device with <paramref name="deviceId"/>, or the default one.</summary>
        private void Start(string? deviceId)
        {
            MMDevice? device = null;
            if (deviceId != null)
            {
                try
                {
                    device = _enumerator.GetDevice(deviceId);
                    if (device.State != DeviceState.Active)
                    {
                        device.Dispose();
                        device = null;
                    }
                }
                catch (Exception)
                {
                    device = null;
                }
            }

            device ??= _enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Console);
            WasapiPlayer player;
            try
            {
                player = new WasapiPlayerBuilder()
                    .WithDevice(device)
                    .WithSharedMode()
                    .WithEventSync()
                    .WithLatency(LatencyMilliseconds)
                    .Build();
                player.Init(_source);
            }
            catch
            {
                device.Dispose();
                throw;
            }

            _sink.OutputLatencyFrames = (int)System.Math.Round(player.AverageLatency.TotalSeconds * _sampleRate);
            player.PlaybackStopped += OnPlaybackStopped;
            _device = device;
            _player = player;
            player.Play();
        }

        private void OnDefaultDeviceChanged(object? sender, DefaultDeviceChangedEventArgs e)
        {
            if (e.Flow == DataFlow.Render && e.Role == Role.Console)
            {
                ThreadPool.QueueUserWorkItem(_ => Restart(followsDefaultOnly: true));
            }
        }

        private void OnPlaybackStopped(object? sender, StoppedEventArgs e)
        {
            // The output only stops on its own when its device failed, e.g. it was unplugged.
            if (e.Exception != null && ReferenceEquals(sender, _player))
            {
                ThreadPool.QueueUserWorkItem(_ => Restart(followsDefaultOnly: false));
            }
        }

        private void Restart(bool followsDefaultOnly)
        {
            lock (_lock)
            {
                if (_disposed || (followsDefaultOnly && _selected != null))
                {
                    return;
                }

                DisposePlayer();
                try
                {
                    Start(_selected?.DeviceId);
                }
                catch (Exception)
                {
                    // No playback device right now; a later default-device change starts the output again.
                }
            }
        }

        /// <inheritdoc />
        public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
        {
            return Task.FromResult(EnumerateWasapiOutputDevices(_enumerator));
        }

        /// <summary>The active WASAPI playback devices, flagged with the system default.</summary>
        internal static IList<ISynthOutputDevice> EnumerateWasapiOutputDevices(MMDeviceEnumerator enumerator)
        {
            string? defaultId = null;
            if (enumerator.TryGetDefaultAudioEndpoint(DataFlow.Render, Role.Console, out var defaultDevice))
            {
                defaultId = defaultDevice.ID;
                defaultDevice.Dispose();
            }

            IList<ISynthOutputDevice> result = new List<ISynthOutputDevice>();
            using (var devices = enumerator.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
            {
                foreach (var device in devices)
                {
                    result.Add(new WasapiOutputDevice(device.ID, device.FriendlyName, device.ID == defaultId));
                    device.Dispose();
                }
            }

            return result;
        }

        /// <inheritdoc />
        public Task SetOutputDevice(ISynthOutputDevice? device)
        {
            lock (_lock)
            {
                if (_disposed)
                {
                    return Task.CompletedTask;
                }

                DisposePlayer();
                _selected = device;
                Start(device?.DeviceId);
            }

            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task<ISynthOutputDevice?> GetOutputDevice()
        {
            return Task.FromResult(_selected);
        }

        /// <summary>Stops playing.</summary>
        public void Dispose()
        {
            lock (_lock)
            {
                if (_disposed)
                {
                    return;
                }

                _disposed = true;
                _notifications.DefaultDeviceChanged -= OnDefaultDeviceChanged;
                _notifications.Dispose();
                DisposePlayer();
            }

            _enumerator.Dispose();
        }

        private void DisposePlayer()
        {
            var player = _player;
            if (player != null)
            {
                player.PlaybackStopped -= OnPlaybackStopped;
                _player = null;
                player.Dispose();
            }

            _device?.Dispose();
            _device = null;
        }

        private sealed class WasapiOutputDevice : ISynthOutputDevice
        {
            public WasapiOutputDevice(string deviceId, string label, bool isDefault)
            {
                DeviceId = deviceId;
                Label = label;
                IsDefault = isDefault;
            }

            public string DeviceId { get; }
            public string Label { get; }
            public bool IsDefault { get; }
        }
    }
}

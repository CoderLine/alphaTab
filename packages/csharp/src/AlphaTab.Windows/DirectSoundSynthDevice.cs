using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.AlphaSynth.Platform.Windows;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using NAudio.Wave;

namespace AlphaTab
{
    /// <summary>
    /// The DirectSound device of the synthesizer player on Windows (NAudio): plays the ring of the
    /// synthesis thread on a selectable DirectSound device.
    /// </summary>
    /// <remarks>
    /// The device plays from creation to disposal; pause, stop and seek are handled in the ring. Its
    /// configured latency is the ring's output latency, so reported positions follow the audible audio.
    /// The WPF and WinForms controls play through it; <see cref="Open(SpscAudioSink, int)"/> gives it to
    /// <see cref="AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice"/>.
    /// </remarks>
    public sealed class DirectSoundSynthDevice : ISynthAudioDevice
    {
        private const int DirectSoundLatency = 40;

        private readonly NAudioSynthAudioProvider _provider;
        private DirectSoundOut? _device;
        private ISynthOutputDevice? _selected;

        /// <summary>
        /// Opens the DirectSound default playback device, pulling interleaved stereo frames from
        /// <paramref name="sink"/> at <paramref name="sampleRate"/> (Hz).
        /// </summary>
        /// <example>
        /// <code>
        /// var settings = new Settings();
        /// settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
        /// var player = AlphaSynth.CreateWithAudioDevice(settings, DirectSoundSynthDevice.Open);
        /// </code>
        /// </example>
        public static ISynthAudioDevice Open(SpscAudioSink sink, int sampleRate)
        {
            return new DirectSoundSynthDevice(sink, sampleRate);
        }

        internal DirectSoundSynthDevice(SpscAudioSink sink, int sampleRate)
        {
            _provider = new NAudioSynthAudioProvider(sink, sampleRate, DirectSoundLatency);
            Open(DirectSoundOut.DSDEVID_DefaultPlayback);
        }

        private void Open(Guid device)
        {
            _device = new DirectSoundOut(device, DirectSoundLatency);
            _device.Init(_provider);
            _device.Play();
        }

        /// <inheritdoc />
        public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
        {
            return Task.FromResult(EnumerateDirectSoundOutputDevices());
        }

        /// <summary>
        /// The DirectSound playback devices, flagged with the system default.
        /// </summary>
        internal static IList<ISynthOutputDevice> EnumerateDirectSoundOutputDevices()
        {
            var defaultPlayback = DirectSoundOut.DSDEVID_DefaultPlayback;
            Guid realDefault;
            try
            {
                GetDeviceID(ref defaultPlayback, out realDefault);
            }
            catch (COMException)
            {
                // DSERR_NODRIVER on machines without any playback device
                realDefault = Guid.Empty;
            }

            return DirectSoundOut.Devices
                .Where(d => d.Guid != Guid.Empty)
                .Select(d => (ISynthOutputDevice)new DirectSoundOutputDevice(d, realDefault))
                .ToList();
        }

        /// <summary>
        /// The DirectSound device GUID of a device from <see cref="EnumerateDirectSoundOutputDevices"/>,
        /// or the default playback device for <c>null</c>.
        /// </summary>
        internal static Guid DeviceGuid(ISynthOutputDevice? device)
        {
            return device == null ? DirectSoundOut.DSDEVID_DefaultPlayback : Guid.ParseExact(device.DeviceId, "N");
        }

        [DllImport("dsound.dll", CharSet = CharSet.Unicode,
            CallingConvention = CallingConvention.StdCall, SetLastError = true,
            PreserveSig = false)]
        private static extern void GetDeviceID(ref Guid pGuidSrc, out Guid pGuidDest);

        /// <inheritdoc />
        public Task SetOutputDevice(ISynthOutputDevice? device)
        {
            var guid = DeviceGuid(device);
            DisposeDevice();
            _selected = device;
            Open(guid);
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
            DisposeDevice();
        }

        private void DisposeDevice()
        {
            if (_device != null)
            {
                _device.Stop();
                _device.Dispose();
                _device = null;
            }
        }

        private sealed class DirectSoundOutputDevice : ISynthOutputDevice
        {
            public DirectSoundOutputDevice(DirectSoundDeviceInfo device, Guid defaultDevice)
            {
                DeviceId = device.Guid.ToString("N");
                Label = device.Description;
                IsDefault = device.Guid == defaultDevice;
            }

            public string DeviceId { get; }
            public string Label { get; }
            public bool IsDefault { get; }
        }
    }
}

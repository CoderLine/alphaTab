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
    /// The DirectSound device of the synthesizer player on Windows: plays the ring of the synthesis
    /// thread through a <see cref="NAudioSynthAudioProvider"/> on a selectable DirectSound device.
    /// </summary>
    /// <remarks>
    /// The device plays from creation to disposal; pause, stop and seek are handled in the ring. Its
    /// configured latency is the ring's output latency, so reported positions follow the audible audio.
    /// </remarks>
    internal sealed class DirectSoundSynthDevice : ISynthAudioDevice
    {
        private const int DirectSoundLatency = 40;

        private readonly NAudioSynthAudioProvider _provider;
        private DirectSoundOut? _device;
        private ISynthOutputDevice? _selected;

        public DirectSoundSynthDevice(SpscAudioSink sink, int sampleRate)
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

        public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
        {
            var defaultPlayback = DirectSoundOut.DSDEVID_DefaultPlayback;
            GetDeviceID(ref defaultPlayback, out var realDefault);
            IList<ISynthOutputDevice> devices = DirectSoundOut.Devices
                .Where(d => d.Guid != Guid.Empty)
                .Select(d => (ISynthOutputDevice)new DirectSoundOutputDevice(d, realDefault))
                .ToList();
            return Task.FromResult(devices);
        }

        [DllImport("dsound.dll", CharSet = CharSet.Unicode,
            CallingConvention = CallingConvention.StdCall, SetLastError = true,
            PreserveSig = false)]
        private static extern void GetDeviceID(ref Guid pGuidSrc, out Guid pGuidDest);

        public Task SetOutputDevice(ISynthOutputDevice? device)
        {
            var guid = DirectSoundOut.DSDEVID_DefaultPlayback;
            if (device != null)
            {
                guid = Guid.ParseExact(device.DeviceId, "N");
            }

            DisposeDevice();
            _selected = device;
            Open(guid);
            return Task.CompletedTask;
        }

        public Task<ISynthOutputDevice?> GetOutputDevice()
        {
            return Task.FromResult(_selected);
        }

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

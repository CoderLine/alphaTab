using System.Collections.Generic;
using System.IO;
using System.Runtime.Versioning;
using AlphaTab.Synth;
using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace AlphaTab.AlphaSynth.Platform.Windows
{
    /// <summary>
    /// Backing-track playback on Windows: WASAPI players in shared mode and Media Foundation readers,
    /// which decode the formats Windows has codecs for (MP3, AAC/M4A, WAV, WMA, FLAC, …); Ogg Vorbis is
    /// decoded by <see cref="BackingTrackReaders"/>.
    /// </summary>
    [SupportedOSPlatform("windows")]
    internal sealed class WasapiWavePlayerBackend : IWavePlayerBackend
    {
        private const int LatencyMilliseconds = 100;

        public IWavePlayer OpenPlayer(string? deviceId)
        {
            var builder = new WasapiPlayerBuilder().WithSharedMode().WithEventSync().WithLatency(LatencyMilliseconds);
            if (deviceId != null)
            {
                using var enumerator = new MMDeviceEnumerator();
                builder.WithDevice(enumerator.GetDevice(deviceId));
            }

            return builder.Build();
        }

        public IList<ISynthOutputDevice> EnumerateDevices()
        {
            using var enumerator = new MMDeviceEnumerator();
            return WasapiSynthDevice.EnumerateWasapiOutputDevices(enumerator);
        }

        public WaveStream OpenReader(Stream data)
        {
            return new StreamMediaFoundationReader(data, null, null, null);
        }
    }
}

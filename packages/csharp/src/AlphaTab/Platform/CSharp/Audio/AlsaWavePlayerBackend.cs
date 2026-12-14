using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.Versioning;
using AlphaTab.AlphaSynth.Platform.Windows;
using AlphaTab.Synth;
using NAudio.Wave;
using NAudio.Wave.Alsa;

namespace AlphaTab.AlphaSynth.Platform.Linux
{
    /// <summary>
    /// Backing-track playback on Linux: ALSA players and the WAV reader of NAudio, the only format NAudio
    /// decodes without native codecs; Ogg Vorbis is decoded by <see cref="BackingTrackReaders"/>.
    /// </summary>
    [SupportedOSPlatform("linux")]
    internal sealed class AlsaWavePlayerBackend : IWavePlayerBackend
    {
        public IWavePlayer OpenPlayer(string? deviceId)
        {
            return new AlsaOut(deviceId ?? AlsaSynthDevice.DefaultPcm);
        }

        public IList<ISynthOutputDevice> EnumerateDevices()
        {
            return AlsaSynthDevice.EnumerateAlsaOutputDevices();
        }

        public WaveStream OpenReader(Stream data)
        {
            try
            {
                return new WaveFileReader(data);
            }
            catch (FormatException e)
            {
                throw new NotSupportedException(
                    "Backing tracks play only from WAV and Ogg Vorbis files on Linux; use PlayerMode.EnabledExternalMedia for other formats.",
                    e);
            }
        }
    }
}

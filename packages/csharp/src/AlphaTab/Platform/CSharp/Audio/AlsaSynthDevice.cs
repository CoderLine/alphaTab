using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.Versioning;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.AlphaSynth.Platform.Windows;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using NAudio.Wave;
using NAudio.Wave.Alsa;

namespace AlphaTab
{
    /// <summary>
    /// The ALSA device of the synthesizer player on Linux (NAudio): plays the ring of the synthesis
    /// thread on the ALSA PCM <c>default</c> (PipeWire or PulseAudio on desktops) or a selected PCM.
    /// </summary>
    /// <remarks>
    /// The device plays from creation to disposal; pause, stop and seek are handled in the ring. NAudio
    /// feeds ALSA from a thread of its own with a fixed buffer of 4 × 1024 frames (about 93 ms at
    /// 44.1 kHz), which is the ring's output latency, so reported positions follow the audible audio.
    /// When the PCM fails, the device opens it again. The Avalonia control plays through it on Linux;
    /// <see cref="Open"/> gives it to <see cref="AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice"/>.
    /// Requires <c>libasound.so.2</c>.
    ///
    /// Available in the .NET 10 build of <c>AlphaTab</c>. It plays through NAudio 3, which the package
    /// does not bring in: apps without the Avalonia package reference <c>NAudio.Alsa</c> 3.
    /// </remarks>
    [SupportedOSPlatform("linux")]
    public sealed class AlsaSynthDevice : ISynthAudioDevice
    {
        internal const string DefaultPcm = "default";

        private readonly object _lock = new object();
        private readonly SpscAudioSink _sink;
        private readonly int _sampleRate;
        private readonly IWaveProvider _source;
        private AlsaOut? _output;
        private ISynthOutputDevice? _selected;
        private bool _disposed;

        /// <summary>
        /// Opens the ALSA PCM <c>default</c>, pulling interleaved stereo frames from
        /// <paramref name="sink"/> at <paramref name="sampleRate"/> (Hz).
        /// </summary>
        /// <exception cref="AlsaException">The PCM cannot be opened or configured.</exception>
        /// <exception cref="DllNotFoundException"><c>libasound.so.2</c> is not installed.</exception>
        /// <example>
        /// <code>
        /// var settings = new Settings();
        /// settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
        /// var player = AlphaSynth.CreateWithAudioDevice(settings, AlsaSynthDevice.Open);
        /// </code>
        /// </example>
        public static ISynthAudioDevice Open(SpscAudioSink sink, int sampleRate)
        {
            return new AlsaSynthDevice(sink, sampleRate);
        }

        private AlsaSynthDevice(SpscAudioSink sink, int sampleRate)
        {
            _sink = sink;
            _sampleRate = sampleRate;
            _source = new NAudioSynthAudioProvider(sink, sampleRate).ToWaveProvider();
            Start(DefaultPcm);
        }

        private void Start(string pcm)
        {
            var output = new AlsaOut(pcm);
            try
            {
                output.Init(_source);
            }
            catch
            {
                output.Dispose();
                throw;
            }

            _sink.OutputLatencyFrames = (int)System.Math.Round(output.AverageLatency.TotalSeconds * _sampleRate);
            output.PlaybackStopped += OnPlaybackStopped;
            _output = output;
            output.Play();
        }

        private void OnPlaybackStopped(object? sender, StoppedEventArgs e)
        {
            // The output only stops on its own when the PCM failed beyond recovery.
            if (e.Exception != null && ReferenceEquals(sender, _output))
            {
                ThreadPool.QueueUserWorkItem(_ => Restart());
            }
        }

        private void Restart()
        {
            lock (_lock)
            {
                if (_disposed)
                {
                    return;
                }

                DisposeOutput();
                try
                {
                    Start(_selected?.DeviceId ?? DefaultPcm);
                }
                catch (Exception)
                {
                    // The PCM is gone; selecting a device starts the output again.
                }
            }
        }

        /// <inheritdoc />
        public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
        {
            return Task.FromResult(EnumerateAlsaOutputDevices());
        }

        /// <summary>The ALSA playback PCMs, with <c>default</c> as the system default.</summary>
        internal static IList<ISynthOutputDevice> EnumerateAlsaOutputDevices()
        {
            IList<ISynthOutputDevice> result = new List<ISynthOutputDevice>();
            foreach (var pcm in AlsaDeviceEnumerator.GetPlaybackDevices())
            {
                result.Add(new AlsaOutputDevice(pcm));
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

                DisposeOutput();
                _selected = device;
                Start(device?.DeviceId ?? DefaultPcm);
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
                _disposed = true;
                DisposeOutput();
            }
        }

        private void DisposeOutput()
        {
            var output = _output;
            if (output != null)
            {
                output.PlaybackStopped -= OnPlaybackStopped;
                _output = null;
                output.Dispose();
            }
        }

        private sealed class AlsaOutputDevice : ISynthOutputDevice
        {
            public AlsaOutputDevice(AlsaDeviceInfo pcm)
            {
                DeviceId = pcm.Name;
                var description = pcm.Description.Replace('\n', ' ').Trim();
                Label = description.Length > 0 ? description : pcm.Name;
                IsDefault = pcm.Name == DefaultPcm;
            }

            public string DeviceId { get; }
            public string Label { get; }
            public bool IsDefault { get; }
        }
    }
}

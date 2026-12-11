using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;

namespace AlphaTab
{
    /// <summary>
    /// The device of machines without audio output: consumes the synthesized audio in real time without
    /// playing it, so positions, cursors and the song end behave as with a device.
    /// </summary>
    internal sealed class SilentSynthDevice : ISynthAudioDevice
    {
        private const int QuantumFrames = 512;
        private readonly HeadlessAudioOutput _output;

        public SilentSynthDevice(SpscAudioSink sink, int sampleRate)
        {
            _output = new HeadlessAudioOutput(sink, sampleRate, QuantumFrames);
            _output.Start();
        }

        public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
        {
            return Task.FromResult<IList<ISynthOutputDevice>>(System.Array.Empty<ISynthOutputDevice>());
        }

        public Task SetOutputDevice(ISynthOutputDevice? device)
        {
            return Task.CompletedTask;
        }

        public Task<ISynthOutputDevice?> GetOutputDevice()
        {
            return Task.FromResult<ISynthOutputDevice?>(null);
        }

        public void Dispose()
        {
            _output.Dispose();
        }
    }
}

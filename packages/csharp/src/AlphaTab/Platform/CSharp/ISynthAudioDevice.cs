using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Synth;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The audio device a synthesizer player plays on: pulls the rendered audio from a
/// <see cref="SpscAudioSink"/> for the lifetime of the player and optionally routes it to a
/// selectable output device.
/// </summary>
/// <remarks>
/// Opened by the opener given to <see cref="AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice"/> (for the
/// UI controls <see cref="ManagedUiFacade{TSettings}.OpenSynthAudioDevice"/>) for every synthesizer
/// output of a player and disposed when the player is destroyed, before its synthesis thread stops. The
/// device keeps pulling while the player is paused or stopped: pause, stop and seek are applied in the
/// ring, and reported positions only advance while the device pulls.
/// </remarks>
public interface ISynthAudioDevice : IDisposable
{
    /// <summary>Lists the selectable output devices; empty where the device cannot be chosen.</summary>
    Task<IList<ISynthOutputDevice>> EnumerateOutputDevices();

    /// <summary>
    /// Routes the audio to the device with the <see cref="ISynthOutputDevice.DeviceId"/> of
    /// <paramref name="device"/>, or to the system default for <c>null</c>.
    /// </summary>
    Task SetOutputDevice(ISynthOutputDevice? device);

    /// <summary>The selected device, <c>null</c> for the system default.</summary>
    Task<ISynthOutputDevice?> GetOutputDevice();
}

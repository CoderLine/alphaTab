using System;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Shim;

namespace AlphaTab.Avalonia;

/// <summary>
/// The alphaTab engine for Avalonia without a view of its own: it loads, lays out, renders and plays
/// scores, and an <see cref="AlphaTabView"/> displays it.
/// </summary>
/// <remarks>
/// The engine outlives its views. Keep it where state survives navigation, typically a view model,
/// pass it to <see cref="AlphaTabView.Api"/>, and call <c>Destroy()</c> when it is no longer needed.
/// Views attach and detach as they come and go; while no view is attached the engine keeps playing and
/// keeps the layout, and the next view shows it without reloading.
///
/// Create the engine on the UI thread: it posts its results to the dispatcher of the creating thread.
/// The synthesizer plays through WASAPI on Windows (<see cref="WasapiSynthDevice"/>) and ALSA on Linux
/// (<see cref="AlsaSynthDevice"/>). There is no built-in audio device on macOS: the player runs
/// silently and reports an error unless an audio device is given.
/// </remarks>
/// <since>1.10.0</since>
public sealed class AlphaTabApi : AlphaTabApiBase<Settings>
{
    /// <summary>Creates an engine with <paramref name="settings"/>, used as given.</summary>
    public AlphaTabApi(Settings settings) : this(new AvaloniaPlatformFacade(null), settings)
    {
    }

    /// <summary>
    /// Creates an engine with <paramref name="settings"/> whose synthesizer plays on the device opened
    /// by <paramref name="openAudioDevice"/> instead of the built-in one, e.g. a CoreAudio device on
    /// macOS. The function receives the ring to pull interleaved stereo frames from and the sample rate,
    /// and is called on the UI thread once per player.
    /// </summary>
    public AlphaTabApi(Settings settings, Func<SpscAudioSink, int, ISynthAudioDevice?> openAudioDevice)
        : this(new AvaloniaPlatformFacade(openAudioDevice), settings)
    {
    }

    private AlphaTabApi(AvaloniaPlatformFacade platform, Settings settings)
        : base(new PlatformBinding<Settings>(platform, s => s), settings)
    {
        PlatformFacade = platform;
    }

    /// <summary>The observable state of the engine, for data binding.</summary>
    public new AlphaTabState State => base.State;

    internal AvaloniaPlatformFacade PlatformFacade { get; }
}

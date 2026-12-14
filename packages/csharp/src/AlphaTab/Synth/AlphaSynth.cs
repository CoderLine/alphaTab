using System;
using System.Threading;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth.Player;

namespace AlphaTab.Synth;

partial class AlphaSynth
{
    /// <summary>
    /// Creates the player alphaTab itself uses, playing through the audio device opened by
    /// <paramref name="openAudioDevice"/>.
    /// </summary>
    /// <param name="settings">The settings of the player: <c>Player.PlayerMode</c> (<c>Disabled</c> by
    /// default) selects the player,
    /// <c>Player.BufferTimeInMilliseconds</c> sizes the ring the device pulls from.</param>
    /// <param name="openAudioDevice">Opens the audio device of a player: it pulls interleaved stereo
    /// frames from the given ring at the given sample rate (Hz) until it is disposed. Called once per
    /// synthesizer output, on the creating thread; <c>null</c> lets that output render without being
    /// heard. For Windows, <c>AlphaTab.Windows</c> offers <c>DirectSoundSynthDevice.Open</c>.</param>
    /// <param name="postToUiThread">Runs an action on the thread the player's events are raised on,
    /// asynchronously. Without one, actions are posted to the <see cref="SynchronizationContext"/>
    /// current at creation, or run directly on the synthesis threads when there is none.</param>
    /// <returns>The player; it is not an instance of <see cref="AlphaSynth"/>.</returns>
    /// <exception cref="AlphaTabError">For <see cref="PlayerMode.Disabled"/> and the backing-track
    /// modes, for which the core package has no output.</exception>
    /// <remarks>
    /// The player synthesizes on threads of its own. <see cref="CreateWithPlatformOutput"/> is this
    /// factory without audio device. No SoundFont is loaded: call
    /// <see cref="IAlphaSynth.LoadSoundFont"/> once the player is ready.
    /// </remarks>
    /// <example>
    /// <code>
    /// var settings = new Settings();
    /// settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
    /// var player = AlphaSynth.CreateWithAudioDevice(settings, DirectSoundSynthDevice.Open);
    /// player.Ready.On(() =>
    /// {
    ///     player.LoadSoundFont(soundFontData, false);
    ///     player.LoadMidiFile(midiFile);
    /// });
    /// player.ReadyForPlayback.On(() => player.Play());
    /// </code>
    /// </example>
    public static IAlphaSynth CreateWithAudioDevice(Settings settings,
        Func<SpscAudioSink, int, ISynthAudioDevice?> openAudioDevice,
        Action<Action>? postToUiThread = null)
    {
        var post = postToUiThread ?? CurrentContextPost();
        return SynthPlayerFactory.CreateForPlayerMode(
            () => new ManagedSynthPlayerOutputFactory(post, openAudioDevice), settings, (_, _) => null);
    }

    private static ISynthPlayerOutputFactory _createPlatformOutputs(Settings settings)
    {
        return new ManagedSynthPlayerOutputFactory(CurrentContextPost(), (_, _) => null);
    }

    private static IAlphaSynth? _createPlatformBackingTrackPlayer(ISynthPlayerOutputFactory outputs,
        Settings settings)
    {
        return null;
    }

    /// <summary>
    /// Posts to the <see cref="SynchronizationContext"/> current at this call, or runs actions directly
    /// when there is none.
    /// </summary>
    internal static Action<Action> CurrentContextPost()
    {
        var context = SynchronizationContext.Current;
        if (context == null)
        {
            return action => action();
        }

        return action => context.Post(_ => action(), null);
    }
}

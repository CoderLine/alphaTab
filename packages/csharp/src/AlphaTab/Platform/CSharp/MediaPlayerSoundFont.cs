using System;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Synth;
using AlphaTab.Synth.Player;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// Gives a player following a media the default sound font when its player mode plays the song with
/// the synthesizer (<see cref="SynthPlayerFactory.RendersSongWithMedia"/>), as
/// <see cref="ManagedUiFacade{TSettings}.CreateWorkerPlayer"/> does for synthesized playback.
/// </summary>
internal static class MediaPlayerSoundFont
{
    /// <summary>
    /// Loads the sound font of <paramref name="readSoundFont"/> into <paramref name="player"/> once it
    /// is ready, in a later action of <paramref name="postToUiThread"/>: a media player is ready while
    /// it is created, and the load waits until the API holds it. Other player modes load nothing.
    /// </summary>
    /// <returns><paramref name="player"/>.</returns>
    public static IAlphaSynth LoadWhenReady(IAlphaSynth player, Settings settings,
        Action<Action> postToUiThread, Func<Uint8Array> readSoundFont)
    {
        if (!SynthPlayerFactory.RendersSongWithMedia(settings))
        {
            return player;
        }

        player.Ready.On(() => postToUiThread(() =>
        {
            if (player.IsReady)
            {
                player.LoadSoundFont(readSoundFont(), false);
            }
        }));
        return player;
    }
}

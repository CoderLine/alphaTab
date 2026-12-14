using System;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Synth;
using AlphaTab.Synth.Player;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// Gives a player with a media the default sound font whenever its synthesizer is enabled without
/// one (<see cref="SynthPlayerAdapter.ClaimSoundFontRequest"/>), as
/// <see cref="ManagedPlatformFacade{TSettings}.CreateWorkerPlayer"/> does for synthesized playback.
/// </summary>
internal static class MediaPlayerSoundFont
{
    /// <summary>
    /// Loads the sound font of <paramref name="readSoundFont"/>, if it returns one, into
    /// <paramref name="player"/> once it is ready and whenever its synthesizer is enabled without a
    /// sound font, in a later action of <paramref name="postToUiThread"/>: a media player is ready while
    /// it is created, and the load waits until the API holds it and applied the synthesizer switch of
    /// its mode.
    /// </summary>
    /// <returns><paramref name="player"/>.</returns>
    public static IAlphaSynth LoadWhenReady(IAlphaSynth player, Settings settings,
        Action<Action> postToUiThread, Func<Uint8Array?> readSoundFont)
    {
        if (player is not SynthPlayerAdapter adapter)
        {
            return player;
        }

        void Load() => postToUiThread(() =>
        {
            if (adapter.IsReady && adapter.ClaimSoundFontRequest() && readSoundFont() is { } soundFont)
            {
                adapter.LoadSoundFont(soundFont, false);
            }
        });
        adapter.Ready.On(Load);
        adapter.SoundFontRequested.On(Load);
        return player;
    }
}

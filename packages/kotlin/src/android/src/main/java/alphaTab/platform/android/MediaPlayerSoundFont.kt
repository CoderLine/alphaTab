package alphaTab.platform.android

import alphaTab.Settings
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.synth.IAlphaSynth
import alphaTab.synth.player.SynthPlayerFactory

/**
 * Gives a player following a media the default sound font when its player mode plays the song with
 * the synthesizer ([SynthPlayerFactory.rendersSongWithMedia]), as [AndroidUiFacade.createWorkerPlayer]
 * does for synthesized playback.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal object MediaPlayerSoundFont {
    /**
     * Loads the sound font of [readSoundFont] into [player] once it is ready, in a later action of
     * [postToUiThread]: a media player is ready while it is created, and the load waits until the
     * API holds it. Other player modes load nothing.
     *
     * @return [player].
     */
    fun loadWhenReady(
        player: IAlphaSynth,
        settings: Settings,
        postToUiThread: (() -> Unit) -> Unit,
        readSoundFont: () -> Uint8Array
    ): IAlphaSynth {
        if (!SynthPlayerFactory.rendersSongWithMedia(settings)) {
            return player
        }
        player.ready.on {
            postToUiThread {
                if (player.isReady) {
                    player.loadSoundFont(readSoundFont(), false)
                }
            }
        }
        return player
    }
}

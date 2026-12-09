package alphaTab.platform.jvm

import alphaTab.Settings
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.synth.IAlphaSynth
import alphaTab.synth.player.SynthPlayerAdapter

/**
 * Gives a player with a media the default sound font whenever its synthesizer is enabled without
 * one ([SynthPlayerAdapter.claimSoundFontRequest]), as `AndroidUiFacade.createWorkerPlayer` does
 * for synthesized playback.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal object MediaPlayerSoundFont {
    /**
     * Loads the sound font of [readSoundFont] into [player] once it is ready and whenever its
     * synthesizer is enabled without a sound font, in a later action of [postToUiThread]: a media
     * player is ready while it is created, and the load waits until the API holds it and applied
     * the synthesizer switch of its mode.
     *
     * @return [player].
     */
    fun loadWhenReady(
        player: IAlphaSynth,
        @Suppress("UNUSED_PARAMETER") settings: Settings,
        postToUiThread: (() -> Unit) -> Unit,
        readSoundFont: () -> Uint8Array
    ): IAlphaSynth {
        val adapter = player as? SynthPlayerAdapter ?: return player
        val load = {
            postToUiThread {
                if (adapter.isReady && adapter.claimSoundFontRequest()) {
                    adapter.loadSoundFont(readSoundFont(), false)
                }
            }
        }
        adapter.ready.on(load)
        adapter.soundFontRequested.on(load)
        return player
    }
}

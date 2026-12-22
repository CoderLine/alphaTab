import type { ISynthOutput } from '@coderline/alphatab/synth/ISynthOutput';

/**
 * The {@link IAlphaSynth.output} of a synthesizer player in the browser, which plays through the Web Audio API.
 * @remarks
 * Backing-track and external-media players have other outputs without these members.
 *
 * {@link context} and {@link destination} belong to one player. Another player, for example after a change of
 * `player.playerMode`, starts with a new context and the default destination; so does a synthesizer that is
 * switched off and on again through `isSynthesizerEnabled`.
 * @example
 * JavaScript
 * ```js
 * const output = api.player.output;
 * const limiter = output.context.createDynamicsCompressor();
 * limiter.connect(output.context.destination);
 * output.destination = limiter;
 * ```
 * @target web
 * @public
 * @since 1.10.0
 */
export interface IWebAudioSynthOutput extends ISynthOutput {
    /**
     * The audio context alphaTab plays into, or `null` once the player is destroyed or while its synthesizer is
     * switched off.
     * @remarks
     * Use it to create effects for {@link destination} or to play own sounds in the same context.
     *
     * alphaTab suspends its context shortly after playback pauses. Once this property was read, it no longer does.
     * A context that is suspended already, for example because the user did not interact with the page yet, is
     * resumed by the next playback or by {@link activate}. alphaTab closes the context together with the player.
     */
    readonly context: AudioContext | null;

    /**
     * The node alphaTab plays its sound into, or `null` (default) for the destination of the {@link context}.
     * @remarks
     * The node must belong to {@link context} and has to be connected onwards to be heard. A change applies at
     * once, also during playback. Assigning it while {@link context} is `null` has no effect.
     */
    destination: AudioNode | null;
}

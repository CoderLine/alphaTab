import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';

/**
 * Per-stage scratch buffers for `Voice.processBlock`, one control block long.
 *
 * `Voice` renders the envelopes, LFOs and pitch of a block stage by stage, each stage
 * writing a whole block into one of these buffers before the final oscillator/filter/mix
 * loop reads them. Voices render one after another, so all voices
 * of one `VoicePool` share a single instance; the buffers stay hot in cache and
 * no voice holds block-sized state of its own.
 *
 * @internal
 */
export class VoiceRenderBuffers {
    /** Volume-envelope output per sample (linear amplitude). */
    readonly volEnv: Float64Array = new Float64Array(SynthConstants.ControlBlockSize);
    /** Modulation-envelope output per sample in [0, 1]. */
    readonly modEnv: Float64Array = new Float64Array(SynthConstants.ControlBlockSize);
    /** Modulation-LFO output per sample in [-1, +1]. */
    readonly modLfo: Float64Array = new Float64Array(SynthConstants.ControlBlockSize);
    /** Vibrato-LFO output per sample in [-1, +1]. */
    readonly vibLfo: Float64Array = new Float64Array(SynthConstants.ControlBlockSize);
    /** Oscillator pitch per sample in absolute cents. */
    readonly pitch: Float64Array = new Float64Array(SynthConstants.ControlBlockSize);
    /** Oscillator playhead increment per sample, derived from `pitch` (linear interpolation only). */
    readonly increment: Float64Array = new Float64Array(SynthConstants.ControlBlockSize);
    /** Oscillator output per sample for the interpolation modes rendered ahead of the mix loop. */
    readonly samples: Float64Array = new Float64Array(SynthConstants.ControlBlockSize);
}

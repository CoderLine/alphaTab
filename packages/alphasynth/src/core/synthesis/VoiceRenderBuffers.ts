import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';

/**
 * Per-stage scratch buffers for `Voice.processBlock`, one control block long.
 *
 * `Voice` renders a block stage by stage (envelopes, LFOs, pitch, oscillator,
 * filter, gain/mix), each stage writing a whole block into one of these buffers
 * before the next stage reads it. Voices render one after another, so all voices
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
    /** Oscillator output per sample, filtered in place. */
    readonly samples: Float64Array = new Float64Array(SynthConstants.ControlBlockSize);
}

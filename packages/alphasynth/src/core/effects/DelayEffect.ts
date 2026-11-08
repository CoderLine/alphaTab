import type { IEffect } from '@coderline/alphasynth/core/effects/IEffect';

/**
 * Stereo ping-pong delay effect for the GS variation/delay send bus (CC94).
 *
 * Two independent circular delay lines (left and right) with cross-feedback
 * create a ping-pong pattern: the input enters the left delay line, and each
 * delayed tap crosses to the opposite channel before being fed back. A one-pole
 * lowpass filter on the feedback path progressively darkens each repeat,
 * simulating the high-frequency absorption of real acoustic spaces.
 *
 * Default parameters (delay ~340 ms, feedback 0.35, damping 0.3) produce a
 * moderate stereo delay suitable for most GS MIDI content. All delay line
 * buffers are pre-allocated at construction time; `processStereo` performs
 * zero heap allocations.
 *
 * Used as a fully-wet send effect: voices route a fraction of their panned
 * output into the delay send bus (scaled by CC94), and the wet return is
 * mixed into the main output by `EffectsChain`.
 *
 * @internal
 */
export class DelayEffect implements IEffect {
    /** Maximum delay time in seconds. Delay line buffers are sized for this. */
    private static readonly _maxDelaySec: number = 1.0;

    /** Default delay time in seconds (~340 ms). */
    private static readonly _defaultDelaySec: number = 0.34;

    /** Feedback coefficient [0, 1). Controls how many echoes are audible. */
    private static readonly _defaultFeedback: number = 0.35;

    /**
     * One-pole lowpass damping coefficient [0, 1). Higher values attenuate
     * high frequencies more aggressively on each feedback pass.
     */
    private static readonly _defaultDamping: number = 0.3;

    // ---- pre-allocated delay line buffers ----
    private readonly _bufLeft: Float32Array;
    private readonly _bufRight: Float32Array;

    /** Length of each delay line buffer in samples. */
    private readonly _bufSize: int32;

    /** Delay time in samples at the host sample rate. */
    private readonly _delaySamples: int32;

    /** Feedback coefficient. */
    private readonly _feedback: number;

    /** One-pole lowpass coefficient (damping). */
    private readonly _damp1: number;
    /** Complement of damping coefficient (1 - damp1). */
    private readonly _damp2: number;

    // ---- circular buffer state ----
    /** Current write position in the left delay line. */
    private _writePosL: int32 = 0;
    /** Current write position in the right delay line. */
    private _writePosR: int32 = 0;

    /** One-pole lowpass filter state for the left feedback path. */
    private _lpStateL: number = 0;
    /** One-pole lowpass filter state for the right feedback path. */
    private _lpStateR: number = 0;

    /**
     * @param sampleRate Host audio sample rate in Hz. Delay line sizes and
     *   delay time are computed from this value.
     * @param delayTimeSec Delay time in seconds. Clamped to [0, _maxDelaySec].
     * @param feedback Feedback coefficient [0, 1). Higher = more echoes.
     * @param damping Lowpass damping [0, 1). Higher = darker repeats.
     */
    constructor(
        sampleRate: number = 44100,
        delayTimeSec: number = DelayEffect._defaultDelaySec,
        feedback: number = DelayEffect._defaultFeedback,
        damping: number = DelayEffect._defaultDamping
    ) {
        this._bufSize = (Math.ceil(DelayEffect._maxDelaySec * sampleRate) as int32) + 1;
        this._bufLeft = new Float32Array(this._bufSize);
        this._bufRight = new Float32Array(this._bufSize);

        const clampedDelay = Math.max(0, Math.min(delayTimeSec, DelayEffect._maxDelaySec));
        this._delaySamples = Math.round(clampedDelay * sampleRate) as int32;

        this._feedback = feedback;
        this._damp1 = damping;
        this._damp2 = 1.0 - damping;
    }

    /**
     * Processes `count` samples of the stereo send bus through the ping-pong
     * delay and writes the fully-wet return into the output buffers.
     *
     * Algorithm per sample:
     * 1. Read the delayed sample from each line at `writePos - delaySamples`.
     * 2. Apply one-pole lowpass to the delayed output (feedback damping).
     * 3. Cross-feed: write `input_L + filtered_R * feedback` into the left
     *    delay line, and `input_R + filtered_L * feedback` into the right line.
     * 4. Output the delayed taps directly as wet signal.
     */
    processStereo(
        sendLeft: Float32Array,
        sendRight: Float32Array,
        outputLeft: Float32Array,
        outputRight: Float32Array,
        count: int32
    ): void {
        const bufLeft = this._bufLeft;
        const bufRight = this._bufRight;
        const bufSize: int32 = this._bufSize;
        const delaySamples: int32 = this._delaySamples;
        const feedback = this._feedback;
        const damp1 = this._damp1;
        const damp2 = this._damp2;

        for (let n = 0; n < count; n++) {
            // Read delayed samples from each line.
            let readPosL: int32 = this._writePosL - delaySamples;
            if (readPosL < 0) {
                readPosL += bufSize;
            }
            let readPosR: int32 = this._writePosR - delaySamples;
            if (readPosR < 0) {
                readPosR += bufSize;
            }

            const delayedL = bufLeft[readPosL];
            const delayedR = bufRight[readPosR];

            // One-pole lowpass on feedback path to darken repeats.
            this._lpStateL = delayedL * damp2 + this._lpStateL * damp1;
            this._lpStateR = delayedR * damp2 + this._lpStateR * damp1;

            // Cross-feed write: left input + right feedback → left line,
            // right input + left feedback → right line (ping-pong).
            bufLeft[this._writePosL] = sendLeft[n] + this._lpStateR * feedback;
            bufRight[this._writePosR] = sendRight[n] + this._lpStateL * feedback;

            // Output the raw delayed taps as wet signal.
            outputLeft[n] = delayedL;
            outputRight[n] = delayedR;

            // Advance write positions with manual wrap.
            this._writePosL = this._writePosL + 1 >= bufSize ? 0 : this._writePosL + 1;
            this._writePosR = this._writePosR + 1 >= bufSize ? 0 : this._writePosR + 1;
        }
    }

    /**
     * Zeroes both delay line buffers, resets write positions and filter state.
     *
     * Called by `EffectsChain.reset()` on seek so every playback starts from
     * a deterministic silent state with no residual echoes.
     */
    reset(): void {
        this._bufLeft.fill(0);
        this._bufRight.fill(0);
        this._writePosL = 0;
        this._writePosR = 0;
        this._lpStateL = 0;
        this._lpStateR = 0;
    }
}

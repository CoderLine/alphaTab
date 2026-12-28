import type { IEffect } from '@coderline/alphasynth/core/effects/IEffect';

/**
 * Freeverb plate reverb: 8 parallel lowpass-feedback comb filters followed by
 * 4 series allpass filters, duplicated for stereo with a 23-sample spread.
 *
 * Algorithm by Jezar at Dreampoint (public domain). The stereo spread shifts
 * all right-channel delay lines up by `_stereoSpread` samples so the two
 * channels produce slightly different reflections and the reverb tail has width.
 *
 * Default parameters (roomSize=0.5, damping=0.5) give a mid-sized room with
 * moderate high-frequency roll-off in the decay tail. Delay line sizes are
 * scaled linearly from the 44100 Hz reference values so the reverb character
 * is preserved at any sample rate.
 *
 * Used as a fully-wet send effect: voices route a fraction of their panned
 * output into the reverb send bus, and the wet return is mixed into the
 * main output by `EffectsChain`.
 *
 * @internal
 */
export class ReverbEffect implements IEffect {
    private static readonly _numCombs: number = 8;
    private static readonly _numAllpass: number = 4;

    /** Applied to the mono input before feeding the comb filter bank. Prevents
     *  saturation in the feedback loops even with many simultaneous voices. */
    private static readonly _fixedGain: number = 0.015;
    /** Maps [0,1] room-size to the comb feedback range [0.7, 0.98]. */
    private static readonly _scaleRoom: number = 0.28;
    private static readonly _offsetRoom: number = 0.7;
    /** Maps [0,1] damping to the IIR pole range [0, 0.4]. */
    private static readonly _scaleDamp: number = 0.4;
    /** Allpass section feedback coefficient. */
    private static readonly _allpassFeedback: number = 0.5;
    /** Samples added to every right-channel delay to decorrelate L and R. */
    private static readonly _stereoSpread: number = 23;

    /** Comb filter delay sizes in samples at 44100 Hz (Freeverb reference tuning). */
    private static readonly _combTuningL: Int32Array = new Int32Array([1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]);
    /** Allpass filter delay sizes in samples at 44100 Hz. */
    private static readonly _allpassTuningL: Int32Array = new Int32Array([556, 441, 341, 225]);

    // ---- per-channel delay lines (pre-allocated in constructor) ----
    private readonly _combBufsL: Array<Float32Array>;
    private readonly _combBufsR: Array<Float32Array>;
    private readonly _apBufsL: Array<Float32Array>;
    private readonly _apBufsR: Array<Float32Array>;

    // ---- circular buffer write positions ----
    private readonly _combPosL: Int32Array;
    private readonly _combPosR: Int32Array;
    private readonly _apPosL: Int32Array;
    private readonly _apPosR: Int32Array;

    // ---- comb filter 1-pole IIR damping state (one value per filter) ----
    private readonly _combStoreL: Float32Array;
    private readonly _combStoreR: Float32Array;

    // ---- derived parameters (updated by setParameters) ----
    private _feedback: number;
    private _damp1: number;
    private _damp2: number;
    /** Stereo width [0, 1]. 1.0 = full stereo, 0.0 = mono. Applied as a
     *  cross-mix coefficient on the output: wet1 = (1+width)/2, wet2 = (1−width)/2. */
    private _wet1: number;
    private _wet2: number;

    /**
     * @param sampleRate Host audio sample rate in Hz. Delay line lengths are
     *   scaled proportionally from the 44100 Hz Freeverb reference values.
     * @param roomSize   Room size [0, 1]; larger values produce longer decay.
     * @param damping    High-frequency damping [0, 1]; higher values damp treble faster.
     * @param width      Stereo width [0, 1]; 1.0 = full stereo, 0.0 = mono.
     */
    constructor(sampleRate: number = 44100, roomSize: number = 0.5, damping: number = 0.5, width: number = 1.0) {
        const scale = sampleRate / 44100.0;

        this._combBufsL = new Array<Float32Array>(ReverbEffect._numCombs);
        this._combBufsR = new Array<Float32Array>(ReverbEffect._numCombs);
        for (let i = 0; i < ReverbEffect._numCombs; i++) {
            const sizeL = Math.round(ReverbEffect._combTuningL[i] * scale);
            const sizeR = Math.round((ReverbEffect._combTuningL[i] + ReverbEffect._stereoSpread) * scale);
            this._combBufsL[i] = new Float32Array(sizeL);
            this._combBufsR[i] = new Float32Array(sizeR);
        }

        this._apBufsL = new Array<Float32Array>(ReverbEffect._numAllpass);
        this._apBufsR = new Array<Float32Array>(ReverbEffect._numAllpass);
        for (let i = 0; i < ReverbEffect._numAllpass; i++) {
            const sizeL = Math.round(ReverbEffect._allpassTuningL[i] * scale);
            const sizeR = Math.round((ReverbEffect._allpassTuningL[i] + ReverbEffect._stereoSpread) * scale);
            this._apBufsL[i] = new Float32Array(sizeL);
            this._apBufsR[i] = new Float32Array(sizeR);
        }

        this._combPosL = new Int32Array(ReverbEffect._numCombs);
        this._combPosR = new Int32Array(ReverbEffect._numCombs);
        this._apPosL = new Int32Array(ReverbEffect._numAllpass);
        this._apPosR = new Int32Array(ReverbEffect._numAllpass);
        this._combStoreL = new Float32Array(ReverbEffect._numCombs);
        this._combStoreR = new Float32Array(ReverbEffect._numCombs);

        // feedback: maps roomSize [0,1] → [0.7, 0.98]; higher = longer decay.
        this._feedback = roomSize * ReverbEffect._scaleRoom + ReverbEffect._offsetRoom;
        // damp1: IIR pole coefficient; higher damping → more high-freq attenuation.
        this._damp1 = damping * ReverbEffect._scaleDamp;
        this._damp2 = 1.0 - this._damp1;
        // Width cross-mix coefficients for stereo output.
        this._wet1 = (1.0 + width) / 2.0;
        this._wet2 = (1.0 - width) / 2.0;
    }

    /**
     * Updates the reverb parameters without reallocating delay line buffers.
     *
     * Only the feedback, damping, and width coefficients are changed. The comb
     * and allpass delay line lengths (which define the room's modal character)
     * remain fixed — they depend on the sample rate set at construction.
     *
     * Safe to call between `processStereo` calls; the new parameters take
     * effect immediately on the next sample.
     *
     * @param roomSize Room size [0, 1]; larger values produce longer decay.
     * @param damping  High-frequency damping [0, 1]; higher values damp treble faster.
     * @param width    Stereo width [0, 1]; 1.0 = full stereo, 0.0 = mono.
     */
    setParameters(roomSize: number, damping: number, width: number): void {
        this._feedback = roomSize * ReverbEffect._scaleRoom + ReverbEffect._offsetRoom;
        this._damp1 = damping * ReverbEffect._scaleDamp;
        this._damp2 = 1.0 - this._damp1;
        this._wet1 = (1.0 + width) / 2.0;
        this._wet2 = (1.0 - width) / 2.0;
    }

    /**
     * Runs the Freeverb algorithm for `count` samples.
     *
     * The mono sum of `sendLeft` and `sendRight` (scaled by `_fixedGain`) is fed
     * into 8 parallel lowpass-feedback comb filters. Their outputs are summed and
     * passed through 4 series allpass filters independently for each stereo channel.
     * L and R differ only in delay-line lengths (stereo spread), so they produce
     * decorrelated tails while sharing the same comb input signal.
     */
    processStereo(
        sendLeft: Float32Array,
        sendRight: Float32Array,
        outputLeft: Float32Array,
        outputRight: Float32Array,
        count: int32
    ): void {
        const feedback = this._feedback;
        const damp1 = this._damp1;
        const damp2 = this._damp2;
        const fixedGain = ReverbEffect._fixedGain;
        const apFeedback = ReverbEffect._allpassFeedback;
        const wet1 = this._wet1;
        const wet2 = this._wet2;

        for (let n = 0; n < count; n++) {
            // Mono mix of send bus; fixed gain prevents comb filter saturation.
            const input = (sendLeft[n] + sendRight[n]) * fixedGain;

            let outL = 0.0;
            let outR = 0.0;

            // 8 parallel lowpass-feedback comb filters (SF2 §8.5, Freeverb design).
            // Each comb has a different delay length, giving distributed early reflections.
            for (let i = 0; i < 8; i++) {
                const bufL = this._combBufsL[i];
                const posL: int32 = this._combPosL[i];
                const outBufL = bufL[posL];
                // 1-pole IIR damps high frequencies on each feedback pass.
                this._combStoreL[i] = outBufL * damp2 + this._combStoreL[i] * damp1;
                bufL[posL] = input + this._combStoreL[i] * feedback;
                this._combPosL[i] = posL + 1 >= bufL.length ? 0 : posL + 1;
                outL += outBufL;

                const bufR = this._combBufsR[i];
                const posR: int32 = this._combPosR[i];
                const outBufR = bufR[posR];
                this._combStoreR[i] = outBufR * damp2 + this._combStoreR[i] * damp1;
                bufR[posR] = input + this._combStoreR[i] * feedback;
                this._combPosR[i] = posR + 1 >= bufR.length ? 0 : posR + 1;
                outR += outBufR;
            }

            // 4 series allpass filters diffuse the output, smoothing resonances.
            for (let i = 0; i < 4; i++) {
                const bufL = this._apBufsL[i];
                const posL: int32 = this._apPosL[i];
                const bufOutL = bufL[posL];
                bufL[posL] = outL + bufOutL * apFeedback;
                this._apPosL[i] = posL + 1 >= bufL.length ? 0 : posL + 1;
                outL = bufOutL - outL;

                const bufR = this._apBufsR[i];
                const posR: int32 = this._apPosR[i];
                const bufOutR = bufR[posR];
                bufR[posR] = outR + bufOutR * apFeedback;
                this._apPosR[i] = posR + 1 >= bufR.length ? 0 : posR + 1;
                outR = bufOutR - outR;
            }

            // Stereo width cross-mix: wet1 = (1+width)/2, wet2 = (1−width)/2.
            // At width=1: L stays L, R stays R. At width=0: both channels = (L+R)/2.
            outputLeft[n] = outL * wet1 + outR * wet2;
            outputRight[n] = outR * wet1 + outL * wet2;
        }
    }

    /**
     * Zeroes all comb and allpass delay lines and resets filter state and positions.
     *
     * Delay lines start cold (all zeros) after construction and after every `reset()` call.
     * This means the first note played will have no reverb tail from prior audio — it sounds
     * drier than subsequent notes whose attacks layer onto a warm reverb field. This is
     * intentional: a real room also starts silent. `EffectsChain.reset()` calls this on seek
     * so every playback starts from the same deterministic state.
     */
    reset(): void {
        for (let i = 0; i < ReverbEffect._numCombs; i++) {
            this._combBufsL[i].fill(0);
            this._combBufsR[i].fill(0);
            this._combStoreL[i] = 0;
            this._combStoreR[i] = 0;
            this._combPosL[i] = 0;
            this._combPosR[i] = 0;
        }
        for (let i = 0; i < ReverbEffect._numAllpass; i++) {
            this._apBufsL[i].fill(0);
            this._apBufsR[i].fill(0);
            this._apPosL[i] = 0;
            this._apPosR[i] = 0;
        }
    }
}

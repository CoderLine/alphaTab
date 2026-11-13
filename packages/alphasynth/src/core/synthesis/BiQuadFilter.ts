import { MathTables } from '@coderline/alphasynth/core/core/MathTables';
import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';

/**
 * Two-pole resonant low-pass filter of SF2 §8.1.3 generators 8–9 (InitialFilterFc / InitialFilterQ).
 *
 * The transfer function is the Audio EQ Cookbook low-pass (bilinear transform of
 * `1 / (s² + s/Q + 1)` prewarped at the cutoff); it is realised as a trapezoidal-integrator
 * state-variable filter (topology-preserving transform, A. Simper, "Linear Trapezoidal Integrated
 * SVF", 2013). Its two states are integrator states on one common scale, so each sample step is a
 * contraction of their Euclidean norm for every cutoff and resonance: coefficients that jump
 * from block to block cannot pump energy into the states. Direct-form biquads (FluidSynth's DF2,
 * a TDF2) lack this property; under per-block cutoff jumps from about 30 dB of resonance their output
 * diverges although every coefficient set is stable on its own.
 *
 * The filter is bypassed when the cutoff is at or above 45 % of the sample rate and the resonance is
 * not positive; a resonant filter clamps its cutoff to 45 % of the sample rate instead. For
 * resonance Q > 0 the input is scaled so the DC gain is −Q/2 dB (SF2 §8.1.3 gen 9).
 *
 * Coefficient formula (from docs/reference/formulas.md):
 * ```
 * fc = 8.176 × 2^(cutoffCents / 1200)
 * Q  = 10^((resonanceCB / 10 - 3.01) / 20)
 * g  = tan(π × fc / sampleRate);  k = 1 / Q
 * c1 = 1 / (1 + g (g + k));  c2 = g × c1;  c3 = g × c2
 * ```
 *
 * Coefficients are recomputed once per control block (never per sample) when the cutoff or
 * resonance changed: fc and Q come from `SynthHelper` lookup tables, tan is evaluated exactly so
 * the cutoff has no frequency quantisation. Q follows FluidSynth: `Q = 10^((resonanceCB / 10 − 3.01) / 20)`.
 *
 * @internal
 */
export class BiQuadFilter {
    /** 10^(-3.01 / 20): the 3.01 dB Q offset as a linear factor. */
    private static readonly _qOffset: number = 0.7071312006813011;

    // Coefficients and state are read and advanced in place by `Voice`'s fused linear render loop;
    // they are not part of the public contract.
    /**
     * Input gain: the SF2 §8.1.3 gen 9 DC-gain reduction, 1 for Q ≤ 0.
     * @internal
     */
    public _inGain: number = 1;
    /**
     * Integrator coefficients `c1 = 1 / (1 + g (g + k))`, `c2 = g c1`, `c3 = g c2`.
     * @internal
     */
    public _c1: number = 1;
    /** @internal */
    public _c2: number = 0;
    /** @internal */
    public _c3: number = 0;

    /**
     * Trapezoidal integrator states (band-pass and low-pass); zero-input steps never increase their Euclidean norm.
     * @internal
     */
    public _s1: number = 0;
    /** @internal */
    public _s2: number = 0;

    /**
     * True when the cutoff is ≥ 45 % of the sample rate and Q ≤ 0; filter passes through unchanged.
     * @internal
     */
    public _bypassed: boolean = true;

    /** Carries the cutoff through `SynthHelper.centsToMultiplierInPlace`. */
    private readonly _scratch: Float64Array = new Float64Array(1);

    /** Cutoff in absolute cents the current coefficients were computed for (see `applyParameters`). */
    cutoffCents: number = 13500;
    /** Resonance in centibels the current coefficients were computed for (see `applyParameters`). */
    resonanceCB: number = 0;

    /**
     * Computes biquad LPF coefficients from cutoff and resonance generator values.
     *
     * The bypass threshold is `fc ≥ sampleRate × 0.45` (SF2 implementation note).
     * Resets the filter state registers to zero on every call to prevent
     * transients when parameters change between notes.
     *
     * @param cutoffAbsCents  Filter cutoff in absolute cents (13500 ≈ 20 kHz, fully open).
     * @param resonanceCB     Filter Q in centibels (0 = Butterworth, no peak; 960 = 96 dB).
     * @param sampleRate      Output sample rate in Hz.
     */
    setup(cutoffAbsCents: number, resonanceCB: number, sampleRate: number): void {
        this._s1 = 0;
        this._s2 = 0;
        this.cutoffCents = cutoffAbsCents;
        this.resonanceCB = resonanceCB;
        this.applyParameters(sampleRate);
    }

    /**
     * Clears the state registers and marks the coefficients stale: `cutoffCents` reads NaN until the
     * next `setup` / `updateCoefficients` / `applyParameters`, so a caller that compares its cutoff with
     * `cutoffCents` recomputes them before the first sample.
     */
    reset(): void {
        this._s1 = 0;
        this._s2 = 0;
        this.cutoffCents = Number.NaN;
    }

    /**
     * Processes one sample through the filter.
     *
     * State-variable filter equations (the low-pass output is `v2`):
     * ```
     * v3 = inGain × x − s2
     * v1 = c1 × s1 + c2 × v3
     * v2 = s2 + c2 × s1 + c3 × v3
     * s1 = 2 v1 − s1;  s2 = 2 v2 − s2
     * ```
     *
     * @param x Input sample.
     * @returns Filtered sample, or the unmodified input when bypassed.
     */
    processSample(x: number): number {
        if (this._bypassed) {
            return x;
        }

        const s1 = this._s1;
        const s2 = this._s2;
        const v3 = this._inGain * x - s2;
        const v1 = this._c1 * s1 + this._c2 * v3;
        const v2 = s2 + this._c2 * s1 + this._c3 * v3;
        this._s1 = 2 * v1 - s1;
        this._s2 = 2 * v2 - s2;
        return v2;
    }

    /**
     * Filters `buffer[0..count)` in place; equivalent to `processSample` on each element.
     *
     * @param buffer Samples to filter.
     * @param count  Number of samples.
     */
    processBlock(buffer: Float64Array, count: int32): void {
        if (this._bypassed) {
            return;
        }
        const inGain = this._inGain;
        const c1 = this._c1;
        const c2 = this._c2;
        const c3 = this._c3;
        let s1 = this._s1;
        let s2 = this._s2;
        for (let i = 0; i < count; i++) {
            const v3 = inGain * buffer[i] - s2;
            const v1 = c1 * s1 + c2 * v3;
            const v2 = s2 + c2 * s1 + c3 * v3;
            s1 = 2 * v1 - s1;
            s2 = 2 * v2 - s2;
            buffer[i] = v2;
        }
        this._s1 = s1;
        this._s2 = s2;
    }

    /**
     * Updates filter coefficients without resetting the delay-line state registers.
     *
     * Called once per control block for modulated cutoff changes (modulation envelope,
     * LFO, or velocity → InitialFilterFc). Unlike `setup`, the states
     * are preserved to prevent audible clicks when the cutoff shifts between blocks.
     *
     * @param cutoffAbsCents  New cutoff in absolute cents.
     * @param resonanceCB     Filter Q in centibels (unchanged while a note sounds).
     * @param sampleRate      Output sample rate in Hz.
     */
    updateCoefficients(cutoffAbsCents: number, resonanceCB: number, sampleRate: number): void {
        this.cutoffCents = cutoffAbsCents;
        this.resonanceCB = resonanceCB;
        this.applyParameters(sampleRate);
    }

    /** True when the filter is bypassed (cutoff ≥ 45 % of sample rate and Q ≤ 0). */
    get isBypassed(): boolean {
        return this._bypassed;
    }

    /**
     * Recomputes the coefficients from `cutoffCents` and `resonanceCB` without touching the
     * states, and sets the bypass flag (cutoff ≥ 45 % of the sample rate). The render
     * path writes the two fields and calls this so that no floating-point value is passed as
     * an argument (on the JS target such arguments are boxed when the call is not inlined); for the
     * same reason the conversions below make no such calls themselves.
     */
    applyParameters(sampleRate: number): void {
        const cutoffAbsCents = this.cutoffCents;
        const resonanceCB = this.resonanceCB;
        const scratch = this._scratch;
        scratch[0] = cutoffAbsCents;
        SynthHelper.centsToMultiplierInPlace(scratch, 0);
        let fc = 8.176 * scratch[0];
        // Cutoff floor of 5 Hz: FluidSynth `fluid_iir_filter_impl.cpp:338-341` (`min_fres_ct`).
        if (fc < 5.0) {
            fc = 5.0;
        }

        // Flat and unity only when Q ≤ 0 and the cutoff is open (SF2 §8.1.3 gen 9); a resonant filter keeps
        // running with its cutoff clamped to 0.45 × sampleRate (FluidSynth `fluid_iir_filter_impl.cpp:322-336`).
        const maxFc = sampleRate * 0.45;
        if (fc >= maxFc) {
            if (resonanceCB <= 0) {
                this._bypassed = true;
                return;
            }
            fc = maxFc;
        }

        // FluidSynth `fluid_iir_filter.c:62-93` (`fluid_iir_filter_q_from_dB`): Q is the resonance in dB
        // minus 3.01 dB so that 0 cB yields the Butterworth Q of 1/sqrt(2) (no hump). Generator 9 is
        // limited to [0, 960] cB (SF2 §8.1.3), i.e. up to 96 dB.
        // SynthHelper.centibelsToLinear(resonanceCB)
        const cbTable = MathTables.centibelsToLinear;
        const resonanceLinear =
            resonanceCB <= 0 ? cbTable[0] : resonanceCB >= 1440 ? cbTable[1440] : cbTable[(resonanceCB + 0.5) | 0];
        const q = BiQuadFilter._qOffset / resonanceLinear;
        // tan is evaluated exactly (block rate, not per sample); fc ≤ 0.45 × sampleRate keeps g ≤ tan(0.45 π).
        const g = Math.tan((Math.PI * fc) / sampleRate);
        const c1 = 1.0 / (1.0 + g * (g + 1.0 / q));
        this._c1 = c1;
        this._c2 = g * c1;
        this._c3 = g * g * c1;
        // SF2 §8.1.3 gen 9: the DC gain is reduced by half the resonance, 10^(−Q_dB / 40) = sqrt(10^(−cB / 200)),
        // so the peak stays Q dB above the DC level. Unity for Q ≤ 0.
        this._inGain = resonanceCB > 0 ? Math.sqrt(resonanceLinear) : 1.0;
        this._bypassed = false;
    }
}

import { MathTables } from '@coderline/alphasynth/core/core/MathTables';
import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';

/**
 * Two-pole resonant low-pass filter implementing the SF2 §8.1.3 generator 8–9
 * (InitialFilterFc / InitialFilterQ) biquad topology.
 *
 * Coefficients follow the Audio EQ Cookbook LPF formula, implemented as a
 * Transposed Direct Form II (TDF2) structure to minimise round-off noise.
 * The filter is bypassed when the cutoff is at or above 45 % of the sample rate and the resonance is
 * not positive; a resonant filter clamps its cutoff to 45 % of the sample rate instead. For
 * resonance Q > 0 the feedforward gain is scaled so the DC gain is −Q/2 dB (SF2 §8.1.3 gen 9).
 *
 * Coefficient formula (from docs/reference/formulas.md):
 * ```
 * fc = 8.176 × 2^(cutoffCents / 1200)
 * Q  = 10^((resonanceCB / 10 - 3.01) / 20)
 * w0 = 2π × fc / sampleRate
 * α  = sin(w0) / (2Q)
 * b0 = (1 − cos w0) / 2;  b1 = 1 − cos w0;  b2 = (1 − cos w0) / 2
 * a0 = 1 + α;             a1 = −2 cos w0;    a2 = 1 − α
 * Normalise all by a0.
 * ```
 *
 * Coefficients are recomputed once per control block (never per sample) when the cutoff or
 * resonance changed: fc and Q come from `SynthHelper` lookup tables, sin/cos are evaluated exactly so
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
     * Normalised feedforward coefficients (b / a0).
     * @internal
     */
    public _b0n: number = 1;
    /** @internal */
    public _b1n: number = 0;
    /** @internal */
    public _b2n: number = 0;
    /**
     * Normalised feedback coefficients (a / a0, without the a0 term).
     * @internal
     */
    public _a1n: number = 0;
    /** @internal */
    public _a2n: number = 0;

    /**
     * TDF2 state registers.
     * @internal
     */
    public _z1: number = 0;
    /** @internal */
    public _z2: number = 0;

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
        this._z1 = 0;
        this._z2 = 0;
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
        this._z1 = 0;
        this._z2 = 0;
        this.cutoffCents = Number.NaN;
    }

    /**
     * Processes one sample through the TDF2 biquad filter.
     *
     * TDF2 equations:
     * ```
     * y  = b0n × x + z1
     * z1 = b1n × x − a1n × y + z2
     * z2 = b2n × x − a2n × y
     * ```
     *
     * @param x Input sample.
     * @returns Filtered sample, or the unmodified input when bypassed.
     */
    processSample(x: number): number {
        if (this._bypassed) {
            return x;
        }

        const y = this._b0n * x + this._z1;
        this._z1 = this._b1n * x - this._a1n * y + this._z2;
        this._z2 = this._b2n * x - this._a2n * y;

        return y;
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
        const b0 = this._b0n;
        const b1 = this._b1n;
        const b2 = this._b2n;
        const a1 = this._a1n;
        const a2 = this._a2n;
        let z1 = this._z1;
        let z2 = this._z2;
        for (let i = 0; i < count; i++) {
            const x = buffer[i];
            const y = b0 * x + z1;
            z1 = b1 * x - a1 * y + z2;
            z2 = b2 * x - a2 * y;
            buffer[i] = y;
        }
        this._z1 = z1;
        this._z2 = z2;
    }

    /**
     * Updates filter coefficients without resetting the delay-line state registers.
     *
     * Called once per control block for modulated cutoff changes (modulation envelope,
     * LFO, or velocity → InitialFilterFc). Unlike `setup`, state registers `_z1`/`_z2`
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
     * state registers, and sets the bypass flag (cutoff ≥ 45 % of the sample rate). The render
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
        // sin/cos are evaluated exactly (block rate, not per sample). 1 - cos w0 = 2 sin²(w0/2) avoids
        // the cancellation of cos w0 near 1 at low cutoffs.
        const w0 = (2.0 * Math.PI * fc) / sampleRate;
        const sinW0 = Math.sin(w0);
        const halfSin = Math.sin(0.5 * w0);
        const oneMinusCos = 2.0 * halfSin * halfSin;
        const cosW0 = 1.0 - oneMinusCos;
        const alpha = sinW0 / (2.0 * q);
        const a0 = 1.0 + alpha;
        // SF2 §8.1.3 gen 9: the DC gain is reduced by half the resonance, 10^(−Q_dB / 40) = sqrt(10^(−cB / 200)),
        // so the peak stays Q dB above the DC level. Unity for Q ≤ 0.
        const dcGain = resonanceCB > 0 ? Math.sqrt(resonanceLinear) : 1.0;
        const b = (oneMinusCos * dcGain) / a0;
        this._b0n = 0.5 * b;
        this._b1n = b;
        this._b2n = 0.5 * b;
        this._a1n = (-2.0 * cosW0) / a0;
        this._a2n = (1.0 - alpha) / a0;
        this._bypassed = false;
    }
}

import { MathTables } from '@coderline/alphasynth/core/core/MathTables';
import type { IEffect } from '@coderline/alphasynth/core/effects/IEffect';

/**
 * Three-voice stereo chorus effect with sine LFOs.
 *
 * Each voice reads from a circular delay buffer at a continuously varying
 * offset, controlled by a sine LFO. The three voices use different base
 * delays, LFO rates, and initial phases so that their modulations are
 * uncorrelated, producing the characteristic thick, shimmering quality of a
 * rich chorus.
 *
 * Stereo width is achieved by applying a quarter-cycle (90°) LFO phase offset
 * between the left and right channels of each voice, so the two channels'
 * modulations are in quadrature.
 *
 * `MathTables.sinTable` (512 entries) is used for all sine evaluations in the
 * hot path, avoiding `Math.sin` calls per sample.
 *
 * @internal
 */
export class ChorusEffect implements IEffect {
    private static readonly _numVoices: int32 = 3;
    /** Delay buffer size; must be a power of 2 and larger than maxDelay + depth. */
    private static readonly _bufSize: int32 = 1024;
    private static readonly _bufMask: int32 = ChorusEffect._bufSize - 1;

    /** Base delay per voice in milliseconds (at 44100 Hz: ~300, 331, 362 samples). Immutable lookup table. */
    private static readonly _baseDelayMs: Readonly<Float64Array> = new Float64Array([6.8, 7.5, 8.2]);
    /** LFO frequency per voice in Hz. Immutable lookup table. */
    private static readonly _lfoRates: Readonly<Float64Array> = new Float64Array([0.65, 0.77, 0.89]);
    /** LFO modulation depth in milliseconds (~49 samples at 44100 Hz). */
    private static readonly _depthMs: number = 1.1;
    // 3 voices at 120° apart in a 512-entry sine table (512 / 3 ≈ 170 samples per phase step)
    /** Initial LFO phase per voice in sinTable indices (0–511), spaced 120° apart. Immutable lookup table. */
    private static readonly _initialPhases: Readonly<Int32Array> = new Int32Array([0, 170, 340]);
    // Quarter-cycle offset in 512-entry table (512 / 4 = 128) for stereo width
    /** L vs R LFO phase offset per voice in sinTable indices (quarter-cycle = 128 for 512-entry table). */
    private static readonly _stereoOffset: int32 = 128;

    /** Per-voice rate spread factors relative to the base rate (derived from
     *  the default LFO rates 0.65:0.77:0.89 ≈ 0.844:1.0:1.156). */
    private static readonly _voiceRateSpread: Readonly<Float64Array> = new Float64Array([0.844, 1.0, 1.156]);
    /** Maximum modulation depth in milliseconds. depth=1.0 maps to this value,
     *  so the default depth=0.5 reproduces the original 1.1 ms. */
    private static readonly _maxDepthMs: number = 2.2;

    private readonly _sampleRate: number;
    private readonly _bufLeft: Float32Array;
    private readonly _bufRight: Float32Array;
    private _writePos: int32 = 0;

    /** Current LFO phase per voice in sinTable float-index space [0, 512). */
    private readonly _phases: Float64Array;
    /** LFO phase increment per sample per voice. */
    private readonly _phaseIncs: Float64Array;
    /** Base delay per voice in samples at the host sample rate. */
    private readonly _baseDelays: Float64Array;
    /** LFO modulation depth in samples at the host sample rate. */
    private _depth: number;
    /** Output gain per voice (1/_numVoices) so summed output is at unity send level. */
    private readonly _voiceGain: number;
    /** Feedback coefficient [0, 1). Fed-back output is mixed into the delay write. */
    private _feedback: number = 0;

    /**
     * @param sampleRate Host audio sample rate in Hz. Base delays and LFO depth
     *   are converted from milliseconds at construction time.
     */
    constructor(sampleRate: number = 44100) {
        this._sampleRate = sampleRate;
        this._bufLeft = new Float32Array(ChorusEffect._bufSize);
        this._bufRight = new Float32Array(ChorusEffect._bufSize);

        this._phases = new Float64Array(ChorusEffect._numVoices);
        this._phaseIncs = new Float64Array(ChorusEffect._numVoices);
        this._baseDelays = new Float64Array(ChorusEffect._numVoices);

        for (let v = 0; v < ChorusEffect._numVoices; v++) {
            this._phases[v] = ChorusEffect._initialPhases[v];
            // phaseInc: sinTable steps per sample = (cycles/sec) / (samples/sec) * (steps/cycle)
            this._phaseIncs[v] = (ChorusEffect._lfoRates[v] / sampleRate) * 512.0;
            this._baseDelays[v] = (ChorusEffect._baseDelayMs[v] * sampleRate) / 1000.0;
        }

        this._depth = (ChorusEffect._depthMs * sampleRate) / 1000.0;
        this._voiceGain = 1.0 / ChorusEffect._numVoices;
    }

    /**
     * Updates the chorus LFO rate, modulation depth, and feedback without
     * reallocating delay line buffers.
     *
     * The three voices maintain their spread ratios around the base rate
     * (0.844×, 1.0×, 1.156×). Base delays are unchanged — only the LFO
     * modulation characteristics and feedback coefficient change.
     *
     * Safe to call between `processStereo` calls; the new parameters take
     * effect immediately on the next sample.
     *
     * @param rate     Base LFO frequency in Hz (spread across 3 voices).
     * @param depth    Modulation depth [0, 1]; 0.5 ≈ original 1.1 ms depth.
     * @param feedback Feedback coefficient [0, 1); output mixed back into the delay write.
     */
    setParameters(rate: number, depth: number, feedback: number): void {
        const sr = this._sampleRate;
        for (let v = 0; v < ChorusEffect._numVoices; v++) {
            this._phaseIncs[v] = ((rate * ChorusEffect._voiceRateSpread[v]) / sr) * 512.0;
        }
        this._depth = (ChorusEffect._maxDepthMs * depth * sr) / 1000.0;
        this._feedback = feedback;
    }

    /**
     * Writes the stereo send signal into the delay buffer, reads back each of the
     * three voices at their modulated delay offsets (with linear interpolation),
     * and accumulates the results into `outputLeft` / `outputRight`.
     *
     * The LFO uses `MathTables.sinTable` with linear interpolation between
     * adjacent entries for sub-index precision. Left and right LFO phases are
     * offset by `_stereoOffset` (quarter cycle) to widen the stereo image.
     */
    processStereo(
        sendLeft: Float32Array,
        sendRight: Float32Array,
        outputLeft: Float32Array,
        outputRight: Float32Array,
        count: int32
    ): void {
        const sinTable = MathTables.sinTable;
        const bufLeft = this._bufLeft;
        const bufRight = this._bufRight;
        const mask: int32 = ChorusEffect._bufMask;
        const bufSize: int32 = ChorusEffect._bufSize;
        const numVoices: int32 = ChorusEffect._numVoices;
        const depth = this._depth;
        const voiceGain = this._voiceGain;
        const stereoOffset: int32 = ChorusEffect._stereoOffset;

        const feedback = this._feedback;

        for (let n = 0; n < count; n++) {
            // Write this sample into the delay buffer before reading so that the
            // minimum readable delay (baseDelay - depth ≈ 250 samples) still reads
            // from earlier samples in the delay line, not the current one.
            const wPos: int32 = this._writePos;
            bufLeft[wPos] = sendLeft[n];
            bufRight[wPos] = sendRight[n];

            let outL = 0.0;
            let outR = 0.0;

            for (let v = 0; v < numVoices; v++) {
                const phase = this._phases[v];
                // Integer part for table lookup; fractional part for interpolation.
                const phaseInt: int32 = (phase | 0) & 511;
                const phaseFrac = phase - (phase | 0);

                // Left LFO: interpolate between adjacent sinTable entries.
                const sinL0 = sinTable[phaseInt];
                const sinL1 = sinTable[(phaseInt + 1) & 511];
                const lfoL = sinL0 + (sinL1 - sinL0) * phaseFrac;

                // Right LFO: quarter-cycle offset for stereo width.
                const phaseIntR: int32 = (phaseInt + stereoOffset) & 511;
                const sinR0 = sinTable[phaseIntR];
                const sinR1 = sinTable[(phaseIntR + 1) & 511];
                const lfoR = sinR0 + (sinR1 - sinR0) * phaseFrac;

                // Modulated delay in samples; always positive since baseDelay > depth.
                const delayL = this._baseDelays[v] + depth * lfoL;
                const delayR = this._baseDelays[v] + depth * lfoR;

                // Fractional delay via linear interpolation in the circular buffer.
                const intL: int32 = delayL | 0;
                const fracL = delayL - intL;
                const rp0L: int32 = (wPos - intL + bufSize) & mask;
                const rp1L: int32 = (rp0L - 1 + bufSize) & mask;
                outL += (bufLeft[rp0L] * (1.0 - fracL) + bufLeft[rp1L] * fracL) * voiceGain;

                const intR: int32 = delayR | 0;
                const fracR = delayR - intR;
                const rp0R: int32 = (wPos - intR + bufSize) & mask;
                const rp1R: int32 = (rp0R - 1 + bufSize) & mask;
                outR += (bufRight[rp0R] * (1.0 - fracR) + bufRight[rp1R] * fracR) * voiceGain;

                // Advance LFO phase, wrapping at 512.
                let newPhase = phase + this._phaseIncs[v];
                if (newPhase >= 512.0) {
                    newPhase -= 512.0;
                }
                this._phases[v] = newPhase;
            }

            outputLeft[n] = outL;
            outputRight[n] = outR;

            // Feed output back into the delay buffer for flanging/feedback effects.
            bufLeft[wPos] += outL * feedback;
            bufRight[wPos] += outR * feedback;

            this._writePos = (wPos + 1) & mask;
        }
    }

    /** Zeroes the delay buffers, resets the write position, and restores initial LFO phases. */
    reset(): void {
        this._bufLeft.fill(0);
        this._bufRight.fill(0);
        this._writePos = 0;
        for (let v = 0; v < ChorusEffect._numVoices; v++) {
            this._phases[v] = ChorusEffect._initialPhases[v];
        }
    }
}

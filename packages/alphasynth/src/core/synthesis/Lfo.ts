/**
 * SF2 low-frequency oscillator producing a triangle wave (SF2 §8.1.3 gen 21–24).
 *
 * Used for both the modulation LFO (generators 21–22) and the vibrato LFO
 * (generators 23–24). The SF2 spec mandates a triangle wave, not sine, for
 * all voice LFOs; the `sinTable` in `MathTables` is reserved for chorus only.
 *
 * Output is in [-1, +1]. During the delay period the output is held at 0.
 * After the delay the triangle wave starts from 0 and rises immediately.
 *
 * @internal
 */
export class Lfo {
    /** Current triangle-wave phase in [0, 1). */
    private _phase: number = 0;
    /** Phase increment per sample: frequency / sampleRate. */
    private _phaseIncrement: number = 0;
    /** Total delay in samples before oscillation begins. */
    private _delaySamples: int32 = 0;
    /** Samples elapsed in the delay window; not advanced once the oscillation has started. */
    private _sampleCounter: int32 = 0;
    /** False during the delay window; true once oscillation has started. */
    private _active: boolean = false;
    /** Output the next step will produce (triangle at `_phase`, 0 during the delay). */
    private _upcoming: number = 0;

    /**
     * Configures the LFO for a new note, computing the delay and frequency
     * from the provided timecent/absolute-cent generator values.
     *
     * Frequency formula (SF2 §8.1.3): `Hz = 8.176 × 2^(freqAbsCents / 1200)`.
     * Delay formula: `seconds = 2^(delayTC / 1200)`, skipped when delayTC ≤ −32768.
     *
     * @param delayTC     Delay timecents (≤ −32768 = no delay).
     * @param freqAbsCents Frequency in absolute cents (0 ≈ 8.2 Hz).
     * @param sampleRate  Output sample rate in Hz.
     */
    setup(delayTC: number, freqAbsCents: number, sampleRate: number): void {
        this._sampleCounter = 0;
        this._phase = 0;

        // `SynthHelper.timecentsToSeconds` / `centsToFrequency`, written out: no floating-point value
        // crosses a call (on the JS target it is boxed whenever the call is not inlined).
        if (delayTC === -32768) {
            this._delaySamples = 0;
            this._active = true;
        } else {
            this._delaySamples = Math.max(0, Math.round(Math.pow(2, delayTC / 1200) * sampleRate)) | 0;
            this._active = this._delaySamples <= 0;
        }

        const freqHz = 8.176 * Math.pow(2, freqAbsCents / 1200);
        this._phaseIncrement = freqHz / sampleRate;
        this._upcoming = 0;
    }

    /**
     * Advances the LFO by one sample and returns the current output value.
     *
     * Returns 0 during the delay period. After the delay, produces a triangle
     * wave computed analytically from the current phase (SF2 §8.1.3 formula):
     * ```
     * if phase < 0.25 → output = phase × 4
     * if phase < 0.75 → output = 2 − phase × 4
     * else            → output = phase × 4 − 4
     * ```
     *
     * @returns Triangle-wave sample in [-1, +1], or 0 during delay.
     */
    process(): number {
        if (!this._active) {
            this._sampleCounter++;
            if (this._sampleCounter >= this._delaySamples) {
                this._active = true;
                this._phase = 0;
            } else {
                return 0;
            }
        }

        let output: number;
        if (this._phase < 0.25) {
            output = this._phase * 4.0;
        } else if (this._phase < 0.75) {
            output = 2.0 - this._phase * 4.0;
        } else {
            output = this._phase * 4.0 - 4.0;
        }

        this._phase += this._phaseIncrement;
        while (this._phase >= 1.0) {
            this._phase -= 1.0;
        }
        this._upcoming = Lfo._triangle(this._phase);

        return output;
    }

    /**
     * Advances the LFO by `count` samples and writes each output to `out[0..count)`;
     * equivalent to `count` calls to `process()`.
     *
     * @param out   Destination, at least `count` long (values in [-1, +1]).
     * @param count Number of samples to advance.
     */
    renderBlock(out: Float64Array, count: int32): void {
        const delay: int32 = this._delaySamples;
        const inc = this._phaseIncrement;
        let counter: int32 = this._sampleCounter;
        let phase = this._phase;
        let active = this._active;
        for (let i = 0; i < count; i++) {
            if (!active) {
                counter++;
                if (counter >= delay) {
                    active = true;
                    phase = 0;
                } else {
                    out[i] = 0;
                    continue;
                }
            }
            out[i] = phase < 0.25 ? phase * 4.0 : phase < 0.75 ? 2.0 - phase * 4.0 : phase * 4.0 - 4.0;
            phase += inc;
            while (phase >= 1.0) {
                phase -= 1.0;
            }
        }
        this._sampleCounter = counter;
        this._phase = phase;
        this._active = active;
        this._upcoming = !active
            ? 0
            : phase < 0.25
              ? phase * 4.0
              : phase < 0.75
                ? 2.0 - phase * 4.0
                : phase * 4.0 - 4.0;
    }

    /**
     * Advances the LFO by `count` samples without producing output; the resulting state
     * equals `count` calls to `process()` up to rounding of the accumulated phase.
     *
     * @param count Number of samples to advance (≥ 0).
     */
    advance(count: int32): void {
        if (count <= 0) {
            return;
        }
        let steps: int32 = count;
        if (!this._active) {
            const toStart: int32 = this._delaySamples - this._sampleCounter;
            const delaySteps: int32 = toStart > 1 ? toStart : 1;
            if (steps < delaySteps) {
                this._sampleCounter += count;
                return;
            }
            this._sampleCounter += delaySteps;
            // The activation step outputs phase 0 and then advances the phase once.
            this._active = true;
            this._phase = 0;
            steps -= delaySteps - 1;
        }
        let phase = this._phase + steps * this._phaseIncrement;
        if (phase >= 1.0) {
            phase -= Math.floor(phase);
        }
        this._phase = phase;
        this._upcoming = phase < 0.25 ? phase * 4.0 : phase < 0.75 ? 2.0 - phase * 4.0 : phase * 4.0 - 4.0;
    }

    /** Output the next step will produce, without advancing; 0 during the delay. */
    get currentValue(): number {
        return this._upcoming;
    }

    private static _triangle(phase: number): number {
        if (phase < 0.25) {
            return phase * 4.0;
        }
        if (phase < 0.75) {
            return 2.0 - phase * 4.0;
        }
        return phase * 4.0 - 4.0;
    }
}

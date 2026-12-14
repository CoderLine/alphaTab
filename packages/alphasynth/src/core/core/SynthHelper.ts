import { MathTables } from '@coderline/alphasynth/core/core/MathTables';

/**
 * Stateless unit-conversion utilities for the SF2 synthesis pipeline.
 *
 * Methods that are called from the render hot path (`centsToMultiplier`,
 * `centibelsToLinear`) use `MathTables` lookups to avoid `Math.pow`/`Math.log`
 * at render time. Other methods fall back to direct arithmetic because they are
 * invoked only during parameter setup.
 *
 * @internal
 */
export class SynthHelper {
    /**
     * Converts a timecent value to a duration in seconds (SF2 §8.1.2).
     *
     * The timecent unit is logarithmic: 0 tc = 1 s, and every 1200 tc doubles
     * the duration (`seconds = 2^(tc / 1200)`). Negative values produce
     * sub-second durations (e.g. −12000 tc ≈ 1 ms).
     *
     * @param tc Timecent value, typically in the range [−12000, 8000].
     * @returns Duration in seconds.
     */
    static timecentsToSeconds(tc: number): number {
        return Math.pow(2, tc / 1200);
    }

    /**
     * Converts an absolute cent value to a frequency in Hz (SF2 §8.1.3).
     *
     * `Hz = 8.176 × 2^(cents / 1200)`, where 8.176 Hz is MIDI note 0.
     * Reference points: 6000 cents ≈ middle C (261.6 Hz), 6900 cents = A4 (440 Hz).
     *
     * @param cents Absolute cent value (not a delta).
     * @returns Frequency in Hz.
     */
    static centsToFrequency(cents: number): number {
        return 8.176 * Math.pow(2, cents / 1200);
    }

    /**
     * Converts a cent offset to a linear frequency multiplier, `2^(cents / 1200)`.
     *
     * Fractional cents are honoured (SF2 §9.3 cents are continuous): the offset splits into a floored
     * octave, a whole-cent remainder in [0, 1199] read from `MathTables.centsToMultiplier`, and a
     * sub-cent part evaluated with a third-order series of `2^(f/1200)` (error < 1e-14). Whole-cent
     * inputs reduce to exactly `centsToMultiplier[rem] × pow2Signed[octaves + 64]`. Offsets
     * beyond ±64 octaves fall back to `Math.pow`.
     *
     * @param cents Cent offset (positive or negative).
     * @returns Multiplicative pitch factor (e.g. 1200 cents → 2.0).
     */
    static centsToMultiplier(cents: number): number {
        const octaves = Math.floor(cents / 1200);
        const remainder = cents - octaves * 1200;
        if (!(remainder >= 0 && remainder < 1200)) {
            return 1.0;
        }
        const whole = remainder | 0;
        const x = (remainder - whole) * SynthHelper._centToLn;
        let fracMult = MathTables.centsToMultiplier[whole];
        if (x !== 0) {
            fracMult *= 1 + x * (1 + x * (0.5 + x * (1 / 6)));
        }
        const octaveIndex = octaves + 64;
        return (
            (octaveIndex >= 0 && octaveIndex < 128 ? MathTables.pow2Signed[octaveIndex] : Math.pow(2, octaves)) *
            fracMult
        );
    }

    /**
     * `centsToMultiplier(values[index])`, written back to `values[index]`. For render-path callers: the
     * value crosses the call in the array, because on the JS target a floating-point argument or return
     * value is boxed whenever the call is not inlined.
     *
     * @param values Holds the cent offset on entry and the multiplier on return.
     * @param index  Element of `values` to convert.
     */
    static centsToMultiplierInPlace(values: Float64Array, index: int32): void {
        const cents = values[index];
        const octaves = Math.floor(cents / 1200);
        const remainder = cents - octaves * 1200;
        if (!(remainder >= 0 && remainder < 1200)) {
            values[index] = 1.0;
            return;
        }
        const whole = remainder | 0;
        const x = (remainder - whole) * SynthHelper._centToLn;
        let fracMult = MathTables.centsToMultiplier[whole];
        if (x !== 0) {
            fracMult *= 1 + x * (1 + x * (0.5 + x * (1 / 6)));
        }
        const octaveIndex = octaves + 64;
        values[index] =
            (octaveIndex >= 0 && octaveIndex < 128 ? MathTables.pow2Signed[octaveIndex] : Math.pow(2, octaves)) *
            fracMult;
    }

    private static readonly _centToLn: number = Math.LN2 / 1200;

    /**
     * Converts a centibel attenuation value to a linear amplitude gain [0, 1]
     * using a precomputed table (SF2 §8.1.3).
     *
     * `linear = 10^(-cB / 200)`: 0 cB → 1.0 (unity), 200 cB → 0.1 (−20 dB),
     * 960 cB → ~10⁻⁴·⁸ (≈ −96 dB). Input is rounded and clamped to [0, 1440]
     * before the table lookup.
     *
     * @param cb Centibel value; values outside [0, 1440] are clamped.
     * @returns Linear gain in [0, 1].
     */
    static centibelsToLinear(cb: number): number {
        // Inline clamp and rounding without Math.round/max/min calls — this runs
        // once or twice per output sample in the render hot path.
        if (cb <= 0) {
            return MathTables.centibelsToLinear[0];
        }
        if (cb >= 1440) {
            return MathTables.centibelsToLinear[1440];
        }
        return MathTables.centibelsToLinear[(cb + 0.5) | 0];
    }

    static clamp(value: number, min: number, max: number): number {
        if (value < min) {
            return min;
        }
        if (value > max) {
            return max;
        }
        return value;
    }
}

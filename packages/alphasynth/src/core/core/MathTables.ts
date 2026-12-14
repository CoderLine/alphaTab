/**
 * Precomputed lookup tables for unit conversions used throughout the synthesis pipeline.
 *
 * All tables are allocated once at class-load time and are read-only thereafter.
 * Their purpose is to replace `Math.pow` / `Math.log` calls in render hot paths
 * with a single array read, keeping the audio thread allocation-free.
 *
 * See docs/reference/formulas.md for the authoritative formula definitions.
 *
 * @internal
 */
export class MathTables {
    /**
     * Fractional-octave multiplier for cent values in [0, 1199].
     * `table[i] = 2^(i / 1200)`, so `table[0] = 1.0` and `table[1199] ≈ 1.9994`.
     *
     * Usage: split an arbitrary cent value into an integer octave part and a
     * remainder in [0, 1199], then combine:
     * `result = table[remainder] * 2^octaves`.
     * See `SynthHelper.centsToMultiplier` for the full implementation.
     */
    static readonly centsToMultiplier: Float64Array = MathTables._buildCentsToMultiplier();

    /**
     * Centibel-to-linear-amplitude table for indices 0–1440.
     * `table[i] = 10^(-i / 200)`, mapping 0 cB → 1.0 (unity) and 1440 cB → ~3×10⁻⁸ (silence).
     * 960 cB corresponds to −96 dB, the practical noise floor for 16-bit audio.
     */
    static readonly centibelsToLinear: Float64Array = MathTables._buildCentibelsToLinear();

    /**
     * Centibel-to-linear-amplitude boost table for indices 0–1440: `table[i] = 10^(i / 200)`,
     * the reciprocal of `centibelsToLinear`.
     */
    static readonly centibelsToBoost: Float64Array = MathTables._buildCentibelsToBoost();

    /**
     * SF2 concave modulator curve, 128 entries for input values 0–127 (SF2 §8.2.1).
     * `table[i] = -(40/96) * log10((127−i)/127)`, normalised to [0, 1].
     *
     * The formula diverges at i=127 (`log10(0) = −∞`), so that boundary is hard-clamped
     * to 1.0. At i=0 the formula yields 0.0 naturally (log10(1) = 0).
     * The resulting sequence is monotonically increasing: table[0]=0.0 → table[127]=1.0.
     *
     * Concave means: small inputs produce small outputs, rising steeply near the top —
     * the inverse of a convex curve on the same input range.
     */
    static readonly concaveCurve: Float64Array = MathTables._buildConcaveCurve();

    /**
     * SF2 convex modulator curve, 128 entries for input values 0–127 (SF2 §8.2.1).
     * Derived as `convex[i] = 1.0 - concave[127 - i]`: a mirror of the concave curve
     * such that small inputs produce large outputs and the curve bows toward the top-left.
     */
    static readonly convexCurve: Float64Array = MathTables._buildConvexCurve(MathTables.concaveCurve);

    /**
     * Integer powers of 2 for octaves −64…63: `table[i] = 2^(i − 64)`.
     * Used by `SynthHelper.centsToMultiplier` to replace `Math.pow(2, octaves)`
     * with a single array read in the pitch-increment path. ±64 octaves cover
     * every pitch offset a valid SF2 zone can produce (ScaleTuning ≤ 200 over the
     * full key range plus CoarseTune is ≈ ±31 octaves).
     */
    static readonly pow2Signed: Float64Array = MathTables._buildPow2Signed();

    /**
     * One full cycle of a sine wave sampled at 512 points.
     * `table[i] = sin(2π × i / 512)`.
     * Used exclusively for the chorus effect LFO. SF2 vibrato and modulation LFOs
     * use an analytically computed triangle wave instead (see `SynthHelper`).
     */
    static readonly sinTable: Float64Array = MathTables._buildSinTable();

    /**
     * One full cycle of a sine wave sampled at 4096 points.
     * `table[i] = sin(2π × i / 4096)`.
     * Used by `BiQuadFilter` for block-rate sin/cos lookups during coefficient
     * computation. 4096 points gives ≈ 0.0015 rad resolution across [0, 2π),
     * adequate for biquad filter coefficients at any SF2-valid cutoff.
     * cos(x) is obtained as `filterSinTable[(i + 1024) & 0xFFF]` (quarter-cycle offset).
     */
    static readonly filterSinTable: Float64Array = MathTables._buildFilterSinTable();

    private static _buildPow2Signed(): Float64Array {
        const table = new Float64Array(128);
        for (let i = 0; i < 128; i++) {
            table[i] = Math.pow(2, i - 64);
        }
        return table;
    }

    private static _buildCentsToMultiplier(): Float64Array {
        const table = new Float64Array(1200);
        for (let i = 0; i < 1200; i++) {
            table[i] = Math.pow(2, i / 1200.0);
        }
        return table;
    }

    private static _buildCentibelsToLinear(): Float64Array {
        const table = new Float64Array(1441);
        for (let i = 0; i < 1441; i++) {
            table[i] = Math.pow(10, -i / 200.0);
        }
        return table;
    }

    private static _buildCentibelsToBoost(): Float64Array {
        const table = new Float64Array(1441);
        for (let i = 0; i < 1441; i++) {
            table[i] = Math.pow(10, i / 200.0);
        }
        return table;
    }

    /**
     * Builds the concave curve with explicit boundary clamping.
     * i=0 is clamped to 0.0 (avoids log(0)); i=127 is clamped to 1.0
     * (corrects the formula's output of 0.0 at full input to the expected maximum).
     *
     * Coefficient `-(40/96) = -(400/960)` matches SF2 §8.2.2 (verified against
     * FluidSynth `fluid_concave.cpp` and SpessaSynth `modulator_curves.ts`).
     */
    private static _buildConcaveCurve(): Float64Array {
        const table = new Float64Array(128);
        table[0] = 0.0;
        for (let i = 1; i < 127; i++) {
            table[i] = -(40.0 / 96.0) * Math.log10((127 - i) / 127.0);
        }
        table[127] = 1.0;
        return table;
    }

    private static _buildConvexCurve(concave: Float64Array): Float64Array {
        const table = new Float64Array(128);
        for (let i = 0; i < 128; i++) {
            table[i] = 1.0 - concave[127 - i];
        }
        return table;
    }

    private static _buildSinTable(): Float64Array {
        const table = new Float64Array(512);
        for (let i = 0; i < 512; i++) {
            table[i] = Math.sin((2 * Math.PI * i) / 512);
        }
        return table;
    }

    private static _buildFilterSinTable(): Float64Array {
        const table = new Float64Array(4096);
        for (let i = 0; i < 4096; i++) {
            table[i] = Math.sin((2 * Math.PI * i) / 4096);
        }
        return table;
    }
}

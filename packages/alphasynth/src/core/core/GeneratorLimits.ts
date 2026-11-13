import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';

/**
 * Value ranges of the generators after modulation (SF2 §8.1.3 tables; FluidSynth `fluid_voice.c`
 * clips each generator the same way).
 *
 * Generators without an entry are unbounded. The pitch generators `CoarseTune`/`FineTune` use a
 * wider range than the unmodulated one, because default modulator #10 adds the pitch wheel to
 * `FineTune` (up to ±12700 cents at 128 semitones of sensitivity).
 *
 * @internal
 */
export class GeneratorLimits {
    private static readonly _min: Float64Array = GeneratorLimits._buildLimits(true);
    private static readonly _max: Float64Array = GeneratorLimits._buildLimits(false);

    /**
     * Clamps `value` to the range of generator `index`.
     *
     * @param index Generator index (`GeneratorType`).
     * @param value Generator value including modulator contributions.
     */
    static clamp(index: number, value: number): number {
        const lo = GeneratorLimits._min[index];
        if (value < lo) {
            return lo;
        }
        const hi = GeneratorLimits._max[index];
        return value > hi ? hi : value;
    }

    /**
     * Writes `clamp(i, generators[i] + contrib[i])` for every generator `i` to `out`.
     *
     * @param generators Generator values, `GeneratorType.COUNT` long.
     * @param contrib    Modulator contributions, `GeneratorType.COUNT` long.
     * @param out        Destination, `GeneratorType.COUNT` long.
     */
    static clampAll(generators: Float64Array, contrib: Float64Array, out: Float64Array): void {
        const min = GeneratorLimits._min;
        const max = GeneratorLimits._max;
        for (let i = 0; i < GeneratorType.COUNT; i++) {
            const value = generators[i] + contrib[i];
            const lo = min[i];
            if (value < lo) {
                out[i] = lo;
            } else {
                const hi = max[i];
                out[i] = value > hi ? hi : value;
            }
        }
    }

    private static _buildLimits(lower: boolean): Float64Array {
        const table = new Float64Array(GeneratorType.COUNT);
        table.fill(lower ? -1e9 : 1e9);
        const set = (gen: number, lo: number, hi: number): void => {
            table[gen] = lower ? lo : hi;
        };
        set(GeneratorType.ModLfoToPitch, -12000, 12000);
        set(GeneratorType.VibLfoToPitch, -12000, 12000);
        set(GeneratorType.ModEnvToPitch, -12000, 12000);
        set(GeneratorType.InitialFilterFc, 1500, 13500);
        set(GeneratorType.InitialFilterQ, 0, 960);
        set(GeneratorType.ModLfoToFilterFc, -12000, 12000);
        set(GeneratorType.ModEnvToFilterFc, -12000, 12000);
        set(GeneratorType.ModLfoToVolume, -960, 960);
        set(GeneratorType.ChorusEffectsSend, 0, 1000);
        set(GeneratorType.ReverbEffectsSend, 0, 1000);
        set(GeneratorType.Pan, -500, 500);
        set(GeneratorType.DelayModLFO, -12000, 5000);
        set(GeneratorType.FreqModLFO, -16000, 4500);
        set(GeneratorType.DelayVibLFO, -12000, 5000);
        set(GeneratorType.FreqVibLFO, -16000, 4500);
        set(GeneratorType.SustainModEnv, 0, 1000);
        set(GeneratorType.KeynumToModEnvHold, -1200, 1200);
        set(GeneratorType.KeynumToModEnvDecay, -1200, 1200);
        set(GeneratorType.SustainVolEnv, 0, 1440);
        set(GeneratorType.KeynumToVolEnvHold, -1200, 1200);
        set(GeneratorType.KeynumToVolEnvDecay, -1200, 1200);
        set(GeneratorType.CoarseTune, -120, 120);
        set(GeneratorType.FineTune, -12700, 12700);
        set(GeneratorType.ScaleTuning, 0, 1200);
        return table;
    }
}

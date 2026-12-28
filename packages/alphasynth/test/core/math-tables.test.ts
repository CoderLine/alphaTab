import { MathTables } from '@coderline/alphasynth/core/core/MathTables';
import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
import { describe, expect, it } from 'vitest';

describe('Math utilities', () => {
    describe('MathTables', () => {
        it('centsToMultiplier[0] = 1.0', () => {
            expect(MathTables.centsToMultiplier[0]).toBeCloseTo(1.0, 10);
        });

        it('centsToMultiplier[600] = sqrt(2)', () => {
            expect(MathTables.centsToMultiplier[600]).toBeCloseTo(Math.sqrt(2), 5);
        });

        it('centibelsToLinear[0] = 1.0', () => {
            expect(MathTables.centibelsToLinear[0]).toBeCloseTo(1.0, 10);
        });

        it('centibelsToLinear[200] = 0.1', () => {
            expect(MathTables.centibelsToLinear[200]).toBeCloseTo(0.1, 5);
        });

        // SF2 cB scale: amp = 10^(-cB/200). Specific checks at spec-mentioned attenuation
        // levels and dB benchmarks. A formula error (e.g. 10^(-cB/100) = dB instead of cB)
        // would catastrophically fail these.
        it('centibelsToLinear[60] = 0.5 (-6 dB half-amplitude)', () => {
            // 10^(-60/200) = 10^(-0.3) = 0.50119
            expect(MathTables.centibelsToLinear[60]).toBeCloseTo(0.50119, 4);
        });

        it('centibelsToLinear[100] ≈ 0.3162 (-10 dB, tenth-power)', () => {
            // 10^(-100/200) = 10^(-0.5) = 0.31623 ≈ 1/√10
            expect(MathTables.centibelsToLinear[100]).toBeCloseTo(1 / Math.sqrt(10), 4);
        });

        it('centibelsToLinear[960] ≈ 1.585e-5 (SF2 spec noise floor, -96 dB)', () => {
            // 10^(-960/200) = 10^(-4.8) = 0.000015849
            expect(MathTables.centibelsToLinear[960]).toBeCloseTo(1.5849e-5, 9);
        });

        it('centibelsToLinear[1440] ≈ 10^(-7.2) (SF2 max attenuation clamp)', () => {
            // Voice clamps attenuation to [0, 1440]. At the upper bound: 10^(-1440/200) = 10^(-7.2)
            expect(MathTables.centibelsToLinear[1440]).toBeCloseTo(6.3096e-8, 12);
        });

        it('concaveCurve[0] = 0.0, concaveCurve[127] = 1.0', () => {
            expect(MathTables.concaveCurve[0]).toBe(0.0);
            expect(MathTables.concaveCurve[127]).toBe(1.0);
        });

        it('convexCurve[0] ≈ 0.0, convexCurve[127] = 1.0', () => {
            expect(MathTables.convexCurve[0]).toBeCloseTo(0.0, 5);
            expect(MathTables.convexCurve[127]).toBe(1.0);
        });

        // Regression — SF2 §8.2.2 concave coefficient.
        // Bug: table used -(20/96) instead of -(40/96) → exactly half the spec value.
        // Endpoints alone (0, 127) don't catch it because any monotonic curve hitting
        // 0 and 1 at the bounds passes. These intermediate points compare against the
        // SF2 formula independently (also matches FluidSynth src/gentables/fluid_concave.cpp
        // and SpessaSynth src/synthesizer/audio_engine/engine_components/modulator_curves.ts).
        it('concaveCurve matches SF2 §8.2.2 formula at intermediate points', () => {
            // concave[i] = -(40/96) * log10((127 - i) / 127) for i in [1, 126]
            const specConcave = (i: number) => -(40 / 96) * Math.log10((127 - i) / 127);
            expect(MathTables.concaveCurve[32]).toBeCloseTo(specConcave(32), 6);
            expect(MathTables.concaveCurve[63]).toBeCloseTo(specConcave(63), 6);
            expect(MathTables.concaveCurve[95]).toBeCloseTo(specConcave(95), 6);
            expect(MathTables.concaveCurve[120]).toBeCloseTo(specConcave(120), 6);
        });

        // Hard-coded numerical targets for defense-in-depth. Values computed from
        // the SF2 formula `-(40/96) × log10((127-i)/127)` to 6 decimals. If a future
        // refactor changes `specConcave` above AND the table together (keeping them
        // internally consistent), this test still fails.
        it('concaveCurve numerical values (independent of implementation)', () => {
            expect(MathTables.concaveCurve[32]).toBeCloseTo(0.052533, 5);
            expect(MathTables.concaveCurve[63]).toBeCloseTo(0.124008, 5);
            expect(MathTables.concaveCurve[95]).toBeCloseTo(0.249441, 5);
            expect(MathTables.concaveCurve[120]).toBeCloseTo(0.524461, 5);
        });

        it('convexCurve matches SF2 §8.2.2 formula at intermediate points', () => {
            // convex[i] = 1 - concave[127 - i]
            const specConcave = (i: number) => -(40 / 96) * Math.log10((127 - i) / 127);
            const specConvex = (i: number) => 1 - specConcave(127 - i);
            expect(MathTables.convexCurve[32]).toBeCloseTo(specConvex(32), 6);
            expect(MathTables.convexCurve[63]).toBeCloseTo(specConvex(63), 6);
            expect(MathTables.convexCurve[95]).toBeCloseTo(specConvex(95), 6);
        });

        it('sinTable[128] = sin(π/2) = 1.0', () => {
            expect(MathTables.sinTable[128]).toBeCloseTo(1.0, 10);
        });
    });

    describe('SynthHelper conversions', () => {
        it('timecentsToSeconds: 0→1s, 1200→2s, -1200→0.5s', () => {
            expect(SynthHelper.timecentsToSeconds(0)).toBeCloseTo(1.0, 5);
            expect(SynthHelper.timecentsToSeconds(1200)).toBeCloseTo(2.0, 5);
            expect(SynthHelper.timecentsToSeconds(-1200)).toBeCloseTo(0.5, 5);
        });

        it('centsToFrequency: 6900 → A440', () => {
            expect(SynthHelper.centsToFrequency(6900)).toBeCloseTo(440.0, 1);
        });

        // SF2 §8.1.3 Gen 8 (InitialFilterFc) absolute cents formula: f = 8.176 × 2^(c/1200).
        // These landmark values pin the coefficient (8.176 is the spec reference, not 8.175 or 8.18)
        // and catch any off-by-an-octave bug in the exponent.
        it('centsToFrequency SF2 §8.1.3 Gen 8 landmarks', () => {
            expect(SynthHelper.centsToFrequency(0)).toBeCloseTo(8.176, 2); // spec ref freq (~C-1)
            expect(SynthHelper.centsToFrequency(1200)).toBeCloseTo(16.352, 2); // one octave
            expect(SynthHelper.centsToFrequency(8400)).toBeCloseTo(1046.5, 0); // C6
            expect(SynthHelper.centsToFrequency(9600)).toBeCloseTo(2093.0, 0); // C7
            expect(SynthHelper.centsToFrequency(13500)).toBeCloseTo(19912.2, 0); // bypass threshold ~20 kHz
        });

        it('clamp stays within bounds', () => {
            expect(SynthHelper.clamp(5, 0, 10)).toBe(5);
            expect(SynthHelper.clamp(-5, 0, 10)).toBe(0);
            expect(SynthHelper.clamp(15, 0, 10)).toBe(10);
        });

        it('centibelsToLinear: 0→1.0, 200→0.1', () => {
            expect(SynthHelper.centibelsToLinear(0)).toBeCloseTo(1.0, 5);
            expect(SynthHelper.centibelsToLinear(200)).toBeCloseTo(0.1, 3);
        });
    });

    describe('SynthHelper.centsToMultiplier — multi-octave', () => {
        it('0 cents = 1.0x', () => {
            expect(SynthHelper.centsToMultiplier(0)).toBeCloseTo(1.0, 5);
        });

        it('1200 cents = 2.0x (one octave up)', () => {
            expect(SynthHelper.centsToMultiplier(1200)).toBeCloseTo(2.0, 5);
        });

        it('2400 cents = 4.0x (two octaves up)', () => {
            expect(SynthHelper.centsToMultiplier(2400)).toBeCloseTo(4.0, 5);
        });

        it('3600 cents = 8.0x (three octaves up)', () => {
            expect(SynthHelper.centsToMultiplier(3600)).toBeCloseTo(8.0, 5);
        });

        it('-1200 cents = 0.5x (one octave down)', () => {
            expect(SynthHelper.centsToMultiplier(-1200)).toBeCloseTo(0.5, 5);
        });

        it('-2400 cents = 0.25x (two octaves down)', () => {
            expect(SynthHelper.centsToMultiplier(-2400)).toBeCloseTo(0.25, 5);
        });

        // Musical intervals — 2^(n/12) to verify mid-table interpolation is correct.
        // Existing tests only cover exact octaves; non-octave cents go through
        // a mantissa interpolation path that these tests pin.
        it('100 cents = semitone = 2^(1/12) ≈ 1.05946', () => {
            expect(SynthHelper.centsToMultiplier(100)).toBeCloseTo(Math.pow(2, 1 / 12), 4);
        });

        it('600 cents = tritone = √2 ≈ 1.41421', () => {
            expect(SynthHelper.centsToMultiplier(600)).toBeCloseTo(Math.sqrt(2), 4);
        });

        it('700 cents = perfect fifth = 2^(7/12) ≈ 1.49831', () => {
            expect(SynthHelper.centsToMultiplier(700)).toBeCloseTo(Math.pow(2, 7 / 12), 4);
        });

        it('400 cents = major third = 2^(4/12) ≈ 1.25992', () => {
            expect(SynthHelper.centsToMultiplier(400)).toBeCloseTo(Math.pow(2, 4 / 12), 4);
        });

        it('-700 cents = perfect fifth down = 2^(-7/12) ≈ 0.66742', () => {
            expect(SynthHelper.centsToMultiplier(-700)).toBeCloseTo(Math.pow(2, -7 / 12), 4);
        });

        // Fractional cents — tolerance reflects the table's integer-cent quantization
        // (helper may round to nearest integer cent rather than interpolate).
        it('50.5 cents ≈ 2^(50.5/1200) (fractional cent)', () => {
            expect(SynthHelper.centsToMultiplier(50.5)).toBeCloseTo(Math.pow(2, 50.5 / 1200), 2);
        });

        it('centsToMultiplierInPlace writes the same value as centsToMultiplier', () => {
            const inputs = [0, 1200, 50.5, -700.25, 6600.125, -1.5e-9, 76801, -80000.5, Number.NaN];
            const values = new Float64Array(inputs);
            for (let i = 0; i < values.length; i++) {
                SynthHelper.centsToMultiplierInPlace(values, i);
            }
            for (let i = 0; i < inputs.length; i++) {
                expect(values[i]).toBe(SynthHelper.centsToMultiplier(inputs[i]));
            }
            expect(values[1]).toBe(2);
            expect(values[2]).toBeCloseTo(1.0295996, 6);
        });
    });

    describe('SynthHelper.centibelsToLinear — clamping and rounding', () => {
        it('values below 0 clamp to 1.0', () => {
            expect(SynthHelper.centibelsToLinear(-1)).toBeCloseTo(1.0, 5);
            expect(SynthHelper.centibelsToLinear(-100)).toBeCloseTo(1.0, 5);
        });

        it('values above 1440 clamp to table[1440]', () => {
            expect(SynthHelper.centibelsToLinear(1441)).toBeCloseTo(MathTables.centibelsToLinear[1440], 10);
            expect(SynthHelper.centibelsToLinear(9999)).toBeCloseTo(MathTables.centibelsToLinear[1440], 10);
        });

        it('0.4 rounds to index 0, 0.5 rounds to index 1', () => {
            expect(SynthHelper.centibelsToLinear(0.4)).toBe(MathTables.centibelsToLinear[0]);
            expect(SynthHelper.centibelsToLinear(0.5)).toBe(MathTables.centibelsToLinear[1]);
        });
    });
});

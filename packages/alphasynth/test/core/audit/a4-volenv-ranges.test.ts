import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { describe, expect, it } from 'vitest';

describe('A4 gaps — volume envelope generator ranges (SF2 2.04 §8.1.3 p.38, §8.1.2 gen 35)', () => {
    // §8.1.3 table p.38: delayVolEnv/holdVolEnv −12000…5000 tc, attackVolEnv/decayVolEnv/releaseVolEnv
    // −12000…8000 tc. FluidSynth clips to exactly these (fluid_voice.c:1060, 1067, 1091;
    // calculate_hold_decay_buffers :698-726; fluid_conv.c:177-290).
    it('[SPEC-405] holdVolEnv 6000 is clamped to 5000 tc (17.9594 s)', () => {
        const sr = 4000;
        const ref = A4VolEnvHelpers.refLevel(sr);
        expect(Math.pow(2, 5000 / 1200)).toBeCloseTo(17.9594, 4);
        const bank = A4VolEnvHelpers.dcBank([
            33,
            A4VolEnvHelpers.Skip,
            34,
            A4VolEnvHelpers.Skip,
            35,
            6000,
            36,
            -2400,
            37,
            1000
        ]);
        const out = A4VolEnvHelpers.renderNote(bank, sr, 60, -1, Math.round(18.5 * sr));
        expect(A4VolEnvHelpers.db(out, ref, Math.round(18.5 * sr) - 1)).toBeLessThan(-60);
    });

    it('[SPEC-405] delayVolEnv 6000 is clamped to 5000 tc: onset at 17.9594 s', () => {
        const sr = 4000;
        const bank = A4VolEnvHelpers.dcBank([33, 6000, 34, A4VolEnvHelpers.Skip]);
        const out = A4VolEnvHelpers.renderNote(bank, sr, 60, -1, Math.round(18.5 * sr));
        expect(Math.abs(A4VolEnvHelpers.onset(out) - 71837.6)).toBeLessThanOrEqual(2);
    });

    it('[SPEC-405] attackVolEnv −15000 is clamped to −12000 tc (43.07 frames at 44.1 kHz)', () => {
        const sr = 44100;
        const ref = A4VolEnvHelpers.refLevel(sr);
        const bank = A4VolEnvHelpers.dcBank([33, -4800, 34, -15000]);
        const out = A4VolEnvHelpers.renderNote(bank, sr, 60, -1, 4000);
        const onset = A4VolEnvHelpers.onset(out);
        // linear attack: (10 + 1) / 43.0664 = 0.255417 of peak
        expect(Math.abs(out[onset + 10]) / ref).toBeCloseTo(0.255417, 1);
    });

    it('[SPEC-405] attackVolEnv 9000 is clamped to 8000 tc (101.594 s): amplitude 0.246077 at 25 s', () => {
        const sr = 4000;
        const ref = A4VolEnvHelpers.refLevel(sr);
        expect(25 / Math.pow(2, 8000 / 1200)).toBeCloseTo(0.246077, 5);
        const bank = A4VolEnvHelpers.dcBank([33, A4VolEnvHelpers.Skip, 34, 9000]);
        const out = A4VolEnvHelpers.renderNote(bank, sr, 60, -1, 25 * sr + 1);
        expect(Math.abs(out[25 * sr]) / ref).toBeCloseTo(0.246077, 2);
    });

    it('[SPEC-405] releaseVolEnv 9000 is clamped to 8000 tc: −23.6235 dB 25 s into the release', () => {
        const sr = 4000;
        const ref = A4VolEnvHelpers.refLevel(sr);
        expect((-96 * 25) / Math.pow(2, 8000 / 1200)).toBeCloseTo(-23.6235, 3);
        const bank = A4VolEnvHelpers.dcBank([36, A4VolEnvHelpers.Skip, 37, 0, 38, 9000]);
        const out = A4VolEnvHelpers.renderNote(bank, sr, 60, 4000, 4000 + 25 * sr + 1);
        expect(Math.abs(A4VolEnvHelpers.db(out, ref, 4000 + 25 * sr) + 23.6235)).toBeLessThan(0.2);
    });

    // §8.1.2 gen 35 p.34: "The most negative number (-32768) conventionally indicates no hold phase."
    // FluidSynth returns 0 buffers for it (fluid_voice.c:714-720) before the −12000 floor.
    it('[SPEC-405] holdVolEnv −32768 means no hold: decay starts at the attack peak', () => {
        const sr = 44100;
        const ref = A4VolEnvHelpers.refLevel(sr);
        const bank = A4VolEnvHelpers.dcBank([
            33,
            -4800,
            34,
            A4VolEnvHelpers.Skip,
            35,
            A4VolEnvHelpers.Skip,
            36,
            -2400,
            37,
            1000
        ]);
        const out = A4VolEnvHelpers.renderNote(bank, sr, 60, -1, 8000);
        const onset = A4VolEnvHelpers.onset(out);
        // −20 dB at 0.2 × 0.25 s = 2205 frames after the peak
        expect(Math.abs(A4VolEnvHelpers.firstBelow(out, ref, -20, onset) - onset - 2205)).toBeLessThanOrEqual(10);
    });
});

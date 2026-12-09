import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { describe, expect, it } from 'vitest';

describe('A4 gaps — volume envelope decay (SF2 2.04 §8.1.2 gen 36)', () => {
    // §8.1.2 gen 36 p.34: decay time is "the time ... for a 100% change in the Volume Envelope value
    // during decay phase ... If the sustain level were -100dB, the Volume Envelope Decay Time would be
    // the time spent in decay phase." → the dB slope is fixed (100 dB per decay time); a shallower
    // sustain shortens the phase. FluidSynth (fluid_voice.c:1083-1087: env 1 → 1 − S/1000 at 1/count
    // per sample, × 960 cB) and SpessaSynth (volume_envelope.ts:245-250: duration × S/960) agree.
    it('[SPEC-400] decay slope does not depend on sustain: −20 dB at 0.2–0.2083 s and plateau by 0.53 s for sustain 500/240 cB', () => {
        const sr = 44100;
        const ref = A4VolEnvHelpers.refLevel(sr);
        const hold = A4VolEnvHelpers.tcFrames(-12000, sr);
        // 0.2 s (spec: 20 dB / 100 dB × 1 s) … 0.208333 s (FluidSynth/SpessaSynth: 20/96 s)
        const lo = 0.2 * sr;
        const hi = (20 / 96) * sr;
        expect(lo).toBeCloseTo(8820, 6);
        expect(hi).toBeCloseTo(9187.5, 6);
        const sustains: Array<number> = [500, 240];
        for (const sustain of sustains) {
            const bank = A4VolEnvHelpers.dcBank([33, -4800, 34, A4VolEnvHelpers.Skip, 35, -12000, 36, 0, 37, sustain]);
            const out = A4VolEnvHelpers.renderNote(bank, sr, 60, -1, 50000);
            const onset = A4VolEnvHelpers.onset(out);
            const cross = A4VolEnvHelpers.firstBelow(out, ref, -20, onset) - onset - hold;
            expect(cross).toBeGreaterThanOrEqual(lo - 5);
            expect(cross).toBeLessThanOrEqual(hi + 5);
            // sustain plateau reached by S/960 s at the latest (0.5208 s for 500 cB)
            const plateau = onset + Math.round(hold + (sustain / 960) * sr) + 100;
            expect(Math.abs(A4VolEnvHelpers.db(out, ref, plateau) + sustain / 10)).toBeLessThan(0.11);
        }
    });
});

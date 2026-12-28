import { AuditRender } from 'test/test-helpers/AuditRender';
import { describe, expect, it } from 'vitest';

/**
 * Low-pass attenuation of a 200 Hz tone at low cutoffs, far enough above fc that the Q term is
 * negligible: a 2-pole low-pass gives |H| = 1 / sqrt((1 - x²)² + (x/Q)²) with x = f/fc.
 */
describe('A14 filter cutoff resolution', () => {
    it('[SPEC-1406] low cutoffs are not quantised to sampleRate/4096 steps', () => {
        const data = AuditRender.sine(4400, 220);
        const levelDb = (fcCents: number): number => {
            const bank = AuditRender.buildBank({
                data,
                sampleRate: 44000,
                rootKey: 69,
                loopStart: 220,
                loopEnd: 4180,
                gens: [8, fcCents, 9, 0]
            });
            const r = AuditRender.renderNote(bank, { key: 69, holdSeconds: 1.2, releaseSeconds: 0.1 });
            const from = Math.round(0.5 * r.sampleRate);
            const to = Math.round(1.0 * r.sampleRate);
            return AuditRender.db(AuditRender.dftMagnitude(r.left, r.sampleRate, 200, from, to));
        };
        const expectedDb = (fcCents: number): number => {
            const fcHz = 8.17579891564 * Math.pow(2, fcCents / 1200);
            const x = 200 / fcHz;
            return -10 * Math.log10((1 - x * x) * (1 - x * x) + x * x);
        };
        const open = levelDb(13500);
        // Hard-coded targets (Q = 1): 1500 c = 19.45 Hz -> -40.45 dB, 2100 c = 27.50 Hz -> -34.39 dB, 2700 c = 38.89 Hz -> -28.29 dB.
        expect(expectedDb(1500)).toBeCloseTo(-40.45, 1);
        for (const fc of [1500, 2100, 2700]) {
            expect(levelDb(fc) - open).toBeCloseTo(expectedDb(fc), 0);
        }
    });
});

import { AuditRender } from 'test/test-helpers/AuditRender';
import { describe, expect, it } from 'vitest';

describe('AWE32 filter NRPNs', () => {
    it('[SPEC-1403] AWE32 filter-cutoff NRPN (CC99 = 127, CC98 = 21, CC38 = v) sets the cutoff to 100 Hz * 2^(7646 v / 127 / 1200) (NRPN filter test #1/#3)', () => {
        // White-noise level of a 2-pole low-pass re the unfiltered noise: noise bandwidth (pi/2) * fc over fs/2.
        // v = 0 -> 100 Hz (-23 dB), v = 64 -> 910 Hz (-11.9 dB), v = 127 -> 8000 Hz (-2.4 dB).
        const bank = AuditRender.buildBank({
            data: AuditRender.noise(44100, 16384),
            sampleRate: 44100,
            loopStart: 1000,
            loopEnd: 44000,
            gens: [8, 13500]
        });
        const level = (v: number): number => {
            const r = AuditRender.renderNote(bank, {
                key: 69,
                holdSeconds: 1,
                releaseSeconds: 0.05,
                ccs: [99, 127, 98, 21, 38, v]
            });
            return AuditRender.db(AuditRender.rms(r.left, 8000, 40000));
        };
        const open = AuditRender.db(
            AuditRender.rms(
                AuditRender.renderNote(bank, { key: 69, holdSeconds: 1, releaseSeconds: 0.05 }).left,
                8000,
                40000
            )
        );
        expect(level(0) - open).toBeLessThan(-17.5);
        expect(level(0) - open).toBeGreaterThan(-26);
        expect(level(64) - open).toBeLessThan(-10);
        expect(level(64) - open).toBeGreaterThan(-14);
        expect(level(127) - open).toBeLessThan(-0.5);
        expect(level(127) - open).toBeGreaterThan(-4.5);
    });

    it('cutoff NRPN v = 13 / 64 / 127 yields 157 / 910 / 8000 Hz (spec-test README table)', () => {
        // A 1 kHz sine through a 2-pole Butterworth low-pass: |H| = 1 / sqrt(1 + (f / fc)^4).
        const bank = AuditRender.buildBank({
            data: AuditRender.sine(4400, 44),
            sampleRate: 44000,
            rootKey: 69,
            loopStart: 220,
            loopEnd: 4180,
            gens: [8, 13500, 9, 0]
        });
        const level = (ccs: Array<number>): number => {
            const r = AuditRender.renderNote(bank, { key: 69, holdSeconds: 0.6, releaseSeconds: 0.05, ccs });
            const from = Math.round(0.3 * r.sampleRate);
            const to = Math.round(0.55 * r.sampleRate);
            return AuditRender.db(AuditRender.dftMagnitude(r.left, r.sampleRate, 1000, from, to));
        };
        const open = level([]);
        // Hard-coded: 157 Hz -> -32.14 dB, 910 Hz -> -3.91 dB, 8000 Hz -> -0.001 dB.
        expect(level([99, 127, 98, 21, 38, 13]) - open).toBeCloseTo(-32.14, 0);
        expect(level([99, 127, 98, 21, 38, 64]) - open).toBeCloseTo(-3.91, 0);
        expect(level([99, 127, 98, 21, 38, 127]) - open).toBeCloseTo(0, 0);
    });

    it('Q NRPN sets the resonance to 200 v / 128 cB (README: 10 dB at v = 64, 19.84 dB at v = 127)', () => {
        const bank = AuditRender.buildBank({
            data: AuditRender.sine(4400, 44),
            sampleRate: 44000,
            rootKey: 69,
            loopStart: 220,
            loopEnd: 4180,
            gens: [8, 13500, 9, 0]
        });
        // Cutoff NRPN v = 64 = 909.6 Hz; a 910 Hz sine would be needed to sit on fc, so measure 1 kHz (x = 1.0994)
        // and compare against the analytic 2-pole response with Q = 10^((cB / 10 - 3.01) / 20).
        const level = (v: number): number => {
            const r = AuditRender.renderNote(bank, {
                key: 69,
                holdSeconds: 0.8,
                releaseSeconds: 0.05,
                ccs: [99, 127, 98, 21, 38, 64, 98, 22, 38, v]
            });
            const from = Math.round(0.4 * r.sampleRate);
            const to = Math.round(0.75 * r.sampleRate);
            return AuditRender.db(AuditRender.dftMagnitude(r.left, r.sampleRate, 1000, from, to));
        };
        const expectedDb = (v: number): number => {
            const x = 1000 / 909.6;
            const q = Math.pow(10, ((200 * v) / 128 / 10 - 3.01) / 20);
            const dcReductionDb = -((200 * v) / 128 / 10) / 2; // SF2 §8.1.3 gen 9: DC gain reduced by Q/2
            return -10 * Math.log10((1 - x * x) * (1 - x * x) + (x * x) / (q * q)) + dcReductionDb;
        };
        // Hard-coded: v = 0 -> -3.91 dB, v = 64 (10 dB, DC -5 dB) -> +0.45 dB, v = 127 (19.84 dB, DC -9.92 dB) -> +1.72 dB.
        expect(expectedDb(0)).toBeCloseTo(-3.91, 1);
        expect(expectedDb(64)).toBeCloseTo(0.45, 1);
        expect(expectedDb(127)).toBeCloseTo(1.72, 1);
        for (const v of [0, 64, 127]) {
            expect(level(v) - level(0) + expectedDb(0)).toBeCloseTo(expectedDb(v), 0);
        }
    });

    it('Reset All Controllers (CC121) cancels the cutoff NRPN', () => {
        const bank = AuditRender.buildBank({
            data: AuditRender.sine(4400, 44),
            sampleRate: 44000,
            rootKey: 69,
            loopStart: 220,
            loopEnd: 4180,
            gens: [8, 13500, 9, 0]
        });
        const open = AuditRender.dftMagnitude(
            AuditRender.renderNote(bank, { key: 69, holdSeconds: 0.5 }).left,
            44100,
            1000,
            13000,
            20000
        );
        const reset = AuditRender.dftMagnitude(
            AuditRender.renderNote(bank, { key: 69, holdSeconds: 0.5, ccs: [99, 127, 98, 21, 38, 0, 121, 0] }).left,
            44100,
            1000,
            13000,
            20000
        );
        expect(reset / open).toBeCloseTo(1, 2);
    });
});

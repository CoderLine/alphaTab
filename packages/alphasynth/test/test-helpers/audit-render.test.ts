import { AuditRender } from 'test/test-helpers/AuditRender';
import { describe, expect, it } from 'vitest';

describe('AuditRenderTests', () => {
    it('measures a 440 Hz sample at root 69 played on key 81 as 880 Hz', () => {
        const bank = AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 });
        const r = AuditRender.renderNote(bank, { sampleRate: 48000, key: 81, holdSeconds: 0.5, releaseSeconds: 0.1 });
        const zc = AuditRender.zeroCrossingHz(r.left, 48000, 4800, 20000);
        const dft = AuditRender.dftPeakHz(r.left, 48000, 4800, 20000, 800, 960, 1);
        expect(Math.abs(zc - 880)).toBeLessThan(8.8);
        expect(Math.abs(dft - 880)).toBeLessThan(8.8);
    });

    it('measures the unshifted root key at 440 Hz', () => {
        const bank = AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 });
        const r = AuditRender.renderNote(bank, { sampleRate: 44100, key: 69, holdSeconds: 0.5, releaseSeconds: 0.1 });
        expect(Math.abs(AuditRender.zeroCrossingHz(r.left, 44100, 4410, 20000) - 440)).toBeLessThan(4.4);
    });

    it('detects a one-second volume-envelope attack within tolerance', () => {
        // attack 0 timecents = 1 s; the sine's rms envelope must cross 0.5 of its final level near the
        // linear-amplitude midpoint of the attack ramp.
        const bank = AuditRender.buildBank({ loopStart: 100, loopEnd: 1900, gens: [34, 0] });
        const r = AuditRender.renderNote(bank, { sampleRate: 44100, holdSeconds: 2, releaseSeconds: 0.1 });
        const env = AuditRender.rmsEnvelope(r.left, 441);
        const final = env[Math.floor(1.8 * 100)];
        const half = AuditRender.firstAtOrAbove(env, final * 0.5, 0);
        const t = (half * 441) / 44100;
        expect(t).toBeGreaterThan(0.35);
        expect(t).toBeLessThan(0.65);
        const full = AuditRender.firstAtOrAbove(env, final * 0.98, 0);
        expect((full * 441) / 44100).toBeGreaterThan(0.85);
        expect((full * 441) / 44100).toBeLessThan(1.15);
    });

    it('renders noise with effects and CCs without NaN or Inf and settles after release', () => {
        const bank = AuditRender.buildBank({
            data: AuditRender.noise(2000),
            loopStart: 100,
            loopEnd: 1900,
            gens: [38, -1200]
        });
        const r = AuditRender.renderNote(bank, {
            holdSeconds: 0.3,
            releaseSeconds: 2,
            effects: true,
            ccs: [7, 100, 10, 20]
        });
        expect(AuditRender.nonFiniteCount(r.left)).toBe(0);
        expect(AuditRender.nonFiniteCount(r.right)).toBe(0);
        expect(AuditRender.peak(r.left, 0, 13230)).toBeGreaterThan(0.001);
        const env = AuditRender.rmsEnvelope(r.left, 441);
        expect(AuditRender.settleBlock(env, 0.0001)).toBeGreaterThan(0);
    });

    it('computes peak, rms and dB from independently known values', () => {
        const x = new Float32Array([0.5, -0.5, 0.5, -0.5]);
        expect(AuditRender.peak(x)).toBeCloseTo(0.5, 6);
        expect(AuditRender.rms(x)).toBeCloseTo(0.5, 6);
        expect(AuditRender.db(0.5, 1)).toBeCloseTo(-6.0206, 5);
        expect(AuditRender.rms(AuditRender.rmsEnvelope(new Float32Array([3, 4, 0, 0]), 2))).toBeCloseTo(
            Math.sqrt((12.5 + 0) / 2),
            5
        );
    });
});

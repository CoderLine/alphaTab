import { Envelope, EnvelopeType } from '@coderline/alphasynth/core/synthesis/Envelope';
import { Lfo } from '@coderline/alphasynth/core/synthesis/Lfo';
import { describe, expect, it } from 'vitest';

/** @internal */
class AdvanceHelpers {
    /** Deterministic LCG in [0, 1). */
    static rng(state: Int32Array): number {
        state[0] = (Math.imul(state[0], 1664525) + 1013904223) | 0;
        return (state[0] >>> 0) / 4294967296;
    }

    static armEnvelope(env: Envelope, type: EnvelopeType, state: Int32Array): void {
        const tc = (): number => (AdvanceHelpers.rng(state) < 0.2 ? -32768 : -8000 + AdvanceHelpers.rng(state) * 7000);
        env.noteOn(
            tc(),
            tc(),
            tc(),
            tc(),
            type === EnvelopeType.Volume ? AdvanceHelpers.rng(state) * 1440 : AdvanceHelpers.rng(state) * 1000,
            -7200 + AdvanceHelpers.rng(state) * 4000,
            48000
        );
    }
}

describe('Envelope.advance / Lfo.advance', () => {
    it('Envelope.advance(n) reaches the same level and phase as n process() calls', () => {
        const state = new Int32Array([12345]);
        for (let trial = 0; trial < 400; trial++) {
            const type = trial % 2 === 0 ? EnvelopeType.Volume : EnvelopeType.Modulation;
            const a = new Envelope(type);
            const b = new Envelope(type);
            const seed = state[0];
            AdvanceHelpers.armEnvelope(a, type, state);
            state[0] = seed;
            AdvanceHelpers.armEnvelope(b, type, state);
            const offAt = 64 * Math.floor(AdvanceHelpers.rng(state) * 60);
            for (let block = 0; block < 80; block++) {
                if (block * 64 === offAt) {
                    a.noteOff();
                    b.noteOff();
                }
                const n: int32 = 1 + (Math.floor(AdvanceHelpers.rng(state) * 64) as int32);
                for (let i = 0; i < n; i++) {
                    a.process();
                }
                b.advance(n);
                expect(b.currentPhase).toBe(a.currentPhase);
                // The release ramp accumulates in closed form; rounding may land on the
                // neighbouring 1 cB table entry (1.16 %).
                expect(Math.abs(b.value - a.value)).toBeLessThanOrEqual(0.0117 * a.value + 1e-12);
            }
        }
    });

    it('Lfo.advance(n) matches n process() calls including the delay window', () => {
        const state = new Int32Array([777]);
        for (let trial = 0; trial < 200; trial++) {
            const a = new Lfo();
            const b = new Lfo();
            const delay = AdvanceHelpers.rng(state) < 0.3 ? -32768 : -9000 + AdvanceHelpers.rng(state) * 6000;
            const freq = -2000 + AdvanceHelpers.rng(state) * 6000;
            a.setup(delay, freq, 48000);
            b.setup(delay, freq, 48000);
            for (let block = 0; block < 100; block++) {
                const n: int32 = 1 + (Math.floor(AdvanceHelpers.rng(state) * 64) as int32);
                for (let i = 0; i < n; i++) {
                    a.process();
                }
                b.advance(n);
                expect(b.currentValue).toBeCloseTo(a.currentValue, 9);
            }
        }
    });
});

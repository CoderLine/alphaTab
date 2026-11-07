import { EnvelopePhase } from '@coderline/alphasynth/core/core/SynthTypes';
import { Envelope, EnvelopeType } from '@coderline/alphasynth/core/synthesis/Envelope';
import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { describe, expect, it } from 'vitest';

/**
 * Shared constants of the envelope tests.
 * @internal
 */
class Fx7 {
    static readonly Rate: number = 44100;
    static readonly Skip: number = -32768;
}

describe('FX7 — envelope shapes (SF2 2.04 §8.1.2 gens 26-38, §8.1.3, §9.1.7)', () => {
    function run(env: Envelope, samples: number): void {
        for (let i = 0; i < samples; i++) {
            env.process();
        }
    }

    function volEnv(decayTC: number, sustainCB: number, releaseTC: number): Envelope {
        const env = new Envelope(EnvelopeType.Volume);
        env.noteOn(Fx7.Skip, Fx7.Skip, Fx7.Skip, decayTC, sustainCB, releaseTC, Fx7.Rate);
        return env;
    }

    function modEnv(attackTC: number, decayTC: number, sustainRaw: number, releaseTC: number): Envelope {
        const env = new Envelope(EnvelopeType.Modulation);
        env.noteOn(Fx7.Skip, attackTC, Fx7.Skip, decayTC, sustainRaw, releaseTC, Fx7.Rate);
        return env;
    }

    describe('volume envelope', () => {
        it('decay slope is 100 dB per decay time regardless of sustain (100/200 cB after 0.1/0.2 s of a 1 s decay)', () => {
            const sustains: Array<number> = [500, 240];
            for (const sustain of sustains) {
                const env = volEnv(0, sustain, Fx7.Skip);
                run(env, Math.round(0.1 * Fx7.Rate));
                // 10^(-100 / 200) = 0.316228, 10^(-200 / 200) = 0.1
                expect(env.value).toBeCloseTo(0.316228, 4);
                run(env, Math.round(0.1 * Fx7.Rate));
                expect(env.value).toBeCloseTo(0.1, 4);
            }
        });

        it('the sustain level is reached after sustain/1000 of the decay time', () => {
            const sustains: Array<number> = [240, 500, 680];
            for (const sustain of sustains) {
                const env = volEnv(0, sustain, Fx7.Skip);
                run(env, Math.round((sustain / 1000) * Fx7.Rate) - 50);
                expect(env.currentPhase).toBe(EnvelopePhase.Decay);
                run(env, 100);
                expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
                expect(env.value).toBeCloseTo(Math.pow(10, -sustain / 200), 6);
            }
        });

        it('release from 300 cB with a 1 s release time passes 492 cB at 0.2 s and ends at 700 cB after (700 - 300) / 960 s', () => {
            const env = volEnv(Fx7.Skip, 300, 0);
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            env.noteOff();
            run(env, Math.round(0.2 * Fx7.Rate));
            // 300 + 0.2 * 960 = 492 cB
            expect(env.value).toBeCloseTo(Math.pow(10, -492 / 200), 7);
            // ends at 0.41667 s
            run(env, Math.round(0.21 * Fx7.Rate));
            expect(env.finished).toBe(false);
            run(env, Math.round(0.01 * Fx7.Rate));
            expect(env.finished).toBe(true);
            expect(env.value).toBe(0);
        });

        it('key-off during the delay phase ends the envelope with zero output', () => {
            const env = new Envelope(EnvelopeType.Volume);
            env.noteOn(0, Fx7.Skip, Fx7.Skip, Fx7.Skip, 0, 0, Fx7.Rate);
            run(env, 1000);
            expect(env.currentPhase).toBe(EnvelopePhase.Delay);
            env.noteOff();
            expect(env.finished).toBe(true);
            expect(env.value).toBe(0);
        });

        it('a sustain at or beyond 70 dB frees the envelope once the decay passes 700 cB (0.70 of the decay time)', () => {
            const env = volEnv(0, 1440, Fx7.Skip);
            run(env, Math.round(0.69 * Fx7.Rate));
            expect(env.finished).toBe(false);
            run(env, Math.round(0.02 * Fx7.Rate));
            expect(env.finished).toBe(true);
        });

        it('fastRelease replaces the release time (960 cB per 0.315 s at -2000 tc) and ends from 0 cB at 700 cB (0.2297 s)', () => {
            const env = volEnv(Fx7.Skip, 0, 0);
            env.fastRelease(-2000, Fx7.Rate);
            const releaseSamples = Math.pow(2, -2000 / 1200) * Fx7.Rate;
            // 100 ms: 0.1 / 0.31498 * 960 = 304.8 cB
            run(env, Math.round(0.1 * Fx7.Rate));
            expect(env.value).toBeCloseTo(Math.pow(10, (-((0.1 * Fx7.Rate) / releaseSamples) * 960) / 200), 5);
            run(env, Math.round(0.125 * Fx7.Rate));
            expect(env.finished).toBe(false);
            run(env, Math.round(0.01 * Fx7.Rate));
            expect(env.finished).toBe(true);
        });
    });

    describe('modulation envelope', () => {
        it('attack is convex: 1 + 40/96 log10(x) at 25/50/75 % of a 1 s attack', () => {
            const expected: Array<number> = [0.749142, 0.874571, 0.947942];
            const env = modEnv(0, Fx7.Skip, 0, Fx7.Skip);
            for (let i = 0; i < expected.length; i++) {
                run(env, Math.round(0.25 * Fx7.Rate));
                expect(env.value).toBeCloseTo(expected[i], 3);
            }
        });

        it('decay takes the time for the level change: 100 % per decay time (0.75 / 0.6 at 0.25 s / 0.4 s)', () => {
            const sustains: Array<number> = [500, 800];
            const expected: Array<number> = [0.75, 0.6];
            const secs: Array<number> = [0.25, 0.4];
            for (let i = 0; i < sustains.length; i++) {
                const env = modEnv(Fx7.Skip, 0, sustains[i], Fx7.Skip);
                run(env, Math.round(secs[i] * Fx7.Rate));
                expect(env.value).toBeCloseTo(expected[i], 4);
                expect(env.currentPhase).toBe(EnvelopePhase.Decay);
                run(env, Math.round((sustains[i] / 1000 - secs[i] + 0.01) * Fx7.Rate));
                expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            }
        });

        it('release from sustain 0.5 with a 1 s release time reaches 0.25 at 0.25 s and ends at 0.5 s', () => {
            const env = modEnv(Fx7.Skip, Fx7.Skip, 500, 0);
            env.noteOff();
            run(env, Math.round(0.25 * Fx7.Rate));
            expect(env.value).toBeCloseTo(0.25, 4);
            run(env, Math.round(0.26 * Fx7.Rate));
            expect(env.finished).toBe(true);
        });

        it('key-off during the attack releases from the convex level (0.874571 at the midpoint)', () => {
            const env = modEnv(0, Fx7.Skip, 0, 0);
            run(env, Math.round(0.5 * Fx7.Rate));
            env.noteOff();
            run(env, Math.round(0.25 * Fx7.Rate));
            expect(env.value).toBeCloseTo(0.874571 - 0.25, 3);
        });

        it('renderBlock and process agree through the convex attack and the decay', () => {
            const a = modEnv(-1200, -1200, 300, 0);
            const b = modEnv(-1200, -1200, 300, 0);
            const out = new Float64Array(30000);
            b.renderBlock(out, out.length);
            for (let i = 0; i < out.length; i++) {
                a.process();
                expect(out[i]).toBeCloseTo(a.value, 12);
            }
        });
    });

    describe('voice', () => {
        // FluidSynth keeps every note audible for a minimum note length (default 10 ms) so that
        // note-on/note-off pairs on the same tick still sound.
        it('a key-off arriving with the key-on still plays the note and ends the voice afterwards', () => {
            const sr = Fx7.Rate;
            const ref = A4VolEnvHelpers.refLevel(sr);
            const bank = A4VolEnvHelpers.dcBank([38, -7200]);
            const s = A4VolEnvHelpers.synth(bank, sr);
            s.noteOn(0, 60, 127);
            s.noteOff(0, 60);
            const out = A4VolEnvHelpers.left(s, 4000);
            expect(A4VolEnvHelpers.peak(out, 0, 4000) / ref).toBeGreaterThan(0.9);
            expect(A4VolEnvHelpers.peak(out, 3000, 4000)).toBe(0);
            expect(s.activeVoiceCount).toBe(0);
        });
    });
});

describe('FX7 — modulation envelope rendering (README test #2)', () => {
    it('[SPEC-1401] render: modulation envelope attack is convex (linear in Hz for pitch) and decay/release take the full-range time scaled to the level change', () => {
        // gen 7 modEnvToPitch = 1200, gen 25 delayModEnv = -12000, gen 26 attackModEnv = 0 (1 s).
        // SF2 2.04 §8.1.3 gen 26: convex, "linear in Hz" -> after 0.5 s the pitch is 440 * 1.5 = 660 Hz (702 cents).
        const attack = AuditRender.buildBank({ sampleRate: 44100, gens: [7, 1200, 25, -12000, 26, 0] });
        const a = AuditRender.renderNote(attack, { key: 69, holdSeconds: 1, releaseSeconds: 0.1 });
        const hz = AuditRender.zeroCrossingHz(
            a.left,
            Fx7.Rate,
            Math.round(0.45 * Fx7.Rate),
            Math.round(0.55 * Fx7.Rate)
        );
        expect(hz).toBeGreaterThan(640);

        // gen 26 = -12000 (instant), gen 28 decayModEnv = 0 (1 s for 100 %), gen 29 sustainModEnv = 500 (50 %).
        // 100 % -> 50 % takes 0.5 s, so by t = 0.55 s the pitch has settled at 440 * 2^(600/1200) = 622 Hz.
        const decay = AuditRender.buildBank({ sampleRate: 44100, gens: [7, 1200, 26, -12000, 28, 0, 29, 500] });
        const d = AuditRender.renderNote(decay, { key: 69, holdSeconds: 1.2, releaseSeconds: 0.1 });
        const hzSustain = AuditRender.zeroCrossingHz(
            d.left,
            Fx7.Rate,
            Math.round(0.55 * Fx7.Rate),
            Math.round(0.65 * Fx7.Rate)
        );
        expect(hzSustain).toBeGreaterThan(603);
        expect(hzSustain).toBeLessThan(641);
    });
});

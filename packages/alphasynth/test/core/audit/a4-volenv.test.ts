import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { describe, expect, it } from 'vitest';

/**
 * Shared expectations for the A4 volume-envelope audit. Expected values are re-typed from
 * SF2 2.04 §8.1.2 (gens 33–40) independently of `SynthHelper`/`Envelope`, and each test also
 * pins a hard-coded number.
 * @internal
 */
class A4Expect {
    static readonly Sr: number = 44100;
    /** Frame tolerance for a crossing time: two frames plus 0.3 % (1 cB table quantisation). */
    static frameTol(expectedFrames: number): number {
        return 2 + expectedFrames * 0.003;
    }

    /** Asserts `actual` lies within `frameTol(expected)` of `expected`. */
    static frames(actual: number, expected: number): void {
        expect(actual).toBeGreaterThanOrEqual(0);
        expect(Math.abs(actual - expected)).toBeLessThanOrEqual(A4Expect.frameTol(expected));
    }

    /** Asserts a measured level within 0.11 dB (1 cB table step plus rounding) of `expectedDb`. */
    static level(actualDb: number, expectedDb: number): void {
        expect(Math.abs(actualDb - expectedDb)).toBeLessThan(0.11);
    }

    /**
     * Release-phase level after `k` frames from a start level `startDb`, for a release time of
     * `releaseFrames`: the ramp is linear in dB at 96 dB per release time (FluidSynth
     * `FLUID_PEAK_ATTENUATION` = 960 cB, fluid_rvoice.c:55; SpessaSynth `CB_SILENCE` = 960).
     */
    static releaseDb(startDb: number, k: number, releaseFrames: number): number {
        return startDb - (96 * k) / releaseFrames;
    }
}

describe('A4 audit — volume envelope DAHDSR (SF2 2.04 §8.1.2 gens 33–40, §9.1.7)', () => {
    describe('delay (gen 33)', () => {
        it('REQ-A4-01 output is zero during the delay and starts after 2^(tc/1200) s (tc −7973, −2400, 0)', () => {
            const tcs: Array<number> = [-7973, -2400, 0];
            // Spec examples: −7973 tc = 10 ms (§8.1.2 gen 33); −2400 = 0.25 s; 0 = 1 s.
            const hard: Array<number> = [440.905, 11025, 44100];
            for (let i = 0; i < tcs.length; i++) {
                const expected = A4VolEnvHelpers.tcFrames(tcs[i], A4Expect.Sr);
                expect(expected).toBeCloseTo(hard[i], 1);
                const bank = A4VolEnvHelpers.dcBank([33, tcs[i], 34, A4VolEnvHelpers.Skip, 35, A4VolEnvHelpers.Skip]);
                const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, -1, Math.round(expected) + 200);
                const onset = A4VolEnvHelpers.onset(out);
                expect(Math.abs(onset - expected)).toBeLessThanOrEqual(1.5);
                expect(A4VolEnvHelpers.peak(out, 0, Math.round(expected) - 2)).toBe(0);
            }
        });

        it('REQ-A4-02 delay −32768 means no delay: full level within the first control block', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const bank = A4VolEnvHelpers.dcBank([
                33,
                A4VolEnvHelpers.Skip,
                34,
                A4VolEnvHelpers.Skip,
                35,
                A4VolEnvHelpers.Skip
            ]);
            const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, -1, 200);
            expect(A4VolEnvHelpers.onset(out)).toBeLessThanOrEqual(1);
            expect(A4VolEnvHelpers.db(out, ref, 64)).toBeCloseTo(0, 2);
        });
    });

    describe('attack (gen 34)', () => {
        it('REQ-A4-03 attack is linear in amplitude: 25/50/75 % of a 1 s attack → −12.0412/−6.0206/−2.49877 dB', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const bank = A4VolEnvHelpers.dcBank([33, -4800, 34, 0, 35, A4VolEnvHelpers.Skip]);
            const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, -1, 50000);
            const onset = A4VolEnvHelpers.onset(out);
            const fractions: Array<number> = [0.25, 0.5, 0.75];
            const hardDb: Array<number> = [-12.0412, -6.0206, -2.49877];
            for (let i = 0; i < fractions.length; i++) {
                const frame = onset + Math.round(fractions[i] * A4Expect.Sr);
                const ratio = Math.abs(out[frame]) / ref;
                expect(ratio).toBeCloseTo(fractions[i], 3);
                expect(20 * Math.log10(fractions[i])).toBeCloseTo(hardDb[i], 4);
                expect(A4VolEnvHelpers.db(out, ref, frame)).toBeCloseTo(hardDb[i], 1);
            }
        });

        it('REQ-A4-04 attack time = 2^(tc/1200) s: −20 dB (amp 0.1) reached at 0.1 × T (tc −7973, −2400, 1200)', () => {
            const tcs: Array<number> = [-7973, -2400, 1200];
            const rates: Array<number> = [A4Expect.Sr, A4Expect.Sr, 8000];
            // 0.1 × T in frames: −7973 tc (≈10 ms) → 44.0905; 0.25 s → 1102.5; 2 s @ 8 kHz → 1600.
            const hard: Array<number> = [44.0905, 1102.5, 1600];
            for (let i = 0; i < tcs.length; i++) {
                const ref = A4VolEnvHelpers.refLevel(rates[i]);
                const t = A4VolEnvHelpers.tcFrames(tcs[i], rates[i]);
                expect(0.1 * t).toBeCloseTo(hard[i], 2);
                const bank = A4VolEnvHelpers.dcBank([33, -4800, 34, tcs[i], 35, A4VolEnvHelpers.Skip]);
                const out = A4VolEnvHelpers.renderNote(bank, rates[i], 60, -1, Math.round(t * 1.2) + rates[i]);
                const onset = A4VolEnvHelpers.onset(out);
                const cross = A4VolEnvHelpers.firstAbove(out, ref, -20, onset);
                A4Expect.frames(cross - onset, hard[i]);
                const peakAt = A4VolEnvHelpers.firstAbove(out, ref, -0.01, onset);
                A4Expect.frames(peakAt - onset, t * Math.pow(10, -0.01 / 20));
            }
        });

        it('REQ-A4-05 attack −32768 is instantaneous: full level at the first post-delay frame', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const bank = A4VolEnvHelpers.dcBank([33, -4800, 34, A4VolEnvHelpers.Skip, 35, A4VolEnvHelpers.Skip]);
            const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, -1, 4000);
            const onset = A4VolEnvHelpers.onset(out);
            expect(A4VolEnvHelpers.db(out, ref, onset)).toBeCloseTo(0, 2);
        });
    });

    describe('hold (gens 35, 39)', () => {
        it('REQ-A4-06 hold keeps the peak for 2^(tc/1200) s (tc −1200 = 0.5 s, −12000 = 1 ms)', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const holds: Array<number> = [-1200, -12000];
            const hardHold: Array<number> = [22050, 43.0664];
            // Decay −2400 tc with sustain 1000 cB: −20 dB after 0.2 × 0.25 s = 2205 frames.
            const decayTo20 = 0.2 * A4VolEnvHelpers.tcFrames(-2400, A4Expect.Sr);
            expect(decayTo20).toBeCloseTo(2205, 3);
            for (let i = 0; i < holds.length; i++) {
                const bank = A4VolEnvHelpers.dcBank([
                    33,
                    -4800,
                    34,
                    A4VolEnvHelpers.Skip,
                    35,
                    holds[i],
                    36,
                    -2400,
                    37,
                    1000
                ]);
                const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, -1, 40000);
                const onset = A4VolEnvHelpers.onset(out);
                expect(A4VolEnvHelpers.tcFrames(holds[i], A4Expect.Sr)).toBeCloseTo(hardHold[i], 3);
                expect(A4VolEnvHelpers.db(out, ref, onset + Math.floor(hardHold[i]) - 2)).toBeCloseTo(0, 2);
                const cross = A4VolEnvHelpers.firstBelow(out, ref, -20, onset);
                A4Expect.frames(cross - onset, hardHold[i] + decayTo20);
            }
        });

        it('REQ-A4-07 keynumToVolEnvHold: hold −7973 tc, 50 tc/key → key 36 = 20 ms (spec example), 48, 60, 72', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const keys: Array<number> = [36, 48, 60, 72];
            // tc + (60 − key) × 50, in frames: 20 ms, 14.142 ms, 10 ms, 7.071 ms.
            const hard: Array<number> = [881.81, 623.534, 440.905, 311.767];
            const decayTo20 = 0.2 * A4VolEnvHelpers.tcFrames(-2400, A4Expect.Sr);
            for (let i = 0; i < keys.length; i++) {
                const holdFrames = A4VolEnvHelpers.tcFrames(-7973 + (60 - keys[i]) * 50, A4Expect.Sr);
                expect(holdFrames).toBeCloseTo(hard[i], 2);
                const bank = A4VolEnvHelpers.dcBank([
                    33,
                    -4800,
                    34,
                    A4VolEnvHelpers.Skip,
                    35,
                    -7973,
                    39,
                    50,
                    36,
                    -2400,
                    37,
                    1000
                ]);
                const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, keys[i], -1, 8000);
                const onset = A4VolEnvHelpers.onset(out);
                const cross = A4VolEnvHelpers.firstBelow(out, ref, -20, onset);
                A4Expect.frames(cross - onset, hard[i] + decayTo20);
            }
        });
    });

    describe('decay and sustain (gens 36, 37, 40)', () => {
        it('REQ-A4-08 decay to sustain 1000 cB is linear in dB at 100 dB per decay time (tc −2400, 0, 1200; after a 1 ms hold)', () => {
            const tcs: Array<number> = [-2400, 0, 1200];
            const rates: Array<number> = [A4Expect.Sr, A4Expect.Sr, 8000];
            const levels: Array<number> = [-20, -40, -60];
            // Frames to reach −20/−40/−60 dB = (dB/100) × T.
            const hard: Array<Array<number>> = [
                [2205, 4410, 6615],
                [8820, 17640, 26460],
                [3200, 6400, 9600]
            ];
            for (let i = 0; i < tcs.length; i++) {
                const ref = A4VolEnvHelpers.refLevel(rates[i]);
                const t = A4VolEnvHelpers.tcFrames(tcs[i], rates[i]);
                const bank = A4VolEnvHelpers.dcBank([
                    33,
                    -4800,
                    34,
                    A4VolEnvHelpers.Skip,
                    35,
                    -12000,
                    36,
                    tcs[i],
                    37,
                    1000
                ]);
                const out = A4VolEnvHelpers.renderNote(bank, rates[i], 60, -1, Math.round(t * 0.7) + rates[i]);
                const onset = A4VolEnvHelpers.onset(out);
                for (let j = 0; j < levels.length; j++) {
                    const expected = (-levels[j] / 100) * t;
                    expect(expected).toBeCloseTo(hard[i][j], 1);
                    const cross = A4VolEnvHelpers.firstBelow(out, ref, levels[j], onset);
                    A4Expect.frames(cross - onset, expected + A4VolEnvHelpers.tcFrames(-12000, rates[i]));
                }
            }
        });

        it('REQ-A4-09 keynumToVolEnvDecay: decay −2400 tc, 100 tc/key → −20 dB at key 48/66/72 = 4410/1559.17/1102.5 frames', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const keys: Array<number> = [48, 66, 72];
            const hard: Array<number> = [4410, 1559.17, 1102.5];
            for (let i = 0; i < keys.length; i++) {
                const t = A4VolEnvHelpers.tcFrames(-2400 + (60 - keys[i]) * 100, A4Expect.Sr);
                expect(0.2 * t).toBeCloseTo(hard[i], 1);
                const bank = A4VolEnvHelpers.dcBank([
                    33,
                    -4800,
                    34,
                    A4VolEnvHelpers.Skip,
                    35,
                    -12000,
                    36,
                    -2400,
                    40,
                    100,
                    37,
                    1000
                ]);
                const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, keys[i], -1, 12000);
                const onset = A4VolEnvHelpers.onset(out);
                const cross = A4VolEnvHelpers.firstBelow(out, ref, -20, onset);
                A4Expect.frames(cross - onset, hard[i] + A4VolEnvHelpers.tcFrames(-12000, A4Expect.Sr));
            }
        });

        it('REQ-A4-10 sustain is attenuation in cB: 100/240/600 cB → 0.316228/0.0630957/0.001000 of peak', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const sustains: Array<number> = [100, 240, 600];
            const hard: Array<number> = [0.316228, 0.0630957, 0.001];
            for (let i = 0; i < sustains.length; i++) {
                const expected = Math.pow(10, -sustains[i] / 200);
                expect(expected).toBeCloseTo(hard[i], 6);
                const bank = A4VolEnvHelpers.dcBank([36, -12000, 37, sustains[i]]);
                const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, -1, 6000);
                expect(Math.abs(out[3000]) / ref / hard[i]).toBeCloseTo(1, 2);
                expect(Math.abs(out[5999]) / ref / hard[i]).toBeCloseTo(1, 2);
            }
        });

        it('REQ-A4-11 sustain 0 = full level with zero decay regardless of decay time (decay 1200 tc)', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const bank = A4VolEnvHelpers.dcBank([36, 1200, 37, 0]);
            const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, -1, 44100);
            const probes: Array<number> = [1000, 11025, 30000, 44099];
            for (const f of probes) {
                expect(A4VolEnvHelpers.db(out, ref, f)).toBeCloseTo(0, 2);
            }
        });

        it('REQ-A4-12 sustain < 0 is interpreted as 0 (−200 cB → full level, not +20 dB)', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const bank = A4VolEnvHelpers.dcBank([36, -12000, 37, -200]);
            const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, -1, 4000);
            expect(A4VolEnvHelpers.db(out, ref, 3000)).toBeCloseTo(0, 2);
        });

        it('REQ-A4-13 sustain above the 1440 cB range maximum is clamped: the decay passes 96 dB and the voice ends', () => {
            const bank = A4VolEnvHelpers.dcBank([36, -12000, 37, 2000]);
            const s = A4VolEnvHelpers.synth(bank, A4Expect.Sr);
            s.noteOn(0, 60, 127);
            const out = A4VolEnvHelpers.left(s, 4000);
            expect(A4VolEnvHelpers.peak(out, 3000, 4000)).toBe(0);
            expect(s.activeVoiceCount).toBe(0);
        });
    });

    describe('release (gen 38)', () => {
        it('REQ-A4-14 release from full level is linear in dB, 96 dB per release time (tc −2400, 0, 4800)', () => {
            const tcs: Array<number> = [-2400, 0, 4800];
            const rates: Array<number> = [A4Expect.Sr, A4Expect.Sr, 4000];
            const levels: Array<number> = [-20, -40, -60];
            // (dB/96) × T in frames.
            const hard: Array<Array<number>> = [
                [2296.875, 4593.75, 6890.625],
                [9187.5, 18375, 27562.5],
                [13333.33, 26666.67, 40000]
            ];
            for (let i = 0; i < tcs.length; i++) {
                const ref = A4VolEnvHelpers.refLevel(rates[i]);
                const t = A4VolEnvHelpers.tcFrames(tcs[i], rates[i]);
                const bank = A4VolEnvHelpers.dcBank([36, A4VolEnvHelpers.Skip, 37, 0, 38, tcs[i]]);
                const off = 4000;
                const out = A4VolEnvHelpers.renderNote(bank, rates[i], 60, off, off + Math.round(t * 0.7));
                expect(A4VolEnvHelpers.db(out, ref, off - 1)).toBeCloseTo(0, 2);
                for (let j = 0; j < levels.length; j++) {
                    const expected = (-levels[j] / 96) * t;
                    expect(expected).toBeCloseTo(hard[i][j], 1);
                    const cross = A4VolEnvHelpers.firstBelow(out, ref, levels[j], off);
                    A4Expect.frames(cross - off, expected);
                }
            }
        });

        it('REQ-A4-15 release below −7200 tc is clamped to −7200 (15.625 ms): −20 dB at 143.55 frames for −12000/−10000/−7200', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const tcs: Array<number> = [-12000, -10000, -7200];
            const expected = (20 / 96) * A4VolEnvHelpers.tcFrames(-7200, A4Expect.Sr);
            expect(expected).toBeCloseTo(143.555, 2);
            for (const tc of tcs) {
                const bank = A4VolEnvHelpers.dcBank([36, A4VolEnvHelpers.Skip, 37, 0, 38, tc]);
                const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, 4000, 5000);
                const cross = A4VolEnvHelpers.firstBelow(out, ref, -20, 4000);
                A4Expect.frames(cross - 4000, expected);
            }
        });

        it('REQ-A4-16 release starts at the current sustain level (−30 dB) and ramps from there', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const t = A4VolEnvHelpers.tcFrames(-2400, A4Expect.Sr);
            const bank = A4VolEnvHelpers.dcBank([36, -12000, 37, 300, 38, -2400]);
            const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, 4000, 12000);
            expect(A4VolEnvHelpers.db(out, ref, 3999)).toBeCloseTo(-30, 1);
            expect(A4VolEnvHelpers.db(out, ref, 4000)).toBeCloseTo(-30, 1);
            const ks: Array<number> = [1000, 2756, 4000];
            const hardDb: Array<number> = [-38.7075, -54, -64.8299];
            for (let i = 0; i < ks.length; i++) {
                const expected = A4Expect.releaseDb(-30, ks[i], t);
                expect(expected).toBeCloseTo(hardDb[i], 2);
                A4Expect.level(A4VolEnvHelpers.db(out, ref, 4000 + ks[i]), hardDb[i]);
            }
        });

        it('REQ-A4-17 key-off during attack releases from the current attack amplitude (25 %/50 %/75 %)', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const relT = A4VolEnvHelpers.tcFrames(-2400, A4Expect.Sr);
            const fractions: Array<number> = [0.25, 0.5, 0.75];
            // start level 20·log10(f) then −9.6 dB after 0.1 × release time.
            const hardDb: Array<number> = [-21.6368, -15.6162, -12.0944];
            for (let i = 0; i < fractions.length; i++) {
                const bank = A4VolEnvHelpers.dcBank([33, A4VolEnvHelpers.Skip, 34, 0, 38, -2400]);
                const off = Math.round(fractions[i] * A4Expect.Sr);
                const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, off, off + 5000);
                const startDb = 20 * Math.log10(fractions[i]);
                expect(A4VolEnvHelpers.db(out, ref, off)).toBeCloseTo(startDb, 1);
                const expected = A4Expect.releaseDb(startDb, Math.round(relT * 0.1), relT);
                expect(expected).toBeCloseTo(hardDb[i], 1);
                A4Expect.level(A4VolEnvHelpers.db(out, ref, off + Math.round(relT * 0.1)), hardDb[i]);
            }
        });

        it('REQ-A4-18 key-off during hold releases from full level', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const relT = A4VolEnvHelpers.tcFrames(-2400, A4Expect.Sr);
            const bank = A4VolEnvHelpers.dcBank([33, A4VolEnvHelpers.Skip, 34, A4VolEnvHelpers.Skip, 35, 0, 38, -2400]);
            const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, 22050, 30000);
            expect(A4VolEnvHelpers.db(out, ref, 22049)).toBeCloseTo(0, 2);
            const ks: Array<number> = [1102, 3000, 5000];
            const hardDb: Array<number> = [-9.59565, -26.1224, -43.5374];
            for (let i = 0; i < ks.length; i++) {
                expect(A4Expect.releaseDb(0, ks[i], relT)).toBeCloseTo(hardDb[i], 3);
                A4Expect.level(A4VolEnvHelpers.db(out, ref, 22050 + ks[i]), hardDb[i]);
            }
        });

        it('REQ-A4-19 key-off during decay releases from the current decay level (−30 dB at 0.3 s of a 1 s decay)', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const relT = A4VolEnvHelpers.tcFrames(-2400, A4Expect.Sr);
            const bank = A4VolEnvHelpers.dcBank([
                33,
                A4VolEnvHelpers.Skip,
                34,
                A4VolEnvHelpers.Skip,
                35,
                A4VolEnvHelpers.Skip,
                36,
                0,
                37,
                1000,
                38,
                -2400
            ]);
            const off = 13230;
            const out = A4VolEnvHelpers.renderNote(bank, A4Expect.Sr, 60, off, off + 6000);
            expect(A4VolEnvHelpers.db(out, ref, off - 1)).toBeCloseTo(-30, 0);
            const ks: Array<number> = [1102, 2205, 4410];
            const hardDb: Array<number> = [-39.5957, -49.2, -68.4];
            for (let i = 0; i < ks.length; i++) {
                expect(A4Expect.releaseDb(-30, ks[i], relT)).toBeCloseTo(hardDb[i], 3);
                A4Expect.level(A4VolEnvHelpers.db(out, ref, off + ks[i]), hardDb[i]);
            }
        });

        it('REQ-A4-20 the voice ends and output is exactly zero after a full release (−2400 tc)', () => {
            const bank = A4VolEnvHelpers.dcBank([36, A4VolEnvHelpers.Skip, 37, 0, 38, -2400]);
            const s = A4VolEnvHelpers.synth(bank, A4Expect.Sr);
            s.noteOn(0, 60, 127);
            A4VolEnvHelpers.left(s, 4000);
            s.noteOff(0, 60);
            const tail = A4VolEnvHelpers.left(s, 11025 + 128);
            expect(s.activeVoiceCount).toBe(0);
            expect(A4VolEnvHelpers.peak(tail, 11025 + 64, 11025 + 128)).toBe(0);
        });
    });

    describe('pedal, retrigger and exclusive class', () => {
        it('REQ-A4-21 sustain pedal (CC64) holds the envelope at sustain after key-off; pedal-up starts the release', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const relT = A4VolEnvHelpers.tcFrames(-2400, A4Expect.Sr);
            const s = A4VolEnvHelpers.synth(A4VolEnvHelpers.dcBank([36, -12000, 37, 300, 38, -2400]), A4Expect.Sr);
            s.noteOn(0, 60, 127);
            s.controlChange(0, 64, 127);
            A4VolEnvHelpers.left(s, 4000);
            s.noteOff(0, 60);
            const held = A4VolEnvHelpers.left(s, 22050);
            const probes: Array<number> = [100, 11025, 22049];
            for (const f of probes) {
                expect(A4VolEnvHelpers.db(held, ref, f)).toBeCloseTo(-30, 1);
            }
            s.controlChange(0, 64, 0);
            const rel = A4VolEnvHelpers.left(s, 6000);
            const ks: Array<number> = [1102, 2205, 4410];
            const hardDb: Array<number> = [-39.5957, -49.2, -68.4];
            for (let i = 0; i < ks.length; i++) {
                expect(A4Expect.releaseDb(-30, ks[i], relT)).toBeCloseTo(hardDb[i], 3);
                A4Expect.level(A4VolEnvHelpers.db(rel, ref, ks[i]), hardDb[i]);
            }
        });

        // SF2 is silent on a retrigger; GS ASSIGN MODE LIMITED-MULTI (SC-8850 OM p.238), the default of normal
        // parts, continues the earlier note "to a certain extent": its release, as in FluidSynth.
        it('REQ-A4-22 retrigger of a sounding key starts a fresh envelope and releases the earlier voice', () => {
            const ref = A4VolEnvHelpers.refLevel(A4Expect.Sr);
            const s = A4VolEnvHelpers.synth(A4VolEnvHelpers.dcBank([33, A4VolEnvHelpers.Skip, 34, 0]), A4Expect.Sr);
            s.noteOn(0, 60, 127);
            A4VolEnvHelpers.left(s, 66150);
            s.noteOn(0, 60, 127);
            const out = A4VolEnvHelpers.left(s, 33075);
            expect(s.activeVoiceCount).toBe(1);
            // the old voice has ended with its 1 ms release, the new attack ramp is at f
            const fractions: Array<number> = [0.25, 0.5, 0.75];
            const hard: Array<number> = [0.25, 0.5, 0.75];
            for (let i = 0; i < fractions.length; i++) {
                const frame = Math.round(fractions[i] * A4Expect.Sr) - 1;
                expect(Math.abs(out[frame]) / ref).toBeCloseTo(hard[i], 2);
            }
        });

        it('REQ-A4-23 exclusive class 0 takes no action: two overlapping class-0 zones and a second key all keep sounding', () => {
            const bank = A4VolEnvHelpers.layeredDcBank(
                [
                    [57, 0, 17, -500],
                    [57, 0, 17, 500]
                ],
                [0, 0],
                [127, 127]
            );
            const s = A4VolEnvHelpers.synth(bank, A4Expect.Sr);
            s.noteOn(0, 60, 127);
            A4VolEnvHelpers.left(s, 1000);
            s.noteOn(0, 62, 127);
            A4VolEnvHelpers.left(s, 1000);
            expect(s.activeVoiceCount).toBe(4);
        });

        it('REQ-A4-24 exclusive class terminates a sounding note of the same class (same channel) within 0.35 s', () => {
            const bank = A4VolEnvHelpers.layeredDcBank(
                [
                    [57, 1, 17, -500],
                    [57, 1, 17, 500]
                ],
                [0, 62],
                [61, 127]
            );
            const s = A4VolEnvHelpers.synth(bank, A4Expect.Sr);
            s.noteOn(0, 60, 127);
            const before = A4VolEnvHelpers.left(s, 4000);
            expect(Math.abs(before[3999])).toBeGreaterThan(0.1 * SynthConstants.OutputGain);
            s.noteOn(0, 62, 127);
            const after = A4VolEnvHelpers.left(s, Math.round(0.35 * A4Expect.Sr) + 64);
            // FluidSynth (release −2000 tc, fluid_voice.c:1404) and SpessaSynth (−2320 tc) are both silent by 0.35 s.
            expect(A4VolEnvHelpers.peak(after, after.length - 64, after.length)).toBeLessThan(1e-5);
            expect(s.activeVoiceCount).toBe(1);
        });

        it('REQ-A4-25 exclusive class only affects the same class on the same channel', () => {
            const bank = A4VolEnvHelpers.layeredDcBank(
                [
                    [57, 1, 17, -500],
                    [57, 2, 17, 500]
                ],
                [0, 62],
                [61, 127]
            );
            const s = A4VolEnvHelpers.synth(bank, A4Expect.Sr);
            s.noteOn(0, 60, 127);
            s.noteOn(1, 60, 127);
            A4VolEnvHelpers.left(s, 1000);
            s.noteOn(0, 62, 127);
            const out = A4VolEnvHelpers.left(s, 4000);
            expect(s.activeVoiceCount).toBe(3);
            expect(Math.abs(out[3999])).toBeGreaterThan(0.1 * SynthConstants.OutputGain);
            // another key of class 1: a retrigger of key 60 would release the earlier voice as a repeated key
            s.noteOn(1, 59, 127);
            A4VolEnvHelpers.left(s, 1000);
            // The choked voices fade over 0.315 s (−2000 tc) and then free their slots.
            expect(s.activeVoiceCount).toBe(4);
            A4VolEnvHelpers.left(s, 17640);
            expect(s.activeVoiceCount).toBe(3);
        });
    });
});

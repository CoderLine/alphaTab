import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, InterpolationMode, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Oscillator } from '@coderline/alphasynth/core/synthesis/Oscillator';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/**
 * Renders one channel-0 note through the public engine in caller-controlled segments, with reverb,
 * chorus and channel-volume attenuation removed so the dry voice output can be measured.
 * @internal
 */
class A10Session {
    static readonly Rate: number = 44100;
    private readonly _synth: Synthesizer;
    private readonly _left: Float32Array;
    private readonly _right: Float32Array;
    private _frames: number = 0;

    constructor(buffer: ArrayBuffer, capacityFrames: number) {
        this._synth = new Synthesizer(A10Session.Rate);
        this._synth.loadSoundBank(buffer);
        this._synth.controlChange(0, 91, 0);
        this._synth.controlChange(0, 93, 0);
        this._synth.controlChange(0, 7, 127);
        this._left = new Float32Array(capacityFrames);
        this._right = new Float32Array(capacityFrames);
    }

    get synth(): Synthesizer {
        return this._synth;
    }

    get frames(): number {
        return this._frames;
    }

    run(frames: number): A10Session {
        const tmp = new Float32Array(frames * 2);
        this._synth.synthesize(tmp);
        for (let i = 0; i < frames; i++) {
            this._left[this._frames + i] = tmp[2 * i];
            this._right[this._frames + i] = tmp[2 * i + 1];
        }
        this._frames += frames;
        return this;
    }

    left(): Float32Array {
        return this._left.slice(0, this._frames);
    }

    right(): Float32Array {
        return this._right.slice(0, this._frames);
    }

    /** Renders key 60 at velocity 127 for `frames` frames without note-off. */
    static hold(buffer: ArrayBuffer, frames: number): A10Session {
        const s = new A10Session(buffer, frames);
        s.synth.noteOn(0, 60, 127);
        return s.run(frames);
    }
}

/**
 * Signal generators and measurements for the A10 sample-playback audit.
 * @internal
 */
class A10Helpers {
    /** Deterministic pseudo-random PCM in ±`amplitude` (Park–Miller LCG, exact in double precision). */
    static noise(length: number, amplitude: number, seed: number): Int16Array {
        const data = new Int16Array(length);
        let x = seed;
        for (let i = 0; i < length; i++) {
            x = (x * 16807) % 2147483647;
            data[i] = (x % (2 * amplitude + 1)) - amplitude;
        }
        return data;
    }

    /** Pseudo-random loop body followed by a constant marker region from `markerFrom` on. */
    static noiseThenMarker(length: number, markerFrom: number, marker: number): Int16Array {
        const data = A10Helpers.noise(length, 8000, 12345);
        for (let i = markerFrom; i < length; i++) {
            data[i] = marker;
        }
        return data;
    }

    static lastNonZero(a: Float32Array): number {
        for (let i = a.length - 1; i >= 0; i--) {
            if (a[i] !== 0) {
                return i;
            }
        }
        return -1;
    }

    static firstNonZero(a: Float32Array): number {
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== 0) {
                return i;
            }
        }
        return -1;
    }

    /** Largest |a[n] − a[n + lag]| for n in [from, to). */
    static periodError(a: Float32Array, from: number, to: number, lag: number): number {
        let m = 0;
        for (let n = from; n < to; n++) {
            m = Math.max(m, Math.abs(a[n] - a[n + lag]));
        }
        return m;
    }

    static peak(a: Float32Array, from: number, to: number): number {
        let m = 0;
        for (let n = from; n < to; n++) {
            m = Math.max(m, Math.abs(a[n]));
        }
        return m;
    }

    /** Largest |a[n + 1] − a[n]| for n in [from, to). */
    static maxStep(a: Float32Array, from: number, to: number): number {
        let m = 0;
        for (let n = from; n < to; n++) {
            m = Math.max(m, Math.abs(a[n + 1] - a[n]));
        }
        return m;
    }

    /**
     * Longest run in [from, to) where consecutive samples change by less than 3 % (smooth, marker-like data).
     * The margin covers the 1 cB (1.16 %) steps of the table-quantised release envelope.
     */
    static longestSmoothRun(a: Float32Array, from: number, to: number): number {
        let best = 0;
        let run = 0;
        for (let n = from; n + 1 < to; n++) {
            const ok = a[n] !== 0 && Math.abs(a[n + 1] / a[n] - 1) < 0.03;
            run = ok ? run + 1 : 0;
            best = Math.max(best, run);
        }
        return best;
    }

    /** Frequency in Hz from linearly interpolated upward zero crossings in [from, to). */
    static frequency(a: Float32Array, from: number, to: number, rate: number): number {
        let first = -1;
        let last = -1;
        let count = 0;
        for (let n = from; n + 1 < to; n++) {
            if (a[n] < 0 && a[n + 1] >= 0) {
                const t = n + a[n] / (a[n] - a[n + 1]);
                if (first < 0) {
                    first = t;
                }
                last = t;
                count++;
            }
        }
        return ((count - 1) * rate) / (last - first);
    }

    static cents(measured: number, expected: number): number {
        return 1200 * Math.log2(measured / expected);
    }

    /** Sample whose loop body is `periods` whole periods of a sine, starting 8 points into the sample. */
    static loopedSineBank(period: number, periods: number, sampleRate: number): ArrayBuffer {
        const loopLength = period * periods;
        const b = new Sf2Builder();
        const s = b.addSample({
            data: Sf2Builder.sine(loopLength + 16, period),
            sampleRate: sampleRate,
            loopStart: 8,
            loopEnd: 8 + loopLength
        });
        b.addSimplePreset('Sine', 0, 0, s).gen(54, 1);
        return b.toArrayBuffer();
    }

    /** Constant-level sample (2000 points of 16384) with instrument-level and preset-level gen 48. */
    static attenuationBank(instrumentCb: number, presetCb: number): ArrayBuffer {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.constant(2000, 16384) });
        const inst = b.addInstrument('Att');
        inst.addZone().gen(48, instrumentCb).sampleId(s);
        b.addPreset('Att', 0, 0).addZone().gen(48, presetCb).instrument(inst.index);
        return b.toArrayBuffer();
    }
}

/**
 * Pool-backed sample data for unit-level oscillator checks; indices outside the array read 0.
 * @internal
 */
class A10SampleData implements ISampleData {
    private readonly _data: Int16Array;

    constructor(data: Int16Array) {
        this._data = data;
    }

    getSample(index: int32): number {
        return index >= 0 && index < this._data.length ? this._data[index] : 0;
    }

    isReady(): boolean {
        return true;
    }
}

/**
 * Minimal resolved region for driving `Oscillator` directly.
 * @internal
 */
class A10Region implements IRegion {
    readonly generators: Float64Array = new Float64Array(61);
    dataStart: number = 0;
    dataEnd: number;
    sampleStart: number;
    sampleEnd: number;
    loopStart: number;
    loopEnd: number;
    readonly keyLo: number = 0;
    readonly keyHi: number = 127;
    readonly velLo: number = 0;
    readonly velHi: number = 127;
    readonly modulators: Array<IModulator> = [];
    readonly sampleData: ISampleData;
    readonly sampleRate: number;
    readonly rootKey: number = 60;
    readonly pitchCorrection: number = 0;

    constructor(data: Int16Array, sampleEnd: number, loopStart: number, loopEnd: number, mode: number, rate: number) {
        this.sampleData = new A10SampleData(data);
        this.sampleStart = 0;
        this.sampleEnd = sampleEnd;
        this.dataEnd = sampleEnd;
        this.loopStart = loopStart;
        this.loopEnd = loopEnd;
        this.sampleRate = rate;
        this.generators[GeneratorType.SampleModes] = mode;
    }

    /** Catmull-Rom value in basis-polynomial form for control points q0..q3 at parameter u. */
    static catmullRom(q0: number, q1: number, q2: number, q3: number, u: number): number {
        const u2 = u * u;
        const u3 = u2 * u;
        return (
            0.5 * (-u3 + 2 * u2 - u) * q0 +
            0.5 * (3 * u3 - 5 * u2 + 2) * q1 +
            0.5 * (-3 * u3 + 4 * u2 + u) * q2 +
            0.5 * (u3 - u2) * q3
        );
    }
}

describe('A10 audit — sample playback, loop modes and interpolation', () => {
    describe('sampleModes (gen 54, SF2 §8.1.2 p.36)', () => {
        it('REQ-A10-01: mode 0 plays dwStart..dwEnd once and the voice ends at dwEnd despite loop points', () => {
            // Last frame n with n × rate / 44100 < 2000 (independent of the oscillator): 3999, 2756, 1837.
            const rates: Array<number> = [22050, 32000, 48000];
            const expected: Array<number> = [3999, 2756, 1837];
            for (let i = 0; i < rates.length; i++) {
                let n = 0;
                while (((n + 1) * rates[i]) / A10Session.Rate < 2000) {
                    n++;
                }
                expect(n).toBe(expected[i]);
                const b = new Sf2Builder();
                const s = b.addSample({ data: Sf2Builder.constant(2000, 16384), sampleRate: rates[i] });
                b.addSimplePreset('NoLoop', 0, 0, s).gen(54, 0);
                const session = A10Session.hold(b.toArrayBuffer(), 8000);
                expect(A10Helpers.lastNonZero(session.left())).toBe(expected[i]);
                expect(session.synth.activeVoiceCount).toBe(0);
            }
        });

        it('REQ-A10-02: the last fractional step interpolates toward the zero guard points (§6.1)', () => {
            // Final position p = n × rate / 44100 lies in [1999, 2000); output = (1 − frac(p)) × level.
            const rates: Array<number> = [22050, 32000, 48000];
            const expected: Array<number> = [0.5, 0.181406, 0.544218];
            const lastFrame: Array<number> = [3999, 2756, 1837];
            for (let i = 0; i < rates.length; i++) {
                const p = (lastFrame[i] * rates[i]) / A10Session.Rate;
                expect(1 - (p - Math.floor(p))).toBeCloseTo(expected[i], 5);
                const b = new Sf2Builder();
                const s = b.addSample({ data: Sf2Builder.constant(2000, 16384), sampleRate: rates[i] });
                b.addSimplePreset('NoLoop', 0, 0, s);
                const l = A10Session.hold(b.toArrayBuffer(), 8000).left();
                expect(l[lastFrame[i]] / l[1000]).toBeCloseTo(expected[i], 4);
            }
        });

        it('REQ-A10-03: mode 1 loops dwStartloop..dwEndloop indefinitely with loop length L (gens 2/3/50 shift it)', () => {
            // Loop lengths: default 3984; +100 start; −300 end; both. Coarse: 70000-point sample, gen 50 = −1.
            const starts: Array<number> = [0, 100, 0, 100];
            const ends: Array<number> = [0, 0, -300, -300];
            const lengths: Array<number> = [3984, 3884, 3684, 3584];
            for (let i = 0; i < starts.length; i++) {
                const b = new Sf2Builder();
                const s = b.addSample({ data: A10Helpers.noise(4000, 8000, 99) });
                b.addSimplePreset('Loop', 0, 0, s).gen(54, 1).gen(2, starts[i]).gen(3, ends[i]);
                const session = A10Session.hold(b.toArrayBuffer(), 30000);
                const l = session.left();
                const steady = A10Helpers.peak(l, 5000, 9000);
                expect(steady).toBeGreaterThan(0.1 * SynthConstants.OutputGain);
                expect(A10Helpers.periodError(l, 5000, 20000, lengths[i]) / steady).toBeLessThan(1e-5);
                expect(A10Helpers.periodError(l, 5000, 20000, lengths[i] - 1) / steady).toBeGreaterThan(0.1);
                expect(session.synth.activeVoiceCount).toBe(1);
            }
            const coarse = new Sf2Builder();
            const cs = coarse.addSample({ data: A10Helpers.noise(70000, 8000, 7) });
            coarse.addSimplePreset('Coarse', 0, 0, cs).gen(54, 1).gen(50, -1);
            const cl = A10Session.hold(coarse.toArrayBuffer(), 140000).left();
            // dwEndloop − 32768 − dwStartloop = 69992 − 32768 − 8 = 37216.
            expect(A10Helpers.periodError(cl, 40000, 90000, 37216) / A10Helpers.peak(cl, 40000, 50000)).toBeLessThan(
                1e-5
            );
        });

        it('REQ-A10-04: the loop start point follows the point just prior to the loop end point (§6.3 p.21)', () => {
            // Ramp data d[i] = 8·i: inside the loop each frame steps +8, at the seam (le − 1 → ls) by −8·(L − 1).
            const lengths: Array<number> = [100, 37, 250];
            for (const len of lengths) {
                const data = new Int16Array(4000);
                for (let i = 0; i < data.length; i++) {
                    data[i] = 8 * i;
                }
                const b = new Sf2Builder();
                const s = b.addSample({ data: data, loopStart: 1000, loopEnd: 1000 + len });
                b.addSimplePreset('Ramp', 0, 0, s).gen(54, 1);
                const l = A10Session.hold(b.toArrayBuffer(), 6000).left();
                let unitSum = 0;
                let unitCount = 0;
                let seams = 0;
                // Float32 output quantises single steps; the mean of the in-loop steps is the stable unit.
                for (let n = 3000; n < 5000; n++) {
                    const step = l[n + 1] - l[n];
                    if (step > 0) {
                        unitSum += step;
                        unitCount++;
                    }
                }
                const unit = unitSum / unitCount;
                for (let n = 3000; n < 5000; n++) {
                    const step = l[n + 1] - l[n];
                    if (step < 0) {
                        seams++;
                        expect(step / unit).toBeCloseTo(-(len - 1), 2);
                    }
                }
                expect(seams).toBe(Math.floor(2000 / len));
            }
            expect(-(37 - 1)).toBe(-36);
        });

        it('REQ-A10-05: mode 2 (unused) is treated as no loop', () => {
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.constant(2000, 16384) });
            b.addSimplePreset('Unused', 0, 0, s).gen(54, 2);
            const session = A10Session.hold(b.toArrayBuffer(), 8000);
            expect(A10Helpers.lastNonZero(session.left())).toBe(1999);
            expect(session.synth.activeVoiceCount).toBe(0);
        });

        it('REQ-A10-06: mode 3 loops while the key is held, then plays the remainder to dwEnd after release', () => {
            // Loop body [8, 1008) noise, post-loop marker [1008, 3000); release 2 s (1200 tc).
            const b = new Sf2Builder();
            const s = b.addSample({ data: A10Helpers.noiseThenMarker(3000, 1008, 16000), loopStart: 8, loopEnd: 1008 });
            b.addSimplePreset('UntilRelease', 0, 0, s).gen(54, 3).gen(38, 1200);
            const session = new A10Session(b.toArrayBuffer(), 40000);
            session.synth.noteOn(0, 60, 127);
            session.run(20000);
            expect(A10Helpers.longestSmoothRun(session.left(), 200, 20000)).toBeLessThan(50);
            session.synth.noteOff(0, 60);
            session.run(20000);
            const l = session.left();
            const end = A10Helpers.lastNonZero(l);
            // After release the position crosses ≤ 1000 loop points, then 1992 marker points, then ends.
            expect(end - 20000).toBeGreaterThanOrEqual(1992);
            expect(end - 20000).toBeLessThan(2992 + 64);
            expect(A10Helpers.longestSmoothRun(l, 20000, end + 1)).toBeGreaterThan(1900);
            expect(session.synth.activeVoiceCount).toBe(0);
        });

        it('REQ-A10-07: mode 1 keeps looping during the release phase', () => {
            const b = new Sf2Builder();
            const s = b.addSample({ data: A10Helpers.noiseThenMarker(3000, 1008, 16000), loopStart: 8, loopEnd: 1008 });
            b.addSimplePreset('Loop', 0, 0, s).gen(54, 1).gen(38, 1200);
            const session = new A10Session(b.toArrayBuffer(), 40000);
            session.synth.noteOn(0, 60, 127);
            session.run(20000);
            session.synth.noteOff(0, 60);
            session.run(20000);
            const l = session.left();
            expect(A10Helpers.lastNonZero(l)).toBe(39999);
            expect(A10Helpers.longestSmoothRun(l, 20000, 40000)).toBeLessThan(50);
            expect(session.synth.activeVoiceCount).toBe(1);
        });

        it('REQ-A10-08: mode 3 under a held sustain pedal keeps looping until the pedal releases the voice', () => {
            const b = new Sf2Builder();
            const s = b.addSample({ data: A10Helpers.noiseThenMarker(3000, 1008, 16000), loopStart: 8, loopEnd: 1008 });
            b.addSimplePreset('UntilRelease', 0, 0, s).gen(54, 3).gen(38, 1200);
            const session = new A10Session(b.toArrayBuffer(), 40000);
            session.synth.controlChange(0, 64, 127);
            session.synth.noteOn(0, 60, 127);
            session.run(5000);
            session.synth.noteOff(0, 60);
            session.run(15000);
            expect(session.synth.activeVoiceCount).toBe(1);
            expect(A10Helpers.longestSmoothRun(session.left(), 200, 20000)).toBeLessThan(50);
            session.synth.controlChange(0, 64, 0);
            session.run(20000);
            const l = session.left();
            const end = A10Helpers.lastNonZero(l);
            expect(end - 20000).toBeGreaterThanOrEqual(1992);
            expect(end - 20000).toBeLessThan(2992 + 64);
            expect(session.synth.activeVoiceCount).toBe(0);
        });

        it('REQ-A10-09: sampleModes in the instrument global zone applies to its local zones', () => {
            // §8.1.2 says gen 54 "should not appear in the global zone"; FluidSynth and SpessaSynth honour it there.
            const b = new Sf2Builder();
            const s = b.addSample({ data: A10Helpers.noise(2000, 8000, 5) });
            const inst = b.addInstrument('GlobalMode');
            inst.globalZone().gen(54, 1);
            inst.addZone().sampleId(s);
            b.addPreset('GlobalMode', 0, 0).addZone().instrument(inst.index);
            const session = A10Session.hold(b.toArrayBuffer(), 10000);
            expect(A10Helpers.lastNonZero(session.left())).toBe(9999);
            expect(A10Helpers.periodError(session.left(), 3000, 7000, 1984)).toBeLessThan(1e-6);
        });
    });

    describe('degenerate loops (§7.10 p.28–29)', () => {
        it('REQ-A10-10: loops shorter than 32 points still loop with their exact length', () => {
            // §7.10 allows not playing them; FluidSynth loops anything ≥ 2 points (fluid_rvoice.c:113).
            const lengths: Array<number> = [16, 5, 2];
            for (const len of lengths) {
                const b = new Sf2Builder();
                const s = b.addSample({ data: A10Helpers.noise(200, 8000, 31), loopStart: 50, loopEnd: 50 + len });
                b.addSimplePreset('Short', 0, 0, s).gen(54, 1);
                const l = A10Session.hold(b.toArrayBuffer(), 4000).left();
                const steady = A10Helpers.peak(l, 1000, 3000);
                expect(steady).toBeGreaterThan(0.01 * SynthConstants.OutputGain);
                expect(A10Helpers.periodError(l, 1000, 3000, len) / steady).toBeLessThan(1e-5);
            }
        });

        it('REQ-A10-10b: a 3-point loop at +2400 cents (increment 4) wraps with period 3 frames', () => {
            // Position advances 4 ≡ 1 (mod 3) per frame, so the output period is 3 frames.
            const b = new Sf2Builder();
            const s = b.addSample({ data: A10Helpers.noise(200, 8000, 77), loopStart: 50, loopEnd: 53 });
            b.addSimplePreset('Tiny', 0, 0, s).gen(54, 1);
            const session = new A10Session(b.toArrayBuffer(), 4000);
            session.synth.noteOn(0, 84, 127);
            const l = session.run(4000).left();
            const steady = A10Helpers.peak(l, 1000, 3000);
            expect(steady).toBeGreaterThan(0.01 * SynthConstants.OutputGain);
            expect(A10Helpers.periodError(l, 1000, 3000, 3) / steady).toBeLessThan(1e-3);
            expect(A10Helpers.periodError(l, 1000, 3000, 1) / steady).toBeGreaterThan(0.05);
        });

        it('REQ-A10-11: an inverted loop (dwStartloop > dwEndloop) produces finite output and the voice terminates', () => {
            // §7.10 p.29: "the sound may optionally not be played"; FluidSynth swaps (fluid_rvoice.c:203).
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.constant(2000, 16384), loopStart: 1500, loopEnd: 500 });
            b.addSimplePreset('Inverted', 0, 0, s).gen(54, 1);
            const session = A10Session.hold(b.toArrayBuffer(), 8000);
            const l = session.left();
            for (let i = 0; i < l.length; i++) {
                expect(Number.isFinite(l[i])).toBe(true);
            }
            expect(session.synth.activeVoiceCount).toBe(0);
        });
    });

    describe('interpolation and the loop seam', () => {
        it('REQ-A10-12: a loop with equivalent seam points is click-free at non-integer increments', () => {
            // Sine of period 100, 32 periods looped; |Δ| per frame ≤ level × 2π × inc / 100.
            const rates: Array<number> = [32000, 48000, 37000];
            for (const rate of rates) {
                const l = A10Session.hold(A10Helpers.loopedSineBank(100, 32, rate), 30000).left();
                const level = A10Helpers.peak(l, 2000, 4000);
                const bound = (level * 2 * Math.PI * (rate / A10Session.Rate)) / 100;
                expect(A10Helpers.maxStep(l, 2000, 29000)).toBeLessThan(bound * 1.001);
            }
        });

        it('REQ-A10-13: cubic mode duplicates sampleStart for the missing left neighbour (as FluidSynth fluid_rvoice_dsp.cpp:355)', () => {
            // Increment 0.25 (11025 Hz source): frames 1..3 sit at u = 0.25/0.5/0.75 between points 0 and 1.
            const data = new Int16Array([4000, 9000, -3000, 6000, 0, 0, 0, 0]);
            const osc = new Oscillator();
            osc.interpolationMode = InterpolationMode.Cubic;
            osc.setup(new A10Region(data, 4, 0, 0, LoopMode.NoLoop, 11025), A10Session.Rate);
            osc.setPitch(6000);
            const out: Array<number> = [];
            for (let i = 0; i < 4; i++) {
                out.push(osc.nextSample() * 32768);
            }
            const us: Array<number> = [0.25, 0.5, 0.75];
            const hard: Array<number> = [5296.875, 7250, 8828.125];
            for (let k = 0; k < 3; k++) {
                const ref = A10Region.catmullRom(4000, 4000, 9000, -3000, us[k]);
                expect(ref).toBeCloseTo(hard[k], 6);
                expect(out[k + 1]).toBeCloseTo(ref, 3);
            }
        });

        it('REQ-A10-14: cubic mode reads the zero guard point at dwEnd near the sample end', () => {
            // Positions 2.25/2.5/2.75 use points 1, 2, 3 and dwEnd (= 4, a §6.1 zero point); FluidSynth duplicates dwEnd − 1 (fluid_rvoice_dsp.cpp:366).
            const data = new Int16Array([4000, 9000, -3000, 6000, 0, 0, 0, 0]);
            const osc = new Oscillator();
            osc.interpolationMode = InterpolationMode.Cubic;
            osc.setup(new A10Region(data, 4, 0, 0, LoopMode.NoLoop, 11025), A10Session.Rate);
            osc.setPitch(6000);
            const out: Array<number> = [];
            for (let i = 0; i < 16; i++) {
                out.push(osc.nextSample() * 32768);
            }
            const us: Array<number> = [0.25, 0.5, 0.75];
            const hard: Array<number> = [-1875, 1125, 4312.5];
            // Positions 3.25/3.5/3.75: the right neighbour beyond dwEnd stays on the zero guard point.
            const hardLast: Array<number> = [5414.0625, 3562.5, 1429.6875];
            for (let k = 0; k < 3; k++) {
                const ref = A10Region.catmullRom(9000, -3000, 6000, 0, us[k]);
                expect(ref).toBeCloseTo(hard[k], 6);
                expect(out[9 + k]).toBeCloseTo(ref, 3);
                const refLast = A10Region.catmullRom(-3000, 6000, 0, 0, us[k]);
                expect(refLast).toBeCloseTo(hardLast[k], 6);
                expect(out[13 + k]).toBeCloseTo(refLast, 3);
            }
        });
    });

    describe('stereo, attenuation and sample rate', () => {
        it('REQ-A10-15: a hard-panned stereo pair plays each sample on its own side, starting in the same frame', () => {
            // Left sine period 50 (882 Hz), right period 80 (551.25 Hz); zones panned −500/+500 per §7.10.
            const b = new Sf2Builder();
            const pair = b.addStereoPair(
                { data: Sf2Builder.sine(4008, 50), loopStart: 8, loopEnd: 4008 },
                { data: Sf2Builder.sine(4008, 80), loopStart: 8, loopEnd: 4008 }
            );
            const zones = b.addStereoPreset('Stereo', 0, 0, pair);
            zones.left.gen(17, -500).gen(54, 1);
            zones.right.gen(17, 500).gen(54, 1);
            const session = A10Session.hold(b.toArrayBuffer(), 44100);
            const l = session.left();
            const r = session.right();
            expect(A10Helpers.firstNonZero(l)).toBe(A10Helpers.firstNonZero(r));
            expect(Math.abs(A10Helpers.cents(A10Helpers.frequency(l, 4410, 44100, 44100), 882))).toBeLessThan(0.1);
            expect(Math.abs(A10Helpers.cents(A10Helpers.frequency(r, 4410, 44100, 44100), 551.25))).toBeLessThan(0.1);
        });

        it('REQ-A10-16: a mono sample at pan 0 feeds identical left and right output', () => {
            // The default CC10→pan modulator (§8.4.8) is replaced by an identical zero-amount instrument
            // modulator (§9.5.1), isolating the mono→stereo distribution from CC normalisation (SPEC-801).
            const keys: Array<number> = [48, 60, 67];
            for (const key of keys) {
                const b = new Sf2Builder();
                const s = b.addSample({ data: Sf2Builder.sine(3216, 100), loopStart: 8, loopEnd: 3208 });
                b.addSimplePreset('Mono', 0, 0, s).gen(54, 1).mod(0x028a, 17, 0);
                const session = new A10Session(b.toArrayBuffer(), 8000);
                session.synth.noteOn(0, key, 100);
                session.run(8000);
                const l = session.left();
                const r = session.right();
                expect(A10Helpers.peak(l, 0, 8000)).toBeGreaterThan(0.05 * SynthConstants.OutputGain);
                let diff = 0;
                for (let i = 0; i < l.length; i++) {
                    diff = Math.max(diff, Math.abs(l[i] - r[i]));
                }
                expect(diff).toBe(0);
            }
        });

        it('REQ-A10-17: initialAttenuation (gen 48) scales amplitude by 10^(−0.4·cB/200) (EMU 0.4 factor)', () => {
            // FluidSynth fluid_defsfont.c:1465 EMU_ATTENUATION_FACTOR 0.4; SpessaSynth basic_preset.ts:313.
            const ref = new A10Session(A10Helpers.attenuationBank(0, 0), 1500);
            ref.synth.noteOn(0, 60, 127);
            const level0 = ref.run(1500).left()[1000];
            const cbs: Array<number> = [100, 250, 600];
            const hard: Array<number> = [0.630957, 0.316228, 0.0630957];
            for (let i = 0; i < cbs.length; i++) {
                const expected = Math.pow(10, (-0.4 * cbs[i]) / 200);
                expect(expected).toBeCloseTo(hard[i], 6);
                const s = A10Session.hold(A10Helpers.attenuationBank(cbs[i], 0), 1500);
                expect(s.left()[1000] / level0).toBeCloseTo(expected, 4);
            }
        });

        it('REQ-A10-18: preset-level gen 48 adds to the instrument level before the 0.4 factor', () => {
            // 100 + 150 = 250 cB → 0.316228; 300 + 100 = 400 cB → 0.158489; 200 + 300 → 0.1.
            const ref = A10Session.hold(A10Helpers.attenuationBank(0, 0), 1500).left()[1000];
            const inst: Array<number> = [100, 300, 200];
            const preset: Array<number> = [150, 100, 300];
            const hard: Array<number> = [0.316228, 0.158489, 0.1];
            for (let i = 0; i < inst.length; i++) {
                const expected = Math.pow(10, (-0.4 * (inst[i] + preset[i])) / 200);
                expect(expected).toBeCloseTo(hard[i], 6);
                const v = A10Session.hold(A10Helpers.attenuationBank(inst[i], preset[i]), 1500).left()[1000];
                expect(v / ref).toBeCloseTo(expected, 4);
            }
        });

        it('REQ-A10-19: dwSampleRate 22050/32000/48000 plays at rate/period Hz within 0.1 cent', () => {
            const rates: Array<number> = [22050, 32000, 48000];
            const periods: Array<number> = [50, 40, 120];
            const hard: Array<number> = [441, 800, 400];
            for (let i = 0; i < rates.length; i++) {
                expect(rates[i] / periods[i]).toBe(hard[i]);
                const bank = A10Helpers.loopedSineBank(periods[i], Math.floor(3960 / periods[i]), rates[i]);
                const l = A10Session.hold(bank, 44100).left();
                const f = A10Helpers.frequency(l, 4410, 44100, 44100);
                expect(Math.abs(A10Helpers.cents(f, hard[i]))).toBeLessThan(0.1);
            }
        });
    });
});

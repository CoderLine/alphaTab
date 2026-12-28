import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, InterpolationMode, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Oscillator } from '@coderline/alphasynth/core/synthesis/Oscillator';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/** @internal */
class A10Gap {
    static readonly Rate: number = 44100;

    /** Renders key `key` (velocity 127, CC91/93 = 0, CC7 = 127) for `frames` frames; returns [left, right]. */
    static render(buffer: ArrayBuffer, frames: number, key: number = 60): Array<Float32Array> {
        const synth = new Synthesizer(A10Gap.Rate);
        synth.loadSoundBank(buffer);
        synth.controlChange(0, 91, 0);
        synth.controlChange(0, 93, 0);
        synth.controlChange(0, 7, 127);
        synth.noteOn(0, key, 127);
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        const l = new Float32Array(frames);
        const r = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            l[i] = out[2 * i];
            r[i] = out[2 * i + 1];
        }
        return [l, r];
    }

    static noise(length: number, amplitude: number, seed: number): Int16Array {
        const data = new Int16Array(length);
        let x = seed;
        for (let i = 0; i < length; i++) {
            x = (x * 16807) % 2147483647;
            data[i] = (x % (2 * amplitude + 1)) - amplitude;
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

    static peak(a: Float32Array, from: number, to: number): number {
        let m = 0;
        for (let n = from; n < to; n++) {
            m = Math.max(m, Math.abs(a[n]));
        }
        return m;
    }

    static maxStep(a: Float32Array, from: number, to: number): number {
        let m = 0;
        for (let n = from; n < to; n++) {
            m = Math.max(m, Math.abs(a[n + 1] - a[n]));
        }
        return m;
    }

    static periodError(a: Float32Array, from: number, to: number, lag: number): number {
        let m = 0;
        for (let n = from; n < to; n++) {
            m = Math.max(m, Math.abs(a[n] - a[n + lag]));
        }
        return m;
    }

    /**
     * Sine of period 100 whose 32-period loop [8, 3208) has equivalent seam points, but whose data after
     * dwEndloop is zero (or, with `loopAtEnd`, dwEndloop == dwEnd so the next point is the §6.1 guard).
     */
    static seamBank(rate: number, loopAtEnd: boolean): ArrayBuffer {
        const len = loopAtEnd ? 3208 : 3216;
        const data = Sf2Builder.sine(len, 100);
        for (let i = 3208; i < len; i++) {
            data[i] = 0;
        }
        const b = new Sf2Builder();
        const s = b.addSample({ data: data, sampleRate: rate, loopStart: 8, loopEnd: 3208 });
        b.addSimplePreset('Seam', 0, 0, s).gen(54, 1);
        return b.toArrayBuffer();
    }
}

/** @internal */
class A10GapSampleData implements ISampleData {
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

/** @internal */
class A10GapRegion implements IRegion {
    readonly generators: Float64Array = new Float64Array(61);
    dataStart: number = 0;
    dataEnd: number;
    sampleStart: number = 0;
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
    constructor(data: Int16Array, sampleEnd: number, loopStart: number, loopEnd: number, rate: number) {
        this.sampleData = new A10GapSampleData(data);
        this.sampleEnd = sampleEnd;
        this.dataEnd = sampleEnd;
        this.loopStart = loopStart;
        this.loopEnd = loopEnd;
        this.sampleRate = rate;
        this.generators[GeneratorType.SampleModes] = LoopMode.Loop;
    }
}

describe('A10 gaps — loop seam, degenerate loops, sampleModes bits', () => {
    it('[SPEC-1000] linear interpolation wraps to dwStartloop at the seam (no click when post-loop data differs)', () => {
        // FluidSynth fluid_rvoice_dsp.cpp:240 and SpessaSynth wavetable_oscillator.ts:75 use the loop-start point
        // as the 2nd interpolation point of the last loop sample. A sine of period 100 then has no step larger
        // than level × 2π × inc / 100 (the bound REQ-A10-12 meets when the post-loop data is equivalent).
        const rates: Array<number> = [32000, 48000, 37000];
        for (const loopAtEnd of [false, true]) {
            for (const rate of rates) {
                const l = A10Gap.render(A10Gap.seamBank(rate, loopAtEnd), 30000)[0];
                const level = A10Gap.peak(l, 2000, 4000);
                const bound = (level * 2 * Math.PI * (rate / A10Gap.Rate)) / 100;
                expect(A10Gap.maxStep(l, 2000, 29000)).toBeLessThan(bound * 1.001);
            }
        }
    });

    it('[SPEC-1000] cubic interpolation uses wrapped neighbours (dwEndloop−1 before, dwStartloop/+1 after the seam)', () => {
        // FluidSynth fluid_rvoice_dsp.cpp:350/361-362 (4th-order) wraps both sides once the voice has looped.
        const data = Sf2Builder.sine(3216, 100);
        for (let i = 3208; i < 3216; i++) {
            data[i] = 0;
        }
        for (let i = 0; i < 8; i++) {
            data[i] = 0;
        }
        const incs: Array<number> = [32000, 48000, 37000];
        for (const rate of incs) {
            const osc = new Oscillator();
            osc.interpolationMode = InterpolationMode.Cubic;
            osc.setup(new A10GapRegion(data, 3216, 8, 3208, rate), A10Gap.Rate);
            osc.setPitch(6000);
            let prev = osc.nextSample();
            let maxStep = 0;
            for (let i = 0; i < 30000; i++) {
                const v = osc.nextSample();
                if (i > 4000) {
                    maxStep = Math.max(maxStep, Math.abs(v - prev));
                }
                prev = v;
            }
            const bound = (0.5 * 2 * Math.PI * (rate / A10Gap.Rate)) / 100;
            expect(maxStep).toBeLessThan(bound * 1.01);
        }
    });

    it('[SPEC-1001] a zero-length loop (dwStartloop == dwEndloop) plays the sample unlooped to dwEnd', () => {
        // FluidSynth fluid_sfont.c:857-873 keeps such samples, fluid_rvoice.c:212 then plays them unlooped;
        // SpessaSynth note_on.ts:324-330 disables the loop. Last frame of a 2000-point sample at inc 1 = 1999.
        const loopPoints: Array<number> = [8, 500, 1500];
        for (const mode of [1, 3]) {
            for (const p of loopPoints) {
                const b = new Sf2Builder();
                const s = b.addSample({ data: Sf2Builder.constant(2000, 16384), loopStart: p, loopEnd: p });
                b.addSimplePreset('ZeroLoop', 0, 0, s).gen(54, mode);
                const l = A10Gap.render(b.toArrayBuffer(), 8000)[0];
                expect(A10Gap.lastNonZero(l)).toBe(1999);
            }
        }
    });

    it('[SPEC-1003] sampleModes loop type comes from the two LS bits (5 → loop, 7 → loop until release, 6 → no loop)', () => {
        // SF2 §8.1.2 gen 54 p.36: "The two LS bits of the value indicate the type of loop in the sample".
        const values: Array<number> = [5, 7, 6, 9];
        const loops: Array<boolean> = [true, true, false, true];
        for (let i = 0; i < values.length; i++) {
            expect((values[i] & 3) === 1 || (values[i] & 3) === 3).toBe(loops[i]);
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.constant(2000, 16384) });
            b.addSimplePreset('Bits', 0, 0, s).gen(54, values[i]);
            const l = A10Gap.render(b.toArrayBuffer(), 8000)[0];
            expect(A10Gap.lastNonZero(l)).toBe(loops[i] ? 7999 : 1999);
        }
    });

    it('linear seam value: the last half step before loopEnd blends towards dwStartloop, in nextSample and render', () => {
        // Points 0..5 = 0,100,..,500; loop [1,4) at increment 0.5. At position 3.5: (300 + 100) / 2 = 200.
        const data = Int16Array.from([0, 100, 200, 300, 400, 500]);
        const expected: Array<number> = [0, 50, 100, 150, 200, 250, 300, 200, 100, 150, 200];
        for (const useBlock of [false, true]) {
            const osc = new Oscillator();
            osc.setup(new A10GapRegion(data, 5, 1, 4, 22050), A10Gap.Rate);
            osc.setPitch(6000);
            const out = new Float64Array(expected.length);
            if (useBlock) {
                const pitch = new Float64Array(1);
                pitch[0] = 6000;
                osc.render(out, pitch, expected.length, false);
            } else {
                for (let i = 0; i < expected.length; i++) {
                    out[i] = osc.nextSample();
                }
            }
            for (let i = 0; i < expected.length; i++) {
                expect(out[i] * 32768).toBeCloseTo(expected[i], 6);
            }
        }
    });

    it('cubic seam value: taps beyond loopEnd come from dwStartloop', () => {
        // Catmull-Rom at t = 0.5 with taps (250, 300, 100, 250) = 193.75 (taps 400/500 after loopEnd would give 350).
        const data = Int16Array.from([0, 100, 250, 300, 400, 500]);
        const osc = new Oscillator();
        osc.interpolationMode = InterpolationMode.Cubic;
        osc.setup(new A10GapRegion(data, 5, 1, 4, 22050), A10Gap.Rate);
        osc.setPitch(6000);
        let v = 0;
        for (let i = 0; i < 8; i++) {
            v = osc.nextSample();
        }
        expect(v * 32768).toBeCloseTo(193.75, 6);
    });

    it('a one-point loop plays unlooped; loop modes 0 and 2 never loop', () => {
        for (const mode of [0, 2, 4, 8]) {
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.constant(2000, 16384), loopStart: 100, loopEnd: 1900 });
            b.addSimplePreset('NoLoop', 0, 0, s).gen(54, mode);
            const l = A10Gap.render(b.toArrayBuffer(), 8000)[0];
            expect(A10Gap.lastNonZero(l)).toBe(1999);
        }
    });
});

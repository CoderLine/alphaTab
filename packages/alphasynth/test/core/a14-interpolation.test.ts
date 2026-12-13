import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, InterpolationMode, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Oscillator } from '@coderline/alphasynth/core/synthesis/Oscillator';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { describe, expect, it } from 'vitest';

/** @internal */
class A14Gap {
    static readonly Rate: number = 44100;

    /** Least-squares sine fit at `hz`; returns the residual power relative to the signal power, in dB. */
    static residualDb(x: Float32Array, hz: number, from: number, to: number): number {
        let ss = 0;
        let cc = 0;
        let sc = 0;
        let xs = 0;
        let xc = 0;
        const w = (2 * Math.PI * hz) / A14Gap.Rate;
        for (let i = from; i < to; i++) {
            const s = Math.sin(w * i);
            const c = Math.cos(w * i);
            ss += s * s;
            cc += c * c;
            sc += s * c;
            xs += x[i] * s;
            xc += x[i] * c;
        }
        const det = ss * cc - sc * sc;
        const a = (xs * cc - xc * sc) / det;
        const b = (xc * ss - xs * sc) / det;
        let res = 0;
        let sig = 0;
        for (let i = from; i < to; i++) {
            const e = x[i] - (a * Math.sin(w * i) + b * Math.cos(w * i));
            res += e * e;
            sig += x[i] * x[i];
        }
        return 10 * Math.log10(res / sig);
    }
}

/** @internal */
class A14InterpSampleData implements ISampleData {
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
class A14InterpRegion implements IRegion {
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
    readonly sampleRate: number = 22050;
    readonly rootKey: number = 60;
    readonly pitchCorrection: number = 0;
    constructor(data: Int16Array, loopStart: number, loopEnd: number, loop: boolean) {
        this.sampleData = new A14InterpSampleData(data);
        this.sampleEnd = data.length - 1;
        this.dataEnd = this.sampleEnd;
        this.loopStart = loopStart;
        this.loopEnd = loopEnd;
        this.generators[GeneratorType.SampleModes] = loop ? LoopMode.Loop : LoopMode.NoLoop;
    }
}

describe('A14 sample interpolation modes', () => {
    it('[SPEC-1404] cubic interpolation of a 24-samples-per-period sine played 3.4 octaves up is cleaner than -60 dB (README #19 / interpolation test #1)', () => {
        // Pitch ratio 2^(21/12) is non-integral, so the output sine carries pure interpolation error.
        const bank = AuditRender.buildBank({
            data: AuditRender.sine(2400, 24, 16384),
            sampleRate: 44100,
            loopStart: 240,
            loopEnd: 2160
        });
        const hz = (44100 / 24) * Math.pow(2, 21 / 12);
        const best = (mode: InterpolationMode): number => {
            const r = AuditRender.renderNote(bank, {
                key: 90,
                holdSeconds: 0.5,
                releaseSeconds: 0.05,
                interpolation: mode
            });
            let top = -1000;
            for (let d = -0.5; d <= 0.5; d += 0.02) {
                top = Math.max(top, -A14Gap.residualDb(r.left, hz + d, 4000, 20000));
            }
            return top;
        };
        // Independent measurement: linear ~ 51.8 dB below the line, 4-point cubic ~ 75 dB.
        expect(best(InterpolationMode.Cubic)).toBeGreaterThan(60);
        expect(best(InterpolationMode.Linear)).toBeLessThan(55);
        expect(best(InterpolationMode.Linear)).toBeGreaterThan(48);
    });

    it('[PERF-100] cubic block render equals per-sample nextSample, looped and unlooped, constant and per-sample pitch', () => {
        const data = new Int16Array(400);
        for (let i = 0; i < data.length; i++) {
            data[i] = Math.round(12000 * Math.sin(i * 0.37) + 4000 * Math.sin(i * 1.9));
        }
        for (const loop of [false, true]) {
            for (const perSample of [false, true]) {
                const region = new A14InterpRegion(data, 40, 360, loop);
                const block = new Oscillator();
                block.interpolationMode = InterpolationMode.Cubic;
                block.setup(region, 44100);
                const single = new Oscillator();
                single.interpolationMode = InterpolationMode.Cubic;
                single.setup(region, 44100);
                const frames: int32 = 3000;
                const pitch = new Float64Array(frames);
                for (let i = 0; i < frames; i++) {
                    pitch[i] = perSample ? 6000 + 1500 * Math.sin(i * 0.01) : 7300;
                }
                const out = new Float64Array(frames);
                for (let start = 0; start < frames; start += 64) {
                    const n: int32 = Math.min(64, frames - start);
                    const chunk = new Float64Array(n);
                    block.render(chunk, perSample ? pitch.subarray(start, start + n) : pitch, n, perSample);
                    out.set(chunk, start);
                }
                for (let i = 0; i < frames; i++) {
                    single.setPitch(pitch[perSample ? i : 0]);
                    expect(out[i]).toBe(single.nextSample());
                }
            }
        }
    });
});

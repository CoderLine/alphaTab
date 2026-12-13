import { driveAmp, equalize } from 'src/sources/Drive';
import type { EqBand } from 'src/sources/Model';
import type { Audio } from 'src/sources/Prepare';
import { describe, expect, it } from 'vitest';

const Rate = 48000;

function sine(hz: number, amplitude: number, seconds: number): Audio {
    const x = new Float32Array(Math.round(seconds * Rate));
    for (let i = 0; i < x.length; i++) {
        x[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / Rate);
    }
    return { sampleRate: Rate, channels: [x] };
}

/** Amplitude of `hz` in the second half of `x` (past the filters' settling). */
function amplitudeAt(x: Float32Array, hz: number): number {
    let re = 0;
    let im = 0;
    const from = Math.floor(x.length / 2);
    for (let i = from; i < x.length; i++) {
        re += x[i] * Math.cos((2 * Math.PI * hz * i) / Rate);
        im += x[i] * Math.sin((2 * Math.PI * hz * i) / Rate);
    }
    return (2 * Math.hypot(re, im)) / (x.length - from);
}

describe('driveAmp', () => {
    it('adds odd harmonics with the drive and even harmonics with the bias', () => {
        const input = sine(220, 0.5, 0.5);
        const ratio = (audio: Audio, h: number): number =>
            amplitudeAt(audio.channels[0], 220 * h) / amplitudeAt(audio.channels[0], 220);
        const clean = driveAmp(input, { gainDb: -30 });
        const driven = driveAmp(input, { gainDb: 12 });
        const biased = driveAmp(input, { gainDb: 12, bias: 0.3 });
        expect(ratio(clean, 3)).toBeLessThan(0.002);
        expect(ratio(driven, 3)).toBeGreaterThan(0.05);
        expect(ratio(driven, 2)).toBeLessThan(0.005);
        expect(ratio(biased, 2)).toBeGreaterThan(0.02);
    });

    it('rolls off above the cabinet and leaves no DC', () => {
        const mid = driveAmp(sine(1000, 0.5, 0.5), { gainDb: -30 });
        const high = driveAmp(sine(10000, 0.5, 0.5), { gainDb: -30 });
        const db = 20 * Math.log10(amplitudeAt(high.channels[0], 10000) / amplitudeAt(mid.channels[0], 1000));
        expect(db).toBeLessThan(-6);
        expect(db).toBeGreaterThan(-15);
        const biased = driveAmp(sine(220, 0.5, 0.5), { gainDb: 12, bias: 0.3 }).channels[0];
        let mean = 0;
        for (let i = biased.length / 2; i < biased.length; i++) {
            mean += biased[i] / (biased.length / 2);
        }
        expect(Math.abs(mean)).toBeLessThan(1e-3);
    });

    it('is deterministic and keeps rate and length', () => {
        const input = sine(330, 0.4, 0.2);
        const a = driveAmp(input, { gainDb: 10, bias: 0.15 });
        const b = driveAmp(input, { gainDb: 10, bias: 0.15 });
        expect(a.sampleRate).toBe(Rate);
        expect(a.channels[0].length).toBe(input.channels[0].length);
        expect(a.channels[0]).toEqual(b.channels[0]);
    });
});

describe('equalize', () => {
    const gainDb = (bands: Array<EqBand>, hz: number): number => {
        const input = sine(hz, 0.25, 0.5);
        const out = equalize(input, bands);
        return 20 * Math.log10(amplitudeAt(out.channels[0], hz) / amplitudeAt(input.channels[0], hz));
    };

    it('shapes the response of each band kind', () => {
        const shelf: Array<EqBand> = [{ kind: 'highShelf', hz: 5000, gainDb: 10 }];
        expect(gainDb(shelf, 300)).toBeCloseTo(0, 0);
        expect(gainDb(shelf, 5000)).toBeCloseTo(5, 0);
        expect(gainDb(shelf, 16000)).toBeGreaterThan(9);
        const low: Array<EqBand> = [{ kind: 'lowShelf', hz: 100, gainDb: -6 }];
        expect(gainDb(low, 30)).toBeLessThan(-5);
        expect(gainDb(low, 2000)).toBeCloseTo(0, 0);
        const highpass: Array<EqBand> = [{ kind: 'highpass', hz: 100 }];
        expect(gainDb(highpass, 100)).toBeCloseTo(-3, 0);
        expect(gainDb(highpass, 50)).toBeLessThan(-11);
        expect(gainDb(highpass, 2000)).toBeCloseTo(0, 1);
        expect(gainDb([{ kind: 'peak', hz: 3000, q: 1, gainDb: 6 }], 3000)).toBeCloseTo(6, 1);
    });

    it('applies the bands in order to every channel and keeps rate and length', () => {
        const left = sine(1000, 0.3, 0.1).channels[0];
        const input: Audio = { sampleRate: Rate, channels: [left, left.map(v => -v)] };
        const out = equalize(input, [
            { kind: 'highpass', hz: 90 },
            { kind: 'highShelf', hz: 5000, gainDb: 8 }
        ]);
        expect(out.sampleRate).toBe(Rate);
        expect(out.channels.map(c => c.length)).toEqual([left.length, left.length]);
        out.channels[0].forEach((v, i) => {
            expect(out.channels[1][i]).toBeCloseTo(-v, 6);
        });
        expect(equalize(input, []).channels[0]).toEqual(left);
    });
});

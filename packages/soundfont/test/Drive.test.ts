import { driveAmp } from 'src/sources/Drive';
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
        expect(db).toBeLessThan(-18);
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

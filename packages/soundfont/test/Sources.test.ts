import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import {
    familySends,
    filterCents,
    loopEnvelope,
    noteKey,
    PilotOutputs,
    presetLayers,
    splitKeyboard,
    timecents
} from 'src/manifests/pilot/Shared';
import { FetchError, fetchSource, loadPartData, savePartData } from 'src/sources/Fetch';
import {
    findLoop,
    flattenLoop,
    loopLevelJumpDb,
    measureCents,
    measureLevelSlope,
    playedJunctionError
} from 'src/sources/Loop';
import type { CompressSpec, MasterSpec, PartData } from 'src/sources/Model';
import {
    compressDynamics,
    crossfadeLoop,
    decodeSource,
    deriveMaster,
    detectOnset,
    segmentCorrelation,
    wav24
} from 'src/sources/Prepare';
import { prepareSources } from 'src/sources/Sources';
import { removeDir, tempDir } from 'test/Fixtures';
import { describe, expect, it } from 'vitest';

function sine(hz: number, rate: number, frames: number): Float32Array {
    const x = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
        x[i] = 0.5 * Math.sin((2 * Math.PI * hz * i) / rate + 0.5);
    }
    return x;
}

describe('fetchSource', () => {
    it('records the sha256 on first fetch, reuses the cache and rejects a changed file', () => {
        const dir = tempDir('fetch');
        try {
            const data: PartData = { sha256: {}, masters: {} };
            let calls = 0;
            const download = (_url: string, dest: string): void => {
                calls++;
                writeFileSync(dest, 'payload');
            };
            const spec = { url: 'https://example.org/a.wav', path: 'src/a.wav' };
            const first = fetchSource(spec, dir, data, download);
            expect(first.downloaded).toBe(true);
            expect(data.sha256[spec.url]).toBe(first.sha256);
            const again = fetchSource(spec, dir, data, download);
            expect(again.downloaded).toBe(false);
            expect(calls).toBe(1);
            writeFileSync(join(dir, spec.path), 'tampered');
            expect(() => fetchSource(spec, dir, data, download)).toThrow(FetchError);
        } finally {
            removeDir(dir);
        }
    });

    it('writes part data with sorted keys', () => {
        const dir = tempDir('partdata');
        try {
            const path = join(dir, 'data.json');
            savePartData(path, { sha256: { b: '2', a: '1' }, masters: { z: { start: 3 }, y: { start: 1 } } });
            const text = readFileSync(path, 'utf8');
            expect(text.indexOf('"a"')).toBeLessThan(text.indexOf('"b"'));
            expect(text.indexOf('"y"')).toBeLessThan(text.indexOf('"z"'));
            expect(loadPartData(path).masters.z.start).toBe(3);
            expect(loadPartData(join(dir, 'missing.json'))).toEqual({ sha256: {}, masters: {} });
        } finally {
            removeDir(dir);
        }
    });
});

describe('deriveMaster', () => {
    const spec: MasterSpec = {
        file: 'x.wav',
        from: { url: 'u', path: 'p' },
        length: 100,
        fadeInFrames: 10,
        fadeOutFrames: 20
    };

    it('trims, removes DC and fades', () => {
        const left = new Float32Array(300).fill(0.25);
        const right = new Float32Array(300).fill(-0.25);
        const m = deriveMaster({ sampleRate: 1000, channels: [left, right] }, spec, 50);
        expect(m.channels.length).toBe(2);
        expect(m.channels[0].length).toBe(100);
        expect(Math.max(...m.channels[0].map(Math.abs))).toBeLessThan(1e-6);
    });

    it('downmixes, applies gain and linear fades', () => {
        const ramp = new Float32Array(200).map((_, i) => (i % 2 === 0 ? 0.1 : -0.1));
        const m = deriveMaster({ sampleRate: 1000, channels: [ramp, ramp] }, { ...spec, mono: true, gainDb: 6 }, 0);
        expect(m.channels.length).toBe(1);
        expect(m.channels[0][0]).toBe(0);
        expect(Math.abs(m.channels[0][50])).toBeCloseTo(0.1 * 10 ** (6 / 20), 5);
        expect(m.channels[0][99]).toBe(-0);
    });

    it('detects the onset at the first frame above the threshold', () => {
        const x = new Float32Array(100);
        x[40] = 0.01;
        expect(detectOnset([x], -50)).toBe(40);
        expect(detectOnset([x], -30)).toBe(0);
    });

    it('writes a 24-bit WAV', () => {
        const bytes = wav24({ sampleRate: 48000, channels: [new Float32Array([0, 1, -1])] });
        const v = new DataView(bytes.buffer);
        expect(v.getUint16(34, true)).toBe(24);
        expect(v.getUint32(40, true)).toBe(9);
        expect([bytes[47], bytes[48], bytes[49]]).toEqual([0xff, 0xff, 0x7f]);
        expect([bytes[50], bytes[51], bytes[52]]).toEqual([0x00, 0x00, 0x80]);
    });
});

describe('compressDynamics', () => {
    const rate = 44100;
    const spec: CompressSpec = { thresholdDb: -20, ratio: 8, kneeDb: 6, attackMs: 2, releaseMs: 40, lookaheadMs: 3 };

    /** A struck-drum stand-in: a 70 Hz tone decaying with a 50 ms time constant. */
    function hit(): Float32Array {
        const x = new Float32Array(Math.round(0.4 * rate));
        for (let i = 0; i < x.length; i++) {
            x[i] = 0.9 * Math.exp(-i / rate / 0.05) * Math.sin((2 * Math.PI * 70 * i) / rate);
        }
        return x;
    }

    function peak(x: Float32Array): number {
        return x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
    }

    function crestDb(x: Float32Array): number {
        const n = Math.round(0.2 * rate);
        let sum = 0;
        for (let i = 0; i < n; i++) {
            sum += x[i] * x[i];
        }
        return 20 * Math.log10(peak(x) / Math.sqrt(sum / n));
    }

    /** Harmonics 2-10 against the fundamental over 10-60 ms, Hann-windowed. */
    function thdDb(x: Float32Array, hz: number): number {
        const a = Math.round(0.01 * rate);
        const b = Math.round(0.06 * rate);
        const power = (f: number): number => {
            let re = 0;
            let im = 0;
            for (let i = a; i < b; i++) {
                const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a));
                re += x[i] * w * Math.cos((2 * Math.PI * f * i) / rate);
                im += x[i] * w * Math.sin((2 * Math.PI * f * i) / rate);
            }
            return re * re + im * im;
        };
        let harmonics = 0;
        for (let k = 2; k <= 10; k++) {
            harmonics += power(k * hz);
        }
        return 10 * Math.log10(harmonics / power(hz));
    }

    it('lowers the crest factor of a decaying hit without distorting it', () => {
        const dry = hit();
        const wet = dry.slice();
        compressDynamics({ sampleRate: rate, channels: [wet] }, spec);
        expect(crestDb(dry) - crestDb(wet)).toBeGreaterThan(2);
        expect(thdDb(wet, 70)).toBeLessThan(-30);
    });

    it('acts relative to the peak, so a quieter copy is shaped alike', () => {
        const loud = hit();
        const quiet = loud.map(v => v * 0.1);
        compressDynamics({ sampleRate: rate, channels: [loud] }, spec);
        compressDynamics({ sampleRate: rate, channels: [quiet] }, spec);
        for (const i of [100, 2000, 8000]) {
            expect(quiet[i]).toBeCloseTo(loud[i] * 0.1, 6);
        }
    });

    it('applies one gain to all channels and recovers fully below the threshold', () => {
        const left = hit();
        const right = left.map(v => -0.5 * v);
        compressDynamics({ sampleRate: rate, channels: [left, right] }, spec);
        expect(right[3000]).toBeCloseTo(-0.5 * left[3000], 6);
        const spikeThenQuiet = new Float32Array(20000).fill(0.01);
        spikeThenQuiet.fill(1, 0, 100);
        compressDynamics({ sampleRate: rate, channels: [spikeThenQuiet] }, spec);
        expect(spikeThenQuiet[50]).toBeLessThan(0.5);
        expect(spikeThenQuiet[19999]).toBeCloseTo(0.01, 6);
    });

    it('runs in deriveMaster before the fades', () => {
        const source = { sampleRate: rate, channels: [hit()] };
        const base: MasterSpec = { file: 'x.wav', from: { url: 'u', path: 'p' }, length: 4000, fadeOutFrames: 1000 };
        const m = deriveMaster(source, { ...base, compress: spec }, 0);
        const kept = source.channels[0].slice(0, 4000);
        const mean = kept.reduce((a, v) => a + v, 0) / kept.length;
        const expected = { sampleRate: rate, channels: [kept.map(v => v - mean)] };
        compressDynamics(expected, spec);
        expect(m.channels[0][1000]).toBeCloseTo(expected.channels[0][1000], 5);
        expect(m.channels[0][3999]).toBe(0);
    });
});

describe('findLoop', () => {
    it('loops a periodic signal over whole periods with a near-perfect junction', () => {
        const rate = 44100;
        const x = sine(441, rate, rate);
        const loop = findLoop([x], { from: 10000, to: 40000, minLength: 4000, maxLength: 8000 })!;
        expect(loop).not.toBeNull();
        expect(loop.error).toBeLessThan(1e-4);
        expect((loop.end - loop.start) % 100).toBe(0);
        expect(findLoop([x], { from: 10000, to: 12000, minLength: 4000, maxLength: 8000 })).toBeNull();
    });

    it('is deterministic', () => {
        const x = sine(123.4, 44100, 44100);
        const s = { from: 5000, to: 40000, minLength: 3000, maxLength: 9000 };
        expect(findLoop([x], s)).toEqual(findLoop([x], s));
    });
});

describe('crossfadeLoop', () => {
    it('makes a mismatched junction seamless and repeats the loop start after the end', () => {
        const rate = 44100;
        const x = sine(441, rate, 20000);
        const start = 5000;
        const end = 15050;
        const audio = { sampleRate: rate, channels: [x] };
        expect(playedJunctionError(audio.channels, start, end)).toBeGreaterThan(0.1);
        expect(crossfadeLoop(audio, start, end, { seconds: 0.05 })).toBe(2205);
        expect(playedJunctionError(audio.channels, start, end)).toBeLessThan(0.01);
        expect(x[end - 1]).toBe(x[start - 1]);
        expect(x[end + 7]).toBe(x[start + 7]);
    });

    it('clamps to the frames before the loop start and is deterministic', () => {
        const make = () => ({ sampleRate: 1000, channels: [sine(10, 1000, 3000)] });
        const a = make();
        const b = make();
        expect(crossfadeLoop(a, 100, 2000, { seconds: 1, curve: 'auto' })).toBe(100);
        crossfadeLoop(b, 100, 2000, { seconds: 1, curve: 'auto' });
        expect(a.channels[0]).toEqual(b.channels[0]);
    });

    it('measures the correlation of the crossfaded segments', () => {
        const audio = { sampleRate: 1000, channels: [sine(10, 1000, 3000)] };
        expect(segmentCorrelation(audio, 1000, 2000, 500)).toBeCloseTo(1, 5);
        expect(segmentCorrelation(audio, 1000, 1050, 500)).toBeCloseTo(-1, 2);
    });
});

describe('measureCents', () => {
    it('measures a detuned sine', () => {
        const rate = 44100;
        const hz = 220 * 2 ** (15 / 1200);
        expect(measureCents(sine(hz, rate, rate), rate, 1000, 30000, 220)).toBeCloseTo(15, 0);
    });
});

describe('pilot helpers', () => {
    it('maps note names and splits the keyboard at midpoints', () => {
        expect(noteKey('A0')).toBe(21);
        expect(noteKey('D#1')).toBe(27);
        expect(noteKey('e2', 48)).toBe(28);
        expect(noteKey('C3', 72)).toBe(60);
        expect(splitKeyboard([21, 24, 27])).toEqual([
            [0, 22],
            [23, 25],
            [26, 127]
        ]);
    });

    it('doubles a preset zone into a detuned, panned pair 3 dB down each', () => {
        expect(presetLayers('a')).toEqual([{ instrument: 'a' }]);
        const pair = presetLayers('a', { cents: 5, pan: 80 }, { generators: { [GeneratorType.CoarseTune]: 12 } });
        expect(pair.map(z => z.generators)).toEqual([
            {
                [GeneratorType.CoarseTune]: 12,
                [GeneratorType.FineTune]: -5,
                [GeneratorType.Pan]: -80,
                [GeneratorType.InitialAttenuation]: 30
            },
            {
                [GeneratorType.CoarseTune]: 12,
                [GeneratorType.FineTune]: 5,
                [GeneratorType.Pan]: 80,
                [GeneratorType.InitialAttenuation]: 30
            }
        ]);
        expect(pair.every(z => z.instrument === 'a')).toBe(true);
    });

    it('converts cutoffs and family sends to generator units', () => {
        expect(filterCents(8.176)).toBe(0);
        expect(filterCents(8.176 * 2 ** 10)).toBe(12000);
        expect(familySends('piano')).toEqual({
            [GeneratorType.ReverbEffectsSend]: 70,
            [GeneratorType.ChorusEffectsSend]: 0
        });
    });
});

describe('prepareSources', () => {
    it('applies the master equaliser before writing the master', () => {
        const dir = tempDir('prepare-eq');
        try {
            const rate = 48000;
            const tone = (hz: number): Float32Array => sine(hz, rate, rate / 2);
            const low = tone(50);
            const high = tone(2000);
            const mixed = low.map((v, i) => 0.5 * (v + high[i]));
            const url = 'https://example.org/eq.wav';
            const masters: Array<MasterSpec> = [
                { file: 'plain.wav', from: { url, path: 'eq.wav' }, start: 0, length: rate / 2, fadeOutFrames: 0 },
                {
                    file: 'eq.wav',
                    from: { url, path: 'eq.wav' },
                    start: 0,
                    length: rate / 2,
                    fadeOutFrames: 0,
                    eq: [{ kind: 'highpass', hz: 300 }]
                }
            ];
            prepareSources(
                {
                    name: 'eq',
                    outputs: PilotOutputs,
                    parts: [{ sources: { dataFile: join(dir, 'data.json'), masters } }]
                },
                {
                    sourcesDir: join(dir, 'sources'),
                    mastersRoot: join(dir, 'masters'),
                    analyze: false,
                    download: (_url, dest) => writeFileSync(dest, wav24({ sampleRate: rate, channels: [mixed] }))
                }
            );
            const energy = (file: string, hz: number): number => {
                const x = decodeSource(join(dir, 'masters', file)).channels[0];
                let re = 0;
                let im = 0;
                for (let i = x.length / 2; i < x.length; i++) {
                    re += x[i] * Math.cos((2 * Math.PI * hz * i) / rate);
                    im += x[i] * Math.sin((2 * Math.PI * hz * i) / rate);
                }
                return Math.hypot(re, im);
            };
            const lowDb = 20 * Math.log10(energy('eq.wav', 50) / energy('plain.wav', 50));
            const highDb = 20 * Math.log10(energy('eq.wav', 2000) / energy('plain.wav', 2000));
            expect(lowDb).toBeLessThan(-30);
            expect(Math.abs(highDb)).toBeLessThan(0.5);
        } finally {
            removeDir(dir);
        }
    });
});

describe('flattenLoop', () => {
    const rate = 8000;
    /** A 400 Hz tone decaying at 10 dB/s. */
    const decaying = (): Float32Array => {
        const x = sine(400, rate, 2 * rate);
        for (let i = 0; i < x.length; i++) {
            x[i] *= 10 ** ((-10 * i) / rate / 20);
        }
        return x;
    };

    it('measures the decay rate and removes the level jump at the repeat', () => {
        const x = decaying();
        expect(measureLevelSlope([x], rate, 0, x.length)).toBeCloseTo(-10, 0);
        const start = rate / 2;
        const end = rate + rate / 2;
        expect(loopLevelJumpDb([x], rate, start, end)).toBeCloseTo(10, 0);
        flattenLoop([x], rate, start, end);
        expect(Math.abs(loopLevelJumpDb([x], rate, start, end))).toBeLessThan(0.3);
    });

    it('keeps the frames before the flattened region', () => {
        const x = decaying();
        const y = x.slice();
        flattenLoop([y], rate, rate / 2, rate);
        for (let i = 0; i < rate / 2; i++) {
            expect(y[i]).toBe(x[i]);
        }
    });

    it('hands the decay to the volume envelope from the start of the flattened region', () => {
        const env = loopEnvelope(
            { start: 0, loop: { start: 48000, end: 60000, error: 0 }, loopSlopeDb: -5 },
            48000,
            0.1
        );
        expect(env[GeneratorType.HoldVolEnv]).toBe(timecents(0.9));
        expect(env[GeneratorType.DecayVolEnv]).toBe(timecents(20));
        expect(env[GeneratorType.KeynumToVolEnvDecay]).toBe(0);
        expect(loopEnvelope({ start: 0 }, 48000, 0.1)).toEqual({});
    });
});

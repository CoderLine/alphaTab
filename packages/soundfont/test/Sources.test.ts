import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { noteKey, splitKeyboard } from 'src/manifests/pilot/Shared';
import { FetchError, fetchSource, loadPartData, savePartData } from 'src/sources/Fetch';
import { findLoop, measureCents } from 'src/sources/Loop';
import type { MasterSpec, PartData } from 'src/sources/Model';
import { deriveMaster, detectOnset, wav24 } from 'src/sources/Prepare';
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
});

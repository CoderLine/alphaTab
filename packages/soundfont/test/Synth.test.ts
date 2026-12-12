import { readFileSync } from 'node:fs';
import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import { buildOutput } from 'src/build/BuildBank';
import { OctaveRoots, rootSplits } from 'src/gen/KeySplits';
import { generateWave } from 'src/gen/Waveforms';
import { leadPhrase } from 'src/listen/Phrases';
import { type BankManifest, type GeneratedSampleSpec, OutputNames, type WaveSpec } from 'src/manifest/Model';
import { Lead2Sawtooth } from 'src/manifests/pilot/Lead2Sawtooth';
import { Pad2Warm } from 'src/manifests/pilot/Pad2Warm';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { signalStats } from 'src/measure/Phrase';
import { options, removeDir, tempDir, writeRegister } from 'test/Fixtures';
import { describe, expect, it } from 'vitest';

const stack: WaveSpec = {
    shape: 'saw',
    rootKey: 48,
    maxKey: 55,
    stack: {
        voices: [
            { shape: 'saw', cents: 7, level: 0.8, phase: 0.3 },
            { shape: 'pulse', duty: 0.4, cents: -6, level: 0.6, phase: 0.6 }
        ],
        loopSeconds: 0.5
    }
};

describe('wave stacks', () => {
    it('loop seamlessly: the margins repeat the other end of the loop', () => {
        const w = generateWave(stack, 22050);
        const { start, end } = w.loop!;
        expect(end - start).toBe(Math.round(0.5 * 22050));
        for (let j = -start; j < w.pcm.length - end; j++) {
            expect(Math.abs(w.pcm[end + j] - w.pcm[start + j])).toBeLessThanOrEqual(1);
        }
    });

    it('detune every voice by whole cycles per loop, never to zero', () => {
        const w = generateWave(stack, 44100);
        expect(w.voiceCents.length).toBe(2);
        expect(w.voiceCents[0]).toBeGreaterThan(0);
        expect(w.voiceCents[1]).toBeLessThan(0);
        const tiny = generateWave(
            { ...stack, stack: { voices: [{ shape: 'saw', cents: 1 }], loopSeconds: 0.05 } },
            44100
        );
        expect(tiny.voiceCents[0]).toBeGreaterThan(1);
    });

    it('keep the partials below the band limit of the highest key', () => {
        const rate = 44100;
        const w = generateWave(stack, rate);
        const rootHz = 440 * Math.pow(2, (w.rootKey - w.pitchCorrection / 100 - 69) / 12);
        const ratio = Math.pow(2, (stack.maxKey - stack.rootKey) / 12);
        expect(w.harmonics * rootHz).toBeLessThanOrEqual(Math.min(0.45 * rate, 20000 / ratio) + 1);
        expect((w.harmonics + 1) * rootHz).toBeGreaterThan(Math.min(0.45 * rate, 20000 / ratio) * 0.95);
    });

    it('reject an unlooped stack', () => {
        expect(() => generateWave({ ...stack, seconds: 1 }, 22050)).toThrow(/always looped/);
    });

    it('leave plain waves without voices', () => {
        expect(generateWave({ shape: 'saw', rootKey: 60, maxKey: 72 }, 22050).voiceCents).toEqual([]);
    });
});

describe('root splits', () => {
    it('cover every key once, octave roots from 6 below to 5 above', () => {
        const splits = rootSplits(OctaveRoots);
        let next = 0;
        for (const s of splits) {
            expect(s.keyRange[0]).toBe(next);
            next = s.keyRange[1] + 1;
            expect(s.maxKey).toBe(Math.min(127, s.keyRange[1] + 2));
        }
        expect(next).toBe(128);
        expect(splits[3]).toEqual({ rootKey: 60, keyRange: [54, 65], maxKey: 67 });
    });
});

const synthManifest: BankManifest = {
    name: 'pilot synth test',
    outputs: { small: { sampleRate: 22050, quality: 3 }, medium: { sampleRate: 44100, quality: 6 } },
    parts: [Lead2Sawtooth, Pad2Warm]
};

describe('pilot synth programs 81 and 89', () => {
    it('use own-work generated samples only, two zones per key', () => {
        for (const part of [Lead2Sawtooth, Pad2Warm]) {
            expect(part.samples!.every(s => (s as GeneratedSampleSpec).wave !== undefined)).toBe(true);
            expect(part.instruments![0].zones.length).toBe(2 * OctaveRoots.length);
        }
        const pans = Pad2Warm.instruments![0].zones.map(z => z.generators![GeneratorType.Pan]);
        expect(new Set(pans)).toEqual(new Set([-400, 400]));
    });

    it('build both outputs within the Tier 1 budget and play audibly', () => {
        const dir = tempDir('pilot-synth');
        try {
            for (const output of OutputNames) {
                const r = buildOutput({
                    ...options(synthManifest, output, dir, writeRegister(dir, [])),
                    fluidSynth: false
                });
                expect(r.budget.violations).toEqual([]);
                expect(r.budget.presets.map(p => p.program).sort()).toEqual([81, 89]);
                for (const p of r.budget.presets) {
                    expect(p.budgetClass).toBe('tier1');
                    expect(p.decodedBytes).toBeLessThanOrEqual(p.limit);
                }
                const engine = new AlphaSynthEngine(new Uint8Array(readFileSync(r.sf3Path)), 44100, false);
                const song = engine.renderSong(leadPhrase(81), true, 1);
                expect(song.nanSamples).toBe(0);
                expect(signalStats(song.samples).rmsDb).toBeGreaterThan(-50);
            }
        } finally {
            removeDir(dir);
        }
    });
});

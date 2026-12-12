import { readFileSync } from 'node:fs';
import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import { Budgets, decodedBytes } from 'src/build/Budget';
import { buildOutput } from 'src/build/BuildBank';
import { OwnWorkSource } from 'src/build/Register';
import { formantGain, generateWave } from 'src/gen/Waveforms';
import { vowelFormants } from 'src/gen/Vowels';
import { voicePhrase } from 'src/listen/Phrases';
import { type BankManifest, type GeneratedSampleSpec, OutputNames } from 'src/manifest/Model';
import { ChoirAahsPart } from 'src/manifests/pilot/ChoirAahs';
import { PilotOutputs } from 'src/manifests/pilot/Shared';
import { VoiceOohsPart } from 'src/manifests/pilot/VoiceOohs';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { signalStats } from 'src/measure/Phrase';
import { options, removeDir, tempDir, writeRegister } from 'test/Fixtures';
import { describe, expect, it } from 'vitest';

describe('formants', () => {
    const f = [{ hz: 1000, bandwidthHz: 200, gainDb: -6 }];

    it('peak at their level and fall to -3 dB at half the bandwidth', () => {
        expect(20 * Math.log10(formantGain(f, 1000))).toBeCloseTo(-6, 6);
        expect(20 * Math.log10(formantGain(f, 1100) / formantGain(f, 1000))).toBeCloseTo(-3.01, 2);
        expect(20 * Math.log10(formantGain(f, 900, 1) / formantGain(f, 1000))).toBeCloseTo(-3.01, 2);
        expect(formantGain(undefined, 123)).toBe(1);
    });

    it('move with the formant scale of a voice', () => {
        expect(formantGain(f, 1100, 1.1)).toBeCloseTo(formantGain(f, 1000), 9);
    });

    it('shape the partials of a generated wave', () => {
        const flat = generateWave({ shape: 'impulse', rootKey: 48, maxKey: 50, peak: 0.5 }, 22050);
        const shaped = generateWave({ shape: 'impulse', rootKey: 48, maxKey: 50, peak: 0.5, formants: f }, 22050);
        expect(shaped.harmonics).toBe(flat.harmonics);
        expect(shaped.pcm).not.toEqual(flat.pcm);
    });

    it('follow the voice type of the register and mix vowels formant by formant', () => {
        const bass = vowelFormants(40, { vowel: { a: 1 } });
        const soprano = vowelFormants(80, { vowel: { a: 1 } });
        expect(bass.slice(1).map(x => x.hz)).toEqual([600, 1040, 2250, 2450, 2750]);
        expect(soprano.slice(1).map(x => x.hz)).toEqual([800, 1150, 2900, 3900, 4950]);
        const mix = vowelFormants(40, { vowel: { a: 1, u: 1 }, bandwidthScale: 2, upperDb: -5 });
        expect(mix[1]).toEqual({ hz: 475, bandwidthHz: 100, gainDb: 0 });
        expect(mix[3].gainDb).toBeCloseTo((-9 - 32) / 2 - 5, 9);
        expect(mix[0].hz).toBeCloseTo(1.2 * 440 * Math.pow(2, (40 - 69) / 12), 9);
    });
});

describe('pilot vocal stand-ins 52 and 53', () => {
    const parts = [ChoirAahsPart, VoiceOohsPart];

    it('are own work, one instrument per output, two panned zones per root', () => {
        for (const part of parts) {
            const samples = part.samples as Array<GeneratedSampleSpec>;
            expect(samples.every(s => s.wave !== undefined && s.source === OwnWorkSource.id)).toBe(true);
            for (const output of OutputNames) {
                const inst = part.instruments!.find(i => i.outputs?.includes(output))!;
                const own = samples.filter(s => s.outputs?.[output]?.include !== false);
                expect(inst.zones.length).toBe(2 * own.length);
                expect(inst.zones.every(z => own.some(s => s.id === z.sample))).toBe(true);
                const pans = inst.zones.map(z => z.generators![GeneratorType.Pan]!);
                expect(Math.min(...pans)).toBeLessThan(0);
                expect(Math.max(...pans)).toBeGreaterThan(0);
            }
        }
    });

    it('fit the Tier 1 decoded budget of the medium output', () => {
        for (const part of parts) {
            const bytes = (part.samples as Array<GeneratedSampleSpec>)
                .filter(s => s.outputs?.medium?.include !== false)
                .reduce((sum, s) => sum + decodedBytes(Math.round(s.wave.stack!.loopSeconds * 44100) + 32), 0);
            expect(bytes).toBeLessThanOrEqual(Budgets.medium.tier1);
        }
    });

    it('build the small output within budget and sing audibly', () => {
        const dir = tempDir('pilot-vocal');
        try {
            const manifest: BankManifest = { name: 'vocal test', outputs: PilotOutputs, parts };
            const r = buildOutput({ ...options(manifest, 'small', dir, writeRegister(dir, [])), fluidSynth: false });
            expect(r.budget.violations).toEqual([]);
            expect(r.budget.presets.map(p => [p.program, p.budgetClass])).toEqual([
                [52, 'tier1'],
                [53, 'tier1']
            ]);
            const engine = new AlphaSynthEngine(new Uint8Array(readFileSync(r.sf3Path)), 44100, false);
            for (const program of [52, 53]) {
                const song = engine.renderSong(voicePhrase(program), true, 1);
                expect(song.nanSamples).toBe(0);
                expect(signalStats(song.samples).rmsDb).toBeGreaterThan(-50);
            }
        } finally {
            removeDir(dir);
        }
    });
});

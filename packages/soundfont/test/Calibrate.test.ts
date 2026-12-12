import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { BankManifest } from 'src/manifest/Model';
import { formatSuggestions, suggestAttenuation } from 'src/measure/Calibrate';
import type { LoudnessEntry } from 'src/measure/Loudness';
import { describe, expect, it } from 'vitest';

const manifest: BankManifest = {
    name: 'calibrate test',
    outputs: { small: { sampleRate: 22050, quality: 3 }, medium: { sampleRate: 44100, quality: 6 } },
    parts: [
        {
            samples: [{ id: 's', name: 's', source: 'own-work', wave: { shape: 'saw', rootKey: 60, maxKey: 72 } }],
            instruments: [
                {
                    id: 'a',
                    name: 'a',
                    global: { generators: { [GeneratorType.InitialAttenuation]: 100 } },
                    zones: [{ sample: 's' }]
                },
                {
                    id: 'b',
                    name: 'b',
                    zones: [
                        { sample: 's', keyRange: [0, 59], generators: { [GeneratorType.InitialAttenuation]: 20 } },
                        { sample: 's', keyRange: [60, 127] }
                    ]
                }
            ],
            presets: [
                { name: 'A', bank: 0, program: 81, zones: [{ instrument: 'a' }] },
                { name: 'B', bank: 0, program: 89, zones: [{ instrument: 'b' }] }
            ]
        }
    ]
};

const entry = (n: number, deltaLu: number, truePeak: number): LoudnessEntry => ({
    kind: 'program',
    n,
    lufs: -30 + deltaLu,
    truePeak,
    nanSamples: 0,
    referenceLufs: -30,
    deltaLu
});

describe('attenuation calibration', () => {
    it('suggests 25 cB of InitialAttenuation per dB and names where to edit', () => {
        const [a, b] = suggestAttenuation(manifest, [entry(89, 1.6, 0), entry(81, -2, -20), entry(5, 3, -9)]);
        expect(a).toMatchObject({ kind: 'program', program: 81, changeCb: -50, current: [100, 100], withinTolerance: false });
        expect(a.targets).toEqual([{ where: 'a global', value: 100 }]);
        expect(a.predictedTruePeak).toBe(-18);
        expect(a.warnings).toEqual([]);
        expect(b).toMatchObject({ program: 89, changeCb: 40, current: [0, 20] });
        expect(b.targets).toEqual([{ where: 'b zone 0', value: 20 }]);
        expect(b.warnings.some(w => w.includes('headroom'))).toBe(true);
    });

    it('marks deltas within tolerance and warns when the change would need negative attenuation', () => {
        const [a] = suggestAttenuation(manifest, [entry(81, -0.8, -20)]);
        expect(a.withinTolerance).toBe(true);
        const [b] = suggestAttenuation(manifest, [entry(89, -2, -20)]);
        expect(b.warnings.some(w => w.includes('below 0'))).toBe(true);
        expect(formatSuggestions([a, b])).toContain('a global 100 -> 80');
    });
});

describe('drum key calibration', () => {
    const kit: BankManifest = {
        ...manifest,
        parts: [
            {
                ...manifest.parts[0],
                instruments: [
                    {
                        id: 'kit',
                        name: 'kit',
                        zones: [
                            { sample: 's', keyRange: [36, 36], generators: { [GeneratorType.InitialAttenuation]: 40 } },
                            { sample: 's', keyRange: [38, 38], generators: { [GeneratorType.InitialAttenuation]: 90 } }
                        ]
                    }
                ],
                presets: [{ name: 'Kit', bank: 128, program: 0, zones: [{ instrument: 'kit' }] }]
            }
        ]
    };

    it('only counts the zones that play the key', () => {
        const [k] = suggestAttenuation(kit, [{ ...entry(38, -1, -20), kind: 'drum' }]);
        expect(k).toMatchObject({ kind: 'drum', program: 38, current: [90, 90], changeCb: -25 });
        expect(k.targets).toEqual([{ where: 'kit zone 1', value: 90 }]);
    });
});

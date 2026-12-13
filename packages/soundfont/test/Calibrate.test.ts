import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { BankManifest } from 'src/manifest/Model';
import type { SongLevels } from 'src/analyze/Analyze';
import {
    type AttenuationSuggestion,
    combineWithSongs,
    formatSongCheck,
    formatSuggestions,
    songDeviations,
    suggestAttenuation
} from 'src/measure/Calibrate';
import { loudnessPhrase } from 'src/measure/Loudness';
import { melodicPhrase, programRegister, RegisterVelocities, registerPhrase } from 'src/measure/Phrase';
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
        expect(a).toMatchObject({
            kind: 'program',
            program: 81,
            changeCb: -50,
            current: [100, 100],
            withinTolerance: false
        });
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

describe('register phrases', () => {
    it('defines an ascending register inside the MIDI range with a source for every GM program', () => {
        for (let p = 0; p < 128; p++) {
            const r = programRegister(p);
            expect(r.keys[0]).toBeLessThan(r.keys[1]);
            expect(r.keys[1]).toBeLessThan(r.keys[2]);
            expect(r.keys[0]).toBeGreaterThanOrEqual(21);
            expect(r.keys[2] + (r.chord ? 7 : 0)).toBeLessThanOrEqual(108);
            expect(r.source.length).toBeGreaterThan(0);
        }
    });

    it('measures basses in their register and keeps the family default where no program differs', () => {
        expect(programRegister(33).keys).toEqual([30, 33, 42]);
        expect(programRegister(34)).toBe(programRegister(35));
        expect(programRegister(34).keys[1]).toBeLessThan(40);
    });

    it('plays each register key at each velocity and a triad on the typical key for chord programs', () => {
        const piano = registerPhrase(0);
        expect(piano.notes).toHaveLength(10);
        expect(piano.notes.slice(0, 3).map(n => n.velocity)).toEqual([...RegisterVelocities]);
        expect(piano.notes[9].keys).toEqual([62, 66, 69]);
        expect(registerPhrase(33).notes).toHaveLength(9);
        expect(registerPhrase(33).notes.every(n => n.keys.length === 1)).toBe(true);
    });

    it('keeps the A1 phrase for the a1 method and the drum phrase for drum keys', () => {
        expect(loudnessPhrase('a1', 'program', 33)).toEqual(melodicPhrase());
        expect(loudnessPhrase('register', 'program', 33)).toEqual(registerPhrase(33));
        expect(loudnessPhrase('register', 'drum', 38).notes.map(n => n.keys)).toEqual([[38], [38], [38]]);
    });
});

describe('song check', () => {
    const level = (part: string, program: number, lufs: number, mix: number, keys: Array<number> = [40]) => ({
        part,
        program,
        keys,
        lufs,
        shareLu: lufs - mix
    });
    // Reference: bass −20, guitar −18, drums −16 LUFS in a −14 LUFS mix; a solo piano piece at −20.
    const reference: Array<SongLevels> = [
        {
            song: 'rock',
            mixLufs: -14,
            parts: [level('Bass', 33, -20, -14), level('Guitar', 30, -18, -14), level('Drums', -1, -16, -14, [36, 38])]
        },
        { song: 'solo', mixLufs: -20, parts: [level('Piano', 0, -20, -20)] }
    ];
    // Ours, 6 dB lower overall: the bass 4 LU further down, the drums 1 LU up; the piano on target.
    const ours: Array<SongLevels> = [
        {
            song: 'rock',
            mixLufs: -20.5,
            parts: [
                level('Bass', 33, -30, -20.5),
                level('Guitar', 30, -24, -20.5),
                level('Drums', -1, -21, -20.5, [36, 38])
            ]
        },
        { song: 'solo', mixLufs: -26, parts: [level('Piano', 0, -26, -26)] }
    ];

    it('measures in-song level against the target and shares only in songs with several parts', () => {
        const d = songDeviations(ours, reference, 6);
        expect(d.map(x => [x.kind, x.program])).toEqual([
            ['drum', -1],
            ['program', 0],
            ['program', 30],
            ['program', 33]
        ]);
        expect(d[3]).toMatchObject({ levelLu: -4, shareLu: -3.5, parts: 1, songs: 1 });
        expect(d[1]).toMatchObject({ levelLu: 0, shareLu: undefined });
        expect(d[0]).toMatchObject({ levelLu: 1, keys: [36, 38] });
    });

    const suggestion = (kind: 'program' | 'drum', program: number, deltaLu: number): AttenuationSuggestion => ({
        kind,
        program,
        name: `p${program}`,
        deltaLu,
        truePeak: -20,
        current: [100, 100],
        changeCb: Math.round(deltaLu * 25),
        withinTolerance: Math.abs(deltaLu) <= 1,
        predictedTruePeak: -20 - deltaLu,
        targets: [],
        warnings: []
    });

    it('keeps the phrase correction when the songs agree and caps what they add otherwise', () => {
        const d = songDeviations(ours, reference, 6);
        const [bass, guitar, piano] = combineWithSongs(
            [suggestion('program', 33, -1), suggestion('program', 30, -0.5), suggestion('program', 0, 0.4)],
            d,
            { capLu: 2 }
        );
        // Bass: the phrase says −1, the songs −4: residual −3, one song, so at most −1 LU is added.
        expect(bass.song).toMatchObject({ residualLu: -3, adjustmentLu: -1 });
        expect(bass.combinedCb).toBe(-50);
        expect(bass.song?.outlier).toContain('-3.0 LU');
        expect(guitar.song).toMatchObject({ residualLu: 0.5, adjustmentLu: 0 });
        expect(guitar.song?.outlier).toBeUndefined();
        expect(guitar.combinedCb).toBe(guitar.changeCb);
        expect(piano.song).toMatchObject({ residualLu: -0.4, adjustmentLu: 0 });
    });

    it('reports no outlier for a residual within tolerance, even above a one-song cap', () => {
        const [guitar] = combineWithSongs([suggestion('program', 30, -0.8)], songDeviations(ours, reference, 6), {
            capLu: 1
        });
        expect(guitar.song).toMatchObject({ residualLu: 0.8, adjustmentLu: 0 });
        expect(guitar.song?.outlier).toBeUndefined();
    });

    it('applies the kit residual to every drum key, against the median phrase delta of the played keys', () => {
        const d = songDeviations(ours, reference, 6);
        const keys = combineWithSongs(
            [suggestion('drum', 36, -1), suggestion('drum', 38, -0.6), suggestion('drum', 49, 3)],
            d,
            { capLu: 2 }
        );
        // In songs +1, phrase median of keys 36/38 −0.8: residual +1.8, one song, so +1 LU on every key.
        expect(keys.map(k => k.song?.adjustmentLu)).toEqual([1, 1, 1]);
        expect(keys.map(k => k.combinedCb)).toEqual([0, 10, 100]);
        const text = formatSongCheck(keys);
        expect(text).toContain('+1.0 LU on every key');
        expect(text.split('\n').filter(l => l.startsWith('kit'))).toHaveLength(1);
    });
});

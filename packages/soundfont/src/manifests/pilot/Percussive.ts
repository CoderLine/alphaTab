import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ManifestPart } from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { sampledPart, sampledSet } from 'src/manifests/pilot/Sampled';
import { FullyOpenFilterFc, gmSends, noteKey, timecents, velocityToAttenuation } from 'src/manifests/pilot/Shared';

const vibesData = join(import.meta.dirname, 'vibraphone.data.json');
const VibesDir = 'Idiophones/Struck Idiophones/Vibraphone';

/**
 * Vibraphone (11) from the VCSL vibraphone (motor off): 11 zones from F3 to E6, medium mono at 32 kHz
 * with a soft-mallet and a hard-mallet take, small soft mallets on every other root. The natural decay
 * is kept for 1.6 s, then a level-flattened loop continues under a volume envelope at the measured rate.
 */
export const VibraphonePart: ManifestPart = sampledPart(
    sampledSet({
        source: 'vcsl',
        url: 'https://raw.githubusercontent.com/sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/',
        cacheDir: 'vcsl',
        dataFile: vibesData,
        dir: 'vcsl-vibes',
        prefix: 'Vibes',
        masterRate: 44100,
        roots: ['F2', 'A2', 'C3', 'E3', 'G3', 'B3', 'D4', 'F4', 'A4', 'C5', 'E5'].map(n => ({
            stem: n,
            key: noteKey(n, 72),
            path: take =>
                take === 'soft'
                    ? `${VibesDir}/Soft Mallets/Vibes_soft_${n}_v2_rr1_Main.wav`
                    : `${VibesDir}/Hard Mallets/Vibes_hard_${n}_v3_rr1_Main.wav`
        })),
        medium: {
            layers: [
                { take: 'soft', vel: [0, 89] },
                { take: 'hard', vel: [90, 127] }
            ],
            mono: true,
            options: { sampleRate: 32000 }
        },
        small: { take: 'soft' },
        seconds: (_, small) => (small ? 1 : 1.6),
        loop: kept => ({ from: kept * 0.5, to: kept - 0.02, minSeconds: 0.1, maxSeconds: 0.3, trim: true, starts: 128 }),
        loopCrossfade: { seconds: 0.05, curve: 'auto' },
        flattenLoop: true
    }),
    {
        id: 'vibes',
        name: 'Vibraphone',
        mediumGlobal: {
            generators: {
                [GeneratorType.SampleModes]: LoopMode.Loop,
                [GeneratorType.ReleaseVolEnv]: timecents(0.8),
                [GeneratorType.InitialAttenuation]: 235
            },
            modulators: [
                ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
                ...velocityToAttenuation(500),
                ...gmSends()
            ]
        },
        smallGlobal: {
            generators: {
                [GeneratorType.SampleModes]: LoopMode.Loop,
                [GeneratorType.ReleaseVolEnv]: timecents(0.8),
                [GeneratorType.InitialAttenuation]: 330,
                [GeneratorType.InitialFilterFc]: FullyOpenFilterFc
            },
            modulators: [
                ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
                ...velocityToAttenuation(600),
                ...gmSends()
            ]
        },
        presets: [{ name: 'Vibraphone', program: 11 }],
        dataFile: vibesData
    }
);

const timpaniData = join(import.meta.dirname, 'timpani.data.json');

/** The FreePats timpani mapping: sample stem, MIDI key it sounds at and its tuning correction in cents. */
const TimpaniRoots: Array<[string, number, number]> = [
    ['1B', 38, 0],
    ['1C', 39, -60],
    ['1D', 42, 0],
    ['2A', 43, 60],
    ['2B', 45, 0],
    ['3A', 46, 50],
    ['3B', 47, -50],
    ['3C', 49, -30],
    ['4A', 53, 20],
    ['5A', 55, 50],
    ['5B', 57, 20]
];

/**
 * Timpani (47) from the FreePats timpani (VCSL timpani hits, rehearsal room), mapped and tuned as
 * FreePats maps them: 11 one-shot zones from D2 to A3, medium mono at 32 kHz, small every third root.
 * One dynamic, so velocity also darkens soft hits.
 */
export const TimpaniPart: ManifestPart = sampledPart(
    sampledSet({
        source: 'freepats-timpani',
        url: 'https://raw.githubusercontent.com/freepats/timpani/21e505407fc6c43bdaa801ce57ff6a3a16dbe8b0/',
        cacheDir: 'freepats-timpani',
        dataFile: timpaniData,
        dir: 'timpani',
        prefix: 'Timp',
        masterRate: 44100,
        roots: TimpaniRoots.map(([stem, key, fineTune]) => ({
            stem,
            key,
            fineTune,
            path: () => `samples/${stem}_v5_rr1.flac`
        })),
        medium: { layers: [{ take: 'v5', vel: [0, 127] }], mono: true, options: { sampleRate: 32000 } },
        small: { take: 'v5', every: 3 },
        seconds: (_, small) => (small ? 1.6 : 3),
        fadeOutSeconds: 0.8,
        tune: false
    }),
    {
        id: 'timpani',
        name: 'Timpani',
        mediumGlobal: {
            generators: {
                [GeneratorType.ReleaseVolEnv]: timecents(2),
                [GeneratorType.InitialAttenuation]: 128,
                [GeneratorType.InitialFilterFc]: FullyOpenFilterFc
            },
            modulators: [
                ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
                ...velocityToAttenuation(550),
                ...gmSends()
            ]
        },
        smallGlobal: {
            generators: {
                [GeneratorType.ReleaseVolEnv]: timecents(2),
                [GeneratorType.InitialAttenuation]: 135,
                [GeneratorType.InitialFilterFc]: FullyOpenFilterFc
            },
            modulators: [
                ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1800),
                ...velocityToAttenuation(600),
                ...gmSends()
            ]
        },
        presets: [{ name: 'Timpani', program: 47 }],
        dataFile: timpaniData
    }
);

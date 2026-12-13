import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { GeneratorAmounts, ManifestPart } from 'src/manifest/Model';
import { DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { sampledPart, sampledSet } from 'src/manifests/pilot/Sampled';
import {
    FullyOpenFilterFc,
    familySends,
    gmSends,
    noteKey,
    timecents,
    velocityToAttenuation
} from 'src/manifests/pilot/Shared';

const DataFile = join(import.meta.dirname, 'nylon-guitar.data.json');
/** Sampled notes about every second semitone; the source is chromatic from G1 to C6. */
const Notes = [
    'G1',
    'A1',
    'B1',
    'C#2',
    'D#2',
    'F2',
    'G2',
    'A2',
    'B2',
    'C3',
    'D3',
    'E3',
    'F#3',
    'G#3',
    'A#3',
    'C4',
    'D4',
    'E4',
    'F#4',
    'G4',
    'A#4',
    'C5',
    'D5',
    'E5',
    'F#5',
    'G#5',
    'A#5',
    'C6'
];

/** Seconds of natural decay kept: 2 s at middle C, doubling every two octaves down; small keeps 45 %. */
const kept = (key: number, small: boolean): number => Math.min(5, 2 * 2 ** ((60 - key) / 24)) * (small ? 0.45 : 1);

const set = sampledSet({
    source: 'freepats-spanish-classical-guitar',
    url: 'https://raw.githubusercontent.com/freepats/spanish-classical-guitar/6f4eb1b092acc88f5448cea1a0001bd07b971af8/',
    cacheDir: 'freepats-spanish-classical-guitar',
    dataFile: DataFile,
    dir: 'nylon',
    prefix: 'Nylon',
    masterRate: 44100,
    roots: Notes.map(n => ({ stem: n.replace('#', 's'), key: noteKey(n), path: () => `samples/${n}.flac` })),
    medium: { layers: [{ take: 'mf', vel: [0, 127] }] },
    small: { take: 'mf' },
    seconds: kept,
    loop: seconds => ({
        from: seconds * 0.5,
        to: seconds - 0.02,
        minSeconds: 0.12,
        maxSeconds: 0.4,
        trim: true,
        starts: 128
    }),
    loopCrossfade: { seconds: 0.08, curve: 'auto' },
    flattenLoop: true,
    eq: [{ kind: 'peak', hz: 3200, q: 0.8, gainDb: 7 }]
});

const envelope: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(2),
    [GeneratorType.DecayVolEnv]: timecents(12),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.7),
    [GeneratorType.InitialFilterFc]: FullyOpenFilterFc,
    ...familySends('acousticGuitar')
};

/**
 * Acoustic Guitar (nylon) (24) from the FreePats Spanish classical guitar (one take per semitone,
 * mono, denoised): medium 28 zones about every second semitone, small every other one. One dynamic,
 * so velocity also darkens soft notes. The natural decay is kept for a key-dependent time, then a
 * level-flattened loop continues under a volume envelope at the measured decay rate. Preparation lifts
 * the presence; the preset plays every note as a detuned, panned pair.
 */
export const NylonGuitarPart: ManifestPart = sampledPart(set, {
    id: 'nylon',
    name: 'Nylon Guitar',
    mediumGlobal: {
        generators: { ...envelope, [GeneratorType.InitialAttenuation]: 363 },
        modulators: [
            ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
            ...velocityToAttenuation(550),
            ...gmSends()
        ]
    },
    smallGlobal: {
        generators: { ...envelope, [GeneratorType.InitialAttenuation]: 360 },
        modulators: [
            ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1800),
            ...velocityToAttenuation(650),
            ...gmSends()
        ]
    },
    presets: [{ name: 'Nylon Guitar', program: 24, doubling: { cents: 4, pan: 60 } }],
    dataFile: DataFile
});

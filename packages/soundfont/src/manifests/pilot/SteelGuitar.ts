import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { GeneratorAmounts, ManifestPart } from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { sampledPart, sampledSet } from 'src/manifests/pilot/Sampled';
import { FullyOpenFilterFc, gmSends, noteKey, timecents, velocityToAttenuation } from 'src/manifests/pilot/Shared';

const DataFile = join(import.meta.dirname, 'steel-guitar.data.json');
/** Every minor third from the low E string up. */
const Notes = ['e2', 'gb2', 'a2', 'c3', 'eb3', 'gb3', 'a3', 'c4', 'eb4', 'gb4', 'a4', 'c5', 'eb5', 'gb5', 'a5', 'c6'];

/** Seconds of natural decay kept: 2.4 s at middle C, doubling every 30 keys down; small keeps 45 %. */
const kept = (key: number, small: boolean): number => Math.min(4.5, 2.4 * 2 ** ((60 - key) / 30)) * (small ? 0.45 : 1);

const set = sampledSet({
    source: 'karoryfer-shinyguitar',
    url: 'https://raw.githubusercontent.com/sfzinstruments/karoryfer.shinyguitar/57243cca85277dbcc120ce17c6178032f93c80f3/',
    cacheDir: 'karoryfer-shinyguitar',
    dataFile: DataFile,
    dir: 'shiny',
    prefix: 'Steel',
    masterRate: 44100,
    roots: Notes.map(n => ({
        stem: n,
        key: noteKey(n),
        path: take => `Samples/acoustic/${n}_${take}_rr1_1.wav`
    })),
    medium: {
        layers: [
            { take: 'vl2', vel: [0, 88] },
            { take: 'vl4', vel: [89, 127] }
        ],
        mono: true
    },
    small: { take: 'vl3' },
    seconds: kept,
    loop: seconds => ({ from: seconds * 0.5, to: seconds - 0.02, minSeconds: 0.12, maxSeconds: 0.4, trim: true, starts: 128 }),
    loopCrossfade: { seconds: 0.08, curve: 'auto' },
    flattenLoop: true
});

const envelope: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(2),
    [GeneratorType.DecayVolEnv]: timecents(12),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.4),
    [GeneratorType.InitialFilterFc]: FullyOpenFilterFc
};

/**
 * Acoustic Guitar (steel) (25), a stand-in: the register holds no cleared steel-string acoustic
 * recording, so this plays the microphone takes of Karoryfer Shinyguitar, a black archtop (an acoustic
 * f-hole guitar with steel strings). Medium 16 zones in minor thirds with two of its four dynamics,
 * small 8 zones with one. A level-flattened late-decay loop continues under a volume envelope at the
 * measured decay rate.
 */
export const SteelGuitarPart: ManifestPart = sampledPart(set, {
    id: 'steelgt',
    name: 'Steel Guitar',
    mediumGlobal: {
        generators: { ...envelope, [GeneratorType.InitialAttenuation]: 230 },
        modulators: [
            ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
            ...velocityToAttenuation(500),
            ...gmSends()
        ]
    },
    smallGlobal: {
        generators: { ...envelope, [GeneratorType.InitialAttenuation]: 260 },
        modulators: [
            ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1800),
            ...velocityToAttenuation(650),
            ...gmSends()
        ]
    },
    presets: [{ name: 'Steel Guitar', program: 25 }],
    dataFile: DataFile
});

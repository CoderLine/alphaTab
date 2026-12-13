import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { GeneratorAmounts, ManifestPart } from 'src/manifest/Model';
import { DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { sampledPart, sampledSet } from 'src/manifests/pilot/Sampled';
import {
    bassFilter,
    BassVelocityToPluck,
    familySends,
    gmSends,
    noteKey,
    timecents,
    velocityToAttenuation
} from 'src/manifests/pilot/Shared';

const DataFile = join(import.meta.dirname, 'picked-bass.data.json');
/** Karoryfer names the 5-string's low B `b1`: its `c4` is MIDI key 48. */
const NameC4Key = 48;
/** Every minor third from the low B string up. */
const Notes = ['b1', 'd2', 'f2', 'ab2', 'b2', 'd3', 'f3', 'ab3', 'b3', 'd4', 'f4', 'ab4', 'b4', 'd5'];

const set = sampledSet({
    source: 'karoryfer-black-and-blue-basses',
    url: 'https://raw.githubusercontent.com/sfzinstruments/karoryfer.black-and-blue-basses/6e7d674cdb41be7a54dbccb15472401ad01099b9/',
    cacheDir: 'karoryfer-black-and-blue-basses',
    dataFile: DataFile,
    dir: 'babyblue',
    prefix: 'PickBs',
    masterRate: 44100,
    roots: Notes.map(n => ({
        stem: n,
        key: noteKey(n, NameC4Key),
        path: take => `Samples/babyblue/reg/babyblue_${n}_${take}_rr1.wav`
    })),
    medium: {
        layers: [
            { take: 'f', vel: [0, 95] },
            { take: 'ff', vel: [96, 127] }
        ],
        mono: true
    },
    small: { take: 'f' },
    seconds: (_, small) => (small ? 2 : 2.5),
    loop: kept => ({ from: kept * 0.55, to: kept - 0.02, minSeconds: 0.1, maxSeconds: 0.35, trim: true }),
    loopCrossfade: { seconds: 0.05, curve: 'auto' },
    flattenLoop: true
});

const shared: GeneratorAmounts = {
    ...bassFilter(700, 0.25),
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(2),
    [GeneratorType.DecayVolEnv]: timecents(10),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.45),
    ...familySends('bass')
};

/**
 * Electric Bass (pick) (34) from Karoryfer Black And Blue Basses, the blue solidbody 5-string played
 * with a pick (DI): medium 14 zones in minor thirds from low B with the f and ff takes, small 7 zones
 * with the f take. A level-flattened late-decay loop continues under a volume envelope at the measured
 * decay rate; low-passed like the fingered bass (`bassFilter`), a little brighter, whose velocity-scaled sweep adds the pick attack. Chosen over FreePats Bass YR
 * (picked set rooted only on D1-E2, one layer) for its five-octave range and two dynamics.
 */
export const PickedBassPart: ManifestPart = sampledPart(set, {
    id: 'pickbass',
    name: 'Picked Bass',
    mediumGlobal: {
        generators: { ...shared, [GeneratorType.InitialAttenuation]: 252 },
        modulators: [
            ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -900),
            BassVelocityToPluck,
            ...velocityToAttenuation(450),
            ...gmSends()
        ]
    },
    smallGlobal: {
        generators: { ...shared, [GeneratorType.InitialAttenuation]: 309 },
        modulators: [
            ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
            BassVelocityToPluck,
            ...velocityToAttenuation(650),
            ...gmSends()
        ]
    },
    presets: [{ name: 'Picked Bass', program: 34 }],
    dataFile: DataFile
});

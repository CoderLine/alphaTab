import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { GeneratorAmounts, InstrumentSpec, ManifestPart, ZoneSpecBase } from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { fsbsSet } from 'src/manifests/pilot/Fsbs';
import {
    type Doubling,
    FullyOpenFilterFc,
    familySends,
    gmSends,
    presetLayers,
    timecents,
    velocityToAttenuation
} from 'src/manifests/pilot/Shared';

const KeptSeconds = 2;
const SmallKeptSeconds = 1.4;

const set = fsbsSet(
    {
        source: 'freepats-electric-guitar-FSBS-dist1',
        repo: 'electric-guitar-FSBS-dist1',
        commit: 'bbae17f0ad16f5edd7ec22178d181f3e3f6696fa',
        dataFile: join(import.meta.dirname, 'guitar-dist.data.json'),
        dir: 'fsbs-dist1',
        prefix: 'DistGt'
    },
    {
        seconds: (_, small) => (small ? SmallKeptSeconds : KeptSeconds),
        loop: seconds => ({
            from: seconds * 0.45,
            to: seconds - 0.02,
            minSeconds: 0.25,
            maxSeconds: 0.6,
            trim: true,
            starts: 128
        }),
        loopCrossfade: { seconds: 0.1, curve: 'auto' },
        eq: [
            { kind: 'highpass', hz: 100 },
            { kind: 'highpass', hz: 100 },
            { kind: 'peak', hz: 250, q: 1, gainDb: -2.5 },
            { kind: 'highShelf', hz: 5000, gainDb: 12 }
        ]
    },
    zone => {
        zone.modulators = overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -900);
    }
);

/** The amp compresses the take into a steady sustain; the envelope only adds a slow fade for held notes. */
const envelope: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(1.5),
    [GeneratorType.DecayVolEnv]: timecents(40),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.36),
    [GeneratorType.InitialFilterFc]: FullyOpenFilterFc,
    ...familySends('drivenGuitar')
};

const Doubled: Doubling = { cents: 6, pan: 60 };

/** Medium: soft and normal takes carry the attack up to E4; the single-take zones above get a mild velocity filter. */
const mediumGlobal: ZoneSpecBase = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 372 },
    modulators: [
        ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
        ...velocityToAttenuation(250),
        ...gmSends()
    ]
};

/** Small: the normal take only; a distorted tone keeps its brightness at low velocity, so the filter acts less than on the clean guitar. */
const smallGlobal: ZoneSpecBase = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 347 },
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1200),
        ...velocityToAttenuation(300),
        ...gmSends()
    ]
};

const instruments: Array<InstrumentSpec> = [
    {
        id: 'eg-dist-medium',
        name: 'Distortion Guitar',
        outputs: ['medium'],
        global: mediumGlobal,
        zones: set.mediumZones
    },
    { id: 'eg-dist-small', name: 'Distortion Gt S', outputs: ['small'], global: smallGlobal, zones: set.smallZones }
];

/**
 * Distortion Guitar (30) from the FreePats FSBS dist1 set (Fender, bridge pickup, recorded through a
 * distorted amp, mono mix): medium 19 zones about every third semitone, soft and normal takes up to
 * E4; small 10 zones, normal take. A crossfaded loop in the sustain holds the note. Preparation cuts
 * the lows and lifts the highs; the preset plays every note as a detuned, panned pair.
 */
export const DistortionGuitarPart: ManifestPart = {
    samples: set.samples,
    instruments,
    presets: [
        {
            name: 'Distortion Guitar',
            bank: 0,
            program: 30,
            zones: [...presetLayers('eg-dist-medium', Doubled), ...presetLayers('eg-dist-small', Doubled)]
        }
    ],
    sources: { dataFile: join(import.meta.dirname, 'guitar-dist.data.json'), masters: set.masters }
};

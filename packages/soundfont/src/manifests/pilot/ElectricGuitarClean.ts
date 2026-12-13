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

/** Seconds of natural decay kept: 2.6 s at middle C, halving every 30 keys up; small keeps 60 %. */
const KeptSecondsAt60 = 2.6;
const KeptHalvingKeys = 30;
const SmallKept = 0.6;

/** Measured natural decay of the takes: about 6.4 dB/s at middle C, doubling every 14 keys up. */
const DecaySecondsAt60 = 15.6;
const DecayHalvingKeys = 14;

const kept = (key: number, small: boolean): number =>
    KeptSecondsAt60 * 2 ** (-(key - 60) / KeptHalvingKeys) * (small ? SmallKept : 1);

const set = fsbsSet(
    {
        source: 'freepats-electric-guitar-FSBS-clean',
        repo: 'electric-guitar-FSBS-clean',
        commit: '192cf0d9bf2c4ba6ead8e3524ba3f78818e4fe91',
        dataFile: join(import.meta.dirname, 'guitar-clean.data.json'),
        dir: 'fsbs-clean',
        prefix: 'CleanGt'
    },
    {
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
        eq: [
            { kind: 'highpass', hz: 110 },
            { kind: 'highpass', hz: 110 },
            { kind: 'highShelf', hz: 5000, gainDb: 10 }
        ]
    },
    zone => {
        zone.modulators = overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1200);
    }
);

const envelope: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(KeptSecondsAt60 * 0.9),
    [GeneratorType.KeynumToVolEnvHold]: Math.round(1200 / KeptHalvingKeys),
    [GeneratorType.DecayVolEnv]: timecents(DecaySecondsAt60),
    [GeneratorType.KeynumToVolEnvDecay]: Math.round(1200 / DecayHalvingKeys),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.4),
    [GeneratorType.InitialFilterFc]: FullyOpenFilterFc,
    ...familySends('cleanGuitar')
};

const Doubled: Doubling = { cents: 5, pan: 60 };

/** Medium: soft and normal takes carry the timbre up to E4; the single-take zones above get a mild velocity filter. */
const mediumGlobal: ZoneSpecBase = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 381 },
    modulators: [
        ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
        ...velocityToAttenuation(600),
        ...gmSends()
    ]
};

/** Small: the normal take only, so velocity darkens soft notes. */
const smallGlobal: ZoneSpecBase = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 366 },
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -2000),
        ...velocityToAttenuation(700),
        ...gmSends()
    ]
};

const instruments: Array<InstrumentSpec> = [
    { id: 'eg-clean-medium', name: 'Clean Guitar', outputs: ['medium'], global: mediumGlobal, zones: set.mediumZones },
    { id: 'eg-clean-small', name: 'Clean Guitar S', outputs: ['small'], global: smallGlobal, zones: set.smallZones }
];

/**
 * Electric Guitar (clean) (27) from the FreePats FSBS clean set (Fender, bridge pickup, amp and
 * effects, mono mix): medium 19 zones about every third semitone, soft and normal takes up to E4;
 * small 10 zones, normal take. The natural decay is kept for a key-dependent time, then a late-decay
 * loop continues under the volume envelope at the measured decay rate. Preparation cuts the lows and
 * lifts the highs; the preset plays every note as a detuned, panned pair.
 */
export const ElectricGuitarCleanPart: ManifestPart = {
    samples: set.samples,
    instruments,
    presets: [
        {
            name: 'Clean Guitar',
            bank: 0,
            program: 27,
            zones: [...presetLayers('eg-clean-medium', Doubled), ...presetLayers('eg-clean-small', Doubled)]
        }
    ],
    sources: { dataFile: join(import.meta.dirname, 'guitar-clean.data.json'), masters: set.masters }
};

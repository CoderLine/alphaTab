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

const DataFile = join(import.meta.dirname, 'guitar-overdrive.data.json');

/** Seconds kept: 2.2 s at middle C, halving every 36 keys up; small keeps 60 %. */
const kept = (key: number, small: boolean): number => 2.2 * 2 ** (-(key - 60) / 36) * (small ? 0.6 : 1);

const set = fsbsSet(
    {
        source: 'freepats-electric-guitar-FSBS-direct',
        repo: 'electric-guitar-FSBS-direct',
        commit: '4c1d54601836c3e1a262b0bb0f3dea0c0a881ad3',
        dataFile: DataFile,
        dir: 'fsbs-overdrive',
        prefix: 'OdGt',
        extension: 'wav'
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
        drive: soft => ({ gainDb: soft ? 5 : 12, bias: 0.15 }),
        eq: [
            { kind: 'highpass', hz: 100 },
            { kind: 'highpass', hz: 100 },
            { kind: 'peak', hz: 250, q: 1, gainDb: -2 }
        ]
    },
    zone => {
        zone.modulators = overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -900);
    }
);

/** The clipper holds the attack; the natural decay continues under the loop's measured decay rate. */
const envelope: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(2),
    [GeneratorType.DecayVolEnv]: timecents(20),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.35),
    [GeneratorType.InitialFilterFc]: FullyOpenFilterFc,
    ...familySends('drivenGuitar')
};

const Doubled: Doubling = { cents: 5, pan: 60 };

/** Medium: the softer-driven soft takes and the normal takes carry the dynamics up to E4. */
const mediumGlobal: ZoneSpecBase = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 376 },
    modulators: [
        ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
        ...velocityToAttenuation(350),
        ...gmSends()
    ]
};

const smallGlobal: ZoneSpecBase = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 379 },
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
        ...velocityToAttenuation(450),
        ...gmSends()
    ]
};

const instruments: Array<InstrumentSpec> = [
    { id: 'eg-od-medium', name: 'Overdrive Guitar', outputs: ['medium'], global: mediumGlobal, zones: set.mediumZones },
    { id: 'eg-od-small', name: 'Overdrive Guitar S', outputs: ['small'], global: smallGlobal, zones: set.smallZones }
];

/**
 * Overdriven Guitar (29) from the FreePats FSBS direct set (Fender, bridge pickup, unprocessed DI),
 * re-amped in preparation by `MasterSpec.drive`: a mild asymmetric soft clip and a speaker cabinet,
 * soft takes driven 7 dB less than normal ones, then high-passed. Medium 19 zones about every third
 * semitone, soft and normal takes up to E4; small 10 zones, normal take. The preset plays every note
 * as a detuned, panned pair.
 */
export const OverdrivenGuitarPart: ManifestPart = {
    samples: set.samples,
    instruments,
    presets: [
        {
            name: 'Overdriven Guitar',
            bank: 0,
            program: 29,
            zones: [...presetLayers('eg-od-medium', Doubled), ...presetLayers('eg-od-small', Doubled)]
        }
    ],
    sources: { dataFile: DataFile, masters: set.masters }
};

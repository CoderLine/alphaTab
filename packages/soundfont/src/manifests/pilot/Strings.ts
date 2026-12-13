import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { GeneratorAmounts, ManifestPart } from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { type SampledRoot, sampledPart, sampledSet } from 'src/manifests/pilot/Sampled';
import {
    familySends,
    gmSends,
    NarrowStereoWidth,
    noteKey,
    timecents,
    velocityToAttenuation
} from 'src/manifests/pilot/Shared';

const DataFile = join(import.meta.dirname, 'strings.data.json');
/** VSCO names middle C `C3`. */
const NameC4Key = 72;

/** One section's sustained vibrato takes: `soft` and `loud` name the source's dynamic per section. */
function section(
    stem: string,
    notes: Array<string>,
    path: (note: string, dynamic: string) => string,
    loud: string
): Array<SampledRoot> {
    return notes.map(n => ({
        stem: `${stem}${n.replace('#', 's')}`,
        key: noteKey(n, NameC4Key),
        path: take => path(n, take === 'soft' ? 'v1' : loud)
    }));
}

/** Celli up to F3, violas to F4, violins above: each section plays the register it leads in. */
const roots: Array<SampledRoot> = [
    ...section(
        'vc',
        ['C1', 'E1', 'G1', 'B1', 'D2', 'F2'],
        (n, v) => `Strings/Cello Section/susvib/susvib_${n}_${v}_1.wav`,
        'v3'
    ),
    ...section(
        'va',
        ['G2', 'B2', 'D3', 'F3'],
        (n, v) => `Strings/Viola Section/susvib/ViolaEns_susvib_${n}_${v}_1.wav`,
        'v2'
    ),
    ...section(
        'vn',
        ['A3', 'C4', 'E4', 'G4', 'B4', 'D5'],
        (n, v) => `Strings/Violin Section/susVib/VlnEns_susVib_${n}_${v}.wav`,
        'v2'
    )
];

const set = sampledSet({
    source: 'vsco2-ce',
    url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e/',
    cacheDir: 'vsco2-ce',
    dataFile: DataFile,
    dir: 'vsco-strings',
    prefix: 'Str',
    masterRate: 44100,
    roots,
    medium: {
        layers: [
            { take: 'soft', vel: [0, 84] },
            { take: 'loud', vel: [85, 127] }
        ],
        options: { sampleRate: 32000 },
        stereoWidth: NarrowStereoWidth
    },
    small: { take: 'loud' },
    seconds: (_, small) => (small ? 2 : 2.4),
    loop: kept => ({ from: 0.9, to: kept - 0.02, minSeconds: 0.5, maxSeconds: 1.1, trim: true }),
    loopCrossfade: { seconds: 0.25, curve: 'auto' }
});

/** Release times as GeneralUser GS's: the tail carries into the next chord. */
const StringsRelease = 1.45;
const SlowStringsRelease = 1.7;

const envelope: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.AttackVolEnv]: timecents(0.03),
    [GeneratorType.ReleaseVolEnv]: timecents(StringsRelease),
    ...familySends('strings')
};

const mediumGlobal = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 390 },
    modulators: [
        ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
        ...velocityToAttenuation(450),
        ...gmSends()
    ]
};
const smallGlobal = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 268 },
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
        ...velocityToAttenuation(600),
        ...gmSends()
    ]
};

/**
 * String Ensemble 1 (48) and Slow Strings (49) from the VSCO 2 CE sections (sustain with vibrato):
 * celli, violas and violins split by register, 16 zones; medium stereo (narrowed to
 * `NarrowStereoWidth`) at 32 kHz with the soft and
 * loud takes, small mono with the loud take on every other root. Slow Strings plays the same zones
 * with a slower attack and a longer release.
 */
export const StringsPart: ManifestPart = sampledPart(set, {
    id: 'strings',
    name: 'Strings',
    mediumGlobal,
    smallGlobal,
    presets: [
        { name: 'Strings', program: 48 },
        {
            name: 'Slow Strings',
            program: 49,
            zone: {
                generators: {
                    [GeneratorType.AttackVolEnv]: 4800,
                    [GeneratorType.ReleaseVolEnv]: timecents(SlowStringsRelease) - timecents(StringsRelease),
                    [GeneratorType.InitialAttenuation]: -12
                }
            }
        }
    ],
    dataFile: DataFile
});

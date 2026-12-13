import { join } from 'node:path';
import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ManifestPart } from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { metaGuitarSet, PluckedEnvelope } from 'src/manifests/pilot/MetaGuitar';
import { sampledPart } from 'src/manifests/pilot/Sampled';
import { gmSends, velocityToAttenuation } from 'src/manifests/pilot/Shared';

const DataFile = join(import.meta.dirname, 'steel-guitar.data.json');

const set = metaGuitarSet({
    source: 'meta-steel-guitar',
    release: 'meta-steel-guitar-v1.0.0',
    asset: 'meta-open-sound-meta-steel-guitar-wav.zip',
    stem: 'INSGuitarSteel',
    dataFile: DataFile,
    dir: 'meta-steel',
    prefix: 'Steel',
    roots: [
        ['E2', 'LowE'],
        ['G2', 'LowE'],
        ['A2', 'A'],
        ['C3', 'A'],
        ['D3', 'D'],
        ['F3', 'D'],
        ['G3', 'G'],
        ['A#3', 'G'],
        ['C4', 'B'],
        ['D#4', 'B'],
        ['F#4', 'HighE'],
        ['A4', 'HighE'],
        ['C5', 'HighE'],
        ['D#5', 'HighE'],
        ['F#5', 'HighE'],
        ['A5', 'HighE'],
        ['C6', 'HighE']
    ],
    layers: [
        { take: 'Vel01', vel: [0, 79] },
        { take: 'Vel02', vel: [80, 104] },
        { take: 'Vel03', vel: [105, 127] }
    ],
    smallTake: 'Vel02'
});

/**
 * Acoustic Guitar (steel) (25) from Meta Open Sound's steel-string guitar (one take per string and
 * fret, three dynamics, no round robins): medium 17 roots about every third semitone, each from the
 * string that plays it in first position, with all three dynamics; small every other root with the
 * middle one.
 */
export const SteelGuitarPart: ManifestPart = sampledPart(set, {
    id: 'steelgt',
    name: 'Steel Guitar',
    mediumGlobal: {
        generators: { ...PluckedEnvelope, [GeneratorType.InitialAttenuation]: 273 },
        modulators: [
            ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
            ...velocityToAttenuation(500),
            ...gmSends()
        ]
    },
    smallGlobal: {
        generators: { ...PluckedEnvelope, [GeneratorType.InitialAttenuation]: 323 },
        modulators: [
            ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1800),
            ...velocityToAttenuation(650),
            ...gmSends()
        ]
    },
    presets: [{ name: 'Steel Guitar', program: 25 }],
    dataFile: DataFile
});

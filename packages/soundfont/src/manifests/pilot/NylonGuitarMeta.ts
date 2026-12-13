import { join } from 'node:path';
import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ManifestPart } from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { metaGuitarSet, PluckedEnvelope } from 'src/manifests/pilot/MetaGuitar';
import { sampledPart } from 'src/manifests/pilot/Sampled';
import { gmSends, velocityToAttenuation } from 'src/manifests/pilot/Shared';

const DataFile = join(import.meta.dirname, 'nylon-guitar-meta.data.json');

const set = metaGuitarSet({
    source: 'meta-nylon-guitar',
    release: 'meta-nylon-guitar-v1.0.0',
    asset: 'meta-open-sound-meta-nylon-guitar-wav.zip',
    stem: 'INSGuitarNylon',
    dataFile: DataFile,
    dir: 'meta-nylon',
    prefix: 'NylonM',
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
        ['A5', 'HighE', 18],
        ['B5', 'HighE', 36]
    ],
    layers: [
        { take: 'Vel01Finger', vel: [0, 104] },
        { take: 'Vel02Pick', vel: [105, 117] },
        { take: 'Vel03Pick', vel: [118, 127] }
    ],
    smallTake: 'Vel01Finger'
});

/**
 * Acoustic Guitar (nylon) (24), the alternative to the FreePats guitar of `NylonGuitarPart`, from
 * Meta Open Sound's nylon-string guitar: medium 17 roots about every third semitone, each from the
 * string that plays it in first position, with its three layers: fingered up to velocity 104 (the
 * classical sound, and the GP default dynamic f), two picked dynamics above; small every other root,
 * fingered. The high string is tuned flat by up to 39 cents in the source; the measured tuning
 * corrects it, the fingered A5 and B5 take the picked takes' value.
 */
export const NylonGuitarMetaPart: ManifestPart = sampledPart(set, {
    id: 'nylonmeta',
    name: 'Nylon Guitar M',
    mediumGlobal: {
        generators: { ...PluckedEnvelope, [GeneratorType.InitialAttenuation]: 308 },
        modulators: [
            ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
            ...velocityToAttenuation(550),
            ...gmSends()
        ]
    },
    smallGlobal: {
        generators: { ...PluckedEnvelope, [GeneratorType.InitialAttenuation]: 313 },
        modulators: [
            ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1800),
            ...velocityToAttenuation(650),
            ...gmSends()
        ]
    },
    presets: [{ name: 'Nylon Guitar', program: 24 }],
    dataFile: DataFile
});

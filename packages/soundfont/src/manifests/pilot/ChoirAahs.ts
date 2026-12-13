import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import { absoluteCents, timecents } from 'src/gen/KeySplits';
import type { ManifestPart } from 'src/manifest/Model';
import { familySends } from 'src/manifests/pilot/Shared';
import { ensembleModulators, vocalEnsemble } from 'src/manifests/pilot/VocalEnsemble';

/**
 * GM 52 Choir Aahs, a synthesized STAND-IN until a cleared choir recording exists: ten singers per
 * key (five detuned pulse trains with their own formant scale, twice, panned apart) and breath noise
 * through the sung "ah" formants of the voice type of the register; a slow velocity-dependent
 * attack that scoops up into pitch and brightens, a delayed vibrato at a different rate per side,
 * and a slow swell of level and brightness.
 */
export const ChoirAahsPart: ManifestPart = vocalEnsemble({
    id: 'choir-aahs',
    label: 'Aah',
    presetName: 'Choir Aahs',
    program: 52,
    vowel: { vowel: { a: 1 }, bandwidthScale: 1.4, sourceDb: -6, upperDb: -6 },
    voices: [
        { shape: 'impulse', cents: 9, level: 0.9, phase: 0.17, formantScale: 1.04 },
        { shape: 'impulse', cents: -8, level: 0.9, phase: 0.53, formantScale: 0.96 },
        { shape: 'impulse', cents: 16, level: 0.7, phase: 0.79, formantScale: 1.07 },
        { shape: 'impulse', cents: -15, level: 0.7, phase: 0.37, formantScale: 0.94 }
    ],
    sides: [
        { pan: -250, cents: -3, vibratoHz: 4.9 },
        { pan: 250, cents: 3, vibratoHz: 5.4 }
    ],
    breath: 0.12,
    layouts: {
        medium: { lowRoot: 30, highRoot: 96, step: 2, maxLoopSeconds: 4 },
        small: { lowRoot: 30, highRoot: 96, step: 3, maxLoopSeconds: 1 }
    },
    generators: {
        [GeneratorType.InitialAttenuation]: 421,
        [GeneratorType.AttackVolEnv]: timecents(0.3),
        [GeneratorType.DecayVolEnv]: timecents(4),
        [GeneratorType.SustainVolEnv]: 25,
        [GeneratorType.ReleaseVolEnv]: timecents(1.5),
        [GeneratorType.InitialFilterFc]: absoluteCents(3000),
        ...familySends('ensemble'),
        [GeneratorType.AttackModEnv]: -12000,
        [GeneratorType.DecayModEnv]: timecents(0.2),
        [GeneratorType.SustainModEnv]: 1000,
        [GeneratorType.ModEnvToPitch]: -20,
        [GeneratorType.ModEnvToFilterFc]: -900,
        [GeneratorType.DelayVibLFO]: timecents(0.45),
        [GeneratorType.VibLfoToPitch]: 9,
        [GeneratorType.FreqModLFO]: absoluteCents(0.4),
        [GeneratorType.DelayModLFO]: timecents(0.3),
        [GeneratorType.ModLfoToVolume]: 10,
        [GeneratorType.ModLfoToFilterFc]: 80
    },
    modulators: ensembleModulators(-1200, 600)
});

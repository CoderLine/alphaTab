import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import { absoluteCents, timecents } from 'src/gen/KeySplits';
import type { ManifestPart } from 'src/manifest/Model';
import { familySends } from 'src/manifests/pilot/Shared';
import { ensembleModulators, vocalEnsemble } from 'src/manifests/pilot/VocalEnsemble';

/**
 * GM 53 Voice Oohs, a synthesized STAND-IN until a cleared recording exists: six singers per key
 * (three detuned pulse trains with their own formant scale, twice, panned apart) and breath noise
 * through formants between "oh" and "oo" of the voice type of the register; a softer attack with a
 * deeper scoop, and a deeper delayed vibrato at a different rate per side.
 */
export const VoiceOohsPart: ManifestPart = vocalEnsemble({
    id: 'voice-oohs',
    label: 'Ooh',
    presetName: 'Voice Oohs',
    program: 53,
    vowel: { vowel: { o: 0.4, u: 0.6 }, bandwidthScale: 1.3, sourceDb: -4, upperDb: -4 },
    voices: [
        { shape: 'impulse', cents: 7, level: 0.85, phase: 0.29, formantScale: 1.03 },
        { shape: 'impulse', cents: -6, level: 0.85, phase: 0.61, formantScale: 0.97 }
    ],
    sides: [
        { pan: -250, cents: -2, vibratoHz: 5.2 },
        { pan: 250, cents: 2, vibratoHz: 5.7 }
    ],
    breath: 0.1,
    layouts: {
        medium: { lowRoot: 30, highRoot: 96, step: 3, maxLoopSeconds: 4 },
        small: { lowRoot: 30, highRoot: 98, step: 4, maxLoopSeconds: 1.2 }
    },
    generators: {
        [GeneratorType.InitialAttenuation]: 282,
        [GeneratorType.AttackVolEnv]: timecents(0.22),
        [GeneratorType.DecayVolEnv]: timecents(4),
        [GeneratorType.SustainVolEnv]: 20,
        [GeneratorType.ReleaseVolEnv]: timecents(1.2),
        ...familySends('ensemble'),
        [GeneratorType.InitialFilterFc]: absoluteCents(2400),
        [GeneratorType.AttackModEnv]: -12000,
        [GeneratorType.DecayModEnv]: timecents(0.2),
        [GeneratorType.SustainModEnv]: 1000,
        [GeneratorType.ModEnvToPitch]: -30,
        [GeneratorType.ModEnvToFilterFc]: -900,
        [GeneratorType.DelayVibLFO]: timecents(0.3),
        [GeneratorType.VibLfoToPitch]: 16,
        [GeneratorType.FreqModLFO]: absoluteCents(0.5),
        [GeneratorType.DelayModLFO]: timecents(0.25),
        [GeneratorType.ModLfoToVolume]: 8,
        [GeneratorType.ModLfoToFilterFc]: 60
    },
    modulators: ensembleModulators(-1200, 600)
});

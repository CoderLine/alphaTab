import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { OwnWorkSource } from 'src/build/Register';
import { absoluteCents, OctaveRoots, rootSplits, timecents } from 'src/gen/KeySplits';
import type { GeneratedSampleSpec, InstrumentZoneSpec, ManifestPart, WaveVoice } from 'src/manifest/Model';
import { DefaultModulator, GeneralController, overrideDefaultModulator } from 'src/manifest/Modulators';

/** The oscillators beside the base saw: a wide saw ensemble with a thin pulse for the bow-like edge. */
const Voices: Array<WaveVoice> = [
    { shape: 'saw', cents: 9, level: 0.9, phase: 0.27 },
    { shape: 'saw', cents: -12, level: 0.8, phase: 0.58 },
    { shape: 'pulse', duty: 0.3, cents: 5, level: 0.45, phase: 0.81 }
];

/** Loop length that fits the smallest detune of `Voices` at `rootKey`, within the memory cap. */
function loopSeconds(rootKey: number): number {
    const hz = 440 * 2 ** ((rootKey - 69) / 12);
    return Math.min(2.2, 1 / (hz * (2 ** (5 / 1200) - 1)));
}

/** Pan (0.1 %) and extra detune (cents) of the left and right copy of each stack. */
const Sides: Array<{ pan: number; cents: number }> = [
    { pan: -350, cents: -3 },
    { pan: 350, cents: 3 }
];

const splits = rootSplits(OctaveRoots);

const samples: Array<GeneratedSampleSpec> = splits.map(s => ({
    id: `synstr2-${s.rootKey}`,
    name: `SynStr2 ${s.rootKey}`,
    source: OwnWorkSource.id,
    wave: {
        shape: 'saw',
        rootKey: s.rootKey,
        maxKey: s.maxKey,
        stack: { voices: Voices, loopSeconds: loopSeconds(s.rootKey) }
    }
}));

const zones: Array<InstrumentZoneSpec> = splits.flatMap(s =>
    Sides.map(side => ({
        keyRange: s.keyRange,
        sample: `synstr2-${s.rootKey}`,
        generators: { [GeneratorType.Pan]: side.pan, [GeneratorType.FineTune]: side.cents }
    }))
);

/**
 * GM 51 SynthStrings 2: per octave one seamless loop of three detuned saws and a detuned pulse, played
 * twice per key panned apart, through a half key-tracked low-pass that opens with the attack and
 * with velocity. Brighter and faster than Pad 2 (warm): 90 ms attack, 0.6 s release, a delayed
 * vibrato and a chorus send.
 */
export const SynthStrings2: ManifestPart = {
    samples,
    instruments: [
        {
            id: 'synth-strings2',
            name: 'Synth Strings 2',
            global: {
                generators: {
                    [GeneratorType.SampleModes]: LoopMode.Loop,
                    [GeneratorType.InitialAttenuation]: 312,
                    [GeneratorType.AttackVolEnv]: timecents(0.09),
                    [GeneratorType.DecayVolEnv]: timecents(2.5),
                    [GeneratorType.SustainVolEnv]: 40,
                    [GeneratorType.ReleaseVolEnv]: timecents(0.6),
                    [GeneratorType.InitialFilterFc]: absoluteCents(700),
                    [GeneratorType.InitialFilterQ]: 30,
                    [GeneratorType.AttackModEnv]: timecents(0.12),
                    [GeneratorType.DecayModEnv]: timecents(1.4),
                    [GeneratorType.SustainModEnv]: 450,
                    [GeneratorType.ReleaseModEnv]: timecents(0.6),
                    [GeneratorType.ModEnvToFilterFc]: 1800,
                    [GeneratorType.FreqVibLFO]: absoluteCents(5.2),
                    [GeneratorType.DelayVibLFO]: timecents(0.45),
                    [GeneratorType.VibLfoToPitch]: 7,
                    [GeneratorType.ReverbEffectsSend]: 300,
                    [GeneratorType.ChorusEffectsSend]: 400
                },
                modulators: [
                    ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
                    {
                        source: { index: GeneralController.NoteOnKeyNumber },
                        destination: GeneratorType.InitialFilterFc,
                        amount: 4800
                    }
                ]
            },
            zones
        }
    ],
    presets: [{ name: 'Synth Strings 2', bank: 0, program: 51, zones: [{ instrument: 'synth-strings2' }] }]
};

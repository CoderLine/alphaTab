import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { OwnWorkSource } from 'src/build/Register';
import { absoluteCents, OctaveRoots, rootSplits, timecents } from 'src/gen/KeySplits';
import type { GeneratedSampleSpec, InstrumentZoneSpec, ManifestPart, WaveVoice } from 'src/manifest/Model';
import { DefaultModulator, GeneralController, overrideDefaultModulator } from 'src/manifest/Modulators';

/** The oscillators beside the base saw of every root. */
const Voices: Array<WaveVoice> = [
    { shape: 'saw', cents: 7, level: 0.85, phase: 0.31 },
    { shape: 'pulse', duty: 0.4, cents: -6, level: 0.7, phase: 0.63 }
];

/** Loop length that fits the smallest detune of `Voices` at `rootKey`, within the memory cap. */
function loopSeconds(rootKey: number): number {
    const hz = 440 * Math.pow(2, (rootKey - 69) / 12);
    const exact = 1 / (hz * (Math.pow(2, 6 / 1200) - 1));
    return Math.min(2.5, exact);
}

/** Pan (0.1 %) and extra detune (cents) of the left and right copy of each stack. */
const Sides: Array<{ pan: number; cents: number }> = [
    { pan: -400, cents: -4 },
    { pan: 400, cents: 4 }
];

const splits = rootSplits(OctaveRoots);

const samples: Array<GeneratedSampleSpec> = splits.map(s => ({
    id: `pad2-warm-${s.rootKey}`,
    name: `Pad2 Warm ${s.rootKey}`,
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
        sample: `pad2-warm-${s.rootKey}`,
        generators: { [GeneratorType.Pan]: side.pan, [GeneratorType.FineTune]: side.cents }
    }))
);

/**
 * GM 89 Pad 2 (warm): per octave one seamless loop of two detuned saws and a detuned pulse, played
 * twice per key panned apart and detuned against each other, with slow attack and long release
 * through a half key-tracked low-pass that opens slowly, a slow filter LFO and a high chorus send.
 */
export const Pad2Warm: ManifestPart = {
    samples,
    instruments: [
        {
            id: 'pad2-warm',
            name: 'Pad 2 Warm',
            global: {
                generators: {
                    [GeneratorType.SampleModes]: LoopMode.Loop,
                    [GeneratorType.InitialAttenuation]: 300,
                    [GeneratorType.AttackVolEnv]: timecents(0.7),
                    [GeneratorType.DecayVolEnv]: timecents(4),
                    [GeneratorType.SustainVolEnv]: 20,
                    [GeneratorType.ReleaseVolEnv]: timecents(2.2),
                    [GeneratorType.InitialFilterFc]: absoluteCents(480),
                    [GeneratorType.InitialFilterQ]: 20,
                    [GeneratorType.AttackModEnv]: timecents(1),
                    [GeneratorType.DecayModEnv]: timecents(3),
                    [GeneratorType.SustainModEnv]: 600,
                    [GeneratorType.ReleaseModEnv]: timecents(2),
                    [GeneratorType.ModEnvToFilterFc]: 1500,
                    [GeneratorType.FreqModLFO]: absoluteCents(0.35),
                    [GeneratorType.DelayModLFO]: timecents(0.5),
                    [GeneratorType.ModLfoToFilterFc]: 150,
                    [GeneratorType.ReverbEffectsSend]: 350,
                    [GeneratorType.ChorusEffectsSend]: 500
                },
                modulators: [
                    ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1200),
                    {
                        source: { index: GeneralController.NoteOnKeyNumber },
                        destination: GeneratorType.InitialFilterFc,
                        amount: 3200
                    }
                ]
            },
            zones
        }
    ],
    presets: [{ name: 'Pad 2 Warm', bank: 0, program: 89, zones: [{ instrument: 'pad2-warm' }] }]
};

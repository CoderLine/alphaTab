import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { OwnWorkSource } from 'src/build/Register';
import { absoluteCents, OctaveRoots, rootSplits, timecents } from 'src/gen/KeySplits';
import type { GeneratedSampleSpec, InstrumentZoneSpec, ManifestPart } from 'src/manifest/Model';
import { DefaultModulator, GeneralController, overrideDefaultModulator } from 'src/manifest/Modulators';

/** Detune of each of the two voices against the played pitch, in cents. */
const VoiceDetune = 6;

const splits = rootSplits(OctaveRoots);

const samples: Array<GeneratedSampleSpec> = splits.map(s => ({
    id: `lead2-saw-${s.rootKey}`,
    name: `Lead2 Saw ${s.rootKey}`,
    source: OwnWorkSource.id,
    wave: { shape: 'saw', rootKey: s.rootKey, maxKey: s.maxKey }
}));

const zones: Array<InstrumentZoneSpec> = splits.flatMap(s =>
    [-VoiceDetune, VoiceDetune].map(cents => ({
        keyRange: s.keyRange,
        sample: `lead2-saw-${s.rootKey}`,
        generators: { [GeneratorType.FineTune]: cents }
    }))
);

/**
 * GM 81 Lead 2 (sawtooth): two band-limited saws per key, one octave multisample each, detuned
 * against each other, through a key-tracked low-pass that opens on the attack and with velocity.
 * Mod wheel vibrato comes from the default CC1 modulator at the LFO rate set here.
 */
export const Lead2Sawtooth: ManifestPart = {
    samples,
    instruments: [
        {
            id: 'lead2-sawtooth',
            name: 'Lead 2 Sawtooth',
            global: {
                generators: {
                    [GeneratorType.SampleModes]: LoopMode.Loop,
                    [GeneratorType.InitialAttenuation]: 164,
                    [GeneratorType.AttackVolEnv]: timecents(0.004),
                    [GeneratorType.DecayVolEnv]: timecents(1.2),
                    [GeneratorType.SustainVolEnv]: 30,
                    [GeneratorType.ReleaseVolEnv]: timecents(0.22),
                    [GeneratorType.InitialFilterFc]: absoluteCents(500),
                    [GeneratorType.InitialFilterQ]: 40,
                    [GeneratorType.AttackModEnv]: timecents(0.002),
                    [GeneratorType.DecayModEnv]: timecents(0.45),
                    [GeneratorType.SustainModEnv]: 500,
                    [GeneratorType.ReleaseModEnv]: timecents(0.22),
                    [GeneratorType.ModEnvToFilterFc]: 2400,
                    [GeneratorType.FreqVibLFO]: absoluteCents(5.6),
                    [GeneratorType.DelayVibLFO]: timecents(0.05),
                    [GeneratorType.ReverbEffectsSend]: 200,
                    [GeneratorType.ChorusEffectsSend]: 100
                },
                modulators: [
                    ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1800),
                    {
                        source: { index: GeneralController.NoteOnKeyNumber },
                        destination: GeneratorType.InitialFilterFc,
                        amount: 6400
                    }
                ]
            },
            zones
        }
    ],
    presets: [{ name: 'Lead 2 Sawtooth', bank: 0, program: 81, zones: [{ instrument: 'lead2-sawtooth' }] }]
};

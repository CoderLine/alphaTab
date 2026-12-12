import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { OwnWorkSource } from 'src/build/Register';
import type {
    BankManifest,
    GeneratedSampleSpec,
    InstrumentSpec,
    InstrumentZoneSpec,
    PresetSpec,
    WaveShape
} from 'src/manifest/Model';
import { DefaultModulator, GeneralController, overrideDefaultModulator } from 'src/manifest/Modulators';

/** Wave roots C1..C8; each wave covers the keys from 6 below to 5 above its root. */
const Roots: ReadonlyArray<number> = [24, 36, 48, 60, 72, 84, 96, 108];
/** Pitch bend headroom in semitones the band limit allows for above the zone's top key. */
const BendHeadroom = 2;

function lead(shape: WaveShape, label: string, program: number, name: string) {
    const samples: Array<GeneratedSampleSpec> = [];
    const zones: Array<InstrumentZoneSpec> = [];
    Roots.forEach((root, i) => {
        const lo = i === 0 ? 0 : root - 6;
        const hi = i === Roots.length - 1 ? 127 : root + 5;
        const id = `${label}-${root}`;
        samples.push({
            id,
            name: `${label} ${root}`,
            source: OwnWorkSource.id,
            wave: { shape, rootKey: root, maxKey: Math.min(127, hi + BendHeadroom) }
        });
        zones.push({ keyRange: [lo, hi], sample: id });
    });
    const instrument: InstrumentSpec = {
        id: label,
        name,
        global: {
            generators: {
                [GeneratorType.SampleModes]: LoopMode.Loop,
                [GeneratorType.InitialAttenuation]: 80,
                [GeneratorType.InitialFilterFc]: 6000,
                [GeneratorType.InitialFilterQ]: 60,
                [GeneratorType.AttackVolEnv]: -9000,
                [GeneratorType.DecayVolEnv]: 0,
                [GeneratorType.SustainVolEnv]: 30,
                [GeneratorType.ReleaseVolEnv]: -2800,
                [GeneratorType.AttackModEnv]: -10000,
                [GeneratorType.DecayModEnv]: -1000,
                [GeneratorType.SustainModEnv]: 600,
                [GeneratorType.ReleaseModEnv]: -2800,
                [GeneratorType.ModEnvToFilterFc]: 3600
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
    };
    const preset: PresetSpec = { name, bank: 0, program, zones: [{ instrument: label }] };
    return { samples, instruments: [instrument], presets: [preset] };
}

/**
 * End-to-end demo bank from own-work waveforms only: Square Lead (80) and Saw Lead (81), one looped
 * band-limited wave per octave, with a filter envelope, velocity-to-filter and key-to-filter tracking.
 */
export const DemoManifest: BankManifest = {
    name: 'alphaTab GM demo',
    comment: 'Demo bank of the alphaTab soundfont build pipeline.',
    outputs: {
        small: { sampleRate: 22050, quality: 3 },
        medium: { sampleRate: 44100, quality: 6 }
    },
    parts: [lead('square', 'sqr', 80, 'Square Lead'), lead('saw', 'saw', 81, 'Saw Lead')]
};

import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { OwnWorkSource } from 'src/build/Register';
import { absoluteCents, rootSplits } from 'src/gen/KeySplits';
import { type VowelOptions, vowelFormants } from 'src/gen/Vowels';
import type {
    GeneratedSampleSpec,
    GeneratorAmounts,
    InstrumentSpec,
    InstrumentZoneSpec,
    ManifestPart,
    OutputName,
    WaveVoice
} from 'src/manifest/Model';
import {
    DefaultModulator,
    GeneralController,
    type ModulatorSpec,
    overrideDefaultModulator
} from 'src/manifest/Modulators';
import { gmSends, velocityToAttenuation } from 'src/manifests/pilot/Shared';

/** How one output lays out the keyboard: roots from `lowRoot` every `step` semitones, loops at most `maxLoopSeconds`. */
export interface EnsembleLayout {
    lowRoot: number;
    highRoot: number;
    step: number;
    maxLoopSeconds: number;
}

export interface VocalEnsembleSpec {
    /** Prefix of sample and instrument ids. */
    id: string;
    /** Short label for `shdr`/`inst` names (at most 8 characters). */
    label: string;
    presetName: string;
    program: number;
    vowel: VowelOptions;
    /** Singers beside the base voice of every stack. */
    voices: Array<WaveVoice>;
    /** Breath noise through the vowel's formants relative to the voices (`WaveStack.breath`). */
    breath: number;
    /**
     * Pan (0.1 %), extra detune (cents) and vibrato rate of the copies of each stack played per key;
     * different rates keep the halves of the ensemble from swaying in step.
     */
    sides: Array<{ pan: number; cents: number; vibratoHz: number }>;
    layouts: Record<OutputName, EnsembleLayout>;
    generators: GeneratorAmounts;
    modulators: Array<ModulatorSpec>;
}

function roots(layout: EnsembleLayout): Array<number> {
    const result: Array<number> = [];
    for (let k = layout.lowRoot; k <= layout.highRoot; k += layout.step) {
        result.push(k);
    }
    return result;
}

/** Loop length in which the closest two voices beat once, within `maxSeconds`. */
function loopSeconds(rootKey: number, voices: Array<WaveVoice>, maxSeconds: number): number {
    const cents = [0, ...voices.map(v => v.cents)].sort((a, b) => a - b);
    let closest = Number.POSITIVE_INFINITY;
    for (let i = 1; i < cents.length; i++) {
        closest = Math.min(closest, cents[i] - cents[i - 1] || closest);
    }
    const hz = 440 * Math.pow(2, (rootKey - 69) / 12);
    return Math.min(maxSeconds, 1 / (hz * (Math.pow(2, closest / 1200) - 1)));
}

/**
 * A synthesized vocal ensemble: per root one seamless loop of detuned pulse trains (one per singer,
 * each with its own formant scale) and breath noise, shaped by the formants of the vowel at that
 * root, played once per side, panned, detuned and with its own vibrato rate. Each output carries
 * its own roots and loop lengths.
 */
export function vocalEnsemble(spec: VocalEnsembleSpec): ManifestPart {
    const samples: Array<GeneratedSampleSpec> = [];
    const instruments: Array<InstrumentSpec> = [];
    for (const output of ['medium', 'small'] as Array<OutputName>) {
        const layout = spec.layouts[output];
        const tag = output === 'medium' ? 'M' : 'S';
        const zones: Array<InstrumentZoneSpec> = [];
        for (const s of rootSplits(roots(layout))) {
            const id = `${spec.id}-${output}-${s.rootKey}`;
            samples.push({
                id,
                name: `${spec.label} ${tag} ${s.rootKey}`,
                source: OwnWorkSource.id,
                outputs: { medium: { include: output === 'medium' }, small: { include: output === 'small' } },
                wave: {
                    shape: 'impulse',
                    rootKey: s.rootKey,
                    maxKey: s.maxKey,
                    formants: vowelFormants(s.rootKey, spec.vowel),
                    stack: {
                        voices: spec.voices,
                        breath: spec.breath,
                        loopSeconds: loopSeconds(s.rootKey, spec.voices, layout.maxLoopSeconds)
                    }
                }
            });
            for (const side of spec.sides) {
                zones.push({
                    keyRange: s.keyRange,
                    sample: id,
                    generators: {
                        [GeneratorType.Pan]: side.pan,
                        [GeneratorType.FineTune]: side.cents,
                        [GeneratorType.FreqVibLFO]: absoluteCents(side.vibratoHz)
                    }
                });
            }
        }
        instruments.push({
            id: `${spec.id}-${output}`,
            name: `${spec.presetName.slice(0, 17)} ${tag}`,
            outputs: [output],
            global: {
                generators: { [GeneratorType.SampleModes]: LoopMode.Loop, ...spec.generators },
                modulators: spec.modulators
            },
            zones
        });
    }
    return {
        samples,
        instruments,
        presets: [
            {
                name: spec.presetName,
                bank: 0,
                program: spec.program,
                zones: instruments.map(i => ({ instrument: i.id }))
            }
        ]
    };
}

/**
 * Modulators of the vocal ensembles: softer notes darker and slower to speak (`attackVelocityCents`
 * off the attack at full velocity), a low-pass rising two octaves over the keyboard, and
 * GeneralUser-style velocity curve and effect sends.
 */
export function ensembleModulators(attackVelocityCents: number, velocityAttenuation: number): Array<ModulatorSpec> {
    return [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1200),
        {
            source: { index: GeneralController.NoteOnKeyNumber },
            destination: GeneratorType.InitialFilterFc,
            amount: 2400
        },
        {
            source: { index: GeneralController.NoteOnVelocity },
            destination: GeneratorType.AttackVolEnv,
            amount: attackVelocityCents
        },
        ...velocityToAttenuation(velocityAttenuation),
        ...gmSends()
    ];
}

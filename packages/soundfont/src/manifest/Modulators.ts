import { GeneratorType, TransformType } from '@coderline/alphasynth/core/core/SynthTypes';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';

/**
 * SF2 modulator source curve (SF2 §8.2.1, bits 10-15 of `sfModSrcOper`).
 * alphaSynth keeps its own copy module-private, so the values are restated here.
 */
export enum ModulatorCurve {
    Linear = 0,
    Concave = 1,
    Convex = 2,
    Switch = 3
}

/** General controller palette (SF2 §8.2.1) used when `cc` is false. */
export enum GeneralController {
    NoController = 0,
    NoteOnVelocity = 2,
    NoteOnKeyNumber = 3,
    PolyPressure = 10,
    ChannelPressure = 13,
    PitchWheel = 14,
    PitchWheelSensitivity = 16,
    Link = 127
}

/** One modulator source descriptor; encodes to a 16-bit `SFModulator` word. */
export interface ModulatorSource {
    /** General controller (`cc` false) or MIDI CC number (`cc` true). */
    index: GeneralController | number;
    cc?: boolean;
    /** Max-to-min direction (the `D` bit). */
    negative?: boolean;
    bipolar?: boolean;
    curve?: ModulatorCurve;
}

/** A modulator record as authored in a manifest (SF2 §8.2). */
export interface ModulatorSpec {
    source: ModulatorSource | number;
    destination: GeneratorType;
    amount: number;
    /** Omitted means "no controller": the secondary source evaluates to 1. */
    amountSource?: ModulatorSource | number;
    transform?: TransformType;
}

/** The ten SF2 2.04 default modulators (§8.4.1-§8.4.10), in spec order. */
export enum DefaultModulator {
    VelocityToAttenuation = 0,
    VelocityToFilterCutoff = 1,
    ChannelPressureToVibratoDepth = 2,
    ModWheelToVibratoDepth = 3,
    VolumeToAttenuation = 4,
    PanToPan = 5,
    ExpressionToAttenuation = 6,
    ReverbSend = 7,
    ChorusSend = 8,
    PitchWheelToFineTune = 9
}

/**
 * FluidSynth's identity for default modulator §8.4.2: secondary source velocity, switch, unipolar,
 * positive (`fluid_synth.c` `default_vel2filter_mod`). FluidSynth forces any modulator with this exact
 * identity to contribute 0 (`fluid_mod_get_value`), so it is only useful for cancelling.
 */
export const FluidSynthVelocityToFilterAmountSource: number = encodeModulatorSource({
    index: GeneralController.NoteOnVelocity,
    curve: ModulatorCurve.Switch
});

export function encodeModulatorSource(source: ModulatorSource | number): number {
    if (typeof source === 'number') {
        return source & 0xffff;
    }
    const index = source.index & 0x7f;
    return (
        ((source.curve ?? ModulatorCurve.Linear) << 10) |
        ((source.bipolar ? 1 : 0) << 9) |
        ((source.negative ? 1 : 0) << 8) |
        ((source.cc ? 1 : 0) << 7) |
        index
    );
}

/** The SF2 2.04 record of a default modulator as alphaSynth applies it. */
export function defaultModulatorRecord(id: DefaultModulator): ModulatorSpec {
    const d = ModulatorProcessor.createDefaultModulators()[id];
    return {
        source: d.srcOper,
        destination: d.destOper as GeneratorType,
        amount: d.amount,
        amountSource: d.amtSrcOper,
        transform: d.transOper as TransformType
    };
}

/**
 * Records that replace a default modulator's amount in an instrument zone (SF2 §9.5.1 identity:
 * source, destination, amount source, transform). `amount` 0 cancels it.
 *
 * For §8.4.2 (velocity to filter cutoff) a second, zero-amount record with FluidSynth's identity is
 * added so engines that implement FluidSynth's variant with a non-zero amount are cancelled too; the
 * 2.04 record carries the authored amount in both alphaSynth (replaces its default) and FluidSynth
 * (added beside its neutralised default).
 */
export function overrideDefaultModulator(id: DefaultModulator, amount: number): Array<ModulatorSpec> {
    const record = defaultModulatorRecord(id);
    record.amount = amount;
    const result: Array<ModulatorSpec> = [record];
    if (id === DefaultModulator.VelocityToFilterCutoff) {
        result.push({
            source: record.source,
            destination: GeneratorType.InitialFilterFc,
            amount: 0,
            amountSource: FluidSynthVelocityToFilterAmountSource,
            transform: TransformType.Linear
        });
    }
    return result;
}

export function cancelDefaultModulator(id: DefaultModulator): Array<ModulatorSpec> {
    return overrideDefaultModulator(id, 0);
}

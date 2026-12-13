import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type {
    GeneratorAmounts,
    KeyRange,
    OutputName,
    OutputSpec,
    PresetZoneSpec,
    ZoneSpecBase
} from 'src/manifest/Model';
import {
    DefaultModulator,
    GeneralController,
    type ModulatorSpec,
    overrideDefaultModulator
} from 'src/manifest/Modulators';
import { loadPartData } from 'src/sources/Fetch';
import type { MasterAnalysis, PartData } from 'src/sources/Model';

export const PilotOutputs: Record<OutputName, OutputSpec> = {
    small: { sampleRate: 22050, quality: 3 },
    medium: { sampleRate: 44100, quality: 6 }
};

/** MIDI key of a note name such as `A0`, `D#1`, `eb3` or `Gb2`; `c4Key` is the key the name `C4` denotes. */
export function noteKey(name: string, c4Key: number = 60): number {
    const m = /^([a-gA-G])([#b]?)(-?\d+)$/.exec(name);
    if (m === null) {
        throw new Error(`not a note name: ${name}`);
    }
    const steps: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
    const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    return c4Key + (Number(m[3]) - 4) * 12 + steps[m[1].toLowerCase()] + accidental;
}

/** Key ranges that split the keyboard between ascending root keys at the midpoints; the outer zones reach 0 and 127. */
export function splitKeyboard(roots: ReadonlyArray<number>): Array<KeyRange> {
    return roots.map((r, i) => {
        const lo = i === 0 ? 0 : Math.floor((roots[i - 1] + r) / 2) + 1;
        const hi = i === roots.length - 1 ? 127 : Math.floor((r + roots[i + 1]) / 2);
        return [lo, hi];
    });
}

/** SF2 timecents of a duration in seconds. */
export function timecents(seconds: number): number {
    return Math.round(1200 * Math.log2(seconds));
}

/** Reverb and chorus sends as GeneralUser GS sets them (CC91 35 %, CC93 30 %). */
export function gmSends(): Array<ModulatorSpec> {
    return [
        ...overrideDefaultModulator(DefaultModulator.ReverbSend, 350),
        ...overrideDefaultModulator(DefaultModulator.ChorusSend, 300)
    ];
}

/** Instrument families that share one reverb and chorus send level. */
export type SendFamily =
    | 'piano'
    | 'acousticGuitar'
    | 'cleanGuitar'
    | 'drivenGuitar'
    | 'bass'
    | 'strings'
    | 'ensemble'
    | 'brass'
    | 'reed'
    | 'pipe';

/**
 * Reverb and chorus send generators in 0.1 % per family, GeneralUser GS's per-program values. They add
 * to the `gmSends` modulators, so at the default CC91 = 40, CC93 = 0 a piano sends 7 % + 11 % to the reverb.
 */
const FamilySends: Readonly<Record<SendFamily, { reverb: number; chorus: number }>> = {
    piano: { reverb: 70, chorus: 0 },
    acousticGuitar: { reverb: 50, chorus: 0 },
    cleanGuitar: { reverb: 70, chorus: 140 },
    drivenGuitar: { reverb: 30, chorus: 70 },
    bass: { reverb: 30, chorus: 50 },
    strings: { reverb: 70, chorus: 0 },
    ensemble: { reverb: 140, chorus: 0 },
    brass: { reverb: 140, chorus: 0 },
    reed: { reverb: 70, chorus: 0 },
    pipe: { reverb: 70, chorus: 0 }
};

/** `InstrumentZoneSpec.stereoWidth` of the medium stereo pairs (piano, strings): ±25 % around the zone's pan. */
export const NarrowStereoWidth: number = 250;

/** The send generators of `family` (see `FamilySends`). */
export function familySends(family: SendFamily): GeneratorAmounts {
    const s = FamilySends[family];
    return { [GeneratorType.ReverbEffectsSend]: s.reverb, [GeneratorType.ChorusEffectsSend]: s.chorus };
}

/** A second take simulated by playing the instrument twice, detuned and panned apart. */
export interface Doubling {
    /** Detune of each copy, one up and one down. */
    cents: number;
    /** Pan of each copy to either side, in 0.1 %. */
    pan: number;
}

/**
 * Preset zones that play `instrument` once, or twice per note with `doubling`: the copies are tuned
 * ±`cents` and panned ±`pan`, each 3 dB down so the pair keeps the level of one uncorrelated take.
 * `zone` applies to every copy.
 */
export function presetLayers(instrument: string, doubling?: Doubling, zone?: ZoneSpecBase): Array<PresetZoneSpec> {
    if (doubling === undefined) {
        return [{ ...zone, instrument }];
    }
    return [-1, 1].map(side => ({
        ...zone,
        instrument,
        generators: {
            ...zone?.generators,
            [GeneratorType.FineTune]: side * doubling.cents,
            [GeneratorType.Pan]: side * doubling.pan,
            [GeneratorType.InitialAttenuation]: 30
        }
    }));
}

/** Velocity to attenuation with the default concave curve at `amount` centibels (GeneralUser: 800). */
export function velocityToAttenuation(amount: number): Array<ModulatorSpec> {
    return overrideDefaultModulator(DefaultModulator.VelocityToAttenuation, amount);
}

/** The committed data of a part; the build reads stored loop points and tuning from it. */
export function partData(dataFile: string): PartData {
    return loadPartData(dataFile);
}

/** `shdr.chPitchCorrection` that cancels a measured deviation, or 0 when it is unmeasured or beyond ±99 cents. */
export function fineTuneFor(analysis: MasterAnalysis | undefined): number {
    const c = analysis?.cents;
    return c === undefined || Math.abs(c) > 99 ? 0 : -Math.round(c);
}

export const FullyOpenFilterFc: number = 13500;

/** SF2 absolute cents (`InitialFilterFc`) of a cutoff frequency. */
export function filterCents(hz: number): number {
    return Math.round(1200 * Math.log2(hz / 8.176));
}

/**
 * Low-pass of the electric basses, as GeneralUser GS's: `hz`, opened at the attack by a modulation
 * envelope sweep of 1200 cents that closes within `pluckSeconds`; `BassVelocityToPluck` widens the
 * sweep with velocity.
 */
export function bassFilter(hz: number, pluckSeconds: number): GeneratorAmounts {
    return {
        [GeneratorType.InitialFilterFc]: filterCents(hz),
        [GeneratorType.ModEnvToFilterFc]: 1200,
        [GeneratorType.AttackModEnv]: -12000,
        [GeneratorType.DecayModEnv]: timecents(pluckSeconds),
        [GeneratorType.SustainModEnv]: 1000,
        [GeneratorType.ReleaseModEnv]: timecents(pluckSeconds)
    };
}

/** Up to 1800 cents more pluck sweep (`bassFilter`) at full velocity. */
export const BassVelocityToPluck: ModulatorSpec = {
    source: { index: GeneralController.NoteOnVelocity },
    destination: GeneratorType.ModEnvToFilterFc,
    amount: 1800
};

/** Longest decay the volume envelope can express (SF2 caps decay at 8000 timecents, about 100 s). */
const MaxDecayTimecents = 8000;

/**
 * Zone-level volume envelope for a master prepared with `flattenLoop` and a loop crossfade of
 * `crossfadeSeconds`: the recording carries the natural decay up to the flattened region, then the
 * envelope continues it at the measured slope (decay spans 100 dB). Overrides any key scaling of hold
 * and decay. Empty when the master has no stored loop or slope.
 */
export function loopEnvelope(
    analysis: MasterAnalysis | undefined,
    masterRate: number,
    crossfadeSeconds: number
): GeneratorAmounts {
    const loop = analysis?.loop;
    const slope = analysis?.loopSlopeDb;
    if (loop === undefined || slope === undefined) {
        return {};
    }
    const lead = Math.min(crossfadeSeconds, (loop.end - loop.start) / masterRate);
    const decaySeconds = 100 / Math.max(0.01, -slope);
    return {
        [GeneratorType.HoldVolEnv]: Math.max(-12000, timecents(Math.max(0.001, loop.start / masterRate - lead))),
        [GeneratorType.KeynumToVolEnvHold]: 0,
        [GeneratorType.DecayVolEnv]: Math.min(MaxDecayTimecents, timecents(decaySeconds)),
        [GeneratorType.KeynumToVolEnvDecay]: 0
    };
}

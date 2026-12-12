import type { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ModulatorSpec } from 'src/manifest/Modulators';
import type { SourceSet } from 'src/sources/Model';

/** The two banks built from one set of manifests. */
export type OutputName = 'small' | 'medium';

export const OutputNames: ReadonlyArray<OutputName> = ['small', 'medium'];

/** Per-output treatment of one sample. Omitted fields fall back to the output's defaults. */
export interface SampleOutputOptions {
    /** `false` drops the sample and every zone that plays it from this output. */
    include?: boolean;
    sampleRate?: number;
    /** libvorbis quality (`-q:a`), used when the sample is stored compressed. */
    quality?: number;
    /** Stores a stereo master as one channel: the mean of left and right, scaled to the pair's peak. */
    mono?: boolean;
}

/** Loop points in frames of the master file. */
export interface LoopSpec {
    start: number;
    end: number;
}

/** `impulse`: a band-limited pulse train, every harmonic at the level of the saw's fundamental (a flat source for `WaveSpec.formants`). */
export type WaveShape = 'sine' | 'saw' | 'square' | 'pulse' | 'triangle' | 'impulse';

/** One further oscillator of a detuned stack. */
export interface WaveVoice {
    shape: WaveShape;
    /** Duty cycle of `pulse` in (0, 1). */
    duty?: number;
    /** Detune against the base voice; rounded so the voice completes whole cycles per loop, and never 0 when non-zero. */
    cents: number;
    /** Amplitude relative to the base voice. Default 1. */
    level?: number;
    /** Start phase in cycles [0, 1). Default 0. */
    phase?: number;
    /** Factor on the frequencies of `WaveSpec.formants` for this voice, as for a singer with a longer or shorter vocal tract. Default 1. */
    formantScale?: number;
}

/** One resonance of a spectral envelope (`WaveSpec.formants`). */
export interface Formant {
    hz: number;
    /** Width between the -3 dB points. */
    bandwidthHz: number;
    gainDb: number;
}

/**
 * Detuned oscillators summed into one seamless loop of about `loopSeconds`: every voice completes a
 * whole number of cycles in it, so the slowest beat between two voices is `1 / loopSeconds` Hz.
 */
export interface WaveStack {
    voices: Array<WaveVoice>;
    loopSeconds: number;
    /** Level of noise through `WaveSpec.formants` relative to the RMS of the voices (0.1 = -20 dB), repeating with the loop. Default 0. */
    breath?: number;
}

/** A band-limited waveform rendered in code (own work, no third-party samples). */
export interface WaveSpec {
    /** Shape of the base voice. */
    shape: WaveShape;
    /** Duty cycle of `pulse` in (0, 1). */
    duty?: number;
    /** Voices beside the base voice. A stack is always looped (`seconds` must be omitted). */
    stack?: WaveStack;
    /** Nominal MIDI key of the wave; the exact pitch follows from the integer loop length. */
    rootKey: number;
    /** Highest key the wave is played at (pitch bend included); bounds its harmonics. */
    maxKey: number;
    /**
     * Parallel resonances that weight every partial by their summed response at the partial's
     * frequency at the root pitch (a vowel-like spectral envelope). Omitted: the shape's own spectrum.
     */
    formants?: Array<Formant>;
    /** Peak level in (0, 1]. Default 0.9. */
    peak?: number;
    /** Omitted: a looped periodic wave. Set: an unlooped tone of this length with a short fade-out. */
    seconds?: number;
}

interface SampleSpecBase {
    /** Manifest-wide unique id referenced by instrument zones. */
    id: string;
    /** `shdr` name, at most 19 ASCII characters (stereo adds ` L`/` R` within that limit). */
    name: string;
    /** Source register id; the licence gate requires status `cleared`. */
    source: string;
    outputs?: Partial<Record<OutputName, SampleOutputOptions>>;
}

/** A recorded master (WAV/FLAC/... decoded with ffmpeg). Stereo masters become two linked samples. */
export interface FileSampleSpec extends SampleSpecBase {
    /** Relative to the masters root of the build. */
    file: string;
    rootKey: number;
    /** `shdr.chPitchCorrection` in cents (-99..99). */
    fineTune?: number;
    loop?: LoopSpec;
}

export interface GeneratedSampleSpec extends SampleSpecBase {
    wave: WaveSpec;
}

export type SampleSpec = FileSampleSpec | GeneratedSampleSpec;

export type KeyRange = [number, number];

/**
 * Generator amounts of one zone, keyed by `GeneratorType`. Key and velocity ranges, `instrument` and
 * `sampleID` are structural and live in their own zone fields.
 */
export type GeneratorAmounts = Partial<Record<GeneratorType, number>>;

export interface ZoneSpecBase {
    keyRange?: KeyRange;
    velRange?: KeyRange;
    generators?: GeneratorAmounts;
    modulators?: Array<ModulatorSpec>;
}

export interface InstrumentZoneSpec extends ZoneSpecBase {
    /**
     * Sample id. A stereo sample expands into a left and a right zone, panned `stereoWidth` to either
     * side of the zone's `Pan` (default 0) and clamped to ±500.
     */
    sample: string;
    /** Half the distance between the left and right channel's pan of a stereo sample, in 0.1 %. Default 500. */
    stereoWidth?: number;
}

export interface InstrumentSpec {
    id: string;
    /** `inst` name, at most 19 ASCII characters. */
    name: string;
    global?: ZoneSpecBase;
    zones: Array<InstrumentZoneSpec>;
    /** Outputs that carry this instrument. Default: all. */
    outputs?: Array<OutputName>;
}

export interface PresetZoneSpec extends ZoneSpecBase {
    instrument: string;
}

/** Budget class of a preset (see the budget table). */
export enum Tier {
    Tier1 = 1,
    Tier2 = 2,
    Tier3 = 3
}

export interface PresetSpec {
    /** `phdr` name, at most 19 ASCII characters. */
    name: string;
    /** 0-127 melodic, 128 percussion. */
    bank: number;
    program: number;
    /** Omitted: derived from the GM program/drum-kit tier table. */
    tier?: Tier;
    global?: ZoneSpecBase;
    zones: Array<PresetZoneSpec>;
}

/** Defaults applied to every sample of an output. */
export interface OutputSpec {
    sampleRate: number;
    quality: number;
}

/** One manifest part: a group of samples, instruments and presets (e.g. one GM family). */
export interface ManifestPart {
    samples?: Array<SampleSpec>;
    instruments?: Array<InstrumentSpec>;
    presets?: Array<PresetSpec>;
    /** Third-party files fetched and prepared into the masters this part's samples play. */
    sources?: SourceSet;
}

export interface BankManifest {
    /** `INAM`, at most 255 characters. */
    name: string;
    /** Free text placed before the generated credits summary in `ICMT`. */
    comment?: string;
    outputs: Record<OutputName, OutputSpec>;
    parts: Array<ManifestPart>;
}

export function isGeneratedSample(sample: SampleSpec): sample is GeneratedSampleSpec {
    return (sample as GeneratedSampleSpec).wave !== undefined;
}

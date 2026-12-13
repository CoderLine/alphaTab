/** One file of a third-party source, downloaded into the sources cache. */
export interface FetchSpec {
    /** Immutable URL (pinned commit, release asset, archive.org file). */
    url: string;
    /** Path below the sources cache directory. */
    path: string;
    /**
     * Name of one entry of the zip archive at `url`: only that entry is read, by HTTP range requests,
     * and stored at `path`. Its sha256 is recorded under `<url>#<zipEntry>`.
     */
    zipEntry?: string;
}

/** A further file summed into a master (e.g. another microphone of the same take). */
export interface MixSpec {
    from: FetchSpec;
    /** Gain of this file relative to `from`. Default 0. */
    gainDb?: number;
    /**
     * Frames by which this file lags `from`; the file is shifted that much earlier (fractional frames
     * by windowed-sinc interpolation) before it is summed. Default: the stored `MixAlignment` with
     * `alignGroup`, otherwise 0.
     */
    delayFrames?: number;
    /** Flips the polarity of this file. Default: the stored `MixAlignment` with `alignGroup`, otherwise false. */
    invert?: boolean;
    /**
     * Measures `delayFrames` and `invert` with `prepare-sources --analyze` (see `measureAlignment`): one
     * value per mix position for all masters of the part that name the same group, since the
     * microphone positions are those of one recording session. The result is stored per master.
     */
    alignGroup?: string;
}

/** Measured lag and polarity of a mixed file against its `from` file. */
export interface MixAlignment {
    delayFrames: number;
    invert: boolean;
    /** Normalised correlation of this master's transient window at the group's lag, after the polarity flip. */
    correlation: number;
}

/** Automatic searches run by `prepare-sources --analyze`; their results are stored in the part's data file. */
export interface AnalysisSpec {
    /** Level in dBFS above which the onset is detected; the master starts `preRoll` frames earlier. Default -50. */
    onsetDb?: number;
    /** Frames kept before the detected onset. Default 32. */
    preRoll?: number;
    /**
     * Searches a loop in this window of the master, in seconds from the master start. `trim` cuts the
     * master to end `LoopTailFrames` after the loop.
     */
    loop?: { from: number; to: number; minSeconds: number; maxSeconds: number; trim?: boolean; starts?: number };
    /** Nominal fundamental in Hz; measures the tuning deviation of the master's sustain. */
    pitchHz?: number;
}

/**
 * How one master is derived from a fetched source file. Every frame count refers to the source file's
 * native sample rate; resampling happens in the bank build.
 */
export interface MasterSpec {
    /** Written below the masters root; `FileSampleSpec.file` refers to it. */
    file: string;
    from: FetchSpec;
    /** Files summed onto `from` before every other step (see `mixSources`). */
    mix?: Array<MixSpec>;
    /** Downmix to one channel. Default: keep the source's channels. */
    mono?: boolean;
    /** First source frame of the master; omitted until `--analyze` detected the onset. */
    start?: number;
    /** Master length in frames, fades included; clipped to the source. */
    length: number;
    fadeInFrames?: number;
    fadeOutFrames: number;
    gainDb?: number;
    /**
     * Scales every master of `group` (within one part) by the same gain, so the loudest of them peaks at
     * `peakDb` dBFS; applied after `gainDb`. Keeps the level relations inside the group, e.g. the
     * velocity layers of one note.
     */
    normalize?: { group: string; peakDb: number };
    /** Lowers the master's peaks by this many dB with a look-ahead limiter (see `limitPeaks`); applied before `normalize`. */
    limitDb?: number;
    /** Compresses the master's dynamics (see `compressDynamics`); applied after `gainDb`, before the fades. */
    compress?: CompressSpec;
    /** Re-amps the derived master (see `driveAmp`); applied after the fades, before the searches. */
    drive?: DriveSpec;
    /** Filters the derived master with these bands in order (see `equalize`); applied after `drive`, before the searches. */
    eq?: Array<EqBand>;
    analysis?: AnalysisSpec;
    /**
     * Makes the stored loop and the crossfade source before it level-stationary (`flattenLoop` from
     * the crossfade start), so every pass plays at one level, and stores the decay rate of the late decay (the loop search window up to the loop end)
     * as `MasterAnalysis.loopSlopeDb` for the volume envelope. Applied before `loopCrossfade`.
     */
    flattenLoop?: boolean;
    /** Crossfades the end of the stored loop into the audio before its start, so the junction is seamless. */
    loopCrossfade?: LoopCrossfade;
}

/**
 * Over the last `seconds` before the loop end, the master fades from its own audio into the audio
 * that precedes the loop start; at the end it equals that audio, so the jump back continues the
 * waveform. The frames after the loop end repeat the frames after the loop start. Clamped to the
 * loop length and to the frames before the loop start.
 */
export interface LoopCrossfade {
    seconds: number;
    /**
     * `linear` (default) keeps the level of correlated segments, as loop points chosen on matching
     * waveforms are; `equalPower` keeps the energy of uncorrelated (noisy) segments. `auto` takes
     * `equalPower` when the correlation of the two segments is below √2 − 1, where both curves miss
     * the level at the midpoint by the same amount, and `linear` otherwise.
     */
    curve?: 'linear' | 'equalPower' | 'auto';
}

/**
 * A feed-forward compressor with a peak detector linked over all channels. Levels are relative to the
 * master's own peak, so the same settings shape every velocity layer of a piece alike; the output
 * level is left to `normalize`.
 */
export interface CompressSpec {
    /** Level in dB relative to the master's peak (≤ 0) above which the gain is reduced. */
    thresholdDb: number;
    /** Input dB above the threshold per output dB (≥ 1). */
    ratio: number;
    /** Width in dB of the soft knee centred on the threshold. Default 0. */
    kneeDb?: number;
    /** Time constant in ms with which the gain falls towards a higher reduction. */
    attackMs: number;
    /** Time constant in ms with which the gain recovers. */
    releaseMs: number;
    /** The gain reacts this many ms before the level that causes it. Default 0. */
    lookaheadMs?: number;
}

/**
 * A mild overdrive and a speaker cabinet for a direct (DI) recording: a fixed pre-emphasis (high-pass
 * 100 Hz, +6 dB at 750 Hz), a soft clipper `tanh(g·x + bias) − tanh(bias)` at 4× the sample rate and
 * a fixed cabinet response (low resonance at 110 Hz, dip at 400 Hz, presence at 2.2 kHz, high-pass
 * 80 Hz, 12 dB/octave low-pass at 7.5 kHz). The output level is left to `normalize`.
 */
export interface DriveSpec {
    /** `g` in dB: gain into the clipper relative to the derived master (a full-scale sine at 0 dB just reaches the knee). */
    gainDb: number;
    /** Offset before the clipper; a positive value clips the positive half-wave earlier, adding even harmonics. Default 0. */
    bias?: number;
}

/**
 * One band of a preparation equaliser, an RBJ biquad: `highpass` and `lowpass` at `hz` with quality
 * `q`, `peak` centred on `hz`, and shelves with slope 1 whose midpoint (half the gain) is at `hz`.
 */
export interface EqBand {
    kind: 'highpass' | 'lowpass' | 'peak' | 'lowShelf' | 'highShelf';
    hz: number;
    /** Default √½, which gives the shelves slope 1. */
    q?: number;
    /** Gain of `peak` and the shelves. Default 0. */
    gainDb?: number;
}

/** Frames a loop-trimmed master keeps after the loop end, faded out. */
export const LoopTailFrames: number = 16;

/** Results of the automatic searches for one master, in master frames. */
export interface MasterAnalysis {
    start: number;
    /** Master length after a loop trim. */
    length?: number;
    loop?: { start: number; end: number; error: number };
    /** Measured deviation of the sustain pitch from `pitchHz` in cents. */
    cents?: number;
    /** Level change of the late decay in dB per second (negative while decaying), with `flattenLoop`. */
    loopSlopeDb?: number;
    /** Per `MasterSpec.mix` entry with an `alignGroup`, in mix order; `null` for entries without one. */
    mix?: Array<MixAlignment | null>;
}

/**
 * The committed data of a manifest part: sha256 per fetched URL (recorded by the first fetch, verified
 * on every later one) and the analysis results per master file.
 */
export interface PartData {
    sha256: Record<string, string>;
    masters: Record<string, MasterAnalysis>;
}

/** The fetch and preparation inputs of one manifest part. */
export interface SourceSet {
    /** Absolute path of the part's `PartData` JSON file. */
    dataFile: string;
    masters: Array<MasterSpec>;
}

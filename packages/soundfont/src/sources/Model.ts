/** One file of a third-party source, downloaded into the sources cache. */
export interface FetchSpec {
    /** Immutable URL (pinned commit, release asset, archive.org file). */
    url: string;
    /** Path below the sources cache directory. */
    path: string;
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
    analysis?: AnalysisSpec;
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

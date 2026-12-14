import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';

/**
 * A resolved, immutable snapshot of one SF2 modulator record (SF2 §8.2).
 *
 * Fields mirror the `sfModList` binary layout. Consumed by the modulator
 * engine to route controller or envelope signals to generator destinations.
 * The `srcOper` and `amtSrcOper` fields are bit-packed descriptor words
 * encoding source index, curve type, polarity, and direction.
 *
 * @internal
 */
export interface IModulator {
    /** Source controller descriptor (`sfModSrcOper`): index, curve type, polarity, and direction bits. */
    readonly srcOper: number;
    /** Destination generator index (`sfModDestOper`), matching a `GeneratorType` value. */
    readonly destOper: number;
    /** Signed scale factor applied to the source value after curve evaluation. */
    readonly amount: number;
    /** Secondary (amount) source descriptor; 0 means no secondary modulation. */
    readonly amtSrcOper: number;
    /** Output transform applied after curve evaluation — see `TransformType` (SF2 §8.2.1). */
    readonly transOper: number;
}

/**
 * A fully resolved, immutable instrument region ready for voice playback.
 *
 * Created by `Sf2RegionResolver` from raw SF2 hydra records and stored in
 * `IPreset`. Once constructed it never changes; the voice engine reads these
 * fields directly without any further SF2 parsing.
 *
 * Sample bounds (`sampleStart`/`sampleEnd`/`loopStart`/`loopEnd`) are absolute
 * indices into `sampleData`, already incorporating all fine and coarse offset
 * generators (SF2 §8.1.3 gen 0–4, 12, 45, 50), and lie within the sample's own
 * range `[dataStart, dataEnd]`. Key and velocity ranges define the
 * zone this region covers; multiple regions may overlap for layered sounds.
 *
 * @internal
 */
export interface IRegion {
    /**
     * Merged generator array of length `SynthConstants.GeneratorCount` (61),
     * indexed by `GeneratorType`. Built by layering instrument defaults, then
     * instrument global/local overrides, then preset additive offsets (SF2 §8.5).
     */
    readonly generators: Float64Array;
    /**
     * Index in `sampleData` of the sample's first point (`dwStart`, 0 for a decoded SF3 sample). No bound and no
     * modulated address offset reaches below it. Mutable for SF3 re-resolution after OGG decode.
     */
    dataStart: number;
    /**
     * Index in `sampleData` one past the sample's last point (`dwEnd`, the decoded length for SF3); readable. No
     * bound and no modulated address offset reaches beyond it. Mutable for SF3 re-resolution after OGG decode.
     */
    dataEnd: number;
    /** Sample-pool index of the first playable sample frame. Mutable for SF3 re-resolution after OGG decode. */
    sampleStart: number;
    /** Sample-pool index one past the last playable sample frame. Mutable for SF3 re-resolution after OGG decode. */
    sampleEnd: number;
    /** Sample-pool index of the loop start point. Mutable for SF3 re-resolution after OGG decode. */
    loopStart: number;
    /** Sample-pool index of the loop end point. Mutable for SF3 re-resolution after OGG decode. */
    loopEnd: number;
    /** Lowest MIDI key number this region responds to (inclusive, 0–127). */
    readonly keyLo: number;
    /** Highest MIDI key number this region responds to (inclusive, 0–127). */
    readonly keyHi: number;
    /** Lowest MIDI velocity this region responds to (inclusive, 0–127). */
    readonly velLo: number;
    /** Highest MIDI velocity this region responds to (inclusive, 0–127). */
    readonly velHi: number;
    /**
     * Fully merged modulator list: SF2 defaults overridden by instrument zone
     * modulators, then preset zone modulators appended (SF2 §8.5).
     */
    readonly modulators: Array<IModulator>;
    /** Sample pool backing this region; check `isReady()` before reading during SF3 decode. */
    readonly sampleData: ISampleData;
    /** Native sample rate in Hz, from `shdr.sampleRate`. */
    readonly sampleRate: number;
    /**
     * MIDI key number corresponding to the sample's original pitch.
     * Set from `GeneratorType.OverridingRootKey` when ≥ 0, otherwise from `shdr.originalPitch`.
     */
    readonly rootKey: number;
    /** Fine-tuning correction in cents from `shdr.pitchCorrection` (range ±99). */
    readonly pitchCorrection: number;
}

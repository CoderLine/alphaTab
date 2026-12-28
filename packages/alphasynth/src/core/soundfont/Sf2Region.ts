import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';

/**
 * Immutable `IModulator` implementation produced by `Sf2RegionResolver`.
 *
 * Stores the five fields of an `sfModList` record verbatim after the
 * resolver has applied the SF2 §8.5 merge rules (defaults overridden by
 * instrument zones, preset zones appended).
 *
 * @internal
 */
export class Sf2Modulator implements IModulator {
    readonly srcOper: number;
    readonly destOper: number;
    readonly amount: number;
    readonly amtSrcOper: number;
    readonly transOper: number;

    constructor(srcOper: number, destOper: number, amount: number, amtSrcOper: number, transOper: number) {
        this.srcOper = srcOper;
        this.destOper = destOper;
        this.amount = amount;
        this.amtSrcOper = amtSrcOper;
        this.transOper = transOper;
    }
}

/**
 * Immutable `IRegion` implementation produced by `Sf2RegionResolver`.
 *
 * Holds the fully resolved state of one instrument zone: merged generators,
 * absolute sample bounds, key/velocity range, merged modulators, and a
 * reference to the shared sample pool. All fields are set once in the
 * constructor and never mutated; the voice engine may read them from any
 * context without synchronisation.
 *
 * For stereo samples `Sf2RegionResolver` creates two `Sf2Region` instances
 * (one per channel) with `generators[Pan]` pre-adjusted to ±500 (full
 * left/right) and each pointing to its own sample bounds within the pool.
 *
 * @internal
 */
export class Sf2Region implements IRegion {
    readonly generators: Float64Array;
    /** Mutable for SF3 re-resolution after OGG decode. */
    dataStart: number;
    /** Mutable for SF3 re-resolution after OGG decode. */
    dataEnd: number;
    /** Mutable for SF3 re-resolution after OGG decode. */
    sampleStart: number;
    /** Mutable for SF3 re-resolution after OGG decode. */
    sampleEnd: number;
    /** Mutable for SF3 re-resolution after OGG decode. */
    loopStart: number;
    /** Mutable for SF3 re-resolution after OGG decode. */
    loopEnd: number;
    readonly keyLo: number;
    readonly keyHi: number;
    readonly velLo: number;
    readonly velHi: number;
    readonly modulators: Array<IModulator>;
    readonly sampleData: ISampleData;
    readonly sampleRate: number;
    readonly rootKey: number;
    readonly pitchCorrection: number;

    constructor(
        generators: Float64Array,
        sampleStart: number,
        sampleEnd: number,
        loopStart: number,
        loopEnd: number,
        keyLo: number,
        keyHi: number,
        velLo: number,
        velHi: number,
        modulators: Array<IModulator>,
        sampleData: ISampleData,
        sampleRate: number,
        rootKey: number,
        pitchCorrection: number
    ) {
        this.generators = generators;
        this.dataStart = sampleStart;
        this.dataEnd = sampleEnd;
        this.sampleStart = sampleStart;
        this.sampleEnd = sampleEnd;
        this.loopStart = loopStart;
        this.loopEnd = loopEnd;
        this.keyLo = keyLo;
        this.keyHi = keyHi;
        this.velLo = velLo;
        this.velHi = velHi;
        this.modulators = modulators;
        this.sampleData = sampleData;
        this.sampleRate = sampleRate;
        this.rootKey = rootKey;
        this.pitchCorrection = pitchCorrection;
    }

    /**
     * Sets the data range and the sample bounds from the sample header and the address offset generators
     * (SF2 §8.1.3 gens 0–4, 12, 45, 50). Every bound is clamped to `[dataStart, dataEnd]`, the loop independently
     * of the start and end offsets, so a start offset beyond the loop start keeps the sample's loop
     * (FluidSynth `fluid_rvoice_check_sample_sanity`); `sampleStart <= sampleEnd` and `loopStart <= loopEnd`.
     *
     * @param dataStart Index of the sample's first point in `sampleData`.
     * @param dataEnd Index one past the sample's last point in `sampleData`; must be readable.
     * @param sampleLoopStart Loop start of the sample header, in `sampleData` indices.
     * @param sampleLoopEnd Loop end of the sample header, in `sampleData` indices.
     */
    resolveBounds(dataStart: number, dataEnd: number, sampleLoopStart: number, sampleLoopEnd: number): void {
        const gens = this.generators;
        this.dataStart = dataStart;
        this.dataEnd = dataEnd;
        this.sampleEnd = Sf2Region._clamp(dataEnd + gens[1] + gens[12] * 32768, dataStart, dataEnd);
        this.sampleStart = Sf2Region._clamp(dataStart + gens[0] + gens[4] * 32768, dataStart, this.sampleEnd);
        this.loopStart = Sf2Region._clamp(sampleLoopStart + gens[2] + gens[45] * 32768, dataStart, dataEnd);
        this.loopEnd = Sf2Region._clamp(sampleLoopEnd + gens[3] + gens[50] * 32768, this.loopStart, dataEnd);
    }

    private static _clamp(value: number, lo: number, hi: number): number {
        return value < lo ? lo : value > hi ? hi : value;
    }
}

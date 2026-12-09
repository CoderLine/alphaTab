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
}

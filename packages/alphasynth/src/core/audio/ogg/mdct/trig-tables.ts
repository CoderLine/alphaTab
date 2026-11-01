import { BitUtils } from '@coderline/alphasynth/core/audio/ogg/mdct/bit-utils';

/**
 * Precomputed twiddle factors and bit-reversal table for iMDCT.
 *
 * @internal
 */
export class ImdctTables {
    readonly n: number; // block size N
    readonly n2: number; // N/2
    readonly n4: number; // N/4
    readonly twiddleRe: Float64Array; // cos twiddles, length N/4
    readonly twiddleIm: Float64Array; // -sin twiddles, length N/4
    readonly bitReverse: Uint32Array; // bit-reversal for FFT size N/4

    constructor(
        n: number,
        n2: number,
        n4: number,
        twiddleRe: Float64Array,
        twiddleIm: Float64Array,
        bitReverse: Uint32Array
    ) {
        this.n = n;
        this.n2 = n2;
        this.n4 = n4;
        this.twiddleRe = twiddleRe;
        this.twiddleIm = twiddleIm;
        this.bitReverse = bitReverse;
    }
}

/**
 * Memoised factory for {@link ImdctTables}, keyed by block size.
 *
 * @internal
 */
export class ImdctTableCache {
    private static readonly _cache: Map<number, ImdctTables> = new Map<number, ImdctTables>();

    /**
     * Returns (and caches) precomputed iMDCT tables for a given block size.
     * @param n Block size — must be a power of 2 >= 4.
     */
    static create(n: number): ImdctTables {
        const cached = ImdctTableCache._cache.get(n);
        if (cached) {
            return cached;
        }

        if (n < 4 || (n & (n - 1)) !== 0) {
            throw new Error(`Block size must be power of 2 >= 4, got ${n}`);
        }

        const n2 = n / 2;
        const n4 = n / 4;

        const twiddleRe = new Float64Array(n4);
        const twiddleIm = new Float64Array(n4);
        for (let j = 0; j < n4; j++) {
            const angle = ((2 * Math.PI) / n) * (j + 0.125);
            twiddleRe[j] = Math.cos(angle);
            twiddleIm[j] = -Math.sin(angle);
        }

        const bitReverse = BitUtils.createBitReversalTable(n4);
        const tables = new ImdctTables(n, n2, n4, twiddleRe, twiddleIm, bitReverse);
        ImdctTableCache._cache.set(n, tables);
        return tables;
    }
}

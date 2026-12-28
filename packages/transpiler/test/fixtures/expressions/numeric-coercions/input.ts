/**
 * Numeric lowering corner cases:
 *  - bit-op results feeding arithmetic become doubles (no integer division, no Kotlin Int)
 *  - signed integer literals in a division are doubles (`-128 / -256` is 0.5)
 *  - integer literals outside the int range inside bit ops wrap like ToInt32
 *  - `Readonly<T>` resolves to T
 *  - `for (;;)` has a `true` condition
 *  - a widened literal const passed to a defaulted parameter needs no nullable cast
 *  - `Promise.reject` carries the expected result type
 *
 * @public
 */
export class NumericCoercions {
    private static readonly _table: Readonly<Float64Array> = new Float64Array(4);

    public halves(a: number, b: number): number {
        return ((a >> 2) - (b >> 1)) / (a & 3);
    }

    public signedRatio(): number {
        return -128 / -256;
    }

    public topBit(r: number): boolean {
        return (r & 0x80000000) !== 0;
    }

    public swapBits(n: number): number {
        return ((n & 0xaaaaaaaa) >> 1) | ((n & 0x55555555) << 1);
    }

    public first(): number {
        return NumericCoercions._table[0];
    }

    public loop(limit: number): number {
        let i = 0;
        for (;;) {
            i++;
            if (i > limit) {
                break;
            }
        }
        return i;
    }

    public scaled(value: number, factor: number = 2): number {
        return value * factor;
    }

    public callScaled(): number {
        const factor = 512;
        return this.scaled(1, factor);
    }

    public fail(): Promise<string | null> {
        return Promise.reject(new Error('failed'));
    }
}

/**
 * @public
 */
export class BitComparisons {
    public static readonly linkSource: number = 127;

    public isLink(srcOper: number): boolean {
        return (srcOper & 0xff) === BitComparisons.linkSource;
    }

    public isOdd(n: number): boolean {
        return (n & 1) === 1;
    }

    public epsilonCeil(distance: number, rate: number): number {
        return Math.ceil(distance / rate - 1e-9);
    }
}

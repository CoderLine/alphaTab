import { describe, expect, it } from 'vitest';

describe('numeric family collections', () => {
    it('lists of nullable family types', () => {
        const optional: Array<int32 | null> = [5];
        expect(optional.length).toBe(1);
        const firstOptional: int32 = optional[0] ?? -1;
        const firstValue: number = firstOptional;
        expect(firstValue).toBe(5);
    });

    it('Math.min/max of int32 values and int32 arguments from lengths and literal sums', () => {
        const a: int32 = 2000000000;
        const b: int32 = -7;
        const low: int32 = Math.min(a, b);
        const high: int32 = Math.max(a, b);
        const clamped: int32 = Math.min(Math.max(b, 0), 10);
        const lowValue: number = low;
        const highValue: number = high;
        const clampedValue: number = clamped;
        expect(lowValue).toBe(-7);
        expect(highValue).toBe(2000000000);
        expect(clampedValue).toBe(0);
        const values: Array<number> = [0.5, 1.5, 2.5];
        const text: string = 'four';
        const sum: int32 = NumericCollectionHelpers.addInts(values.length, text.length);
        const sumValue: number = sum;
        expect(sumValue).toBe(7);
        const constant: int32 = NumericCollectionHelpers.addInts(346 + 5, -1 + 2);
        const constantValue: number = constant;
        expect(constantValue).toBe(352);
    });
});

/** @internal */
class NumericCollectionHelpers {
    public static addInts(x: int32, y: int32): int32 {
        return x + y;
    }
}

import { describe, expect, it } from 'vitest';

/**
 * ECMAScript semantics of 32-bit integer operators that the C# and Kotlin ports must reproduce.
 */
describe('NumericOperatorsTests', () => {
    it('unsignedShiftYieldsNonNegative', () => {
        const minusOne = -1;
        const big = 4294967295;
        const topBit = 2147483648;
        expect(minusOne >>> 0).toBe(4294967295);
        expect(big >>> 1).toBe(2147483647);
        expect(topBit >>> 0).toBe(2147483648);
        expect((topBit >>> 4) >>> 4).toBe(8388608);
        expect((big >>> 0) + 1).toBe(4294967296);
    });

    it('unsignedShiftInsideBitOperations', () => {
        const minusOne = -1;
        const big = 4294967295;
        expect((big >>> 1) ^ 1).toBe(2147483646);
        expect((minusOne >>> 28) & 0xff).toBe(15);
        expect((minusOne >>> 0) | 0).toBe(-1);
    });

    it('unsignedShiftAssignment', () => {
        let v = -16;
        v >>>= 2;
        expect(v).toBe(1073741820);
    });

    it('bitOperationsWrapLiteralsToInt32', () => {
        const r = -2147483647;
        expect(r & 0x80000000).toBe(-2147483648);
        expect((r & 0x80000000) !== 0).toBe(true);
    });

    it('integerMultiplication', () => {
        expect(Math.imul(4294967295, 5)).toBe(-5);
        expect(Math.imul(3, 4)).toBe(12);
    });
});

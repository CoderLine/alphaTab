import { BitUtils } from '@coderline/alphasynth/core/audio/ogg/mdct/bit-utils';
import { describe, expect, it } from 'vitest';

describe('createBitReversalTable', () => {
    it('Test 1: N=8 produces [0,4,2,6,1,5,3,7]', () => {
        const table = BitUtils.createBitReversalTable(8);
        expect(Array.from(table)).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
    });

    it('Test 2: Involution — applying permutation twice yields identity (N=64)', () => {
        const table = BitUtils.createBitReversalTable(64);
        for (let i = 0; i < 64; i++) {
            expect(table[table[i]]).toBe(i);
        }
    });
});

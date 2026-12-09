import { VorbisLookupTables } from '@coderline/alphasynth/core/audio/ogg/VorbisLookupTables';
import { describe, expect, it } from 'vitest';

describe('VorbisLookupTables.floorDb', () => {
    it('has 256 entries running from 1.0649863e-07 to 1', () => {
        expect(VorbisLookupTables.floorDb.length).toBe(256);
        expect(VorbisLookupTables.floorDb[0]).toBe(Math.fround(1.0649863e-7));
        expect(VorbisLookupTables.floorDb[255]).toBe(1);
    });

    it('matches the floor1_inverse_dB_table values at interior indices (float32 exact)', () => {
        const expected: Map<number, number> = new Map<number, number>();
        expected.set(1, 1.1341951e-7);
        expected.set(64, 5.9888571e-6);
        expected.set(128, 3.3677815e-4);
        expected.set(200, 0.03133962676);
        expected.set(254, 0.93897980452);
        for (const [i, v] of expected) {
            expect(VorbisLookupTables.floorDb[i]).toBe(Math.fround(v));
        }
    });

    it('is the geometric series ratio^(i-255) rounded to float32', () => {
        const ratio = Math.exp(Math.log(1 / 1.0649863e-7) / 255);
        for (let i = 0; i < 256; i++) {
            const want = Math.fround(Math.pow(ratio, i - 255));
            expect(Math.abs(VorbisLookupTables.floorDb[i] - want) / want).toBeLessThan(1e-6);
        }
    });
});

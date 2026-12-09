import { ImdctTableCache } from '@coderline/alphasynth/core/audio/ogg/mdct/trig-tables';
import { describe, expect, it } from 'vitest';

describe('createImdctTables', () => {
    it('Test 3: Unit circle — twiddleRe[j]² + twiddleIm[j]² ≈ 1 (N=256)', () => {
        const t = ImdctTableCache.create(256);
        for (let j = 0; j < t.n4; j++) {
            const mag2 = Math.pow(t.twiddleRe[j], 2) + Math.pow(t.twiddleIm[j], 2);
            expect(Math.abs(mag2 - 1.0)).toBeLessThan(1e-15);
        }
    });

    it('Test 4: Caching — same object returned for same N', () => {
        expect(ImdctTableCache.create(256)).toBe(ImdctTableCache.create(256));
    });

    it('Test 5: Dimensions N=256 and N=2048', () => {
        const t256 = ImdctTableCache.create(256);
        expect(t256.n4).toBe(64);
        expect(t256.twiddleRe.length).toBe(64);
        expect(t256.twiddleIm.length).toBe(64);
        expect(t256.bitReverse.length).toBe(64);

        const t2048 = ImdctTableCache.create(2048);
        expect(t2048.n4).toBe(512);
        expect(t2048.twiddleRe.length).toBe(512);
        expect(t2048.twiddleIm.length).toBe(512);
        expect(t2048.bitReverse.length).toBe(512);
    });
});

import { describe, expect, it } from 'vitest';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';

describe('PercussionMapperTests', () => {
    it('gp6-element-variation-to-articulation', () => {
        // hihat: closed, half, open
        expect(PercussionMapper.articulationFromElementVariation(10, 0)).toBe(42);
        expect(PercussionMapper.articulationFromElementVariation(10, 1)).toBe(92);
        expect(PercussionMapper.articulationFromElementVariation(10, 2)).toBe(46);
    });

    it('gp6-unknown-variation-falls-back-to-first-variation', () => {
        expect(PercussionMapper.articulationFromElementVariation(10, 3)).toBe(42);
        expect(PercussionMapper.articulationFromElementVariation(15, 16)).toBe(51);
        expect(PercussionMapper.articulationFromElementVariation(1, 17)).toBe(38);
    });
});

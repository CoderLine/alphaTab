import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { describe, expect, it } from 'vitest';

describe('PercussionMapperTests', () => {
    it('names-the-default-kit', () => {
        let count = 0;
        for (const [uniqueId, articulation] of PercussionMapper.instrumentArticulations) {
            expect(articulation.uniqueId).toBe(uniqueId);
            expect(articulation.name.length, uniqueId).toBeGreaterThan(0);
            count++;
        }
        expect(count).toBe(PercussionMapper.instrumentArticulations.size);
        expect(count).toBeGreaterThan(90);

        expect(PercussionMapper.getArticulationById(37)!.name).toBe('Snare (side stick)');
        // the names Guitar Pro shows: both kick drums are "Kick (hit)", without the numbering of alphaTex
        expect(PercussionMapper.getArticulationById(35)!.name).toBe('Kick (hit)');
        expect(PercussionMapper.getArticulationById(36)!.name).toBe('Kick (hit)');
        expect(PercussionMapper.instrumentArticulations.get('Charley.46')!.name).toBe('Hi-Hat (open)');
        expect(PercussionMapper.getArticulationById(-5)).toBeNull();
    });
});

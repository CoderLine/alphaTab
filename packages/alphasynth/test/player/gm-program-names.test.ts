import { GmProgramNames } from 'src/player/GmProgramNames';
import { describe, expect, it } from 'vitest';

describe('GmProgramNamesTest', () => {
    it('names the General MIDI programs', () => {
        expect(GmProgramNames.get(0, 0)).toBe('Acoustic Grand Piano');
        expect(GmProgramNames.get(0, 127)).toBe('Gunshot');
        expect(GmProgramNames.get(25, 0)).toBe('Standard Drum Kit');
    });

    it('numbers the programs without a name', () => {
        expect(GmProgramNames.get(0, 128)).toBe('Program 128');
        expect(GmProgramNames.get(0, -1)).toBe('Program -1');
    });
});

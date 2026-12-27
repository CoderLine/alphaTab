import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { formatTuning } from '../src/state/score-info';

function load(tex: string): alphaTab.model.Track {
    const importer = new alphaTab.importer.AlphaTexImporter();
    importer.initFromString(tex, new alphaTab.Settings());
    return importer.readScore().tracks[0];
}

describe('formatTuning', () => {
    it('spells the strings as in the score', () => {
        expect(formatTuning(load('\\tuning (Eb4 Bb3 Gb3 Db3 Ab2 Eb2) 3.3'))).toBe('Eb Ab Db Gb Bb Eb');
        expect(formatTuning(load('\\tuning (D#4 A#3 F#3 C#3 G#2 D#2) 3.3'))).toBe('D# G# C# F# A# D#');
    });

    it('shows a dash without strings', () => {
        expect(formatTuning(load('C4'))).toBe('—');
    });
});

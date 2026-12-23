import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Fingers } from '@coderline/alphatab/model/Fingers';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { FingeringMode } from '@coderline/alphatab/NotationSettings';
import { FingeringGroupGlyph } from '@coderline/alphatab/rendering/glyphs/FingeringGroupGlyph';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('FingeringSymbolsTests', () => {
    // the symbols of the index finger of the left and of the right hand
    function symbols(program: number, mode: FingeringMode): MusicFontSymbol[] {
        const settings = new Settings();
        settings.notation.fingeringMode = mode;
        const score = ScoreLoader.loadAlphaTex(`\\instrument ${program} C4`, settings);
        const beat = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        return [
            FingeringGroupGlyph.fingerToMusicFontSymbol(settings, beat, Fingers.IndexFinger, true),
            FingeringGroupGlyph.fingerToMusicFontSymbol(settings, beat, Fingers.IndexFinger, false)
        ];
    }

    it('piano', () => {
        const expected = [MusicFontSymbol.Fingering2, MusicFontSymbol.FingeringILower];
        expect(symbols(0, FingeringMode.ScoreDefault)).toEqual(expected);
        expect(symbols(0, FingeringMode.SingleNoteEffectBand)).toEqual(expected);
    });

    it('guitar', () => {
        const expected = [MusicFontSymbol.Fingering1, MusicFontSymbol.FingeringILower];
        expect(symbols(24, FingeringMode.ScoreDefault)).toEqual(expected);
        expect(symbols(24, FingeringMode.SingleNoteEffectBand)).toEqual(expected);
    });

    it('force-piano', () => {
        const expected = [MusicFontSymbol.Fingering2, MusicFontSymbol.Fingering2];
        expect(symbols(24, FingeringMode.ScoreForcePiano)).toEqual(expected);
        expect(symbols(0, FingeringMode.SingleNoteEffectBandForcePiano)).toEqual(expected);
    });
});

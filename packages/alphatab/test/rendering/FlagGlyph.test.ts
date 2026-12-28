import { Duration } from '@coderline/alphatab/model/Duration';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { FlagGlyph } from '@coderline/alphatab/rendering/glyphs/FlagGlyph';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { describe, expect, it } from 'vitest';

describe('FlagGlyphTests', () => {
    it('256th', () => {
        expect(FlagGlyph.getSymbol(Duration.TwoHundredFiftySixth, BeamDirection.Up)).toBe(MusicFontSymbol.Flag256thUp);
        expect(FlagGlyph.getSymbol(Duration.TwoHundredFiftySixth, BeamDirection.Down)).toBe(
            MusicFontSymbol.Flag256thDown
        );
    });
});

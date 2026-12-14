import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import { ArticulationGlyph } from '@coderline/alphatab/rendering/glyphs/ArticulationGlyph';

/**
 * The articulation marks of a beat, in stacking order from the notehead outwards
 * (Gould, Behind Bars: the smallest signs go closest to the notehead).
 * @internal
 */
export enum ArticulationMark {
    Staccato = 0,
    Staccatissimo = 1,
    Tenuto = 2,
    Accent = 3,
    Marcato = 4
}

/**
 * Derives the articulation marks shown on a beat; every staff stacks them the same way.
 * @internal
 */
export class ArticulationMarks {
    /**
     * Every mark in stacking order from the notehead outwards.
     */
    public static readonly stackOrder: ArticulationMark[] = [
        ArticulationMark.Staccato,
        ArticulationMark.Staccatissimo,
        ArticulationMark.Tenuto,
        ArticulationMark.Accent,
        ArticulationMark.Marcato
    ];

    /**
     * The distinct marks of the visible notes of the beat as a bit set, tested with {@link has}.
     */
    public static ofBeat(beat: Beat): number {
        let marks = 0;
        for (const n of beat.notes) {
            if (!n.isVisible) {
                continue;
            }
            switch (n.staccato) {
                case StaccatoType.Staccato:
                    marks |= ArticulationMarks._bit(ArticulationMark.Staccato);
                    break;
                case StaccatoType.Staccatissimo:
                    marks |= ArticulationMarks._bit(ArticulationMark.Staccatissimo);
                    break;
            }
            switch (n.accentuated) {
                case AccentuationType.Tenuto:
                    marks |= ArticulationMarks._bit(ArticulationMark.Tenuto);
                    break;
                case AccentuationType.Normal:
                    marks |= ArticulationMarks._bit(ArticulationMark.Accent);
                    break;
                case AccentuationType.Heavy:
                    marks |= ArticulationMarks._bit(ArticulationMark.Marcato);
                    break;
            }
        }
        return marks;
    }

    public static has(marks: number, mark: ArticulationMark): boolean {
        return (marks & ArticulationMarks._bit(mark)) !== 0;
    }

    /**
     * Creates the glyph of the mark for a placement above or below the note.
     * @param staccatoScale the scale of the staccato dot; all other marks use scale 1.
     */
    public static createGlyph(
        mark: ArticulationMark,
        above: boolean,
        staccatoScale: number = EngravingSettings.GraceScale
    ): ArticulationGlyph {
        switch (mark) {
            case ArticulationMark.Staccato:
                // the dot is symmetric, one symbol serves both sides
                return new ArticulationGlyph(0, 0, MusicFontSymbol.ArticStaccatoAbove, staccatoScale);
            case ArticulationMark.Staccatissimo:
                return new ArticulationGlyph(
                    0,
                    0,
                    above ? MusicFontSymbol.ArticStaccatissimoAbove : MusicFontSymbol.ArticStaccatissimoBelow,
                    1
                );
            case ArticulationMark.Tenuto:
                return new ArticulationGlyph(
                    0,
                    0,
                    above ? MusicFontSymbol.ArticTenutoAbove : MusicFontSymbol.ArticTenutoBelow,
                    1
                );
            case ArticulationMark.Accent:
                return new ArticulationGlyph(
                    0,
                    0,
                    above ? MusicFontSymbol.ArticAccentAbove : MusicFontSymbol.ArticAccentBelow,
                    1
                );
            default:
                return new ArticulationGlyph(
                    0,
                    0,
                    above ? MusicFontSymbol.ArticMarcatoAbove : MusicFontSymbol.ArticMarcatoBelow,
                    1
                );
        }
    }

    private static _bit(mark: ArticulationMark): number {
        return 1 << (mark as number);
    }
}

import type { Staff } from '@coderline/alphatab/model/Staff';
import { type ICanvas, MeasuredText, TextAlign } from '@coderline/alphatab/platform/ICanvas';
import { TieGlyph } from '@coderline/alphatab/rendering/glyphs/TieGlyph';
import type { TextMeasureCache } from '@coderline/alphatab/rendering/utils/TextMeasureCache';

/**
 * The text metrics of the lyric verses of one staff, and the rows of the verses relative to the top of the lyrics
 * band. Every verse has one alphabetic baseline for the whole staff, so its syllables line up across beats, bars
 * and systems.
 * @internal
 */
export class LyricsRows {
    // the character separating the parts of an elided syllable
    private static readonly _elision: number = 0x203f;

    /**
     * The alphabetic baseline of each row.
     */
    public readonly baselines: number[] = [];

    /**
     * The lowest ink of each row, its baseline plus the largest descent of its syllables.
     */
    public readonly bottoms: number[] = [];

    /**
     * The width of a hyphen between syllables.
     */
    public hyphenWidth: number = 0;

    /**
     * Measures the verses of the staff, which has lyrics, with the current font of the canvas. A row is as tall as
     * its tallest sung syllable above and below the baseline, at least as tall as "Hg". The n-th verses of all
     * voices share the n-th row.
     */
    public static measure(
        staff: Staff,
        canvas: ICanvas,
        textMeasures: TextMeasureCache,
        lineSpacing: number
    ): LyricsRows {
        const rows = new LyricsRows();
        rows.hyphenWidth = textMeasures.measureText(canvas, '-').width;

        // the ascents and descents of the rows until they are turned into positions
        const ascents = rows.baselines;
        const descents = rows.bottoms;
        const normal = textMeasures.measureText(canvas, 'Hg');
        const nextRanks: number[] = [];
        for (const verse of staff.lyrics!) {
            const voice = verse.voice;
            if (voice < 0) {
                continue;
            }
            while (nextRanks.length <= voice) {
                nextRanks.push(0);
            }
            const rank = nextRanks[voice];
            nextRanks[voice] = rank + 1;
            while (ascents.length <= rank) {
                ascents.push(normal.ascent);
                descents.push(normal.descent);
            }
            const sung = verse.getSungSyllableCount(staff);
            for (let i = 0; i < sung; i++) {
                const syllable = verse.getSyllable(i);
                if (syllable.length > 0) {
                    const size = LyricsRows.measureSyllable(syllable, canvas, textMeasures);
                    ascents[rank] = Math.max(ascents[rank], size.ascent);
                    descents[rank] = Math.max(descents[rank], size.descent);
                }
            }
        }

        let top = 0;
        for (let v = 0; v < ascents.length; v++) {
            const baseline = top + ascents[v];
            const bottom = baseline + descents[v];
            rows.baselines[v] = baseline;
            rows.bottoms[v] = bottom;
            top = bottom + lineSpacing;
        }
        return rows;
    }

    /**
     * Measures a syllable as drawn with the current font of the canvas, see {@link isElided}.
     */
    public static measureSyllable(syllable: string, canvas: ICanvas, textMeasures: TextMeasureCache): MeasuredText {
        if (!LyricsRows.isElided(syllable)) {
            return textMeasures.measureText(canvas, syllable);
        }
        return LyricsRows._elided(syllable, canvas, textMeasures, null, null, 0, 0)!;
    }

    /**
     * Draws an elided syllable on the target, measured with the current font of the canvas.
     * @param cps scratch for the undertie geometry, see {@link TieGlyph.newControlPoints}.
     * @param left The left edge of the syllable.
     */
    public static fillElided(
        syllable: string,
        canvas: ICanvas,
        textMeasures: TextMeasureCache,
        target: ICanvas,
        cps: number[],
        left: number,
        baseline: number
    ): void {
        target.textAlign = TextAlign.Left;
        LyricsRows._elided(syllable, canvas, textMeasures, target, cps, left, baseline);
    }

    /**
     * Whether a syllable is drawn as elided parts: its parts with an undertie between them.
     */
    public static isElided(syllable: string): boolean {
        return syllable.indexOf('\u203f') >= 0;
    }

    /**
     * Draws an elided syllable on the target if one is given, else measures it. The undertie is sized from the
     * text font: about as wide as a narrow letter, just below the baseline, with the weight of the text.
     */
    private static _elided(
        syllable: string,
        canvas: ICanvas,
        textMeasures: TextMeasureCache,
        target: ICanvas | null,
        cps: number[] | null,
        x: number,
        baseline: number
    ): MeasuredText | null {
        const size = canvas.font.size;
        const tieWidth = size * 0.55;
        const tieTop = size * 0.04;
        const tieHeight = size * 0.22;
        // TieGlyph.paintTie draws its thickest point 0.9 times its size thick
        const tieSize = size / 12 / 0.9;
        let width = 0;
        let ascent = 0;
        let descent = tieTop + 0.75 * (tieHeight + 1.2 * tieSize);
        let start = 0;
        for (let i = 0; i <= syllable.length; i++) {
            if (i < syllable.length && syllable.charCodeAt(i) !== LyricsRows._elision) {
                continue;
            }
            if (i > start) {
                const part = syllable.substring(start, i);
                const measured = textMeasures.measureText(canvas, part);
                if (target !== null) {
                    target.fillText(part, x, baseline);
                }
                x += measured.width;
                width += measured.width;
                ascent = Math.max(ascent, measured.ascent);
                descent = Math.max(descent, measured.descent);
            }
            if (i < syllable.length) {
                if (target !== null) {
                    const y = baseline + tieTop;
                    TieGlyph.paintTie(target, cps!, 1, x, y, x + tieWidth, y, true, tieHeight, tieSize);
                }
                x += tieWidth;
                width += tieWidth;
            }
            start = i + 1;
        }
        return target === null ? new MeasuredText(width, ascent + descent, ascent, descent) : null;
    }
}

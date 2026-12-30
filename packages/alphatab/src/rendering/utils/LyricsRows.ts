import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import type { Staff } from '@coderline/alphatab/model/Staff';
import { type ICanvas, MeasuredText, TextAlign } from '@coderline/alphatab/platform/ICanvas';
import type { BowPlacement } from '@coderline/alphatab/rendering/bows/BowPlacement';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import type { TextMeasures } from '@coderline/alphatab/rendering/utils/TextMeasures';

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

    private readonly _widths: Map<Lyrics, number[]> = new Map<Lyrics, number[]>();

    /**
     * The width of a sung syllable as drawn, see {@link isElided}; 0 for an empty syllable or one not sung on the
     * staff.
     */
    public syllableWidth(verse: Lyrics, index: number): number {
        const widths = this._widths.get(verse);
        return widths !== undefined && index >= 0 && index < widths.length ? widths[index] : 0;
    }

    /**
     * Grace notes share the musical time of the main beat. For another part keep just one text at that
     * time and the last connector to the next beat. Copy a verse only if it needs joining. Empty slots
     * preserve the original ordinals, including across bars and system breaks.
     */
    public static joinGraceNotes(staff: Staff): Lyrics[] {
        const verses: Lyrics[] = [];
        for (const original of staff.lyrics!) {
            let verse = original;
            for (let b = Math.max(0, original.startBar); b < staff.bars.length; b++) {
                const bar = staff.bars[b];
                if (original.voice < 0 || original.voice >= bar.voices.length) {
                    continue;
                }
                let first = -1;
                let time = -1;
                for (const beat of bar.voices[original.voice].beats) {
                    if (!beat.isSingable) {
                        continue;
                    }
                    const index = original.getSyllableIndex(beat);
                    if (index < 0 || index >= original.syllableCount) {
                        continue;
                    }
                    if (first < 0 || time !== beat.displayStart) {
                        first = index;
                        time = beat.displayStart;
                        continue;
                    }
                    const text = original.getSyllable(index);
                    if (text.length === 0) {
                        continue;
                    }
                    if (verse === original) {
                        verse = new Lyrics();
                        verse.staff = staff;
                        verse.voice = original.voice;
                        verse.startBar = original.startBar;
                        for (let i = 0; i < original.syllableCount; i++) {
                            verse.setSyllable(i, original.getSyllable(i), original.getConnector(i));
                        }
                    }
                    const prefix = verse.getSyllable(first);
                    const separator = verse.getConnector(first) === LyricsConnector.Hyphen ? '-' : ' ';
                    verse.setSyllable(
                        first,
                        prefix.length > 0 ? prefix + separator + text : text,
                        original.getConnector(index)
                    );
                    verse.setSyllable(index, '');
                }
            }
            verses.push(verse);
        }
        return verses;
    }

    /**
     * Measures the verses of the staff, which has lyrics, with the current font of the canvas. A row is as tall as
     * its tallest sung syllable above and below the baseline, at least as tall as "Hg". The n-th verses of all
     * voices share the n-th row.
     */
    public static measure(
        staff: Staff,
        verses: Lyrics[],
        canvas: ICanvas,
        measures: TextMeasures,
        lineSpacing: number
    ): LyricsRows {
        const rows = new LyricsRows();
        rows.hyphenWidth = measures.measure(canvas, '-').width;

        // the ascents and descents of the rows until they are turned into positions
        const ascents = rows.baselines;
        const descents = rows.bottoms;
        const normal = measures.measure(canvas, 'Hg');
        const normalAscent = normal.ascent;
        const normalDescent = normal.descent;
        const nextRanks: number[] = [];
        for (const verse of verses) {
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
                ascents.push(normalAscent);
                descents.push(normalDescent);
            }
            const sung = verse.getSungSyllableCount(staff);
            const widths: number[] = [];
            for (let i = 0; i < sung; i++) {
                const syllable = verse.getSyllable(i);
                if (syllable.length > 0) {
                    const size = LyricsRows._measureSyllable(syllable, canvas, measures);
                    widths.push(size.width);
                    ascents[rank] = Math.max(ascents[rank], size.ascent);
                    descents[rank] = Math.max(descents[rank], size.descent);
                } else {
                    widths.push(0);
                }
            }
            rows._widths.set(verse, widths);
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
     * Measures a syllable as drawn with the current font of the canvas, see {@link isElided}. The result is valid
     * like one of {@link TextMeasures.measure}.
     */
    private static _measureSyllable(syllable: string, canvas: ICanvas, measures: TextMeasures): MeasuredText {
        if (!LyricsRows.isElided(syllable)) {
            return measures.measure(canvas, syllable);
        }
        return LyricsRows._elided(syllable, canvas, measures, null, null, 0, 0)!;
    }

    /**
     * Draws an elided syllable on the target, measured with the current font of the canvas.
     * @param left The left edge of the syllable.
     */
    public static fillElided(
        syllable: string,
        canvas: ICanvas,
        measures: TextMeasures,
        target: ICanvas,
        bows: BowPlacement,
        left: number,
        baseline: number
    ): void {
        target.textAlign = TextAlign.Left;
        LyricsRows._elided(syllable, canvas, measures, target, bows, left, baseline);
    }

    /**
     * Whether a syllable is drawn as elided parts: its parts with an undertie between them.
     */
    public static isElided(syllable: string): boolean {
        return syllable.indexOf('\u203f') >= 0;
    }

    /**
     * Draws an elided syllable on the target if one is given, else measures it. The undertie is sized
     * from the text font: about as wide as a narrow letter, just below the baseline, with the weight of the text.
     */
    private static _elided(
        syllable: string,
        canvas: ICanvas,
        measures: TextMeasures,
        target: ICanvas | null,
        bows: BowPlacement | null,
        x: number,
        baseline: number
    ): MeasuredText | null {
        const size = canvas.font.size;
        const tieWidth = size * 0.55;
        const tieTop = size * 0.04;
        const tieHeight = size * 0.286;
        const tieThickness = size / 12;
        let width = 0;
        let ascent = 0;
        // the middle of a bow lies at 0.75 of its control height
        let descent = tieTop + 0.75 * tieHeight + tieThickness / 2;
        let start = 0;
        for (let i = 0; i <= syllable.length; i++) {
            if (i < syllable.length && syllable.charCodeAt(i) !== LyricsRows._elision) {
                continue;
            }
            if (i > start) {
                const part = syllable.substring(start, i);
                const measured = measures.measure(canvas, part);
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
                    const piece = bows!.scratch;
                    BowShape.outlineBow(
                        x,
                        y,
                        x + tieWidth,
                        y,
                        false,
                        tieHeight,
                        tieThickness / 2,
                        tieThickness,
                        bows!.scratchCentre,
                        piece
                    );
                    piece.paint(0, 0, target);
                }
                x += tieWidth;
                width += tieWidth;
            }
            start = i + 1;
        }
        return target === null ? new MeasuredText(width, ascent + descent, ascent, descent) : null;
    }
}

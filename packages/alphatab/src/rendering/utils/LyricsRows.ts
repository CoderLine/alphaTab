import type { Staff } from '@coderline/alphatab/model/Staff';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import type { TextMeasureCache } from '@coderline/alphatab/rendering/utils/TextMeasureCache';

/**
 * The rows of the lyric verses of one staff, relative to the top of the lyrics band. Every verse has one
 * alphabetic baseline for the whole staff, so its syllables line up across beats, bars and systems.
 * @internal
 */
export class LyricsRows {
    /**
     * The alphabetic baseline of each verse.
     */
    public readonly baselines: number[] = [];

    /**
     * The lowest ink of each verse, its baseline plus the largest descent of its syllables.
     */
    public readonly bottoms: number[] = [];

    /**
     * Measures the lyrics of all beats of the staff with the current font of the canvas. A verse is as tall
     * as its tallest syllable above and below the baseline, at least as tall as "Hg".
     */
    public static measure(
        staff: Staff,
        canvas: ICanvas,
        textMeasures: TextMeasureCache,
        lineSpacing: number
    ): LyricsRows {
        const rows = new LyricsRows();
        // collected per verse into the result arrays, then turned into positions
        const ascents = rows.baselines;
        const descents = rows.bottoms;
        const normal = textMeasures.measureText(canvas, 'Hg');
        for (const bar of staff.bars) {
            for (const voice of bar.voices) {
                for (const beat of voice.beats) {
                    const lyrics = beat.lyrics;
                    if (!lyrics) {
                        continue;
                    }
                    for (let v = 0; v < lyrics.length; v++) {
                        if (v === ascents.length) {
                            ascents.push(normal.ascent);
                            descents.push(normal.descent);
                        }
                        const line = lyrics[v];
                        if (line.length === 0) {
                            continue;
                        }
                        const size = textMeasures.measureText(canvas, line);
                        if (size.ascent > ascents[v]) {
                            ascents[v] = size.ascent;
                        }
                        if (size.descent > descents[v]) {
                            descents[v] = size.descent;
                        }
                    }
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
}

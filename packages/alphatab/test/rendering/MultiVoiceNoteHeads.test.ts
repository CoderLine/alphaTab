import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('MultiVoiceNoteHeadsTests', () => {
    const headWidth = 10.62;
    const stepHeight = 4.5;

    /** The positions of all drawn glyphs of the symbols, as x and y one after the other. */
    function positions(svg: string, symbols: MusicFontSymbol[]): number[] {
        const result: number[] = [];
        const groups = svg.split('<g transform="translate(');
        for (let i = 1; i < groups.length; i++) {
            const group = groups[i];
            for (const symbol of symbols) {
                if (group.indexOf(`&#${symbol as number};`) >= 0) {
                    const position = group.substring(0, group.indexOf(')')).split(' ');
                    result.push(Number.parseFloat(position[0]));
                    result.push(Number.parseFloat(position[1]));
                }
            }
        }
        return result;
    }

    /**
     * The drawn note heads from left to right as `x/step`: x in widths of a black note head from the first one, steps
     * from the highest one down. Shared note heads are listed once.
     */
    function heads(voices: string[]): string {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        const tex = `\\track \\staff {score} \\voice ${voices.join(' \\voice ')}`;
        renderer.renderScore(ScoreLoader.loadAlphaTex(tex, settings), [0]);

        const found = positions(svg, [
            MusicFontSymbol.NoteheadBlack,
            MusicFontSymbol.NoteheadHalf,
            MusicFontSymbol.NoteheadWhole
        ]);
        let left = found[0];
        let top = found[1];
        for (let i = 0; i < found.length; i += 2) {
            left = Math.min(left, found[i]);
            top = Math.min(top, found[i + 1]);
        }
        const keys: number[] = [];
        for (let i = 0; i < found.length; i += 2) {
            const x = Math.round(((found[i] - left) / headWidth) * 10);
            const step = Math.round((found[i + 1] - top) / stepHeight);
            const key = x * 100 + step;
            if (keys.indexOf(key) < 0) {
                keys.push(key);
            }
        }
        keys.sort((a, b) => a - b);
        return keys.map(k => `${Math.floor(k / 100) / 10}/${k % 100}`).join(' ');
    }

    it('voices-of-one-stem-direction-are-set-like-a-chord', () => {
        // a second: the lower note left of the stem, whichever voice it belongs to
        expect(heads(['E5.4', 'C4.4', 'D5.4'])).toBe('0/1 0/9 0.9/0');
        expect(heads(['D5.4', 'C4.4', 'E5.4'])).toBe('0/1 0/9 0.9/0');
        // with the note of the other stem direction a step below, still two columns
        expect(heads(['E5.4', 'C5.4', 'D5.4'])).toBe('0/1 0.9/0 0.9/2');
        // the same note twice
        expect(heads(['E5.4', 'C4.4', 'E5.4'])).toBe('0/0 0/9 0.9/0');
    });

    it('a-note-head-beside-the-stem-is-not-covered', () => {
        expect(heads(['C5.4', 'B4.4', 'C5.4'])).toBe('0/0 0.9/0 2.1/1');
        expect(heads(['E5.4', 'D5.4', 'A4.4'])).toBe('0/1 1.2/0 1.2/4');
    });

    it('the-lower-part-moves-to-the-right', () => {
        expect(heads(['E5.4', 'C5.4'])).toBe('0/0 0/2');
        expect(heads(['E5.4', 'D5.4'])).toBe('0/0 0.9/1');
    });

    it('crossing-parts-have-the-stem-down-part-left', () => {
        expect(heads(['C5.4', 'G5.4'])).toBe('0/0 0.7/4');
        expect(heads(['D5.4', 'E5.4'])).toBe('0/0 0.9/1');
        // also where note heads would touch
        expect(heads(['(E5 A4).4', 'D5.4'])).toBe('0/1 1.2/0 1.2/4');
    });

    it('parts-move-only-as-far-as-needed', () => {
        expect(heads(['(E5 F5).4', '(D5 E5).2'])).toBe('0/1 0.9/0 1.2/2 2.1/1');
    });

    it('equal-note-heads-with-stems-are-shared', () => {
        expect(heads(['E5.4', 'E5.8'])).toBe('0/0');
        expect(heads(['E5.2', 'E5.2'])).toBe('0/0');
        expect(heads(['E5.2', 'E5.4'])).toBe('0/0 1.2/0');
        expect(heads(['E5.1', 'E5.1'])).toBe('0/0 1.6/0');
    });

    it('the-only-dotted-part-stands-right', () => {
        expect(heads(['E5.4 {d}', 'D5.4'])).toBe('0/1 1.2/0');
        expect(heads(['E5.4 {d}', 'D5.4 {d}'])).toBe('0/0 0.9/1');
    });
});

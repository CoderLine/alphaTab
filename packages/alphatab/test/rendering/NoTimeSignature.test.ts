import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('NoTimeSignatureTests', () => {
    /**
     * Counts how often the symbol is drawn when the given number of bars at the start has no time signature.
     */
    function countSymbol(tex: string, barsWithout: number, symbol: MusicFontSymbol): number {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        score.stylesheet.perTrackMultiBarRest = new Set<number>([0]);
        for (let i = 0; i < barsWithout; i++) {
            score.masterBars[i].hasTimeSignature = false;
        }

        const renderer = new ScoreRenderer(settings);
        renderer.width = 1500;
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        renderer.renderScore(score, [0]);
        return svg.split(`&#${symbol as number};`).length - 1;
    }

    it('drawn-after-bars-without', () => {
        const tex = '\\ts (3 8) C4.4{d} | C4.4{d} | C4.4{d} | C4.4{d}';
        expect(countSymbol(tex, 0, MusicFontSymbol.TimeSig8)).toBe(1);
        expect(countSymbol(tex, 2, MusicFontSymbol.TimeSig8)).toBe(1);
        expect(countSymbol(tex, 4, MusicFontSymbol.TimeSig8)).toBe(0);
    });

    it('drawn-between-multi-bar-rests', () => {
        const tex = '\\ts (3 8) C4.4{d} | r.4{d} | r.4{d} | r.4{d} | r.4{d} | C4.4{d}';
        expect(countSymbol(tex, 3, MusicFontSymbol.TimeSig8)).toBe(1);
    });

    it('beams-follow-the-quarters', () => {
        const tex = '\\ts (9 8) C4.8 C4 C4 C4 C4 C4 C4 C4 C4';
        expect(countSymbol(tex, 0, MusicFontSymbol.Flag8thUp)).toBe(0);
        expect(countSymbol(tex, 1, MusicFontSymbol.Flag8thUp)).toBe(1);
    });
});

import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('EmptyBeatsTests', () => {
    /**
     * Renders a bar with the given beats, rests are made empty beats if wanted.
     */
    function renderSvg(staff: string, beats: string, isEmpty: boolean): string {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        const score = ScoreLoader.loadAlphaTex(`\\track \\staff {${staff}} ${beats}`, settings);
        for (const beat of score.tracks[0].staves[0].bars[0].voices[0].beats) {
            beat.isEmpty = isEmpty && beat.isRest;
        }
        score.finish(settings);
        renderer.renderScore(score, [0]);
        return svg;
    }

    function count(svg: string, text: string): number {
        let result = 0;
        let index = svg.indexOf(text);
        while (index >= 0) {
            result++;
            index = svg.indexOf(text, index + text.length);
        }
        return result;
    }

    /** How often each of the symbols is drawn. */
    function render(staff: string, beats: string, isEmpty: boolean, symbols: MusicFontSymbol[]): number[] {
        const svg = renderSvg(staff, beats, isEmpty);
        return symbols.map(s => count(svg, `&#${s as number};`));
    }

    function expectNothing(staff: string) {
        const symbols = [MusicFontSymbol.RestQuarter, MusicFontSymbol.AugmentationDot];
        const beats = '3.3.4 r.4{d}';
        expect(render(staff, beats, false, symbols)).toEqual([1, 1]);
        expect(render(staff, beats, true, symbols)).toEqual([0, 0]);
    }

    it('score', () => expectNothing('score'));
    it('tabs', () => expectNothing('tabs'));
    it('slash', () => expectNothing('slash'));

    it('numbered', () => {
        const symbols = [MusicFontSymbol.AugmentationDot];
        const beats = '3.3.4 r.4{d}';
        expect(render('numbered', beats, false, symbols)[0]).toBeGreaterThan(0);
        expect(render('numbered', beats, true, symbols)).toEqual([0]);

        // no dashes for the further quarters
        const rectangles = count(renderSvg('numbered', 'r.1', true), '<rect');
        expect(rectangles).toBe(count(renderSvg('numbered', 'r.1', false), '<rect'));
    });

    it('tuplet-of-empty-beats', () => {
        const symbols = [MusicFontSymbol.Tuplet3];
        expect(render('score', 'r.8{tu 3} r.8{tu 3} r.8{tu 3} 3.3.4', false, symbols)).toEqual([1]);
        expect(render('score', 'r.8{tu 3} r.8{tu 3} r.8{tu 3} 3.3.4', true, symbols)).toEqual([0]);
        expect(render('score', '3.3.8{tu 3} r.8{tu 3} r.8{tu 3} 3.3.4', true, symbols)).toEqual([1]);
        // an incomplete tuplet has its number at each beat
        expect(render('score', '3.3.8{tu 3} r.8{tu 3} 3.3.4', true, symbols)).toEqual([1]);
    });
});

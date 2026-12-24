import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * Bends and whammys whose type is given explicitly can have fewer points than the importers write.
 */
describe('BendPointCountTests', () => {
    function render(tex: string): string {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const score = ScoreLoader.loadAlphaTex(`\\staff {score tabs} ${tex}`, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 800;
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        renderer.renderScore(score, [0]);
        return svg;
    }

    it('prebend-with-one-point', () => {
        expect(render('3.3{b prebend (4)}.1')).toBe(render('3.3{b prebend (4 4)}.1'));
    });

    it('predive-with-one-point', () => {
        expect(render('3.3.1{tb predive (-4)}')).toBe(render('3.3.1{tb predive (-4 -4)}'));
    });

    it('bend-release-with-three-points', () => {
        expect(render('3.3{b bendrelease (0 4 0)}.1')).toBe(render('3.3{b bendrelease (0 4 4 0)}.1'));
    });
});

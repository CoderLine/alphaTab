import type { AlphaSkiaImage } from '@coderline/alphaskia';
import { Environment } from '@coderline/alphatab/Environment';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('ScoreRendererRenderScaleTests', () => {
    it('renders-at-the-environment-scale-until-a-scale-is-set-and-again-on-resize-without-lazy-loading', async () => {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        settings.core.engine = 'skia';
        settings.core.enableLazyLoading = false;
        settings.display.layoutMode = LayoutMode.Horizontal;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 800;
        const results: RenderFinishedEventArgs[] = [];
        renderer.partialRenderFinished.on(r => {
            results.push(r);
        });

        renderer.renderScore(ScoreLoader.loadAlphaTex('C4 D4 E4 F4 | G4 A4 B4 C5', settings), [0]);
        const initialCount = results.length;
        expect(initialCount).toBeGreaterThan(0);
        for (const r of results) {
            expect(r.renderScale).toBe(Environment.highDpiFactor);
        }

        // the horizontal layout does not lay out again on resize, a new render scale renders it fully
        renderer.renderScale = 2;
        renderer.resizeRender();
        expect(results.length).toBe(initialCount * 2);
        for (let i = initialCount; i < results.length; i++) {
            const r = results[i];
            expect(r.renderScale).toBe(2);
            const image = r.renderResult as AlphaSkiaImage;
            expect(Math.abs(image.width - r.width * 2)).toBeLessThan(1.01);
        }

        renderer.resizeRender();
        expect(results.length).toBe(initialCount * 2);

        renderer.destroy();
    });
});

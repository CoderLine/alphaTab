import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * Renders like an API object and holds the partials and the final size of the last render.
 * @internal
 */
class SizeRecorder {
    private _partials: RenderFinishedEventArgs[] = [];
    public readonly renderer: ScoreRenderer;
    public totalWidth: number = 0;
    public totalHeight: number = 0;

    public constructor(layoutMode: LayoutMode, scale: number) {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.display.layoutMode = layoutMode;
        settings.display.scale = scale;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 800;
        renderer.preRender.on(_ => {
            this._partials = [];
        });
        renderer.partialLayoutFinished.on(e => {
            this._partials.push(e);
        });
        renderer.renderFinished.on(e => {
            this.totalWidth = e.totalWidth;
            this.totalHeight = e.totalHeight;
        });
        this.renderer = renderer;
    }

    public renderBars(count: number): void {
        let tex = '\\title "Title" \\tempo 120 . ';
        for (let i = 0; i < count; i++) {
            tex += 'C4 D4 E4 F4 | ';
        }
        this.renderer.renderScore(ScoreLoader.loadAlphaTex(tex, this.renderer.settings), [0]);
    }

    /**
     * Expects the final size to end where the outermost partials end, plus at most the page padding.
     */
    public expectSizeOfPartials(step: string): void {
        let right = 0;
        let bottom = 0;
        for (const p of this._partials) {
            right = Math.max(right, p.x + p.width);
            bottom = Math.max(bottom, p.y + p.height);
        }
        expect(this._partials.length, step).toBeGreaterThan(1);
        expect(this.totalWidth, step).toBeGreaterThanOrEqual(right);
        expect(this.totalHeight, step).toBeGreaterThanOrEqual(bottom);
        const padding = this.renderer.settings.display.padding;
        expect(this.totalWidth - right, step).toBeLessThanOrEqual(padding[0] + 1);
        expect(this.totalHeight - bottom, step).toBeLessThanOrEqual(padding[1] + 1);
    }
}

/**
 * @internal
 */
class TotalSizeRenderHints implements RenderHints {
    public reuseViewport?: boolean;
    public firstChangedMasterBar?: number;
}

describe('TotalSizeTests', () => {
    function testSizes(layoutMode: LayoutMode, scale: number) {
        const recorder = new SizeRecorder(layoutMode, scale);
        const renderer = recorder.renderer;
        recorder.renderBars(24);
        recorder.expectSizeOfPartials('render');
        const height = recorder.totalHeight;
        const width = recorder.totalWidth;

        const hints = new TotalSizeRenderHints();
        hints.firstChangedMasterBar = 12;
        hints.reuseViewport = true;
        renderer.render(hints);
        recorder.expectSizeOfPartials('partial render');
        expect(recorder.totalWidth).toBe(width);
        expect(recorder.totalHeight).toBe(height);

        renderer.width = 500;
        renderer.resizeRender();
        recorder.expectSizeOfPartials('resize');

        renderer.width = 800;
        renderer.resizeRender();
        recorder.expectSizeOfPartials('resize back');

        recorder.renderBars(12);
        recorder.expectSizeOfPartials('shorter score');
        expect(recorder.totalWidth * recorder.totalHeight).toBeLessThan(width * height);
        renderer.destroy();
    }

    it('the-final-size-covers-every-partial-page-half-scale', () => {
        testSizes(LayoutMode.Page, 0.5);
    });

    it('the-final-size-covers-every-partial-page-full-scale', () => {
        testSizes(LayoutMode.Page, 1);
    });

    it('the-final-size-covers-every-partial-page-double-scale', () => {
        testSizes(LayoutMode.Page, 2);
    });

    it('the-final-size-covers-every-partial-parchment-half-scale', () => {
        testSizes(LayoutMode.Parchment, 0.5);
    });

    it('the-final-size-covers-every-partial-parchment-full-scale', () => {
        testSizes(LayoutMode.Parchment, 1);
    });

    it('the-final-size-covers-every-partial-parchment-double-scale', () => {
        testSizes(LayoutMode.Parchment, 2);
    });

    it('the-final-size-covers-every-partial-horizontal-half-scale', () => {
        testSizes(LayoutMode.Horizontal, 0.5);
    });

    it('the-final-size-covers-every-partial-horizontal-full-scale', () => {
        testSizes(LayoutMode.Horizontal, 1);
    });

    it('the-final-size-covers-every-partial-horizontal-double-scale', () => {
        testSizes(LayoutMode.Horizontal, 2);
    });
});

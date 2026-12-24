/**
 * Tests for the HTML5 canvas text placement. Uses a fake 2d context with metrics as measured
 * in real browsers, so web-only.
 *
 * @target web
 */

import { Color } from '@coderline/alphatab/model/Color';
import { Font } from '@coderline/alphatab/model/Font';
import { TextAlign, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import { Html5Canvas } from '@coderline/alphatab/platform/javascript/Html5Canvas';
import { Settings } from '@coderline/alphatab/Settings';
import { afterEach, describe, expect, it, vi } from 'vitest';

interface FakeMetrics {
    alphabeticBaseline: number | undefined;
    fontBoundingBoxAscent: number | undefined;
}

class FakeContext {
    public font = '';
    public textBaseline = 'alphabetic';
    public textAlign = 'left';
    public lineWidth = 1;
    public fillStyle = '#000000';
    public strokeStyle = '#000000';
    public readonly drawnY: number[] = [];
    private readonly _hangingMetrics: FakeMetrics;

    public constructor(hangingMetrics: FakeMetrics) {
        this._hangingMetrics = hangingMetrics;
    }

    public scale(): void {}

    public measureText(_text: string) {
        return { width: 0, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0, ...this._hangingMetrics };
    }

    public fillText(_text: string, _x: number, y: number): void {
        this.drawnY.push(y);
    }
}

describe('Html5CanvasTests', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    function drawTopText(hangingMetrics: FakeMetrics): number {
        const context = new FakeContext(hangingMetrics);
        vi.stubGlobal('document', {
            createElement: () => ({ style: {}, getContext: () => context })
        });

        const canvas = new Html5Canvas();
        canvas.settings = new Settings();
        canvas.settings.display.resources.smuflFontFamilyName = 'Bravura';
        canvas.beginRender(100, 100);
        canvas.font = new Font('serif', 32);
        canvas.textBaseline = TextBaseline.Top;
        canvas.fillText('Lithium', 0, 10);
        return context.drawnY[0];
    }

    // 32px serif, measured with the 'hanging' baseline
    it('top-text-chromium-unchanged', () => {
        expect(drawTopText({ alphabeticBaseline: -23.2, fontBoundingBoxAscent: 5.8 })).toBeCloseTo(10, 6);
    });

    it('top-text-firefox-moved-to-chromium-placement', () => {
        // hanging at 0.6 em (19.2px) instead of 0.8 of the 34px ascent (27.2px)
        expect(drawTopText({ alphabeticBaseline: -19.2, fontBoundingBoxAscent: 14.8 })).toBeCloseTo(18, 6);
    });

    it('top-text-without-font-metrics-unchanged', () => {
        expect(drawTopText({ alphabeticBaseline: undefined, fontBoundingBoxAscent: undefined })).toBe(10);
    });

    interface FakeProbe {
        style: { display?: string; fill?: string };
        remove(): void;
    }

    /** A page where `computedFill` gives the computed `fill` of an element with the given `fill` style. */
    function stubPage(computedFill: (fill: string) => string) {
        const page = {
            contexts: [] as FakeContext[],
            probes: 0,
            probesInPage: 0
        };
        const appendChild = () => {
            page.probes++;
            page.probesInPage++;
        };
        vi.stubGlobal('document', {
            createElement: () => ({
                style: {},
                getContext: () => {
                    const context = new FakeContext({
                        alphabeticBaseline: undefined,
                        fontBoundingBoxAscent: undefined
                    });
                    page.contexts.push(context);
                    return context;
                },
                remove: () => {
                    page.probesInPage--;
                }
            }),
            documentElement: { appendChild }
        });
        vi.stubGlobal('getComputedStyle', (probe: FakeProbe) => ({ fill: computedFill(probe.style.fill!) }));
        return page;
    }

    function createCanvas(): Html5Canvas {
        const canvas = new Html5Canvas();
        const settings = new Settings();
        settings.display.resources.smuflFontFamilyName = 'Bravura';
        canvas.settings = settings;
        return canvas;
    }

    it('new-canvas-starts-with-the-current-color', () => {
        const page = stubPage(fill => fill);
        const canvas = createCanvas();
        page.contexts.length = 0;
        for (let i = 0; i < 3; i++) {
            canvas.beginRender(100, 100);
            canvas.color = new Color(255, 255, 255);
            canvas.endRender();
        }
        expect(page.contexts.map(c => c.fillStyle)).toEqual(['#FFFFFF', '#FFFFFF', '#FFFFFF']);
        expect(page.contexts.map(c => c.strokeStyle)).toEqual(['#FFFFFF', '#FFFFFF', '#FFFFFF']);
        expect(page.probes).toBe(0);
    });

    it('css-colors-are-resolved-once-per-render', () => {
        let ink = '#111111';
        const page = stubPage(fill => (fill === 'var(--ink)' ? ink : 'rgb(1, 2, 3)'));
        const canvas = createCanvas();
        const parts = () => {
            page.contexts.length = 0;
            for (let i = 0; i < 2; i++) {
                canvas.beginRender(100, 100);
                canvas.color = Color.fromJson('var(--other)')!;
                canvas.color = Color.fromJson('var(--ink)')!;
                canvas.endRender();
            }
            return page.contexts.map(c => c.fillStyle);
        };

        expect(parts()).toEqual(['#111111', '#111111']);
        expect(page.probes).toBe(2);

        // parts loaded later look like the first ones
        ink = '#EEEEEE';
        expect(parts()).toEqual(['#111111', '#111111']);
        expect(page.probes).toBe(2);

        // the renderer sets the settings at every render
        canvas.settings = new Settings();
        canvas.settings.display.resources.smuflFontFamilyName = 'Bravura';
        expect(parts()).toEqual(['#EEEEEE', '#EEEEEE']);
        expect(page.probes).toBe(4);
        expect(page.probesInPage).toBe(0);
    });

    it('css-colors-are-resolved-in-the-container', () => {
        const page = stubPage(() => '#123456');
        let probes = 0;
        const canvas = createCanvas();
        canvas.container = {
            appendChild: () => {
                probes++;
            }
        } as unknown as HTMLElement;
        canvas.beginRender(100, 100);
        canvas.color = Color.fromJson('var(--ink)')!;
        expect(page.contexts[page.contexts.length - 1].fillStyle).toBe('#123456');
        expect(probes).toBe(1);
        expect(page.probes).toBe(0);
    });

    // glyphs prepare the canvas for measuring before the first part is painted
    it('text-placement-and-color-without-a-canvas', () => {
        const page = stubPage(() => '#123456');
        const canvas = createCanvas();
        page.contexts.length = 0;

        expect(canvas.textAlign).toBe(TextAlign.Left);
        expect(canvas.textBaseline).toBe(TextBaseline.Top);

        canvas.textAlign = TextAlign.Center;
        canvas.textBaseline = TextBaseline.Alphabetic;
        canvas.color = Color.fromJson('var(--ink)')!;

        expect(canvas.textAlign).toBe(TextAlign.Center);
        expect(canvas.textBaseline).toBe(TextBaseline.Alphabetic);
        expect(page.contexts.length).toBe(0);
        expect(page.probes).toBe(0);

        canvas.beginRender(100, 100);
        expect(page.contexts[0].fillStyle).toBe('#123456');
        expect(page.contexts[0].strokeStyle).toBe('#123456');
    });

    it('new-canvas-starts-with-the-default-text-placement', () => {
        const page = stubPage(fill => fill);
        const canvas = createCanvas();
        page.contexts.length = 0;
        for (let i = 0; i < 2; i++) {
            canvas.beginRender(100, 100);
            expect(canvas.textAlign).toBe(TextAlign.Left);
            expect(canvas.textBaseline).toBe(TextBaseline.Top);
            expect(page.contexts[i].textAlign).toBe('left');
            expect(page.contexts[i].textBaseline).toBe('hanging');
            canvas.textAlign = TextAlign.Right;
            canvas.textBaseline = TextBaseline.Middle;
            expect(page.contexts[i].textAlign).toBe('right');
            expect(page.contexts[i].textBaseline).toBe('middle');
            canvas.endRender();
        }
    });
});

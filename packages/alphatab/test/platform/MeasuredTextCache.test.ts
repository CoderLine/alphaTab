import { Environment } from '@coderline/alphatab/Environment';
import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import { Font, FontStyle } from '@coderline/alphatab/model/Font';
import type { Score } from '@coderline/alphatab/model/Score';
import { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { MeasuredTextCache } from '@coderline/alphatab/platform/MeasuredTextCache';
import { CssFontSvgCanvas } from '@coderline/alphatab/platform/svg/CssFontSvgCanvas';
import { FontSizeDefinition, FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/**
 * Measures every text with the fallback font size definition and counts the measurements.
 * @internal
 */
class CountingTextMeasurer implements ITextMeasurer {
    private readonly _definition: FontSizeDefinition = FontSizes.createFallbackDefinition();
    public calls: number = 0;

    public measureText(text: string, font: Font, result: MeasuredText): boolean {
        this.calls++;
        FontSizes.measureWithDefinition(this._definition, text, font.size, font.style, font.weight, result);
        return true;
    }
}

describe('MeasuredTextCacheTests', () => {
    const tex = `
        \\title "Measured Text"
        \\subtitle "Cache"
        .
        :4 3.3{txt "intro"} 5.3{b (0 4)} 7.3{b (0 6)} 5.3 |
        3.3 5.3{b (0 2)} 7.3 5.3 |
        3.3 5.3 7.3 5.3{txt "outro"} |
        3.3 5.3 7.3 5.3
    `;

    function loadTex(source: string, settings: Settings): Score {
        const importer = new AlphaTexImporter();
        importer.initFromString(source, settings);
        return importer.readScore();
    }

    function withCountingMeasurer(test: (measurer: CountingTextMeasurer) => void): void {
        const previous = Environment.textMeasurer;
        const measurer = new CountingTextMeasurer();
        Environment.textMeasurer = measurer;
        try {
            test(measurer);
        } finally {
            Environment.textMeasurer = previous;
        }
    }

    function withSvgCanvas(test: (canvas: CssFontSvgCanvas, measurer: CountingTextMeasurer) => void): void {
        withCountingMeasurer(measurer => {
            const canvas = new CssFontSvgCanvas();
            canvas.settings = new Settings();
            canvas.font = new Font('Arial', 10, FontStyle.Plain);
            try {
                test(canvas, measurer);
            } finally {
                canvas.destroy();
            }
        });
    }

    function createMeasuredDefinition(): FontSizeDefinition {
        const count = 255 - FontSizes.ControlChars;
        const widths = new Uint8Array(count);
        const ascents = new Float32Array(count);
        const descents = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            widths[i] = 5;
            ascents[i] = 7;
            descents[i] = 1;
        }
        return new FontSizeDefinition(widths, ascents, descents, 7, 1);
    }

    it('keeps-measurements-across-layouts-and-scores', () => {
        withCountingMeasurer(measurer => {
            const settings = new Settings();
            settings.core.engine = 'svg';
            settings.core.enableLazyLoading = false;
            const renderer = new ScoreRenderer(settings);
            try {
                renderer.width = 900;
                renderer.renderScore(loadTex(tex, settings), [0]);
                expect(measurer.calls).toBeGreaterThan(0);

                renderer.width = 400;
                renderer.resizeRender();
                const measured = measurer.calls;

                renderer.width = 900;
                renderer.resizeRender();
                renderer.renderScore(loadTex(tex, settings), [0]);
                renderer.width = 400;
                renderer.resizeRender();
                expect(measurer.calls).toBe(measured);
            } finally {
                renderer.destroy();
            }
        });
    });

    it('shares-entries-of-equal-fonts', () => {
        withSvgCanvas((canvas, measurer) => {
            const width = canvas.measureText('12').width;
            canvas.font = new Font('Arial', 10, FontStyle.Plain);
            expect(canvas.measureText('12').width).toBe(width);
            expect(measurer.calls).toBe(1);

            canvas.font = new Font('Arial', 11, FontStyle.Plain);
            canvas.measureText('12');
            canvas.font = new Font('Arial', 10, FontStyle.Italic);
            canvas.measureText('12');
            expect(measurer.calls).toBe(3);
        });
    });

    it('separates-a-font-changed-in-place', () => {
        withSvgCanvas((canvas, measurer) => {
            const small = canvas.measureText('12').width;
            canvas.font.size = 20;
            const large = canvas.measureText('12').width;
            expect(measurer.calls).toBe(2);
            expect(large).toBeGreaterThan(small);
        });
    });

    it('drops-entries-when-the-text-measurer-changes', () => {
        withSvgCanvas((canvas, measurer) => {
            canvas.measureText('12');
            withCountingMeasurer(other => {
                canvas.measureText('12');
                expect(other.calls).toBe(1);
            });
            canvas.measureText('12');
            expect(measurer.calls).toBe(2);
        });
    });

    it('drops-entries-when-a-measured-font-size-table-is-added', () => {
        const family = 'alphaTab-test-cache-table';
        const fallbackFamily = 'alphaTab-test-cache-fallback';
        try {
            withSvgCanvas((canvas, measurer) => {
                canvas.measureText('12');

                FontSizes.addLookup(fallbackFamily, FontSizes.createFallbackDefinition());
                canvas.measureText('12');
                expect(measurer.calls).toBe(1);

                FontSizes.addLookup(family, createMeasuredDefinition());
                canvas.measureText('12');
                expect(measurer.calls).toBe(2);

                FontSizes.addLookup(family, createMeasuredDefinition());
                canvas.measureText('12');
                expect(measurer.calls).toBe(2);
            });
        } finally {
            FontSizes.fontSizeLookupTables.delete(family);
            FontSizes.fontSizeLookupTables.delete(fallbackFamily);
        }
    });

    it('drops-entries-when-a-font-is-registered-with-alphaskia', async () => {
        await VisualTestHelper.prepareAlphaSkia();
        const fontData = await TestPlatform.loadFile('font/petaluma/Petaluma.otf');
        withSvgCanvas((canvas, measurer) => {
            canvas.measureText('12');
            Environment.registerAlphaSkiaCustomFont(fontData);
            canvas.measureText('12');
            expect(measurer.calls).toBe(2);
        });
    });

    it('owns-its-entries', () => {
        const cache = new MeasuredTextCache();
        const font = new Font('Arial', 10, FontStyle.Plain);
        const measured = new MeasuredText(10, 5, 4, 1);
        cache.set(font, '12', measured);
        measured.width = 20;
        const entry = cache.get(font, '12')!;
        expect(entry).not.toBe(measured);
        expect(entry.width).toBe(10);
        expect(entry.height).toBe(5);
        expect(entry.ascent).toBe(4);
        expect(entry.descent).toBe(1);
    });

    it('drops-entries-on-a-new-fonts-version', () => {
        const cache = new MeasuredTextCache();
        const font = new Font('Arial', 10, FontStyle.Plain);
        cache.set(font, '12', new MeasuredText(10, 5));
        TextFontsVersion.increment();
        expect(cache.get(font, '12')).toBeUndefined();
        expect(cache.count).toBe(0);
    });

    it('starts-over-at-the-entry-limit', () => {
        const cache = new MeasuredTextCache();
        const font = new Font('Arial', 10, FontStyle.Plain);
        for (let i = 0; i < MeasuredTextCache.maxEntries; i++) {
            cache.set(font, `t${i}`, new MeasuredText(1, 1));
        }
        expect(cache.count).toBe(MeasuredTextCache.maxEntries);
        expect(cache.get(font, 't0')).not.toBeUndefined();

        cache.set(font, 'one more', new MeasuredText(1, 1));
        expect(cache.count).toBe(1);
        expect(cache.get(font, 't0')).toBeUndefined();
        expect(cache.get(font, 'one more')).not.toBeUndefined();
    });
});

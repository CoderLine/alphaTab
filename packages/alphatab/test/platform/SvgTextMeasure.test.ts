import { Environment } from '@coderline/alphatab/Environment';
import { Font, FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { SkiaCanvas } from '@coderline/alphatab/platform/skia/SkiaCanvas';
import { SkiaTextMeasurer } from '@coderline/alphatab/platform/skia/SkiaTextMeasurer';
import { CssFontSvgCanvas } from '@coderline/alphatab/platform/svg/CssFontSvgCanvas';
import { FontSizeDefinition, FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class FixedTextMeasurer implements ITextMeasurer {
    public readonly accepts: boolean;
    public calls: number = 0;

    public constructor(accepts: boolean) {
        this.accepts = accepts;
    }

    public measureText(text: string, _font: Font, result: MeasuredText): boolean {
        this.calls++;
        if (!this.accepts) {
            return false;
        }
        result.width = text.length * 100;
        result.height = 30;
        result.ascent = 20;
        result.descent = 10;
        return true;
    }
}

describe('SvgTextMeasureTests', () => {
    /**
     * Runs the test without the text measurer the test setup installs, restoring it afterwards.
     */
    async function withTextMeasurer(measurer: ITextMeasurer | null, test: () => void): Promise<void> {
        await VisualTestHelper.prepareAlphaSkia();
        const saved = Environment.textMeasurer;
        Environment.textMeasurer = measurer;
        try {
            test();
        } finally {
            Environment.textMeasurer = saved;
        }
    }

    function measureSvg(font: Font, text: string): MeasuredText {
        const canvas = new CssFontSvgCanvas();
        canvas.settings = new Settings();
        try {
            canvas.font = font;
            return canvas.measureText(text);
        } finally {
            canvas.destroy();
        }
    }

    function measureSkia(font: Font, text: string): MeasuredText {
        const canvas = new SkiaCanvas();
        canvas.settings = new Settings();
        try {
            canvas.font = font;
            return canvas.measureText(text);
        } finally {
            canvas.destroy();
        }
    }

    function expectSameMeasure(actual: MeasuredText, expected: MeasuredText): void {
        expect(actual.width).toBeCloseTo(expected.width, 5);
        expect(actual.height).toBeCloseTo(expected.height, 5);
        expect(actual.ascent).toBeCloseTo(expected.ascent, 5);
        expect(actual.descent).toBeCloseTo(expected.descent, 5);
    }

    function measureFallback(font: Font, text: string): MeasuredText {
        const result = new MeasuredText(0, 0);
        FontSizes.measureWithDefinition(
            FontSizes.createFallbackDefinition(),
            text,
            font.size,
            font.style,
            font.weight,
            result
        );
        return result;
    }

    it('custom-measurer-wins', async () => {
        const custom = new FixedTextMeasurer(true);
        await withTextMeasurer(custom, () => {
            const size = measureSvg(new Font('Noto Sans', 20, FontStyle.Plain), 'abc');
            expect(size.width).toBe(300);
            expect(size.ascent).toBe(20);
            expect(size.descent).toBe(10);
            expect(custom.calls).toBe(1);
        });
    });

    it('custom-measurer-declining-falls-through', async () => {
        const custom = new FixedTextMeasurer(false);
        await withTextMeasurer(custom, () => {
            const font = new Font('Noto Sans', 20, FontStyle.Plain);
            expectSameMeasure(measureSvg(font, 'abc'), measureSkia(font, 'abc'));
            expect(custom.calls).toBe(1);
        });
    });

    it('empty-text-is-empty', async () => {
        const custom = new FixedTextMeasurer(true);
        await withTextMeasurer(custom, () => {
            const size = measureSvg(new Font('Noto Sans', 20, FontStyle.Plain), '');
            expect(size.width).toBe(0);
            expect(size.height).toBe(0);
            expect(custom.calls).toBe(0);
        });
    });

    it('measures-like-skia-canvas', async () => {
        await withTextMeasurer(null, () => {
            const fonts = [
                new Font('Noto Sans', 20, FontStyle.Plain, FontWeight.Regular),
                new Font('Noto Sans', 20, FontStyle.Plain, FontWeight.Bold),
                new Font('Noto Sans', 20, FontStyle.Italic, FontWeight.Regular),
                new Font('Noto Serif', 14, FontStyle.Italic, FontWeight.Bold)
            ];
            for (const font of fonts) {
                for (const text of ['Hello World', 'AV', 'Ägypten']) {
                    expectSameMeasure(measureSvg(font, text), measureSkia(font, text));
                }
            }

            const regular = fonts[0];
            const pair = measureSvg(regular, 'AV').width;
            const separate = measureSvg(regular, 'A').width + measureSvg(regular, 'V').width;
            expect(pair).toBeLessThan(separate);
        });
    });

    it('unknown-family-measures-with-skia-fallback-face', async () => {
        await withTextMeasurer(null, () => {
            const font = new Font('alphaTab-test-unknown-family', 20, FontStyle.Plain);
            const size = measureSvg(font, 'Hello World');
            expectSameMeasure(size, measureSkia(font, 'Hello World'));
            expect(Math.abs(size.width - measureFallback(font, 'Hello World').width)).toBeGreaterThan(1);
            expect(FontSizes.fontSizeLookupTables.has('alphaTab-test-unknown-family')).toBe(false);
        });
    });

    it('family-list-measures-with-resolved-family', async () => {
        await withTextMeasurer(null, () => {
            const aliased = Font.withFamilyList(['alphaTab-test-brand', 'Noto Sans'], 20);
            expectSameMeasure(
                measureSvg(aliased, 'Hello World'),
                measureSkia(new Font('Noto Sans', 20, FontStyle.Plain), 'Hello World')
            );

            const measurer = new SkiaTextMeasurer();
            try {
                const result = new MeasuredText(0, 0);
                expect(measurer.measureText('Hello', aliased, result)).toBe(true);
                expect(measurer.measureText('Hello', new Font('alphaTab-test-brand', 20), result)).toBe(false);
                expect(
                    measurer.measureText('Hello', Font.withFamilyList(['alphaTab-test-brand', 'serif'], 20), result)
                ).toBe(true);
            } finally {
                measurer.destroy();
            }
        });
    });

    it('measured-table-beats-best-effort', async () => {
        const family = 'alphaTab-test-svg-table';
        const count = 255 - FontSizes.ControlChars;
        const widths = new Uint8Array(count);
        const ascents = new Float32Array(count);
        const descents = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            widths[i] = 5;
            ascents[i] = 7;
            descents[i] = 1;
        }
        FontSizes.fontSizeLookupTables.set(family, new FontSizeDefinition(widths, ascents, descents, 7, 1));
        try {
            await withTextMeasurer(null, () => {
                const size = measureSvg(new Font(family, FontSizes.measureSize, FontStyle.Plain), 'abcd');
                expect(size.width).toBeCloseTo(4 * 5 * 1.07, 5);
                expect(size.ascent).toBeCloseTo(7, 5);
                expect(size.descent).toBeCloseTo(1, 5);
            });
        } finally {
            FontSizes.fontSizeLookupTables.delete(family);
        }
    });

    it('skia-measurer-fills-result-and-follows-size', async () => {
        await withTextMeasurer(null, () => {
            const measurer = new SkiaTextMeasurer();
            try {
                const font = new Font('Noto Sans', 10, FontStyle.Plain);
                const small = new MeasuredText(0, 0);
                expect(measurer.measureText('Hello', font, small)).toBe(true);
                expect(small.width).toBeGreaterThan(0);
                expect(small.ascent).toBeGreaterThan(0);
                expect(small.height).toBeCloseTo(small.ascent + small.descent, 5);

                font.size = 20;
                const large = new MeasuredText(0, 0);
                measurer.measureBestEffort('Hello', font, large);
                expect(large.width / small.width).toBeCloseTo(2, 1);
            } finally {
                measurer.destroy();
            }
        });
    });

    it('svg-canvas-follows-font-size-change', async () => {
        await withTextMeasurer(null, () => {
            const canvas = new CssFontSvgCanvas();
            canvas.settings = new Settings();
            try {
                const font = new Font('Noto Sans', 10, FontStyle.Plain);
                canvas.font = font;
                const small = canvas.measureText('Hello');
                font.size = 20;
                canvas.font = font;
                const large = canvas.measureText('Hello');
                expect(large.width / small.width).toBeCloseTo(2, 1);
            } finally {
                canvas.destroy();
            }
        });
    });
});

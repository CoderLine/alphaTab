import { Environment } from '@coderline/alphatab/Environment';
import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import { Font, FontStyle } from '@coderline/alphatab/model/Font';
import type { Score } from '@coderline/alphatab/model/Score';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { CssFontSvgCanvas } from '@coderline/alphatab/platform/svg/CssFontSvgCanvas';
import { FontSizeDefinition, FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { TextMeasures } from '@coderline/alphatab/rendering/utils/TextMeasures';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/**
 * Measures every text with the fallback font size definition and records the measured texts.
 * @internal
 */
class CountingTextMeasurer implements ITextMeasurer {
    private readonly _definition: FontSizeDefinition = FontSizes.createFallbackDefinition();
    public calls: number = 0;
    public texts: string[] = [];
    public fontsAndTexts: string[] = [];

    public measureText(text: string, font: Font, result: MeasuredText): boolean {
        this.calls++;
        this.texts.push(text);
        this.fontsAndTexts.push(`${font.toCssString()}|${text}`);
        FontSizes.measureWithDefinition(this._definition, text, font.size, font.style, font.weight, result);
        return true;
    }

    public reset(): void {
        this.calls = 0;
        this.texts = [];
        this.fontsAndTexts = [];
    }
}

describe('TextMeasuresTests', () => {
    const tex = `
        \\title "Measured Text"
        \\subtitle "Cache"
        .
        :4 3.3{txt "intro"} 5.3{b (0 4)} 7.3{b (0 6)} 5.3 |
        3.3 5.3{b (0 2)} 7.3 5.3 |
        3.3 5.3 7.3 5.3{txt "outro"} |
        3.3 5.3 7.3 5.3
    `;

    const lyricsTex = `
        \\title "Measured Lyrics"
        .
        \\track "Vocals"
        \\staff {score}
        \\lyrics "A-ma-zing grace how sweet the sound that saved a wretch like me"
        C4.4 D4.4 E4.4 F4.4 | G4.4 A4.4 B4.4 C5.4 | C5.4 B4.4 A4.4 G4.4 | F4.4 E4.4 D4.4 C4.4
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

    function createCanvas(): CssFontSvgCanvas {
        const canvas = new CssFontSvgCanvas();
        canvas.settings = new Settings();
        canvas.font = new Font('Arial', 10, FontStyle.Plain);
        return canvas;
    }

    function withSvgCanvas(
        test: (canvas: CssFontSvgCanvas, measures: TextMeasures, measurer: CountingTextMeasurer) => void
    ): void {
        withCountingMeasurer(measurer => {
            const canvas = createCanvas();
            try {
                test(canvas, new TextMeasures(), measurer);
            } finally {
                canvas.destroy();
            }
        });
    }

    function withRenderer(
        test: (renderer: ScoreRenderer, settings: Settings, measurer: CountingTextMeasurer) => void
    ): void {
        withCountingMeasurer(measurer => {
            const settings = new Settings();
            settings.core.engine = 'svg';
            settings.core.enableLazyLoading = false;
            const renderer = new ScoreRenderer(settings);
            try {
                renderer.width = 900;
                test(renderer, settings, measurer);
            } finally {
                renderer.destroy();
            }
        });
    }

    function expectNoTextMeasuredTwice(measurer: CountingTextMeasurer): void {
        const counts = new Map<string, number>();
        for (const fontAndText of measurer.fontsAndTexts) {
            counts.set(fontAndText, (counts.get(fontAndText) ?? 0) + 1);
        }
        const repeated: string[] = [];
        for (const [fontAndText, count] of counts) {
            if (count > 1) {
                repeated.push(fontAndText);
            }
        }
        expect(repeated.join(', ')).toBe('');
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

    it('measures-each-text-once-per-layout', () => {
        withSvgCanvas((canvas, measures, measurer) => {
            const short = measures.measure(canvas, '12').width;
            const long = measures.measure(canvas, 'Measured Text').width;
            expect(measures.measure(canvas, '12').width).toBe(short);
            expect(measures.measure(canvas, 'Measured Text').width).toBe(long);
            expect(measurer.calls).toBe(2);
            expect(measures.keptCount).toBe(1);
            expect(measures.layoutCount).toBe(1);
        });
    });

    it('keeps-only-short-texts-across-layouts', () => {
        withSvgCanvas((canvas, measures, measurer) => {
            measures.measure(canvas, '1234');
            measures.measure(canvas, '12345');
            measures.measure(canvas, 'Measured Text');
            expect(measurer.calls).toBe(3);

            measures.beginLayout();
            expect(measures.keptCount).toBe(1);
            expect(measures.layoutCount).toBe(0);

            measurer.reset();
            measures.measure(canvas, '1234');
            measures.measure(canvas, '12345');
            measures.measure(canvas, 'Measured Text');
            expect(measurer.texts.join(',')).toBe('12345,Measured Text');
        });
    });

    it('shares-entries-of-equal-fonts', () => {
        withSvgCanvas((canvas, measures, measurer) => {
            const width = measures.measure(canvas, '12').width;
            canvas.font = new Font('Arial', 10, FontStyle.Plain);
            expect(measures.measure(canvas, '12').width).toBe(width);
            expect(measurer.calls).toBe(1);

            canvas.font = new Font('Arial', 11, FontStyle.Plain);
            measures.measure(canvas, '12');
            canvas.font = new Font('Arial', 10, FontStyle.Italic);
            measures.measure(canvas, '12');
            expect(measurer.calls).toBe(3);
        });
    });

    it('separates-a-font-changed-in-place', () => {
        withSvgCanvas((canvas, measures, measurer) => {
            const small = measures.measure(canvas, '12').width;
            canvas.font.size = 20;
            const large = measures.measure(canvas, '12').width;
            expect(measurer.calls).toBe(2);
            expect(large).toBeGreaterThan(small);
        });
    });

    it('owns-its-entries', () => {
        withSvgCanvas((canvas, measures, _measurer) => {
            const entry = measures.measure(canvas, '12');
            const width = entry.width;
            const reused = canvas.measureText('Measured Text');
            expect(entry).not.toBe(reused);
            expect(entry.width).toBe(width);
            expect(measures.measure(canvas, '12')).toBe(entry);
        });
    });

    it('drops-entries-when-the-canvas-changes', () => {
        withSvgCanvas((canvas, measures, measurer) => {
            measures.measure(canvas, '12');
            measures.measure(canvas, 'Measured Text');
            const other = createCanvas();
            try {
                measures.measure(other, '12');
                measures.measure(other, 'Measured Text');
                expect(measurer.calls).toBe(4);
            } finally {
                other.destroy();
            }
            measures.measure(canvas, '12');
            expect(measurer.calls).toBe(5);
        });
    });

    it('drops-entries-when-the-text-measurer-changes', () => {
        withSvgCanvas((canvas, measures, measurer) => {
            measures.measure(canvas, '12');
            measures.measure(canvas, 'Measured Text');
            withCountingMeasurer(other => {
                measures.measure(canvas, '12');
                measures.measure(canvas, 'Measured Text');
                expect(other.calls).toBe(2);
            });
            measures.measure(canvas, '12');
            measures.measure(canvas, 'Measured Text');
            expect(measurer.calls).toBe(4);
        });
    });

    it('drops-entries-on-a-new-fonts-version', () => {
        withSvgCanvas((canvas, measures, measurer) => {
            measures.measure(canvas, '12');
            measures.measure(canvas, 'Measured Text');
            TextFontsVersion.increment();
            measures.measure(canvas, '12');
            measures.measure(canvas, 'Measured Text');
            expect(measurer.calls).toBe(4);
        });
    });

    it('drops-entries-when-a-measured-font-size-table-is-added', () => {
        const family = 'alphaTab-test-cache-table';
        const fallbackFamily = 'alphaTab-test-cache-fallback';
        try {
            withSvgCanvas((canvas, measures, measurer) => {
                measures.measure(canvas, '12');

                FontSizes.addLookup(fallbackFamily, FontSizes.createFallbackDefinition());
                measures.measure(canvas, '12');
                expect(measurer.calls).toBe(1);

                FontSizes.addLookup(family, createMeasuredDefinition());
                measures.measure(canvas, '12');
                expect(measurer.calls).toBe(2);

                FontSizes.addLookup(family, createMeasuredDefinition());
                measures.measure(canvas, '12');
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
        withSvgCanvas((canvas, measures, measurer) => {
            measures.measure(canvas, '12');
            Environment.registerAlphaSkiaCustomFont(fontData);
            measures.measure(canvas, '12');
            expect(measurer.calls).toBe(2);
        });
    });

    it('starts-over-at-the-kept-limit', () => {
        withSvgCanvas((canvas, measures, measurer) => {
            for (let i = 0; i < TextMeasures.maxKeptCount; i++) {
                measures.measure(canvas, String.fromCharCode(0x4e00 + i));
            }
            measures.measure(canvas, 'Measured Text');
            expect(measures.keptCount).toBe(TextMeasures.maxKeptCount);
            measures.measure(canvas, String.fromCharCode(0x4e00));
            expect(measurer.calls).toBe(TextMeasures.maxKeptCount + 1);

            measures.measure(canvas, '12');
            expect(measures.keptCount).toBe(1);
            expect(measures.layoutCount).toBe(1);
            measures.measure(canvas, String.fromCharCode(0x4e00));
            expect(measurer.calls).toBe(TextMeasures.maxKeptCount + 3);
        });
    });

    it('measures-no-text-twice-within-a-layout', () => {
        withRenderer((renderer, settings, measurer) => {
            renderer.renderScore(loadTex(tex, settings), [0]);
            expect(measurer.calls).toBeGreaterThan(0);
            expectNoTextMeasuredTwice(measurer);

            measurer.reset();
            renderer.renderScore(loadTex(lyricsTex, settings), [0]);
            expect(measurer.texts.indexOf('sweet')).toBeGreaterThanOrEqual(0);
            expectNoTextMeasuredTwice(measurer);
        });
    });

    it('keeps-short-texts-across-resizes-and-scores', () => {
        withRenderer((renderer, settings, measurer) => {
            renderer.renderScore(loadTex(tex, settings), [0]);
            const kept = renderer.textMeasures.keptCount;
            expect(kept).toBeGreaterThan(0);

            measurer.reset();
            renderer.width = 400;
            renderer.resizeRender();
            renderer.width = 900;
            renderer.resizeRender();
            renderer.renderScore(loadTex(tex, settings), [0]);
            for (const text of measurer.texts) {
                expect(text.length).toBeGreaterThan(TextMeasures.maxKeptLength);
            }
            expect(measurer.texts.indexOf('Measured Text')).toBeGreaterThanOrEqual(0);
            expect(renderer.textMeasures.keptCount).toBe(kept);
        });
    });
});

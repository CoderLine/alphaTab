import type { AlphaSkiaImage } from '@coderline/alphaskia';
import { Logger } from '@coderline/alphatab/Logger';
import { Color } from '@coderline/alphatab/model/Color';
import { Font, FontStyle } from '@coderline/alphatab/model/Font';
import { SkiaCanvas } from '@coderline/alphatab/platform/skia/SkiaCanvas';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { WarningCollectingLogger } from 'test/WarningCollectingLogger';
import { describe, expect, it } from 'vitest';

describe('SkiaCanvasTests', () => {
    async function createCanvas(): Promise<SkiaCanvas> {
        await VisualTestHelper.prepareAlphaSkia();
        const canvas = new SkiaCanvas();
        canvas.settings = new Settings();
        canvas.font = new Font('Noto Sans', 20, FontStyle.Plain);
        return canvas;
    }

    function renderText(canvas: SkiaCanvas, text: string): Uint8Array {
        canvas.beginRender(80, 50);
        canvas.fillText(text, 5, 5);
        using image = canvas.endRender() as AlphaSkiaImage;
        return new Uint8Array(image.readPixels()!);
    }

    function differs(a: Uint8Array, b: Uint8Array): boolean {
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) {
                return true;
            }
        }
        return false;
    }

    it('measures-ascent-descent-from-alphabetic-baseline', async () => {
        const canvas = await createCanvas();
        try {
            const capital = canvas.measureText('H');
            const capitalAscent = capital.ascent;
            expect(capitalAscent).toBeGreaterThan(10);
            expect(Math.abs(capital.descent)).toBeLessThan(1);

            const descender = canvas.measureText('g');
            const descenderDescent = descender.descent;
            expect(descenderDescent).toBeGreaterThan(2);
            expect(descender.ascent).toBeLessThan(capitalAscent);

            const both = canvas.measureText('Hg');
            expect(both.ascent).toBeCloseTo(capitalAscent, 1);
            expect(both.descent).toBeCloseTo(descenderDescent, 1);
            expect(both.height).toBeCloseTo(both.ascent + both.descent, 5);
        } finally {
            canvas.destroy();
        }
    });

    it('accented-capitals-reach-above-capitals', async () => {
        const canvas = await createCanvas();
        try {
            expect(canvas.measureText('Ä').ascent).toBeGreaterThan(canvas.measureText('A').ascent);
            expect(canvas.measureText('Ç').descent).toBeGreaterThan(canvas.measureText('C').descent);
        } finally {
            canvas.destroy();
        }
    });

    it('symbols-missing-in-the-font-come-from-installed-fonts', async () => {
        const canvas = await createCanvas();
        try {
            // like the tuning legend in the default font: the italic serif has no accidentals, an installed font has
            canvas.font = new Font('Noto Serif', 24, FontStyle.Italic);
            // U+0378 is unassigned, no font has a glyph for it
            const missingGlyph = renderText(canvas, 'E\u0378');
            for (const symbol of ['\u266D', '\u266E', '\u266F']) {
                expect(differs(renderText(canvas, `E${symbol}`), missingGlyph)).toBe(true);
            }
        } finally {
            canvas.destroy();
        }
    });

    it('css-colors-are-black-with-one-warning', async () => {
        const canvas = await createCanvas();
        const previousLog = Logger.log;
        const log = new WarningCollectingLogger();
        Logger.log = log;
        try {
            canvas.color = new Color(0, 0, 0);
            const black = renderText(canvas, 'H');
            canvas.color = new Color(255, 0, 0);
            expect(differs(renderText(canvas, 'H'), black)).toBe(true);
            canvas.color = Color.fromJson('var(--ink)')!;
            expect(differs(renderText(canvas, 'H'), black)).toBe(false);
            canvas.color = Color.fromJson('oklch(0.7 0.2 30)')!;
            expect(differs(renderText(canvas, 'H'), black)).toBe(false);
            expect(log.warnings.length).toBe(1);
            expect(log.warnings[0]).toContain('var(--ink)');
        } finally {
            Logger.log = previousLog;
            canvas.destroy();
        }
    });
});

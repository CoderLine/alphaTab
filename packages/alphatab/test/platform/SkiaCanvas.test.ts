import { Font, FontStyle } from '@coderline/alphatab/model/Font';
import { SkiaCanvas } from '@coderline/alphatab/platform/skia/SkiaCanvas';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('SkiaCanvasTests', () => {
    async function createCanvas(): Promise<SkiaCanvas> {
        await VisualTestHelper.prepareAlphaSkia();
        const canvas = new SkiaCanvas();
        canvas.settings = new Settings();
        canvas.font = new Font('Noto Sans', 20, FontStyle.Plain);
        return canvas;
    }

    it('measures-ascent-descent-from-alphabetic-baseline', async () => {
        const canvas = await createCanvas();
        try {
            const capital = canvas.measureText('H');
            expect(capital.ascent).toBeGreaterThan(10);
            expect(Math.abs(capital.descent)).toBeLessThan(1);

            const descender = canvas.measureText('g');
            expect(descender.descent).toBeGreaterThan(2);
            expect(descender.ascent).toBeLessThan(capital.ascent);

            const both = canvas.measureText('Hg');
            expect(both.ascent).toBeCloseTo(capital.ascent, 1);
            expect(both.descent).toBeCloseTo(descender.descent, 1);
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
});

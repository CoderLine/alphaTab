/**
 * Tests for the canvas text measurer with a fake 2d context, so web-only.
 *
 * @target web
 */

import { Font, FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import {
    Canvas2dTextMeasurer,
    type TextMeasureContext
} from '@coderline/alphatab/platform/javascript/Canvas2dTextMeasurer';
import { describe, expect, it } from 'vitest';

/**
 * Every character is as wide as the font size, plus 1 for bold fonts.
 */
class FakeContext {
    private _font = '';
    public readonly assignedFonts: string[] = [];

    public get font(): string {
        return this._font;
    }

    public set font(value: string) {
        this._font = value;
        this.assignedFonts.push(value);
    }

    public measureText(text: string) {
        const size = Number.parseFloat(/([\d.]+)px/.exec(this._font)![1]);
        const charWidth = size + (this._font.startsWith('bold') ? 1 : 0);
        return {
            width: text.length * charWidth,
            actualBoundingBoxAscent: size * 0.7,
            actualBoundingBoxDescent: size * 0.2
        };
    }
}

describe('Canvas2dTextMeasurerTests', () => {
    function createMeasurer(): { measurer: Canvas2dTextMeasurer; context: FakeContext } {
        const context = new FakeContext();
        return {
            measurer: new Canvas2dTextMeasurer(context as unknown as TextMeasureContext),
            context
        };
    }

    it('fills-result-and-follows-size', () => {
        const { measurer, context } = createMeasurer();
        const font = new Font('Test', 10, FontStyle.Plain);
        const small = new MeasuredText(0, 0);
        expect(measurer.measureText('abc', font, small)).toBe(true);
        expect(small.width).toBe(30);
        expect(small.ascent).toBeCloseTo(7, 5);
        expect(small.descent).toBeCloseTo(2, 5);
        expect(small.height).toBeCloseTo(9, 5);

        font.size = 20;
        const large = new MeasuredText(0, 0);
        expect(measurer.measureText('abc', font, large)).toBe(true);
        expect(large.width).toBe(60);
        expect(context.assignedFonts.length).toBe(2);
    });

    it('assigns-font-only-on-change', () => {
        const { measurer, context } = createMeasurer();
        const result = new MeasuredText(0, 0);
        measurer.measureText('a', new Font('Test', 10, FontStyle.Plain), result);
        measurer.measureText('b', new Font('Test', 10, FontStyle.Plain), result);
        expect(context.assignedFonts.length).toBe(1);

        measurer.measureText('c', new Font('Test', 10, FontStyle.Plain, FontWeight.Bold), result);
        expect(context.assignedFonts.length).toBe(2);
    });
});

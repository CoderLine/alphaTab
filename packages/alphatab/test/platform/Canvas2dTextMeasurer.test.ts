/**
 * Tests for the canvas text measurer with a fake 2d context, so web-only.
 *
 * @target web
 */

import { Font, FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import { Canvas2dTextMeasurer } from '@coderline/alphatab/platform/javascript/Canvas2dTextMeasurer';
import { FontCalibration, type TextMeasureContext } from '@coderline/alphatab/platform/javascript/FontCalibration';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';
import { describe, expect, it, vi } from 'vitest';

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

    function inWorker(test: () => void): void {
        vi.stubGlobal('WorkerGlobalScope', class {});
        try {
            test();
        } finally {
            vi.unstubAllGlobals();
        }
    }

    function regularProbeWidth(): number {
        return FontCalibration.probeText.length * FontCalibration.probeSize;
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
        measurer.measureBestEffort('abc', font, large);
        expect(large.width).toBe(60);
        expect(context.assignedFonts.length).toBe(2);
    });

    it('assigns-font-only-on-change', () => {
        const { measurer, context } = createMeasurer();
        const result = new MeasuredText(0, 0);
        measurer.measureBestEffort('a', new Font('Test', 10, FontStyle.Plain), result);
        measurer.measureBestEffort('b', new Font('Test', 10, FontStyle.Plain), result);
        expect(context.assignedFonts.length).toBe(1);

        measurer.measureBestEffort('c', new Font('Test', 10, FontStyle.Plain, FontWeight.Bold), result);
        expect(context.assignedFonts.length).toBe(2);
    });

    it('worker-measures-only-calibrated-fonts', () => {
        const calibrated = new Font('Calibrated', 10, FontStyle.Plain);
        const mismatching = new Font('Mismatching', 10, FontStyle.Plain);
        const uncalibrated = new Font('Uncalibrated', 10, FontStyle.Plain);
        FontCalibration.expectedWidths.set(FontCalibration.keyOf(calibrated), regularProbeWidth());
        FontCalibration.expectedWidths.set(FontCalibration.keyOf(mismatching), regularProbeWidth() + 1);
        TextFontsVersion.increment();
        try {
            inWorker(() => {
                const { measurer, context } = createMeasurer();
                const result = new MeasuredText(0, 0);
                expect(measurer.measureText('abc', calibrated, result)).toBe(true);
                // the probe changed the font of the context, so measuring assigns the font again
                expect(result.width).toBe(30);
                expect(context.assignedFonts[context.assignedFonts.length - 1]).toBe(calibrated.toCssString(1));

                expect(measurer.measureText('abc', mismatching, result)).toBe(false);
                expect(measurer.measureText('abc', uncalibrated, result)).toBe(false);

                const assignments = context.assignedFonts.length;
                expect(measurer.measureText('abc', calibrated, result)).toBe(true);
                expect(context.assignedFonts.length).toBe(assignments + 1);
                expect(measurer.measureText('abc', calibrated, result)).toBe(true);
                expect(context.assignedFonts.length).toBe(assignments + 1);

                FontCalibration.expectedWidths.set(FontCalibration.keyOf(uncalibrated), regularProbeWidth());
                expect(measurer.measureText('abc', uncalibrated, result)).toBe(false);
                TextFontsVersion.increment();
                expect(measurer.measureText('abc', uncalibrated, result)).toBe(true);
            });
        } finally {
            FontCalibration.expectedWidths.delete(FontCalibration.keyOf(calibrated));
            FontCalibration.expectedWidths.delete(FontCalibration.keyOf(mismatching));
            FontCalibration.expectedWidths.delete(FontCalibration.keyOf(uncalibrated));
            TextFontsVersion.increment();
        }
    });

    it('main-thread-measures-every-font', () => {
        const { measurer } = createMeasurer();
        const result = new MeasuredText(0, 0);
        expect(measurer.measureText('abc', new Font('Uncalibrated', 10, FontStyle.Plain), result)).toBe(true);
        expect(result.width).toBe(30);
    });
});

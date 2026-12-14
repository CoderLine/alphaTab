import type * as alphaSkia from '@coderline/alphaskia';
import { type Font, FontWeight } from '@coderline/alphatab/model/Font';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { SkiaCanvas } from '@coderline/alphatab/platform/skia/SkiaCanvas';

/**
 * Measures text with alphaSkia. Families alphaSkia does not find are measured with the face it falls back to.
 * @internal
 */
export class SkiaTextMeasurer implements ITextMeasurer {
    private readonly _canvas: alphaSkia.AlphaSkiaCanvas;
    private readonly _ownsCanvas: boolean;
    private readonly _textStyles: Map<string, alphaSkia.AlphaSkiaTextStyle> = new Map<
        string,
        alphaSkia.AlphaSkiaTextStyle
    >();

    /**
     * @param canvas The alphaSkia canvas to measure on, which stays owned by the caller. alphaSkia caches the
     * resolved fonts per canvas: a canvas that draws text should measure it too. Without one, the measurer creates
     * and owns a canvas.
     */
    public constructor(canvas: alphaSkia.AlphaSkiaCanvas | null = null) {
        if (canvas !== null) {
            this._canvas = canvas;
            this._ownsCanvas = false;
        } else {
            this._canvas = new SkiaCanvas.alphaSkia.AlphaSkiaCanvas();
            this._ownsCanvas = true;
        }
    }

    public measureText(text: string, font: Font, result: MeasuredText): boolean {
        using metrics = this._canvas.measureText(
            text,
            this.textStyle(font),
            font.size,
            SkiaCanvas.alphaSkia.AlphaSkiaTextAlign.Left,
            SkiaCanvas.alphaSkia.AlphaSkiaTextBaseline.Alphabetic
        );

        let width = metrics.width;

        // BUG: Skia has some problem of not delivering the correct sizes intiially, asking again seem to work
        // Need to narrow this down separately.
        if (text.length > 0 && width < 1) {
            for (let i = 0; i < 5; i++) {
                width = metrics.width;
                if (width > 1) {
                    break;
                }
            }
        }
        const ascent = metrics.actualBoundingBoxAscent;
        const descent = metrics.actualBoundingBoxDescent;
        result.width = width;
        result.height = ascent + descent;
        result.ascent = ascent;
        result.descent = descent;
        return true;
    }

    /**
     * The text style for the families, weight and style of the given font, owned by this measurer.
     */
    public textStyle(font: Font): alphaSkia.AlphaSkiaTextStyle {
        const key = [...font.families, font.weight.toString(), font.isItalic ? 'italic' : 'upright'].join('_');
        let textStyle = this._textStyles.get(key);
        if (!textStyle) {
            textStyle = new SkiaCanvas.alphaSkia.AlphaSkiaTextStyle(
                font.families,
                font.weight === FontWeight.Bold ? 700 : 400,
                font.isItalic
            );
            this._textStyles.set(key, textStyle);
        }
        return textStyle;
    }

    public destroy(): void {
        if (this._ownsCanvas) {
            this._canvas[Symbol.dispose]();
        }
        for (const textStyle of this._textStyles.values()) {
            textStyle[Symbol.dispose]();
        }
        this._textStyles.clear();
    }
}

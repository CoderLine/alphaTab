import type * as alphaSkia from '@coderline/alphaskia';
import { type Font, FontWeight } from '@coderline/alphatab/model/Font';
import type { IBuiltInTextMeasurer } from '@coderline/alphatab/platform/IBuiltInTextMeasurer';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import { SkiaCanvas } from '@coderline/alphatab/platform/skia/SkiaCanvas';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';

/**
 * Measures text with alphaSkia.
 * A font counts as measurable if alphaSkia finds a typeface for one of its families.
 * @internal
 */
export class SkiaTextMeasurer implements IBuiltInTextMeasurer {
    private static readonly _genericFamilies: Set<string> = new Set<string>([
        'serif',
        'sans-serif',
        'monospace',
        'cursive',
        'fantasy',
        'system-ui'
    ]);

    private readonly _canvas: alphaSkia.AlphaSkiaCanvas = new SkiaCanvas.alphaSkia.AlphaSkiaCanvas();
    private readonly _textStyles: Map<string, alphaSkia.AlphaSkiaTextStyle> = new Map<
        string,
        alphaSkia.AlphaSkiaTextStyle
    >();
    private readonly _resolvedFamilies: Map<string, boolean> = new Map<string, boolean>();
    private _resolvedFontsVersion: number = TextFontsVersion.current;

    public measureText(text: string, font: Font, result: MeasuredText): boolean {
        if (!this._resolvesFont(font)) {
            return false;
        }
        this.measureBestEffort(text, font, result);
        return true;
    }

    public measureBestEffort(text: string, font: Font, result: MeasuredText): void {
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
        this._canvas[Symbol.dispose]();
        for (const textStyle of this._textStyles.values()) {
            textStyle[Symbol.dispose]();
        }
        this._textStyles.clear();
    }

    private _resolvesFont(font: Font): boolean {
        if (this._resolvedFontsVersion !== TextFontsVersion.current) {
            this._resolvedFamilies.clear();
            this._resolvedFontsVersion = TextFontsVersion.current;
        }
        const isBold = font.weight === FontWeight.Bold;
        const isItalic = font.isItalic;
        for (const family of font.families) {
            const name = family.toLowerCase();
            if (SkiaTextMeasurer._genericFamilies.has(name)) {
                return true;
            }
            const key = `${name}|${isBold}|${isItalic}`;
            let resolved = this._resolvedFamilies.get(key);
            if (resolved === undefined) {
                resolved = SkiaCanvas.resolvesFamily(family, isBold, isItalic);
                this._resolvedFamilies.set(key, resolved);
            }
            if (resolved) {
                return true;
            }
        }
        return false;
    }
}

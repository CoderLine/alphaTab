import type { Color } from '@coderline/alphatab/model/Color';
import type { Font } from '@coderline/alphatab/model/Font';
import type { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * This public enum lists all different text alignments
 * @public
 */
export enum TextAlign {
    /**
     * Text is left aligned.
     */
    Left = 0,
    /**
     * Text is centered.
     */
    Center = 1,
    /**
     * Text is right aligned.
     */
    Right = 2
}

/**
 * This public enum lists all base line modes
 * @public
 */
export enum TextBaseline {
    /**
     * Text is aligned on top.
     */
    Top = 0,
    /**
     * Text is aligned middle
     */
    Middle = 1,
    /**
     * Text is aligned on the bottom.
     */
    Bottom = 2,
    /**
     * Text is aligned on the alphabetic baseline.
     */
    Alphabetic = 3
}

/**
 * The MeasuredText class represents the dimensions of a piece of text in the canvas;
 * @public
 */
export class MeasuredText {
    /**
     * Returns the width of a segment of inline text in CSS pixels.
     */
    public width: number;

    /**
     * Returns the height of a segment of inline text in CSS pixels.
     */
    public height: number;

    /**
     * The extent of the text ink above the alphabetic baseline in CSS pixels.
     * @since 1.10.0
     */
    public ascent: number;

    /**
     * The extent of the text ink below the alphabetic baseline in CSS pixels.
     * @since 1.10.0
     */
    public descent: number;

    /**
     * @param width The width of the text.
     * @param height The height of the text.
     * @param ascent The extent above the alphabetic baseline. Defaults to 80% of the height when omitted.
     * @param descent The extent below the alphabetic baseline. Defaults to 20% of the height when omitted.
     */
    public constructor(width: number, height: number, ascent: number | null = null, descent: number | null = null) {
        this.width = width;
        this.height = height;
        this.ascent = ascent ?? height * 0.8;
        this.descent = descent ?? height * 0.2;
    }
}

/**
 * This is the base public interface for canvas implementations on different plattforms.
 * @public
 */
export interface ICanvas {
    settings: Settings;

    color: Color;

    lineWidth: number;

    fillRect(x: number, y: number, w: number, h: number): void;

    strokeRect(x: number, y: number, w: number, h: number): void;

    fillCircle(x: number, y: number, radius: number): void;
    strokeCircle(x: number, y: number, radius: number): void;

    font: Font;

    textAlign: TextAlign;

    textBaseline: TextBaseline;

    beginGroup(identifier: string): void;

    endGroup(): void;

    fillText(text: string, x: number, y: number): void;

    /**
     * Measures the given text in the current {@link font}.
     * The returned object is only valid until the next `measureText` call on this canvas, and callers must not
     * modify it: canvases may reuse it for the next measurement.
     */
    measureText(text: string): MeasuredText;

    fillMusicFontSymbol(
        x: number,
        y: number,
        relativeScale: number,
        symbol: MusicFontSymbol,
        centerAtPosition?: boolean
    ): void;

    fillMusicFontSymbols(
        x: number,
        y: number,
        relativeScale: number,
        symbols: MusicFontSymbol[],
        centerAtPosition?: boolean
    ): void;

    beginRender(width: number, height: number): void;

    endRender(): unknown;

    onRenderFinished(): unknown;

    beginRotate(centerX: number, centerY: number, angle: number): void;

    endRotate(): void;

    beginPath(): void;

    closePath(): void;

    fill(): void;

    stroke(): void;

    moveTo(x: number, y: number): void;

    lineTo(x: number, y: number): void;

    bezierCurveTo(cp1X: number, cp1Y: number, cp2X: number, cp2Y: number, x: number, y: number): void;

    quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;

    destroy(): void;
}

/**
 * @internal
 */
export class CanvasHelper {
    public static fillMusicFontSymbolSafe(
        canvas: ICanvas,
        x: number,
        y: number,
        relativeScale: number,
        symbol: MusicFontSymbol,
        centerAtPosition?: boolean
    ): void {
        if (!canvas.settings.display.resources.engravingSettings.hasSymbol(symbol)) {
            return;
        }
        canvas.fillMusicFontSymbol(x, y, relativeScale, symbol, centerAtPosition);
    }
    public static fillMusicFontSymbolsSafe(
        canvas: ICanvas,
        x: number,
        y: number,
        relativeScale: number,
        symbols: MusicFontSymbol[],
        centerAtPosition?: boolean
    ): void {
        const symbolsToDraw = symbols.filter(s => canvas.settings.display.resources.engravingSettings.hasSymbol(s));
        if (symbolsToDraw.length === 0) {
            return;
        }
        canvas.fillMusicFontSymbols(x, y, relativeScale, symbolsToDraw, centerAtPosition);
    }
}

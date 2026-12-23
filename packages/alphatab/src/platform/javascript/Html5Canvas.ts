import { Environment } from '@coderline/alphatab/Environment';
import { Color } from '@coderline/alphatab/model/Color';
import { Font, FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { type ICanvas, MeasuredText, TextAlign, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import { Canvas2dTextMeasurer } from '@coderline/alphatab/platform/javascript/Canvas2dTextMeasurer';
import { RenderScaleCanvas } from '@coderline/alphatab/platform/RenderScaleCanvas';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * A canvas implementation for HTML5 canvas
 * @target web
 * @internal
 */
export class Html5Canvas extends RenderScaleCanvas implements ICanvas {
    private readonly _measurer: Canvas2dTextMeasurer = Canvas2dTextMeasurer.create()!;
    private readonly _measured: MeasuredText = new MeasuredText(0, 0);
    private _canvas: HTMLCanvasElement | null = null;
    private _context!: CanvasRenderingContext2D;
    private _color: Color = new Color(0, 0, 0, 0xff);
    private _font: Font = new Font('Arial', 10, FontStyle.Plain);
    private _musicFont?: Font;
    private _lineWidth: number = 0;
    private _settings!: Settings;
    /** The colors resolved since the start of the render; parts loaded later get the same ones. */
    private readonly _resolvedColors: Map<string, string> = new Map();

    /**
     * The element whose styles CSS colors are resolved with; by default the root element of the page.
     */
    public container: HTMLElement | null = null;

    public get settings(): Settings {
        return this._settings;
    }

    /**
     * Set by the renderer at the start of every render.
     */
    public set settings(value: Settings) {
        this._settings = value;
        this._resolvedColors.clear();
    }

    public destroy() {
        // nothing to do
    }

    public onRenderFinished(): unknown {
        return null;
    }

    public beginRender(width: number, height: number): void {
        this._musicFont = new Font(
            this.settings.display.resources.smuflFontFamilyName!,
            this.settings.display.resources.engravingSettings.musicFontSize,
            FontStyle.Plain,
            FontWeight.Regular
        );

        const scale = this.settings.display.scale;
        const renderScale = this.renderScale > 0 ? this.renderScale : Environment.highDpiFactor;

        this._canvas = document.createElement('canvas');
        this._canvas.width = (width * renderScale) | 0;
        this._canvas.height = (height * renderScale) | 0;
        this._canvas.style.width = `${width}px`;
        this._canvas.style.height = `${height}px`;
        this._context = this._canvas.getContext('2d')!;
        this._context.textBaseline = 'hanging';
        // kerns like the measuring context of Canvas2dTextMeasurer.createContext
        this._context.fontKerning = 'normal';
        this._context.scale(renderScale * scale, renderScale * scale);
        this._context.lineWidth = this._lineWidth;
        this._applyColor();
    }

    public endRender(): unknown {
        const result: HTMLCanvasElement = this._canvas!;
        this._canvas = null;
        return result;
    }

    public get color(): Color {
        return this._color;
    }

    public set color(value: Color) {
        if (this._color.rgba === value.rgba) {
            return;
        }
        this._color = value;
        this._applyColor();
    }

    private _applyColor(): void {
        const css = this._color.css;
        const style = css === null ? this._color.rgba : this._resolveColor(css);
        this._context.strokeStyle = style;
        this._context.fillStyle = style;
    }

    /**
     * Canvas contexts know no variables, so an element in the container resolves the color. Its `fill` gives the same
     * result as the SVG engine, also for undefined variables: they are black, while `color` inherits the text color.
     */
    private _resolveColor(css: string): string {
        let resolved = this._resolvedColors.get(css);
        if (resolved === undefined) {
            const probe = document.createElement('div');
            probe.style.display = 'none';
            probe.style.fill = css;
            (this.container ?? document.documentElement).appendChild(probe);
            // contexts ignore values which are no color
            this._context.fillStyle = Color.BlackRgb;
            this._context.fillStyle = getComputedStyle(probe).fill;
            resolved = this._context.fillStyle as string;
            probe.remove();
            this._resolvedColors.set(css, resolved);
        }
        return resolved;
    }

    public get lineWidth(): number {
        return this._lineWidth;
    }

    public set lineWidth(value: number) {
        this._lineWidth = value;
        if (this._context) {
            this._context.lineWidth = value;
        }
    }

    public fillRect(x: number, y: number, w: number, h: number): void {
        if (w > 0) {
            this._context.fillRect(x, y, w, h);
        }
    }

    public strokeRect(x: number, y: number, w: number, h: number): void {
        const blurOffset = this.lineWidth % 2 === 0 ? 0 : 0.5;
        this._context.strokeRect(x + blurOffset, y + blurOffset, w, h);
    }

    public beginPath(): void {
        this._context.beginPath();
    }

    public closePath(): void {
        this._context.closePath();
    }

    public moveTo(x: number, y: number): void {
        this._context.moveTo(x, y);
    }

    public lineTo(x: number, y: number): void {
        this._context.lineTo(x, y);
    }

    public quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
        this._context.quadraticCurveTo(cpx, cpy, x, y);
    }

    public bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void {
        this._context.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
    }

    public fillCircle(x: number, y: number, radius: number): void {
        this._context.beginPath();
        this._context.arc(x, y, radius, 0, Math.PI * 2, true);
        this.fill();
    }

    public strokeCircle(x: number, y: number, radius: number): void {
        this._context.beginPath();
        this._context.arc(x, y, radius, 0, Math.PI * 2, true);
        this.stroke();
    }

    public fill(): void {
        this._context.fill();
        this._context.beginPath();
    }

    public stroke(): void {
        this._context.stroke();
        this._context.beginPath();
    }

    public get font(): Font {
        return this._font;
    }

    public set font(value: Font) {
        this._font = value;
        if (this._context) {
            this._context.font = value.toCssString(1);
        }
    }

    public get textAlign(): TextAlign {
        switch (this._context.textAlign) {
            case 'left':
                return TextAlign.Left;
            case 'center':
                return TextAlign.Center;
            case 'right':
                return TextAlign.Right;
            default:
                return TextAlign.Left;
        }
    }

    public set textAlign(value: TextAlign) {
        switch (value) {
            case TextAlign.Left:
                this._context.textAlign = 'left';
                break;
            case TextAlign.Center:
                this._context.textAlign = 'center';
                break;
            case TextAlign.Right:
                this._context.textAlign = 'right';
                break;
        }
    }

    public get textBaseline(): TextBaseline {
        switch (this._context.textBaseline) {
            case 'hanging':
                return TextBaseline.Top;
            case 'middle':
                return TextBaseline.Middle;
            case 'bottom':
                return TextBaseline.Bottom;
            case 'alphabetic':
                return TextBaseline.Alphabetic;
            default:
                return TextBaseline.Top;
        }
    }

    public set textBaseline(value: TextBaseline) {
        switch (value) {
            case TextBaseline.Top:
                this._context.textBaseline = 'hanging';
                break;
            case TextBaseline.Middle:
                this._context.textBaseline = 'middle';
                break;
            case TextBaseline.Bottom:
                this._context.textBaseline = 'bottom';
                break;
            case TextBaseline.Alphabetic:
                this._context.textBaseline = 'alphabetic';
                break;
        }
    }

    public beginGroup(_: string): void {
        // not supported
    }

    public endGroup(): void {
        // not supported
    }

    public fillText(text: string, x: number, y: number): void {
        if (this._context.textBaseline === 'hanging') {
            y += this._hangingBaselineCorrection();
        }
        this._context.fillText(text, x, y);
    }

    private _hangingBaselineCorrections = new Map<string, number>();

    /**
     * Browsers place the 'hanging' baseline differently (Chromium: 0.8 of the font ascent above the alphabetic
     * baseline, Firefox: 0.6 em), so text drawn at the top would sit at different heights.
     * Returns the vertical offset which moves it to the Chromium placement the layout is built against.
     */
    private _hangingBaselineCorrection(): number {
        const font = this._context.font;
        let correction = this._hangingBaselineCorrections.get(font);
        if (correction === undefined) {
            // measured with the 'hanging' baseline: alphabeticBaseline is the (negative) distance down to the alphabetic baseline
            const metrics = this._context.measureText('');
            const ascent = metrics.fontBoundingBoxAscent - metrics.alphabeticBaseline;
            correction = 0.8 * ascent + metrics.alphabeticBaseline;
            if (!Number.isFinite(correction)) {
                correction = 0;
            }
            this._hangingBaselineCorrections.set(font, correction);
        }
        return correction;
    }

    public measureText(text: string): MeasuredText {
        const result = this._measured;
        this._measurer.measureText(text, this._font, result);
        return result;
    }

    public fillMusicFontSymbol(
        x: number,
        y: number,
        relativeScale: number,
        symbol: MusicFontSymbol,
        centerAtPosition: boolean = false
    ): void {
        if (symbol === MusicFontSymbol.None) {
            return;
        }
        this._fillMusicFontSymbolText(x, y, relativeScale, String.fromCharCode(symbol), centerAtPosition);
    }

    public fillMusicFontSymbols(
        x: number,
        y: number,
        relativeScale: number,
        symbols: MusicFontSymbol[],
        centerAtPosition: boolean = false
    ): void {
        let s: string = '';
        for (const symbol of symbols) {
            if (symbol !== MusicFontSymbol.None) {
                s += String.fromCharCode(symbol);
            }
        }
        this._fillMusicFontSymbolText(x, y, relativeScale, s, centerAtPosition);
    }

    private _fillMusicFontSymbolText(
        x: number,
        y: number,
        relativeScale: number,
        symbols: string,
        centerAtPosition: boolean
    ): void {
        const textAlign = this._context.textAlign;
        const baseLine = this._context.textBaseline;
        const font: string = this._context.font;
        this._context.font = this._musicFont!.toCssString(relativeScale);
        this._context.textBaseline = 'alphabetic';
        if (centerAtPosition) {
            this._context.textAlign = 'center';
        } else {
            this._context.textAlign = 'left';
        }
        this._context.fillText(symbols, x, y);
        this._context.textBaseline = baseLine;
        this._context.font = font;
        this._context.textAlign = textAlign;
    }

    public beginRotate(centerX: number, centerY: number, angle: number): void {
        this._context.save();
        this._context.translate(centerX, centerY);
        this._context.rotate((angle * Math.PI) / 180.0);
    }

    public endRotate(): void {
        this._context.restore();
    }
}

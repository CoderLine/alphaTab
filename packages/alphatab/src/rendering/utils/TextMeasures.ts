import { Environment } from '@coderline/alphatab/Environment';
import { type Font, FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { type ICanvas, MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';

/**
 * The text measurements of one {@link ScoreRenderer}: within a layout no text is measured twice.
 * Texts of up to {@link maxKeptLength} characters, such as fret numbers, bar numbers and effect labels, are kept
 * across layouts, resizes and scores; longer texts only until the next layout starts ({@link beginLayout}).
 * Fonts are told apart by their families, size, style and weight, not by instance.
 * All entries are dropped when another canvas measures, on a new {@link TextFontsVersion} or with another
 * {@link Environment.textMeasurer}.
 * @internal
 */
export class TextMeasures {
    /**
     * The longest text kept across layouts.
     */
    public static readonly maxKeptLength: number = 4;

    /**
     * The number of kept texts at which the kept texts start over, about 330 KiB of measurements.
     */
    public static readonly maxKeptCount: number = 2048;

    private readonly _kept: Map<string, Map<string, MeasuredText>> = new Map<string, Map<string, MeasuredText>>();
    private readonly _layout: Map<string, Map<string, MeasuredText>> = new Map<string, Map<string, MeasuredText>>();
    private _keptCount: number = 0;
    private _layoutCount: number = 0;

    private _lastFont: Font | null = null;
    private _lastFamilies: string[] = [];
    private _lastSize: number = 0;
    private _lastStyle: FontStyle = FontStyle.Plain;
    private _lastWeight: FontWeight = FontWeight.Regular;
    private _lastKey: string = '';
    private _lastKept: Map<string, MeasuredText> | null = null;
    private _lastLayout: Map<string, MeasuredText> | null = null;

    private _canvas: ICanvas | null = null;
    private _fontsVersion: number = TextFontsVersion.current;
    private _textMeasurer: ITextMeasurer | null = Environment.textMeasurer;

    /**
     * The number of texts kept across layouts.
     */
    public get keptCount(): number {
        return this._keptCount;
    }

    /**
     * The number of texts kept until the next layout starts.
     */
    public get layoutCount(): number {
        return this._layoutCount;
    }

    /**
     * Drops the texts longer than {@link maxKeptLength}. Every layout pass calls it before it measures.
     */
    public beginLayout(): void {
        this._layout.clear();
        this._layoutCount = 0;
        this._lastLayout = null;
    }

    public clear(): void {
        this.beginLayout();
        this._clearKept();
    }

    /**
     * Measures the text in the current font of the canvas, see {@link ICanvas.measureText}. The result is valid
     * until the next measurement and must not be modified.
     */
    public measure(canvas: ICanvas, text: string): MeasuredText {
        this._validate(canvas);
        const font = canvas.font;
        const kept = text.length <= TextMeasures.maxKeptLength;
        let texts = this._textsOf(font, kept);
        const cached = texts.get(text);
        if (cached !== undefined) {
            return cached;
        }

        const measured = canvas.measureText(text);
        const entry = new MeasuredText(measured.width, measured.height, measured.ascent, measured.descent);
        if (kept) {
            if (this._keptCount >= TextMeasures.maxKeptCount) {
                this._clearKept();
                texts = this._textsOf(font, true);
            }
            this._keptCount++;
        } else {
            this._layoutCount++;
        }
        texts.set(text, entry);
        return entry;
    }

    private _clearKept(): void {
        this._kept.clear();
        this._keptCount = 0;
        this._lastKept = null;
    }

    private _textsOf(font: Font, kept: boolean): Map<string, MeasuredText> {
        if (
            this._lastFont !== font ||
            this._lastFamilies !== font.families ||
            this._lastSize !== font.size ||
            this._lastStyle !== font.style ||
            this._lastWeight !== font.weight
        ) {
            this._lastFont = font;
            this._lastFamilies = font.families;
            this._lastSize = font.size;
            this._lastStyle = font.style;
            this._lastWeight = font.weight;
            this._lastKey = `${font.families.join(',')}|${font.size}|${font.style}|${font.weight}`;
            this._lastKept = null;
            this._lastLayout = null;
        }

        if (kept) {
            let keptTexts = this._lastKept;
            if (keptTexts === null) {
                keptTexts = TextMeasures._textsIn(this._kept, this._lastKey);
                this._lastKept = keptTexts;
            }
            return keptTexts;
        }
        let layoutTexts = this._lastLayout;
        if (layoutTexts === null) {
            layoutTexts = TextMeasures._textsIn(this._layout, this._lastKey);
            this._lastLayout = layoutTexts;
        }
        return layoutTexts;
    }

    private static _textsIn(fonts: Map<string, Map<string, MeasuredText>>, key: string): Map<string, MeasuredText> {
        let texts = fonts.get(key);
        if (!texts) {
            texts = new Map<string, MeasuredText>();
            fonts.set(key, texts);
        }
        return texts;
    }

    private _validate(canvas: ICanvas): void {
        const fontsVersion = TextFontsVersion.current;
        const textMeasurer = Environment.textMeasurer;
        if (canvas !== this._canvas || fontsVersion !== this._fontsVersion || textMeasurer !== this._textMeasurer) {
            this.clear();
            this._canvas = canvas;
            this._fontsVersion = fontsVersion;
            this._textMeasurer = textMeasurer;
        }
    }
}

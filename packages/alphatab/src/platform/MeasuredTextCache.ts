import { Environment } from '@coderline/alphatab/Environment';
import { type Font, FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';

/**
 * The text measurements of one canvas by font and text, kept across layouts, resizes and scores.
 * Fonts are told apart by their families, size, style and weight, not by instance.
 * All entries are dropped when the text engines might measure differently: on a new {@link TextFontsVersion}
 * or another {@link Environment.textMeasurer}. Above {@link maxEntries} entries the cache starts over.
 * @internal
 */
export class MeasuredTextCache {
    /**
     * The number of entries above which the cache starts over, about 3.5 MiB of measurements.
     */
    public static readonly maxEntries: number = 20000;

    private readonly _fonts: Map<string, Map<string, MeasuredText>> = new Map<string, Map<string, MeasuredText>>();
    private _count: number = 0;

    private _lastFont: Font | null = null;
    private _lastFamilies: string[] = [];
    private _lastSize: number = 0;
    private _lastStyle: FontStyle = FontStyle.Plain;
    private _lastWeight: FontWeight = FontWeight.Regular;
    private _lastTexts: Map<string, MeasuredText> | null = null;

    private _fontsVersion: number = TextFontsVersion.current;
    private _textMeasurer: ITextMeasurer | null = Environment.textMeasurer;

    /**
     * The number of cached measurements.
     */
    public get count(): number {
        return this._count;
    }

    public clear(): void {
        this._fonts.clear();
        this._count = 0;
        this._lastFont = null;
        this._lastTexts = null;
    }

    /**
     * The measurement of the text in the font, or `undefined` if it is not cached.
     */
    public get(font: Font, text: string): MeasuredText | undefined {
        return this._textsOf(font).get(text);
    }

    /**
     * Stores a copy of the measurement, the cache owns its entries.
     */
    public set(font: Font, text: string, measured: MeasuredText): void {
        if (this._count >= MeasuredTextCache.maxEntries) {
            this.clear();
        }
        const texts = this._textsOf(font);
        if (!texts.has(text)) {
            this._count++;
        }
        texts.set(text, new MeasuredText(measured.width, measured.height, measured.ascent, measured.descent));
    }

    private _textsOf(font: Font): Map<string, MeasuredText> {
        this._validate();
        const last = this._lastTexts;
        if (
            last !== null &&
            this._lastFont === font &&
            this._lastFamilies === font.families &&
            this._lastSize === font.size &&
            this._lastStyle === font.style &&
            this._lastWeight === font.weight
        ) {
            return last;
        }

        const key = `${font.families.join(',')}|${font.size}|${font.style}|${font.weight}`;
        let texts = this._fonts.get(key);
        if (!texts) {
            texts = new Map<string, MeasuredText>();
            this._fonts.set(key, texts);
        }
        this._lastFont = font;
        this._lastFamilies = font.families;
        this._lastSize = font.size;
        this._lastStyle = font.style;
        this._lastWeight = font.weight;
        this._lastTexts = texts;
        return texts;
    }

    private _validate(): void {
        const fontsVersion = TextFontsVersion.current;
        const textMeasurer = Environment.textMeasurer;
        if (fontsVersion !== this._fontsVersion || textMeasurer !== this._textMeasurer) {
            this.clear();
            this._fontsVersion = fontsVersion;
            this._textMeasurer = textMeasurer;
        }
    }
}

import { JsonHelper } from '@coderline/alphatab/io/JsonHelper';

/**
 * A very basic font parser which parses the fields according to
 * https://www.w3.org/TR/CSS21/fonts.html#propdef-font
 * @internal
 */
class FontParserToken {
    public startPos: number;
    public endPos: number;
    public text: string;
    public constructor(text: string, startPos: number, endPos: number) {
        this.text = text;
        this.startPos = startPos;
        this.endPos = endPos;
    }
}

/**
 * @internal
 */
export class FontParser {
    private static readonly _genericFamilies: Set<string> = new Set<string>([
        'serif',
        'sans-serif',
        'monospace',
        'cursive',
        'fantasy',
        'system-ui',
        'ui-serif',
        'ui-sans-serif',
        'ui-monospace',
        'ui-rounded',
        'math',
        'emoji',
        'fangsong'
    ]);

    /**
     * Whether a lower case family name is a generic CSS family like `sans-serif`, which every text engine resolves.
     */
    public static isGenericFamily(family: string): boolean {
        return FontParser._genericFamilies.has(family);
    }

    public style: string = 'normal';
    public variant: string = 'normal';
    public weight: string = 'normal';
    public stretch: string = 'normal';
    public lineHeight: string = 'normal';
    public size: string = '1rem';
    public families: string[] = [];
    public parseOnlyFamilies: boolean = false;

    private _tokens: FontParserToken[];
    private _currentTokenIndex: number = -1;
    private _input: string = '';
    private _currentToken: FontParserToken | null = null;

    public constructor(input: string) {
        this._input = input;
        this._tokens = this._splitToTokens(input);
    }

    private _splitToTokens(input: string): FontParserToken[] {
        const tokens: FontParserToken[] = [];

        let startPos = 0;
        while (startPos < input.length) {
            let endPos = startPos;
            while (endPos < input.length && input.charAt(endPos) !== ' ') {
                endPos++;
            }

            if (endPos > startPos) {
                tokens.push(new FontParserToken(input.substring(startPos, endPos), startPos, endPos));
            }

            startPos = endPos + 1;
        }

        return tokens;
    }

    public parse() {
        this._reset();
        // default font flags
        if (this._tokens.length === 1) {
            switch (this._currentToken?.text) {
                case 'caption':
                case 'icon':
                case 'menu':
                case 'message-box':
                case 'small-caption':
                case 'status-bar':
                case 'inherit':
                    return;
            }
        }

        if (!this.parseOnlyFamilies) {
            this._fontStyleVariantWeight();
            this._fontSizeLineHeight();
        }
        this._fontFamily();
    }

    public static parseFamilies(value: string): string[] {
        const parser = new FontParser(value);
        parser.parseOnlyFamilies = true;
        parser.parse();
        return parser.families;
    }

    private _fontFamily() {
        if (!this._currentToken) {
            if (this.parseOnlyFamilies) {
                return;
            }
            throw new Error('Missing font list');
        }

        const familyListInput = this._input.substr(this._currentToken.startPos).trim();
        let pos = 0;
        while (pos < familyListInput.length) {
            const c = familyListInput.charAt(pos);
            if (c === ' ' || c === ',') {
                // skip whitespace and quotes
                pos++;
            } else if (c === '"' || c === "'") {
                // quoted
                const endOfString = this._findEndOfQuote(familyListInput, pos + 1, c);
                this.families.push(
                    familyListInput
                        .substring(pos + 1, endOfString)
                        .split(`\\${c}`)
                        .join(c)
                );
                pos = endOfString + 1;
            } else {
                // until comma
                const endOfString = this._findEndOfQuote(familyListInput, pos + 1, ',');
                this.families.push(familyListInput.substring(pos, endOfString).trim());
                pos = endOfString + 1;
            }
        }
    }

    private _findEndOfQuote(s: string, pos: number, quoteChar: string): number {
        let escaped = false;
        while (pos < s.length) {
            const c = s.charAt(pos);

            if (!escaped && c === quoteChar) {
                return pos;
            }

            if (!escaped && c === '\\') {
                escaped = true;
            } else {
                escaped = false;
            }
            pos += 1;
        }

        return s.length;
    }

    private _fontSizeLineHeight() {
        if (!this._currentToken) {
            throw new Error('Missing font size');
        }

        const parts = this._currentToken.text.split('/');
        if (parts.length >= 3) {
            throw new Error(`Invalid font size '${this._currentToken}' specified`);
        }

        this._nextToken();

        if (parts.length >= 2) {
            if (parts[1] === '/') {
                // size/ line-height (space after slash)
                if (!this._currentToken) {
                    throw new Error('Missing line-height after font size');
                }
                this.lineHeight = this._currentToken.text;
                this._nextToken();
            } else {
                // size/line-height (no spaces)
                this.size = parts[0];
                this.lineHeight = parts[1];
            }
        } else if (parts.length >= 1) {
            this.size = parts[0];

            if (this._currentToken && this._currentToken.text.indexOf('/') === 0) {
                // size / line-height (with spaces befor and after slash)
                if (this._currentToken.text === '/') {
                    this._nextToken();
                    if (!this._currentToken) {
                        throw new Error('Missing line-height after font size');
                    }
                    this.lineHeight = this._currentToken.text;
                    this._nextToken();
                } else {
                    this.lineHeight = this._currentToken.text.substr(1);
                    this._nextToken();
                }
            }
        } else {
            throw new Error('Missing font size');
        }
    }

    private _nextToken() {
        this._currentTokenIndex++;
        if (this._currentTokenIndex < this._tokens.length) {
            this._currentToken = this._tokens[this._currentTokenIndex];
        } else {
            this._currentToken = null;
        }
    }

    private _fontStyleVariantWeight() {
        let hasStyle = false;
        let hasVariant = false;
        let hasWeight = false;
        let valuesNeeded = 3;
        const ambiguous: string[] = [];

        while (true) {
            if (!this._currentToken) {
                return;
            }
            const text: string = this._currentToken.text;
            switch (text) {
                // ambiguous
                case 'normal':
                case 'inherit':
                    ambiguous.push(text);
                    valuesNeeded--;
                    this._nextToken();
                    break;

                // style
                case 'italic':
                case 'oblique':
                    this.style = text;
                    hasStyle = true;
                    valuesNeeded--;
                    this._nextToken();
                    break;
                // variant
                case 'small-caps':
                    this.variant = text;
                    hasVariant = true;
                    valuesNeeded--;
                    this._nextToken();
                    break;

                // weight
                case 'bold':
                case 'bolder':
                case 'lighter':
                case '100':
                case '200':
                case '300':
                case '400':
                case '500':
                case '600':
                case '700':
                case '800':
                case '900':
                    this.weight = text;
                    hasWeight = true;
                    valuesNeeded--;
                    this._nextToken();
                    break;
                default:
                    // unknown token -> done with this part
                    return;
            }

            if (valuesNeeded === 0) {
                break;
            }
        }

        while (ambiguous.length > 0) {
            const v = ambiguous.pop()!;
            if (!hasWeight) {
                this.weight = v;
            } else if (!hasVariant) {
                this.variant = v;
            } else if (!hasStyle) {
                this.style = v;
            }
        }
    }

    private _reset() {
        this._currentTokenIndex = -1;
        this._nextToken();
    }

    public static quoteFont(f: string): string {
        if (f.indexOf(' ') === -1) {
            return f;
        }

        const escapedQuotes = f.replaceAll('"', '\\"');
        return `"${escapedQuotes}"`;
    }
}

/**
 * Lists all flags for font styles.
 * @public
 */
export enum FontStyle {
    /**
     * No flags.
     */
    Plain = 0,
    /**
     * Font is italic.
     */
    Italic = 1
}

/**
 * Lists all font weight values.
 * @public
 */
export enum FontWeight {
    /**
     * Not bold
     */
    Regular = 0,
    /**
     * Font is bold
     */
    Bold = 1
}

/**
 * Describes a font to be used.
 * If specified as string, a CSS `font` shorthand property compliant value needs to be used.
 * @target web
 * @public
 */
export type FontJson =
    | Font
    | string
    | {
          families: string[];
          size: number;
          style: FontStyle | keyof typeof FontStyle;
          weight: FontWeight | keyof typeof FontWeight;
      };

/**
 * @json_immutable
 * @public
 */
export class Font {
    private _css: string;
    private _cssScale: number = 0.0;
    private _families: string[];
    private _style: FontStyle;
    private _weight: FontWeight;
    private _size: number;

    private _reset() {
        this._cssScale = 0;
        this._css = this.toCssString();
    }

    /**
     * Gets the first font family name.
     * @deprecated Consider using {@link families} for multi font family support.
     */
    public get family(): string {
        return this._families[0];
    }

    /**
     * Sets the font family list.
     * @deprecated Consider using {@link families} for multi font family support.
     */
    public set family(value: string) {
        this.families = FontParser.parseFamilies(value);
    }

    /**
     * Gets the font family name.
     */
    public get families(): string[] {
        return this._families;
    }

    /**
     * Sets the font family name.
     */
    public set families(value: string[]) {
        this._families = value;
        this._reset();
    }

    /**
     * Gets the font size in pixels.
     */
    public get size(): number {
        return this._size;
    }

    /**
     * Sets the font size in pixels.
     */
    public set size(value: number) {
        this._size = value;
        this._reset();
    }

    /**
     * Gets the font style.
     */
    public get style(): FontStyle {
        return this._style;
    }
    /**
     * Sets the font style.
     */
    public set style(value: FontStyle) {
        this._style = value;
        this._reset();
    }

    /**
     * Gets the font weight.
     */
    public get weight(): FontWeight {
        return this._weight;
    }

    /**
     * Gets or sets the font weight.
     */
    public set weight(value: FontWeight) {
        this._weight = value;
        this._reset();
    }

    public get isBold(): boolean {
        return this.weight === FontWeight.Bold;
    }

    public get isItalic(): boolean {
        return this.style === FontStyle.Italic;
    }

    /**
     * Initializes a new instance of the {@link Font} class.
     * @param family The family.
     * @param size The size.
     * @param style The style.
     * @param weight The weight.
     */
    public constructor(
        family: string,
        size: number,
        style: FontStyle = FontStyle.Plain,
        weight: FontWeight = FontWeight.Regular
    ) {
        this._families = FontParser.parseFamilies(family);
        this._size = size;
        this._style = style;
        this._weight = weight;
        this._css = this.toCssString();
    }

    public withSize(newSize: number): Font {
        return Font.withFamilyList(this._families, newSize, this._style, this._weight);
    }

    /**
     * Initializes a new instance of the {@link Font} class.
     * @param families The families.
     * @param size The size.
     * @param style The style.
     * @param weight The weight.
     */
    public static withFamilyList(
        families: string[],
        size: number,
        style: FontStyle = FontStyle.Plain,
        weight: FontWeight = FontWeight.Regular
    ) {
        const f = new Font('', size, style, weight);
        f.families = families;
        return f;
    }

    public toCssString(scale: number = 1): string {
        if (!this._css || !(Math.abs(scale - this._cssScale) < 0.01)) {
            let buf: string = '';
            if (this.isBold) {
                buf += 'bold ';
            }
            if (this.isItalic) {
                buf += 'italic ';
            }
            buf += this.size * scale;
            buf += 'px ';
            buf += this.families.map(f => FontParser.quoteFont(f)).join(', ');
            this._css = buf;
            this._cssScale = scale;
        }
        return this._css;
    }

    public static fromJson(v: unknown): Font | undefined {
        if (v === null || v === undefined) {
            return undefined;
        }

        if (v instanceof Font) {
            return v;
        }

        switch (typeof v) {
            case 'object': {
                const families = JsonHelper.getValue(v, 'families') as string[];
                // tslint:disable-next-line: no-unnecessary-type-assertion
                const size = JsonHelper.getValue(v, 'size')! as number;
                const style = JsonHelper.parseEnum<FontStyle>(JsonHelper.getValue(v, 'style'), FontStyle)!;
                const weight = JsonHelper.parseEnum<FontWeight>(JsonHelper.getValue(v, 'weight'), FontWeight)!;
                return Font.withFamilyList(families, size, style, weight);
            }
            case 'string': {
                const parser = new FontParser(v as string);
                parser.parse();

                const families: string[] = parser.families;
                const fontSizeString: string = parser.size.toLowerCase();
                let fontSize: number = 0;
                // as per https://websemantics.uk/articles/font-size-conversion/
                switch (fontSizeString) {
                    case 'xx-small':
                        fontSize = 7;
                        break;
                    case 'x-small':
                        fontSize = 10;
                        break;
                    case 'small':
                    case 'smaller':
                        fontSize = 13;
                        break;
                    case 'medium':
                        fontSize = 16;
                        break;
                    case 'large':
                    case 'larger':
                        fontSize = 18;
                        break;
                    case 'x-large':
                        fontSize = 24;
                        break;
                    case 'xx-large':
                        fontSize = 32;
                        break;
                    default:
                        try {
                            if (fontSizeString.endsWith('em')) {
                                fontSize = Number.parseFloat(fontSizeString.substr(0, fontSizeString.length - 2)) * 16;
                            } else if (fontSizeString.endsWith('pt')) {
                                fontSize =
                                    (Number.parseFloat(fontSizeString.substr(0, fontSizeString.length - 2)) * 16.0) /
                                    12.0;
                            } else if (fontSizeString.endsWith('px')) {
                                fontSize = Number.parseFloat(fontSizeString.substr(0, fontSizeString.length - 2));
                            } else {
                                fontSize = 12;
                            }
                        } catch {
                            fontSize = 12;
                        }
                        break;
                }

                let fontStyle: FontStyle = FontStyle.Plain;
                if (parser.style === 'italic') {
                    fontStyle = FontStyle.Italic;
                }

                let fontWeight: FontWeight = FontWeight.Regular;
                const fontWeightString: string = parser.weight.toLowerCase();
                switch (fontWeightString) {
                    case 'normal':
                    case 'lighter':
                        break;
                    default:
                        fontWeight = FontWeight.Bold;
                        break;
                }

                return Font.withFamilyList(families, fontSize, fontStyle, fontWeight);
            }
            default:
                return undefined;
        }
    }

    public static toJson(font: Font | undefined): Map<string, unknown> | undefined {
        if (!font) {
            return undefined;
        }
        const o = new Map<string, unknown>();
        o.set('families', font.families);
        o.set('size', font.size);
        o.set('style', font.style as number);
        o.set('weight', font.weight as number);
        return o;
    }
}

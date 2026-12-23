import { FormatError } from '@coderline/alphatab/FormatError';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';

/**
 * Describes a color for rendering.
 * If provided as string any CSS color can be used, e.g. `#RRGGBB`, `rgba(r,g,b,a)`, `var(--ink, #000)`, `currentColor`,
 * `light-dark(#000, #fff)` or `oklch(0.7 0.2 30)`, see {@link Color.fromJson}.
 * If provided as number a raw RGBA value needs to be used.
 *
 * @target web
 * @public
 */
export type ColorJson = Color | string | number;

/**
 * A color for rendering: an RGB color, or the text of a CSS color which only a browser can resolve ({@link css}).
 * @json_immutable
 * @public
 */
export class Color {
    public static readonly BlackRgb: string = '#000000';
    private static readonly _numberChars: string = '+-.0123456789';
    // none of these occurs in a color, but they could leave the markup or the style rule the text is written into
    private static readonly _rejectedCssChars: string = '"\'<>&;{}\\';

    private _css: string | null = null;

    /**
     * Initializes a new instance of the {@link Color} class.
     * @param r The red component.
     * @param g The green component.
     * @param b The blue component.
     * @param a The alpha component.
     */
    public constructor(r: number, g: number, b: number, a: number = 0xff) {
        this.raw = ((a & 0xff) << 24) | ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff);
        this.updateRgba();
    }

    /**
     * Updates {@link rgba} after a change of {@link raw}. The color is an RGB color afterwards.
     */
    public updateRgba(): void {
        this._css = null;
        if (this.a === 0xff) {
            this.rgba = `#${ModelUtils.toHexString(this.r, 2)}${ModelUtils.toHexString(this.g, 2)}${ModelUtils.toHexString(this.b, 2)}`;
        } else {
            this.rgba = `rgba(${this.r},${this.g},${this.b},${this.a / 255.0})`;
        }
    }

    /**
     * The text of a CSS color which alphaTab does not resolve itself, like `var(--ink)` or `oklch(0.7 0.2 30)`;
     * null for RGB colors.
     * @remarks
     * The SVG output contains the text as it is, so the browser resolves it where the score is shown. The HTML5 engine
     * resolves it at every render. For everything else {@link r}, {@link g}, {@link b}, {@link a} and {@link raw} are
     * opaque black, which is also what the engines without CSS draw.
     * @since 1.10.0
     */
    public get css(): string | null {
        return this._css;
    }

    /**
     * Gets or sets the raw RGBA value.
     */
    public raw: number = 0;

    public get a(): number {
        return (this.raw >> 24) & 0xff;
    }

    public get r(): number {
        return (this.raw >> 16) & 0xff;
    }

    public get g(): number {
        return (this.raw >> 8) & 0xff;
    }

    public get b(): number {
        return this.raw & 0xff;
    }

    /**
     * Gets the color as CSS text: `#RRGGBB` or `rgba(r,g,b,a)` for RGB colors, otherwise the text in {@link css}.
     */
    public rgba!: string;

    public static random(opacity: number = 100): Color {
        return new Color((Math.random() * 255) | 0, (Math.random() * 255) | 0, (Math.random() * 255) | 0, opacity);
    }

    /**
     * Creates a color from its JSON value.
     * @param v A raw RGBA number, or a text: `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`, `rgb(r,g,b)` and `rgba(r,g,b,a)`
     * with plain numbers are RGB colors, any other text is kept as {@link css}.
     * @returns The color; null for null, an empty text, malformed hex digits and texts which are no color because they
     * contain quotes, `<`, `>`, `&`, `;`, braces, backslashes or a `url()`.
     */
    public static fromJson(v: unknown): Color | null {
        if (v === null || v === undefined) {
            return null;
        }

        if (v instanceof Color) {
            return v;
        }

        switch (typeof v) {
            case 'number': {
                const c = new Color(0, 0, 0, 0);
                c.raw = v! as number;
                c.updateRgba();
                return c;
            }
            case 'string': {
                const json = (v as string).trim();
                if (json.startsWith('#')) {
                    for (let i = 1; i < json.length; i++) {
                        if (Number.isNaN(Number.parseInt(json.charAt(i), 16))) {
                            return null;
                        }
                    }

                    if (json.length === 4) {
                        // #RGB
                        return new Color(
                            Number.parseInt(json[1], 16) * 17,
                            Number.parseInt(json[2], 16) * 17,
                            Number.parseInt(json[3], 16) * 17
                        );
                    }

                    if (json.length === 5) {
                        // #RGBA
                        return new Color(
                            Number.parseInt(json[1], 16) * 17,
                            Number.parseInt(json[2], 16) * 17,
                            Number.parseInt(json[3], 16) * 17,
                            Number.parseInt(json[4], 16) * 17
                        );
                    }

                    if (json.length === 7) {
                        // #RRGGBB
                        return new Color(
                            Number.parseInt(json.substring(1, 3), 16),
                            Number.parseInt(json.substring(3, 5), 16),
                            Number.parseInt(json.substring(5, 7), 16)
                        );
                    }

                    if (json.length === 9) {
                        // #RRGGBBAA
                        return new Color(
                            Number.parseInt(json.substring(1, 3), 16),
                            Number.parseInt(json.substring(3, 5), 16),
                            Number.parseInt(json.substring(5, 7), 16),
                            Number.parseInt(json.substring(7, 9), 16)
                        );
                    }
                    return null;
                }

                if (json.startsWith('rgba') || json.startsWith('rgb')) {
                    const start = json.indexOf('(');
                    const end = json.lastIndexOf(')');
                    if (start === -1 || end === -1) {
                        throw new FormatError('No values specified for rgb/rgba function');
                    }

                    const numbers = json.substring(start + 1, end).split(',');

                    if (!Color._areNumbers(numbers)) {
                        return Color._fromCss(json);
                    }

                    if (numbers.length === 3) {
                        return new Color(
                            Number.parseInt(numbers[0], 10),
                            Number.parseInt(numbers[1], 10),
                            Number.parseInt(numbers[2], 10)
                        );
                    }

                    if (numbers.length === 4) {
                        return new Color(
                            Number.parseInt(numbers[0], 10),
                            Number.parseInt(numbers[1], 10),
                            Number.parseInt(numbers[2], 10),
                            Number.parseFloat(numbers[3]) * 255
                        );
                    }
                }
                return Color._fromCss(json);
            }
        }

        throw new FormatError('Unsupported format for color');
    }

    private static _areNumbers(values: string[]): boolean {
        for (const value of values) {
            const text = value.trim();
            for (let i = 0; i < text.length; i++) {
                if (!Color._numberChars.includes(text.charAt(i))) {
                    return false;
                }
            }
            if (Number.isNaN(Number.parseFloat(text))) {
                return false;
            }
        }
        return true;
    }

    private static _fromCss(css: string): Color | null {
        // browsers load the url() of a fill or stroke
        if (css.length === 0 || css.toLowerCase().includes('url(')) {
            return null;
        }
        for (let i = 0; i < css.length; i++) {
            if (Color._rejectedCssChars.includes(css.charAt(i))) {
                return null;
            }
        }
        const color = new Color(0, 0, 0);
        color._css = css;
        color.rgba = css;
        return color;
    }

    /**
     * The JSON value {@link fromJson} restores the color from.
     * @returns The {@link raw} number of an RGB color, the text of a {@link css} color, or null.
     */
    public static toJson(obj: Color | null): unknown {
        if (obj === null) {
            return null;
        }
        if (obj.css !== null) {
            return obj.css;
        }
        return obj.raw;
    }
}

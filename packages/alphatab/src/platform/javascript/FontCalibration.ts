import { Font, type FontStyle, type FontWeight } from '@coderline/alphatab/model/Font';

/**
 * A 2D canvas context usable for text measurement on the main thread and in workers.
 * @target web
 * @internal
 */
export type TextMeasureContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * A probe measurement which tells whether a worker measures a font exactly like the main thread.
 * The main thread measures {@link probeText} for every text font and sends the widths along with the font data;
 * the worker measures the same probe and only trusts its canvas for fonts where both widths agree.
 * @target web
 * @internal
 */
export class FontCalibration {
    /**
     * Covers kerning pairs, ligatures, digits, ascenders and descenders and Latin-1 letters, which differ
     * between faces and between real and synthesized bold or italic.
     */
    public static readonly probeText: string = 'AVTo Wa fi 0123456789 Hgjy ÄÖÜß';

    public static readonly probeSize: number = 100;

    /**
     * The maximum width difference in pixels at {@link probeSize} for which two measurements count as the same font.
     */
    public static readonly tolerance: number = 0.01;

    /**
     * The probe widths measured on the main thread, by {@link key}. Only filled in workers.
     */
    public static readonly expectedWidths: Map<string, number> = new Map<string, number>();

    /**
     * Increments whenever {@link expectedWidths} or the fonts registered in the worker change,
     * so cached decisions based on them can be dropped.
     */
    public static generation: number = 0;

    public static key(families: string[], style: FontStyle, weight: FontWeight): string {
        return `${families.join(',').toLowerCase()}|${style}|${weight}`;
    }

    public static keyOf(font: Font): string {
        return FontCalibration.key(font.families, font.style, font.weight);
    }

    /**
     * Creates a context for text measurement: a document canvas when a document exists, an `OffscreenCanvas` otherwise.
     * It kerns like the html5 drawing context and the SVG text of the page.
     * @returns The context or `null` if the environment cannot measure text.
     */
    public static createContext(): TextMeasureContext | null {
        let context: TextMeasureContext | null = null;
        if (typeof document !== 'undefined') {
            const canvas = document.createElement('canvas');
            canvas.width = 10;
            canvas.height = 10;
            context = canvas.getContext('2d');
        } else if (typeof OffscreenCanvas !== 'undefined') {
            context = new OffscreenCanvas(10, 10).getContext('2d');
        }
        if (context) {
            context.textBaseline = 'alphabetic';
            // the default 'auto' kerns differently than CSS text, e.g. pairs with spaces in Liberation Sans
            context.fontKerning = 'normal';
        }
        return context;
    }

    /**
     * Measures {@link probeText} at {@link probeSize}. Changes the font of the given context.
     */
    public static measureProbe(
        context: TextMeasureContext,
        families: string[],
        style: FontStyle,
        weight: FontWeight
    ): number {
        context.font = Font.withFamilyList(families, FontCalibration.probeSize, style, weight).toCssString(1);
        return context.measureText(FontCalibration.probeText).width;
    }
}

import type { Font } from '@coderline/alphatab/model/Font';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';

/**
 * A 2D canvas context usable for text measurement on the main thread and in workers.
 * @target web
 * @internal
 */
export type TextMeasureContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Measures text with a 2D canvas context. In a worker it measures with the fonts registered in the worker.
 * @target web
 * @internal
 */
export class Canvas2dTextMeasurer implements ITextMeasurer {
    private readonly _context: TextMeasureContext;

    /**
     * The font last assigned to the context. The context's own `font` is never read back:
     * Safari 16.4-18.3 omits the weight there.
     */
    private _contextFont: string = '';

    public constructor(context: TextMeasureContext) {
        this._context = context;
    }

    /**
     * @returns A measurer, or `null` if the environment cannot create a canvas context.
     */
    public static create(): Canvas2dTextMeasurer | null {
        const context = Canvas2dTextMeasurer.createContext();
        return context ? new Canvas2dTextMeasurer(context) : null;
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

    public measureText(text: string, font: Font, result: MeasuredText): boolean {
        const css = font.toCssString(1);
        if (css !== this._contextFont) {
            this._context.font = css;
            this._contextFont = css;
        }
        const metrics = this._context.measureText(text);
        result.width = metrics.width;
        result.ascent = metrics.actualBoundingBoxAscent;
        result.descent = metrics.actualBoundingBoxDescent;
        result.height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
        return true;
    }
}

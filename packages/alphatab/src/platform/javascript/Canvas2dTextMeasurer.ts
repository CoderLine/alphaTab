import { Environment } from '@coderline/alphatab/Environment';
import { Logger } from '@coderline/alphatab/Logger';
import type { Font } from '@coderline/alphatab/model/Font';
import type { IBuiltInTextMeasurer } from '@coderline/alphatab/platform/IBuiltInTextMeasurer';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import { FontCalibration, type TextMeasureContext } from '@coderline/alphatab/platform/javascript/FontCalibration';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';

/**
 * Measures text with a 2D canvas context.
 * On the main thread the browser measuring is the browser displaying, so every font is measured as displayed.
 * In a worker only fonts whose {@link FontCalibration} probe matches the main thread are.
 * @target web
 * @internal
 */
export class Canvas2dTextMeasurer implements IBuiltInTextMeasurer {
    private readonly _context: TextMeasureContext;

    /**
     * The font last assigned to the context. The context's own `font` is never read back:
     * Safari 16.4-18.3 omits the weight there.
     */
    private _contextFont: string = '';

    private _calibrationFontsVersion: number = -1;
    private readonly _calibrated: Map<string, boolean> = new Map<string, boolean>();

    public constructor(context: TextMeasureContext) {
        this._context = context;
    }

    /**
     * @returns A measurer, or `null` if the environment cannot create a canvas context.
     */
    public static create(): Canvas2dTextMeasurer | null {
        const context = FontCalibration.createContext();
        return context ? new Canvas2dTextMeasurer(context) : null;
    }

    public measureText(text: string, font: Font, result: MeasuredText): boolean {
        if (Environment.isRunningInWorker && !this._isCalibrated(font)) {
            return false;
        }
        this.measureBestEffort(text, font, result);
        return true;
    }

    public measureBestEffort(text: string, font: Font, result: MeasuredText): void {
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
    }

    public destroy(): void {
        this._calibrated.clear();
    }

    private _isCalibrated(font: Font): boolean {
        if (this._calibrationFontsVersion !== TextFontsVersion.current) {
            this._calibrated.clear();
            this._calibrationFontsVersion = TextFontsVersion.current;
        }

        const key = FontCalibration.keyOf(font);
        let calibrated = this._calibrated.get(key);
        if (calibrated === undefined) {
            const expected = FontCalibration.expectedWidths.get(key);
            if (expected === undefined) {
                calibrated = false;
                Logger.debug('Rendering', `No font calibration for '${key}', the worker canvas does not measure it`);
            } else {
                const actual = FontCalibration.measureProbe(this._context, font.families, font.style, font.weight);
                this._contextFont = '';
                calibrated = Math.abs(actual - expected) <= FontCalibration.tolerance;
                if (!calibrated) {
                    Logger.debug(
                        'Rendering',
                        `Font '${key}' measures ${actual} in the worker but ${expected} on the main thread, the worker canvas does not measure it`
                    );
                }
            }
            this._calibrated.set(key, calibrated);
        }
        return calibrated;
    }
}

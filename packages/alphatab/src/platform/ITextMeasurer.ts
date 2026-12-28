import type { Font } from '@coderline/alphatab/model/Font';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';

/**
 * Measures text for render engines which cannot measure text on their own, like the SVG engine.
 * Register a custom measurer via {@link Environment.textMeasurer}.
 * @since 1.10.0
 * @public
 */
export interface ITextMeasurer {
    /**
     * Measures the given text set in the given font.
     * @param text The text to measure.
     * @param font The font in which the text is set.
     * @param result Receives the width, height, ascent and descent of the measured text.
     * @returns `true` if the text was measured into `result`. `false` if this measurer cannot measure the
     * font the way it will be displayed; `result` is then unspecified and the next measurer is asked.
     */
    measureText(text: string, font: Font, result: MeasuredText): boolean;
}

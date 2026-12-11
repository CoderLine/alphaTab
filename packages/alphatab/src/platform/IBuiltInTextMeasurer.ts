import type { Font } from '@coderline/alphatab/model/Font';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';

/**
 * A text measurer backed by a text engine alphaTab ships with.
 * @internal
 */
export interface IBuiltInTextMeasurer extends ITextMeasurer {
    /**
     * Measures the given text even if the engine cannot resolve the font, using the face the engine falls back to.
     */
    measureBestEffort(text: string, font: Font, result: MeasuredText): void;

    /**
     * Releases the resources of the text engine. The measurer must not be used afterwards.
     */
    destroy(): void;
}

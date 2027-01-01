/** @target web */
import { Environment } from '@coderline/alphatab/Environment';
import type { Font } from '@coderline/alphatab/model/Font';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { ScrambledPath } from '@coderline/alphatab/rendering/utils/ScrambledPath';
import { TestPlatform } from 'test/TestPlatform';
import { beforeEach, expect } from 'vitest';
import {
    AlphaTexAstNodePlugin,
    AlphaTexDiagnosticPlugin,
    MidiEventSerializerPlugin,
    type PrettyFormatConfig,
    type PrettyFormatPrinter,
    ScoreSerializerPlugin
} from './PrettyFormat';

const plugins = [
    ScoreSerializerPlugin.instance,
    MidiEventSerializerPlugin.instance,
    AlphaTexDiagnosticPlugin.instance,
    AlphaTexAstNodePlugin.instance
];

for (const plugin of plugins) {
    expect.addSnapshotSerializer({
        test(val) {
            return plugin.test(val);
        },
        serialize(val, config, indentation, depth, refs, printer) {
            return plugin.serialize(
                val,
                config as PrettyFormatConfig,
                indentation,
                depth,
                refs,
                printer as PrettyFormatPrinter
            );
        }
    });
}

/**
 * Measures every text with the fallback font size definition, so SVG measurements in tests do not depend on
 * test order, on whether alphaSkia is enabled or on the fonts installed. Tests of the measuring itself replace it.
 */
class FallbackTextMeasurer implements ITextMeasurer {
    private readonly _definition = FontSizes.createFallbackDefinition();

    public measureText(text: string, font: Font, result: MeasuredText): boolean {
        FontSizes.measureWithDefinition(this._definition, text, font.size, font.style, font.weight, result);
        return true;
    }
}

Environment.textMeasurer = new FallbackTextMeasurer();

/**
 * Draws the scrambling of every staff line path from a Park-Miller generator started at the same seed for each
 * path, so a score renders the same pixels in every run and in any test order. Released builds keep random numbers.
 */
const scrambleSeeds = new WeakMap<ScrambledPath, number>();
(ScrambledPath.prototype as unknown as { _random(): number })._random = function (this: ScrambledPath): number {
    const modulus = 2147483647;
    const next = ((scrambleSeeds.get(this) ?? 1) * 48271) % modulus;
    scrambleSeeds.set(this, next);
    return (next - 1) / (modulus - 1);
};

TestPlatform.runLater = action => void setImmediate(action);

beforeEach(() => {
    TestPlatform.currentTest = expect.getState().currentTestName ?? '';
});

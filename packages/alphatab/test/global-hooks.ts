/** @target web */
import { Environment } from '@coderline/alphatab/Environment';
import type { Font } from '@coderline/alphatab/model/Font';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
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

beforeEach(() => {
    const fullName = expect.getState().currentTestName ?? '';
    TestPlatform.currentTestName = fullName.split(' > ').pop() ?? '';
});

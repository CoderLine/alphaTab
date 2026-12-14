/**
 * Counts the text measurements the lyrics request per layout. Uses prototype monkey-patching, so web-only.
 *
 * @target web
 */
import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import type { ICanvas, MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { TextMeasures } from '@coderline/alphatab/rendering/utils/TextMeasures';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('LyricsTextMeasuresTests', () => {
    it('measures-each-syllable-once-per-layout', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const importer = new AlphaTexImporter();
        importer.initFromString(
            `
            \\title "Measured Lyrics"
            .
            \\track "Vocals"
            \\staff {score}
            \\lyrics "A-ma-zing grace how sweet the sound that saved a wretch like me"
            C4.4 D4.4 E4.4 F4.4 | G4.4 A4.4 B4.4 C5.4 | C5.4 B4.4 A4.4 G4.4 | F4.4 E4.4 D4.4 C4.4
            `,
            settings
        );
        const score = importer.readScore();
        const syllables = ['A', 'ma', 'zing', 'grace', 'how', 'sweet', 'sound', 'saved', 'wretch'];

        const requests = new Map<string, number>();
        const original = TextMeasures.prototype.measure;
        TextMeasures.prototype.measure = function (this: TextMeasures, canvas: ICanvas, text: string): MeasuredText {
            requests.set(text, (requests.get(text) ?? 0) + 1);
            return original.call(this, canvas, text);
        };
        const renderer = new ScoreRenderer(settings);
        try {
            for (const width of [900, 600]) {
                requests.clear();
                renderer.width = width;
                renderer.renderScore(score, [0]);
                const counts = syllables.map(s => `${s}=${requests.get(s) ?? 0}`);
                expect(counts).toEqual(syllables.map(s => `${s}=1`));
            }
        } finally {
            TextMeasures.prototype.measure = original;
            renderer.destroy();
        }
    });
});

import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/**
 * The Parchment layout reads display scales of a last system that sum up to less than 1 as the share of the row
 * its bars take. The MusicXML importer stores a last system that fills the row as the share 0.9999.
 */
describe('LastSystemShareTests', () => {
    async function systemWidths(tex: string): Promise<number[]> {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.display.layoutMode = LayoutMode.Parchment;
        const importer = new AlphaTexImporter();
        importer.initFromString(tex, settings);
        const score = importer.readScore();
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.renderScore(score, [0]);
        return renderer.layout!.systems.map(s => s.width);
    }

    it('share-close-to-one', async () => {
        const widths = await systemWidths(
            '\\track { systemsLayout 2 2 } :1 C4 | C4 | \\scale 0.49995 C4 | \\scale 0.49995 C4'
        );
        expect(widths.length).toBe(2);
        expect(widths[1]).toBeLessThan(widths[0]);
        expect(widths[1]).toBeGreaterThan(widths[0] - 1);
    });

    it('sum-of-one-keeps-natural-width', async () => {
        const widths = await systemWidths('\\track { systemsLayout 2 2 } :1 C4 | C4 | \\scale 0.5 C4 | \\scale 0.5 C4');
        expect(widths.length).toBe(2);
        expect(widths[1]).toBeLessThan(widths[0] / 2);
    });
});

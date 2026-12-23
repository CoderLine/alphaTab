import { VisualTestHelper, VisualTestOptions, VisualTestRun } from 'test/visualTests/VisualTestHelper';
import { describe, it } from 'vitest';

describe('TablEditTests', () => {
    it('effects', async () => {
        await VisualTestHelper.runVisualTest('tabledit/effects-b5.tef');
    });

    it('tuplets', async () => {
        await VisualTestHelper.runVisualTest('tabledit/tuplets.tef');
    });

    it('reading-list', async () => {
        await VisualTestHelper.runVisualTest('tabledit/reading-list-voltas.tef');
    });

    it('reading-list-written-out', async () => {
        await VisualTestHelper.runVisualTest('tabledit/reading-list-written-out.tef');
    });

    it('chords', async () => {
        await VisualTestHelper.runVisualTest('tabledit/markers-text-chords.tef');
    });

    it('voices-ties', async () => {
        await VisualTestHelper.runVisualTest('tabledit/voices-ties.tef');
    });

    it('voices-ties-slash', async () => {
        const o = await VisualTestOptions.file('tabledit/voices-ties.tef', [
            new VisualTestRun(1300, 'test-data/visual-tests/tabledit/voices-ties-slash.png')
        ]);
        const staff = o.score.tracks[0].staves[0];
        staff.showTablature = false;
        staff.showSlash = true;
        await VisualTestHelper.runVisualTestFull(o);
    });
});

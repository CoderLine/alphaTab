import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, it } from 'vitest';

/**
 * Bend and whammy slur placement cases. Inputs and the case catalogue live in
 * `test-data/visual-tests/bend-slurs/<case>.atex`; every case renders in the default
 * notation mode and in the songbook preset.
 */
describe('BendSlursTests', () => {
    async function test(name: string, songBook: boolean) {
        const dir = 'test-data/visual-tests/bend-slurs';
        const tex = await TestPlatform.loadFileAsString(`${dir}/${name}.atex`);
        const settings = new Settings();
        if (songBook) {
            settings.setSongBookModeSettings();
        }
        if (name === 'bend-system-break') {
            settings.display.barsPerRow = 1;
        }
        await VisualTestHelper.runVisualTestTex(
            tex,
            `${dir}/${name}${songBook ? '-songbook' : ''}.png`,
            settings,
            o => {
                o.runs[0].width = 500;
            }
        );
    }

    describe('bend-full', () => {
        it('default', async () => await test('bend-full', false));
        it('songbook', async () => await test('bend-full', true));
    });
    describe('bend-full-high', () => {
        it('default', async () => await test('bend-full-high', false));
        it('songbook', async () => await test('bend-full-high', true));
    });
    describe('bend-half', () => {
        it('default', async () => await test('bend-half', false));
        it('songbook', async () => await test('bend-half', true));
    });
    describe('bend-release', () => {
        it('default', async () => await test('bend-release', false));
        it('songbook', async () => await test('bend-release', true));
    });
    describe('bend-release-high', () => {
        it('default', async () => await test('bend-release-high', false));
        it('songbook', async () => await test('bend-release-high', true));
    });
    describe('release', () => {
        it('default', async () => await test('release', false));
        it('songbook', async () => await test('release', true));
    });
    describe('prebend', () => {
        it('default', async () => await test('prebend', false));
        it('songbook', async () => await test('prebend', true));
    });
    describe('prebend-release', () => {
        it('default', async () => await test('prebend-release', false));
        it('songbook', async () => await test('prebend-release', true));
    });
    describe('prebend-bend', () => {
        it('default', async () => await test('prebend-bend', false));
        it('songbook', async () => await test('prebend-bend', true));
    });
    describe('prebend-hold', () => {
        it('default', async () => await test('prebend-hold', false));
        it('songbook', async () => await test('prebend-hold', true));
    });
    describe('bend-hold', () => {
        it('default', async () => await test('bend-hold', false));
        it('songbook', async () => await test('bend-hold', true));
    });
    describe('bend-hold-high', () => {
        it('default', async () => await test('bend-hold-high', false));
        it('songbook', async () => await test('bend-hold-high', true));
    });
    describe('bend-tie-plain', () => {
        it('default', async () => await test('bend-tie-plain', false));
        it('songbook', async () => await test('bend-tie-plain', true));
    });
    describe('bend-tie-release', () => {
        it('default', async () => await test('bend-tie-release', false));
        it('songbook', async () => await test('bend-tie-release', true));
    });
    describe('bend-hold-release', () => {
        it('default', async () => await test('bend-hold-release', false));
        it('songbook', async () => await test('bend-hold-release', true));
    });
    describe('continued-bend', () => {
        it('default', async () => await test('continued-bend', false));
        it('songbook', async () => await test('continued-bend', true));
    });
    describe('continued-bend-high', () => {
        it('default', async () => await test('continued-bend-high', false));
        it('songbook', async () => await test('continued-bend-high', true));
    });
    describe('grace-bend', () => {
        it('default', async () => await test('grace-bend', false));
        it('songbook', async () => await test('grace-bend', true));
    });
    describe('grace-before-beat-bend', () => {
        it('default', async () => await test('grace-before-beat-bend', false));
        it('songbook', async () => await test('grace-before-beat-bend', true));
    });
    describe('grace-on-beat-bend', () => {
        it('default', async () => await test('grace-on-beat-bend', false));
        it('songbook', async () => await test('grace-on-beat-bend', true));
    });
    describe('chord-both-bent', () => {
        it('default', async () => await test('chord-both-bent', false));
        it('songbook', async () => await test('chord-both-bent', true));
    });
    describe('chord-one-bent', () => {
        it('default', async () => await test('chord-one-bent', false));
        it('songbook', async () => await test('chord-one-bent', true));
    });
    describe('chord-both-bent-high', () => {
        it('default', async () => await test('chord-both-bent-high', false));
        it('songbook', async () => await test('chord-both-bent-high', true));
    });
    describe('chord-bend-hold', () => {
        it('default', async () => await test('chord-bend-hold', false));
        it('songbook', async () => await test('chord-bend-hold', true));
    });
    describe('beamed-bends', () => {
        it('default', async () => await test('beamed-bends', false));
        it('songbook', async () => await test('beamed-bends', true));
    });
    describe('bend-across-barline', () => {
        it('default', async () => await test('bend-across-barline', false));
        it('songbook', async () => await test('bend-across-barline', true));
    });
    describe('bend-release-across-barline', () => {
        it('default', async () => await test('bend-release-across-barline', false));
        it('songbook', async () => await test('bend-release-across-barline', true));
    });
    describe('bend-system-break', () => {
        it('default', async () => await test('bend-system-break', false));
        it('songbook', async () => await test('bend-system-break', true));
    });
    describe('whammy-dive', () => {
        it('default', async () => await test('whammy-dive', false));
        it('songbook', async () => await test('whammy-dive', true));
    });
    describe('whammy-dive-high', () => {
        it('default', async () => await test('whammy-dive-high', false));
        it('songbook', async () => await test('whammy-dive-high', true));
    });
    describe('whammy-dip', () => {
        it('default', async () => await test('whammy-dip', false));
        it('songbook', async () => await test('whammy-dip', true));
    });
    describe('whammy-dip-tie', () => {
        it('default', async () => await test('whammy-dip-tie', false));
        it('songbook', async () => await test('whammy-dip-tie', true));
    });
    describe('whammy-hold', () => {
        it('default', async () => await test('whammy-hold', false));
        it('songbook', async () => await test('whammy-hold', true));
    });
    describe('whammy-predive', () => {
        it('default', async () => await test('whammy-predive', false));
        it('songbook', async () => await test('whammy-predive', true));
    });
    describe('whammy-predive-dive', () => {
        it('default', async () => await test('whammy-predive-dive', false));
        it('songbook', async () => await test('whammy-predive-dive', true));
    });
    describe('whammy-chord', () => {
        it('default', async () => await test('whammy-chord', false));
        it('songbook', async () => await test('whammy-chord', true));
    });
    describe('whammy-dip-chord-partial-tie', () => {
        it('default', async () => await test('whammy-dip-chord-partial-tie', false));
        it('songbook', async () => await test('whammy-dip-chord-partial-tie', true));
    });
});

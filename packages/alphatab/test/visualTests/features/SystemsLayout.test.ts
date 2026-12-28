import { SystemsLayoutMode } from '@coderline/alphatab/DisplaySettings';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
import { VisualTestHelper, VisualTestOptions, VisualTestRun } from 'test/visualTests/VisualTestHelper';
import { describe, it } from 'vitest';

describe('SystemsLayoutTests', () => {
    const varyingDensityBars =
        ':1 C4 | :2 C4 D4 | :4 C4 D4 E4 F4 | :8 C4 D4 E4 F4 G4 A4 B4 C5 | :16 C4 D4 E4 F4 G4 A4 B4 C5 C5 B4 A4 G4 F4 E4 D4 C4 |' +
        ':1 E4 | :2 E4 F4 | :4 E4 F4 G4 A4 | :8 E4 F4 G4 A4 B4 C5 D5 E5 | :16 E4 F4 G4 A4 B4 C5 D5 E5 E5 D5 C5 B4 A4 G4 F4 E4';

    function addLineBreaks(score: Score) {
        for (const track of score.tracks) {
            track.addLineBreaks(2);
            track.addLineBreaks(7);
        }
    }

    it('page-ignores-line-breaks', async () => {
        const o = VisualTestOptions.tex(
            varyingDensityBars,
            'test-data/visual-tests/systems-layout/page-ignores-line-breaks.png'
        );
        addLineBreaks(o.score);
        await VisualTestHelper.runVisualTestFull(o);
    });

    function parchmentSettings(): Settings {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        return settings;
    }

    function runsAt1300And800(name: string): VisualTestRun[] {
        return [
            new VisualTestRun(1300, `test-data/visual-tests/systems-layout/${name}.png`),
            new VisualTestRun(800, `test-data/visual-tests/systems-layout/${name}-800.png`)
        ];
    }

    it('parchment-multibar-rests-single-track', async () => {
        const o = await VisualTestOptions.file(
            'layout/multibar-rest.gp',
            runsAt1300And800('parchment-multibar-rests-single-track'),
            parchmentSettings()
        );
        o.tracks = [0];
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('parchment-multibar-rests-multi-track', async () => {
        const o = await VisualTestOptions.file(
            'layout/multibar-rest.gp',
            runsAt1300And800('parchment-multibar-rests-multi-track'),
            parchmentSettings()
        );
        o.tracks = [0, 1];
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('parchment-double-simile', async () => {
        const settings = parchmentSettings();
        const score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/guitarpro7/simile-mark.gp'),
            settings
        );
        await VisualTestHelper.runVisualTestFull(
            new VisualTestOptions(score, runsAt1300And800('parchment-double-simile'), settings)
        );
    });

    function parchmentTex(tex: string, name: string, settings?: Settings): VisualTestOptions {
        const o = VisualTestOptions.tex(tex, '', settings ?? parchmentSettings());
        o.runs = runsAt1300And800(name);
        return o;
    }

    it('parchment-start-bar', async () => {
        // the systems of the full score are [1-4] [5-7] [8-10], rendering starts with the rest of the first one
        const settings = parchmentSettings();
        settings.display.startBar = 3;
        const o = parchmentTex(
            `\\track { systemsLayout 4 3 3 } ${varyingDensityBars}`,
            'parchment-start-bar',
            settings
        );
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('parchment-multibar-rest-line-breaks', async () => {
        // the rests are grouped [2] [3-4] [5-7] by the forced breaks before bars 3 and 5
        const o = parchmentTex(
            '\\track { multiBarRest systemsLayout 3 3 3 } :1 C4 | r | r | r | r | r | r | C4',
            'parchment-multibar-rest-line-breaks'
        );
        o.score.tracks[0].addLineBreaks(2);
        o.score.tracks[0].addLineBreaks(4);
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('parchment-double-simile-line-break', async () => {
        // the forced break before the second bar of the double simile (bar 7) ends the second system
        // after the first bar of the double simile: [1-3] [4-6] [7-9] [10-12]
        const o = parchmentTex(
            '\\track { systemsLayout 3 3 3 3 } :1 C4 | C4 | C4 | C4 | C4 | \\simile firstOfDouble C4 | ' +
                '\\simile secondOfDouble C4 | \\simile none C4 | C4 | C4 | C4 | C4',
            'parchment-double-simile-line-break'
        );
        o.score.tracks[0].addLineBreaks(6);
        await VisualTestHelper.runVisualTestFull(o);
    });

    async function parchmentFile(inputFile: string, name: string) {
        const o = await VisualTestOptions.file(inputFile, runsAt1300And800(name), parchmentSettings());
        await VisualTestHelper.runVisualTestFull(o);
    }

    it('parchment-musicxml-breaks-only', async () => {
        await parchmentFile('../musicxml-testsuite/52b-Breaks.xml', 'parchment-musicxml-breaks-only');
    });

    it('parchment-musicxml-no-layout', async () => {
        await parchmentFile('../musicxml-testsuite/01b-Pitches-Intervals.xml', 'parchment-musicxml-no-layout');
    });

    it('parchment-musicxml-musescore4', async () => {
        await parchmentFile('../musicxml-musescore4/13a-KeySignatures.musicxml', 'parchment-musicxml-musescore4');
    });

    it('parchment-tabledit-markers', async () => {
        await parchmentFile('../tabledit/markers-layout-mpl.tef', 'parchment-tabledit-markers');
    });

    it('parchment-last-system-share', async () => {
        // the scales of the last system sum up to 0.5: its two bars take half of the available bar width
        const o = parchmentTex(
            '\\track { systemsLayout 2 2 } :1 C4 | C4 | \\scale 0.25 C4 | \\scale 0.25 C4',
            'parchment-last-system-share'
        );
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('parchment-zero-count', async () => {
        // a count of 0 places one bar into the system: [1-2] [3] [4-6] [7-8]
        const o = parchmentTex(
            '\\track { defaultSystemsLayout 2 systemsLayout 2 0 3 } :1 C4 | C4 | C4 | C4 | C4 | C4 | C4 | C4',
            'parchment-zero-count'
        );
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('bars-adjusted-automatic', async () => {
        const settings = new Settings();
        settings.display.systemsLayoutMode = SystemsLayoutMode.Automatic;

        await VisualTestHelper.runVisualTestFull(
            await VisualTestOptions.file(
                'systems-layout/bars-adjusted.gp',
                [new VisualTestRun(-1, 'test-data/visual-tests/systems-layout/bars-adjusted-automatic.png')],
                settings
            )
        );
    });

    it('bars-adjusted-model', async () => {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;

        await VisualTestHelper.runVisualTestFull(
            await VisualTestOptions.file(
                'systems-layout/bars-adjusted.gp',
                [new VisualTestRun(-1, 'test-data/visual-tests/systems-layout/bars-adjusted-model.png')],
                settings
            )
        );
    });

    it('multi-track-single-track', async () => {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;

        await VisualTestHelper.runVisualTestFull(
            await VisualTestOptions.file(
                'systems-layout/multi-track-different.gp',
                [new VisualTestRun(-1, 'test-data/visual-tests/systems-layout/multi-track-single-track.png')],
                settings
            )
        );
    });

    it('multi-track-two-tracks', async () => {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;

        const options = await VisualTestOptions.file(
            'systems-layout/multi-track-different.gp',
            [new VisualTestRun(-1, 'test-data/visual-tests/systems-layout/multi-track-two-tracks.png')],
            settings
        );
        options.tracks = [0, 1];
        await VisualTestHelper.runVisualTestFull(options);
    });

    it('resized', async () => {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;

        await VisualTestHelper.runVisualTestFull(
            await VisualTestOptions.file(
                'systems-layout/resized.gp',
                [new VisualTestRun(-1, 'test-data/visual-tests/systems-layout/resized.png')],
                settings
            )
        );
    });

    it('horizontal-fixed-sizes-single-track', async () => {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Horizontal;

        const score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/visual-tests/systems-layout/multi-track-different.gp')
        );

        for (const bars of score.tracks[0].staves[0].bars) {
            bars.displayWidth = 400;
        }

        await VisualTestHelper.runVisualTestFull(
            new VisualTestOptions(
                score,
                [
                    new VisualTestRun(
                        -1,
                        'test-data/visual-tests/systems-layout/horizontal-fixed-sizes-single-track.png'
                    )
                ],
                settings
            )
        );
    });

    it('horizontal-fixed-sizes-two-tracks', async () => {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Horizontal;
        const score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/visual-tests/systems-layout/multi-track-different.gp')
        );

        for (const masterBar of score.masterBars) {
            masterBar.displayWidth = 400;
        }

        const o = new VisualTestOptions(
            score,
            [new VisualTestRun(-1, 'test-data/visual-tests/systems-layout/horizontal-fixed-sizes-two-tracks.png')],
            settings
        );
        o.tracks = [0, 1];
        await VisualTestHelper.runVisualTestFull(o);
    });
});

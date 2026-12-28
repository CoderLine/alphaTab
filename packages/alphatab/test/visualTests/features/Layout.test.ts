import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { BarNumberDisplay } from '@coderline/alphatab/model/RenderStylesheet';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper, VisualTestOptions, VisualTestRun } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('LayoutTests', () => {
    it('page-layout', async () => {
        await VisualTestHelper.runVisualTest('layout/page-layout.gp');
    });

    it('page-layout-justify-last-row', async () => {
        const settings = new Settings();
        settings.display.justifyLastSystem = true;

        await VisualTestHelper.runVisualTestFull(
            await VisualTestOptions.file(
                'layout/page-layout.gp',
                [new VisualTestRun(-1, 'test-data/visual-tests/layout/page-layout-justify-last-row.png')],
                settings
            )
        );
    });

    it('multi-track', async () => {
        await VisualTestHelper.runVisualTest('layout/multi-track.gp', undefined, o => {
            o.tracks = [0, 3];
        });
    });

    it('multi-voice', async () => {
        await VisualTestHelper.runVisualTest('layout/multi-voice.gp');
    });

    it('page-layout-5barsperrow', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Page;
        settings.display.barsPerRow = 5;
        await VisualTestHelper.runVisualTest('layout/page-layout-5barsperrow.gp', settings);
    });

    it('page-layout-bar5to8', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Page;
        settings.display.startBar = 5;
        settings.display.barCount = 4;
        await VisualTestHelper.runVisualTest('layout/page-layout-5to8.gp', settings);
    });

    it('horizontal-layout', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Horizontal;
        await VisualTestHelper.runVisualTest('layout/horizontal-layout.gp', settings);
    });

    it('horizontal-layout-tie-across-partial', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Horizontal;
        settings.display.barCountPerPartial = 2;
        await VisualTestHelper.runVisualTestTex(
            '\\track \\staff {score tabs} :2 5.3 7.3 | 7.3{t} 5.3 | 5.3{t} 3.3 | 3.3{t} 5.3 | 5.3{t} 7.3',
            'test-data/visual-tests/layout/horizontal-layout-tie-across-partial.png',
            settings
        );
    });

    function horizontalPartials(tex: string, startBar: number, barCount: number = -1): string[] {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.display.layoutMode = LayoutMode.Horizontal;
        settings.display.barCountPerPartial = 2;
        settings.display.startBar = startBar;
        settings.display.barCount = barCount;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        const partials: string[] = [];
        renderer.partialLayoutFinished.on(e => {
            partials.push(`${e.firstMasterBarIndex}-${e.lastMasterBarIndex}`);
        });
        renderer.renderScore(ScoreLoader.loadAlphaTex(tex, settings), [0]);
        return partials;
    }

    it('horizontal-layout-partials-keep-ties', () => {
        expect(horizontalPartials(':1 C4 | D4 | E4 | E4{t} | F4 | G4', 1)).toEqual(['0-1', '2-3', '4-5']);
        expect(horizontalPartials(':1 C4 | D4 | D4{t} | E4 | F4 | G4', 1)).toEqual(['0-2', '3-4', '5-5']);
    });

    it('horizontal-layout-partials-keep-slurs', () => {
        expect(horizontalPartials(':1 C4{slur s1} | D4 | E4 | F4{slur s1} | G4 | A4', 1)).toEqual(['0-3', '4-5']);
        // the slur starts before the rendered bars and hangs from the first one
        expect(horizontalPartials(':1 C4{slur s1} | D4 | E4 | F4{slur s1} | G4 | A4', 2)).toEqual(['1-3', '4-5']);
    });

    it('horizontal-layout-partials-multi-bar-rest', () => {
        const tex = '\\track {multiBarRest} :1 C4 | r | r | r | r | C4 | C4 | r | r | r';
        // a multi-bar rest counts as one bar and reports all its bars
        expect(horizontalPartials(tex, 1)).toEqual(['0-4', '5-6', '7-9']);
        expect(horizontalPartials(tex, 3, 5)).toEqual(['2-5', '6-6']);
    });

    it('horizontal-layout-multi-bar-rest', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Horizontal;
        settings.display.barCountPerPartial = 2;
        await VisualTestHelper.runVisualTestTex(
            '\\track {multiBarRest} \\staff {score tabs} 3.3.4*4 | r.1 | r.1 | r.1 | r.1 | 3.3.4*4 | r.1 | 3.3.4*4 | r.1 | r.1',
            'test-data/visual-tests/layout/horizontal-layout-multi-bar-rest.png',
            settings
        );
    });

    it('horizontal-layout-bar5to8', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Horizontal;
        settings.display.startBar = 5;
        settings.display.barCount = 4;
        await VisualTestHelper.runVisualTest('layout/horizontal-layout-5to8.gp', settings);
    });

    it('horizontal-layout-bar-numbers-partials', async () => {
        // the first bar of a partial has its number centred on the barline, reaching into the previous partial
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Horizontal;
        let tex = '';
        for (let i = 0; i < 12; i++) {
            tex += 'C4.4 D4 E4 F4 |';
        }
        await VisualTestHelper.runVisualTestTex(
            tex,
            'test-data/visual-tests/layout/horizontal-layout-bar-numbers-partials.png',
            settings,
            o => {
                o.score.stylesheet.barNumberDisplay = BarNumberDisplay.AllBars;
            }
        );
    });

    it('horizontal-layout-scale', () => {
        const totalWidths: number[] = [];
        for (const scale of [1, 2]) {
            const settings = new Settings();
            settings.display.layoutMode = LayoutMode.Horizontal;
            settings.display.scale = scale;
            // padding is not scaled
            settings.display.padding = [0];

            const renderer = new ScoreRenderer(settings);
            renderer.width = 1300;
            renderer.renderFinished.on(e => {
                totalWidths.push(e.totalWidth);
            });
            renderer.renderScore(ScoreLoader.loadAlphaTex('C4 D4 E4 F4 | C4 D4 E4 F4', settings), [0]);
        }

        expect(totalWidths.length).toBe(2);
        expect(totalWidths[1]).toBeCloseTo(totalWidths[0] * 2, 0);
    });

    it('brackets-braces-none', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/brackets-braces-none.gp', settings, o => {
            o.tracks = [0, 1, 2, 3, 4, 5, 6, 7, 8];
        });
    });

    it('brackets-braces-similar', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/brackets-braces-similar.gp', settings, o => {
            o.tracks = [0, 1, 2, 3, 4, 5, 6, 7, 8];
        });
    });

    it('brackets-braces-staves', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/brackets-braces-staves.gp', settings, o => {
            o.tracks = [0, 1, 2, 3, 4, 5, 6, 7, 8];
        });
    });

    it('brackets-braces-system-divider', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/system-divider.gp', settings, o => {
            o.tracks = [0, 1];
        });
    });

    it('track-names-full-name-all', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/track-names-full-name-all.gp', settings);
    });

    it('track-names-full-name-short-name', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/track-names-full-name-short-name.gp', settings);
    });

    it('track-names-full-name-horizontal', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/track-names-full-name-horizontal.gp', settings);
    });

    it('track-names-first-system', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/track-names-first-system.gp', settings);
    });

    it('track-names-all-systems-multi', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('layout/track-names-all-systems-multi.gp', settings, o => {
            o.tracks = [0, 1];
        });
    });

    it('inline-tuning-first-system', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTestTex(
            `
            \\tuningDisplayMode staff
            \\track { defaultSystemsLayout 2 }
            \\staff { tabs }
            0.6.4 2.6.4 3.6.4 0.5.4 |
            2.5.4 3.5.4 0.4.4 2.4.4 |
            3.4.4 0.3.4 2.3.4 3.3.4 |
            0.2.4 1.2.4 3.2.4 0.1.4 |
        `,
            'test-data/visual-tests/layout/inline-tuning-first-system.png',
            settings
        );
    });

    it('inline-tuning-with-bracket', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTestTex(
            `
            \\tuningDisplayMode staff
            \\bracketExtendMode groupsimilarinstruments
            \\track "Guitar 1"
            \\staff { tabs }
            0.6.4 2.6.4 3.6.4 0.5.4 |
            \\track "Guitar 2"
            \\staff { tabs }
            0.6.4 2.6.4 3.6.4 0.5.4 |
        `,
            'test-data/visual-tests/layout/inline-tuning-with-bracket.png',
            settings,
            o => {
                o.tracks = [0, 1];
            }
        );
    });

    it('inline-tuning-seven-string', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTestTex(
            `
            \\tuningDisplayMode staff
            \\tuning E4 B3 G3 D3 A2 E2 B1
            \\staff { tabs }
            0.7.4 2.7.4 3.7.4 0.6.4 |
        `,
            'test-data/visual-tests/layout/inline-tuning-seven-string.png',
            settings
        );
    });

    it('inline-tuning-accidentals', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTestTex(
            `
            \\tuningDisplayMode staff
            \\tuning (D#4 Bb3 Gb3 C#3 Ab2 Ebb2)
            \\staff { tabs }
            0.6.4 2.6.4 3.6.4 0.5.4 |
        `,
            'test-data/visual-tests/layout/inline-tuning-accidentals.png',
            settings
        );
    });

    it('inline-tuning-per-track-hidden', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTestTex(
            `
            \\tuningDisplayMode staff
            \\track "Guitar"
            \\staff { tabs }
            0.6.4 2.6.4 3.6.4 0.5.4 |
            \\track "Bass"
            \\staff { tabs }
            \\tuning E2 A1 D2 G2 hide
            0.4.4 2.4.4 3.4.4 0.3.4 |
        `,
            'test-data/visual-tests/layout/inline-tuning-per-track-hidden.png',
            settings,
            o => {
                o.tracks = [0, 1];
            }
        );
    });

    it('system-layout-tex', async () => {
        const settings: Settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTestTex(
            `
            \\track { defaultSystemsLayout 3 }
            \\scale 0.25 :1 c4 | \\scale 0.5 c4 | \\scale 0.25 c4 | 
            \\scale 0.5 c4 | \\scale 2 c4 | \\scale 0.5 c4 |
            c4 | c4  
        `,
            'test-data/visual-tests/layout/system-layout-tex.png',
            settings
        );
    });

    it('multibar-rests-single-track', async () => {
        await VisualTestHelper.runVisualTest('layout/multibar-rest.gp', undefined, o => {
            o.tracks = [0];
            o.runs[0].referenceFileName = 'test-data/visual-tests/layout/multibar-rest-single-track.png';
        });
    });

    it('multibar-rests-multi-track', async () => {
        await VisualTestHelper.runVisualTest('layout/multibar-rest.gp', undefined, o => {
            o.tracks = [0, 1];
            o.runs[0].referenceFileName = 'test-data/visual-tests/layout/multibar-rest-multi-track.png';
        });
    });

    it('multibar-rests-all-tracks', async () => {
        await VisualTestHelper.runVisualTest('layout/multibar-rest.gp', undefined, o => {
            o.tracks = [0, 1, 2];
            o.runs[0].referenceFileName = 'test-data/visual-tests/layout/multibar-rest-all-tracks.png';
        });
    });

    it('multibar-rests-bar-lines', async () => {
        await VisualTestHelper.runVisualTestTex(
            '\\track {multiBarRest} C4.1 | \\ro r.1 | r.1 | \\rc 3 r.1 | C4.1 | r.1 | \\db r.1 | C4.1 | r.1 | r.1',
            'test-data/visual-tests/layout/multibar-rests-bar-lines.png'
        );
    });

    it('multibar-rests-tempo', async () => {
        await VisualTestHelper.runVisualTestTex(
            '\\track {multiBarRest} \\tempo 120 . r.1 | r.1 | r.1 | r.1 | C4.4*4 | \\tempo 90 r.1 | r.1 | r.1 | C4.4*4',
            'test-data/visual-tests/layout/multibar-rests-tempo.png'
        );
    });

    it('extended-barlines', async () => {
        await VisualTestHelper.runVisualTest('layout/extended-barlines.xml', undefined, o => {
            o.score.stylesheet.extendBarLines = true;
            o.tracks = [0, 1];
        });
    });

    it('multi-system-slur-scale-down', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            C4 {slur S1} 
            | r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r
            A4 {slur S1} 
            `,
            '',
            undefined,
            o => {
                o.score.stylesheet.extendBarLines = true;
                o.runs = [
                    new VisualTestRun(1300, 'test-data/visual-tests/layout/multi-system-slur-scale-down-0-1300.png'),
                    new VisualTestRun(600, 'test-data/visual-tests/layout/multi-system-slur-scale-down-1-600.png'),
                    new VisualTestRun(300, 'test-data/visual-tests/layout/multi-system-slur-scale-down-2-300.png'),
                    new VisualTestRun(300, 'test-data/visual-tests/layout/multi-system-slur-scale-down-3-300.png')
                ];
            }
        );
    });

    it('multi-system-slur-scale-up', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            C4 {slur S1} 
            | r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r| r
            A4 {slur S1} 
            `,
            '',
            undefined,
            o => {
                o.score.stylesheet.extendBarLines = true;
                o.runs = [
                    new VisualTestRun(600, 'test-data/visual-tests/layout/multi-system-slur-scale-up-0-600.png'),
                    new VisualTestRun(1300, 'test-data/visual-tests/layout/multi-system-slur-scale-up-1-1300.png'),
                    new VisualTestRun(700, 'test-data/visual-tests/layout/multi-system-slur-scale-up-2-700.png'),
                    new VisualTestRun(300, 'test-data/visual-tests/layout/multi-system-slur-scale-up-3-300.png')
                ];
            }
        );
    });

    it('multi-system-tie-first-beat', async () => {
        // tie ending on the first beat of a new system: the continuation
        // stub must start after the clef and keep a minimum visible length
        const settings: Settings = new Settings();
        settings.display.barsPerRow = 1;
        await VisualTestHelper.runVisualTestTex(
            `
            :1 C4 | -
            `,
            'test-data/visual-tests/layout/multi-system-tie-first-beat.png',
            settings
        );
    });

    it('hide-empty-staves', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\hideEmptyStaves
            \\defaultSystemsLayout 3
            \\multiTrackTrackNamePolicy allSystems
            \\track "T1"
            C4.4 *4 | r.1 | r.1 |
                r.1 | r.1 | r.1 |
                r.1 | r.1 | r.1 | 
                r.1 | r.1 | r.1 |  
                r.1 | C4 |
            
            \\track "T2"
            \\clef C3
                r.1 | r.1 | r.1 | 
                r.1 | r.1 | r.1 | 
                r.1 | c4 | r.1 | 
                r.1 | r.1 | r.1 | 
                r.1 | C4 |
            `,
            'test-data/visual-tests/layout/hide-empty-staves.png',
            undefined,
            o => {
                o.tracks = o.score.tracks.map(t => t.index);
                o.settings.display.layoutMode = LayoutMode.Parchment;
            }
        );
    });

    it('hide-empty-staves-in-first', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\hideEmptyStaves
            \\hideEmptyStavesInFirstSystem

            \\defaultSystemsLayout 3
            \\multiTrackTrackNamePolicy allSystems
            \\track "T1"
            C4.4 *4 | r.1 | r.1 |
                r.1 | r.1 | r.1 |
                r.1 | r.1 | r.1 | 
                r.1 | r.1 | r.1 |  
                r.1 | C4 |
            
            \\track "T2"
            \\clef C3
                r.1 | r.1 | r.1 | 
                r.1 | r.1 | r.1 | 
                r.1 | c4 | r.1 | 
                r.1 | r.1 | r.1 | 
                r.1 | C4 |
            `,
            'test-data/visual-tests/layout/hide-empty-staves-in-first.png',
            undefined,
            o => {
                o.tracks = o.score.tracks.map(t => t.index);
                o.settings.display.layoutMode = LayoutMode.Parchment;
            }
        );
    });

    it('single-staff-brackets', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\hideEmptyStaves
            \\showSingleStaffBrackets
            \\defaultSystemsLayout 3
            \\multiTrackTrackNamePolicy allSystems
            \\track "T1"
            \\staff {score}
            C4.4 *4 | r.1 | r.1 |
                r.1 | r.1 | r.1 |
                r.1 | r.1 | r.1 | 
                r.1 | r.1 | r.1 |  
                r.1 | C4 |
            \\staff {score}
                \\clef C3
                r.1 | r.1 | r.1 | 
                r.1 | r.1 | r.1 | 
                r.1 | c4 | r.1 | 
                r.1 | r.1 | r.1 | 
                r.1 | C4 |
            `,
            'test-data/visual-tests/layout/single-staff-brackets-show.png',
            undefined,
            o => {
                o.tracks = o.score.tracks.map(t => t.index);
                o.settings.display.layoutMode = LayoutMode.Parchment;
            }
        );

        await VisualTestHelper.runVisualTestTex(
            `
            \\hideEmptyStaves
            \\defaultSystemsLayout 3
            \\multiTrackTrackNamePolicy allSystems
            \\track "T1"
            \\staff {score}
            C4.4 *4 | r.1 | r.1 |
                r.1 | r.1 | r.1 |
                r.1 | r.1 | r.1 | 
                r.1 | r.1 | r.1 |  
                r.1 | C4 |
            \\staff {score}
                \\clef C3
                r.1 | r.1 | r.1 | 
                r.1 | r.1 | r.1 | 
                r.1 | c4 | r.1 | 
                r.1 | r.1 | r.1 | 
                r.1 | C4 |
            `,
            'test-data/visual-tests/layout/single-staff-brackets-hide.png',
            undefined,
            o => {
                o.tracks = o.score.tracks.map(t => t.index);
                o.settings.display.layoutMode = LayoutMode.Parchment;
            }
        );
    });

    // §G.5 — Mid-system visibility flip: hideEmptyStaves + multi-staff where a
    // staff is invisible at the start of a system but a later bar in the same
    // system has content and flips it visible. The v5 §G.5 invariant requires
    // `_calculateAccoladeSpacing` to recompute when this flip happens so the
    // brace and per-staff Y positions reflect the post-flip visibility. Closes
    // B.5 (firstVisibleStaff first-call-only) and B.23 (staff.height locked too
    // early). System 2 (bars 5-8) flips staff 2 visible at bar 8.
    it('ghost-staff-visibility', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\hideEmptyStaves
            \\defaultSystemsLayout 4
            \\track "T1"
            \\staff {score}
            C4.4 *4 | r.1 | r.1 | r.1 |
                r.1 | r.1 | r.1 | r.1 |
                C4.1 |
            \\staff {score}
                \\clef C3
                r.1 | r.1 | r.1 | r.1 |
                r.1 | r.1 | r.1 | c4.1 |
                r.1 |
            `,
            'test-data/visual-tests/layout/ghost-staff-visibility.png',
            undefined,
            o => {
                o.tracks = o.score.tracks.map(t => t.index);
                o.settings.display.layoutMode = LayoutMode.Parchment;
            }
        );
    });

    // §G.7 — Accolade reflects post-add visibility: multi-track score where one
    // track has content only on specific bars. The brace must scale to cover
    // visible staves on each system; on systems where a track's bars are all
    // rests, `hideEmptyStaves` makes its staff invisible and the brace shrinks.
    // The visibility-fingerprint gate triggers the recompute that produces the
    // correct accolade width per system.
    it('accolade-on-revert', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\hideEmptyStaves
            \\showSingleStaffBrackets
            \\defaultSystemsLayout 3
            \\track "T1"
                C4.4 *4 | C4.4 *4 | C4.4 *4 |
                C4.4 *4 | C4.4 *4 | C4.4 *4
            \\track "T2"
                C4.4 *4 | C4.4 *4 | C4.4 *4 |
                r.1 | r.1 | r.1
            `,
            'test-data/visual-tests/layout/accolade-on-revert.png',
            undefined,
            o => {
                o.tracks = o.score.tracks.map(t => t.index);
                o.settings.display.layoutMode = LayoutMode.Parchment;
            }
        );
    });

    describe('barnumberdisplay', () => {
        describe('stylesheet', () => {
            it('all', async () =>
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\defaultBarNumberDisplay allBars
                    C4.1 | C4.1 | C4.1 |
                    C4.1 | C4.1 | C4.1 
                    `,
                    'test-data/visual-tests/layout/barnumberdisplay-stylesheet-all.png',
                    undefined,
                    o => {
                        o.settings.display.layoutMode = LayoutMode.Parchment;
                    }
                ));
            it('first', async () =>
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\defaultBarNumberDisplay firstOfSystem
                    C4.1 | C4.1 | C4.1 |
                    C4.1 | C4.1 | C4.1 
                    `,
                    'test-data/visual-tests/layout/barnumberdisplay-stylesheet-first.png',
                    undefined,
                    o => {
                        o.settings.display.layoutMode = LayoutMode.Parchment;
                    }
                ));
            it('hide', async () =>
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\defaultBarNumberDisplay hide
                    C4.1 | C4.1 | C4.1 |
                    C4.1 | C4.1 | C4.1 
                    `,
                    'test-data/visual-tests/layout/barnumberdisplay-stylesheet-hide.png',
                    undefined,
                    o => {
                        o.settings.display.layoutMode = LayoutMode.Parchment;
                    }
                ));
        });

        describe('bar-override', () => {
            it('all', async () =>
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\defaultBarNumberDisplay allBars
                    C4.1 | \\barNumberDisplay hide C4.1 | C4.1 |
                    C4.1 | C4.1 | C4.1 
                    `,
                    'test-data/visual-tests/layout/barnumberdisplay-bar-override-all.png',
                    undefined,
                    o => {
                        o.settings.display.layoutMode = LayoutMode.Parchment;
                    }
                ));
            it('first', async () =>
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\defaultBarNumberDisplay firstOfSystem
                    C4.1 | \\barNumberDisplay allBars C4.1 | C4.1 |
                    \\barNumberDisplay hide C4.1 | C4.1 | C4.1 
                    `,
                    'test-data/visual-tests/layout/barnumberdisplay-bar-override-first.png',
                    undefined,
                    o => {
                        o.settings.display.layoutMode = LayoutMode.Parchment;
                    }
                ));
            it('hide', async () =>
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\defaultBarNumberDisplay hide
                    C4.1 | \\barNumberDisplay allBars C4.1 | C4.1 |
                    \\barNumberDisplay firstOfSystem C4.1 | \\barNumberDisplay firstOfSystem C4.1 | C4.1 
                    `,
                    'test-data/visual-tests/layout/barnumberdisplay-bar-override-hide.png',
                    undefined,
                    o => {
                        o.settings.display.layoutMode = LayoutMode.Parchment;
                    }
                ));
        });
    });

    it('barnumbers', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\defaultBarNumberDisplay allBars
            // anacrusis (no number)
            \\ac 
                C4.1 
            | 
            // standard bar number 1
                C4 
            | 
            // custom text instead of bar number 2
            \\barNumber "Hello" 
                C4
            |
            // a jump to 10 
            \\barNumber 10
                C4
            |
            // now becomes 11 after the customization before
                C4
            `,
            'test-data/visual-tests/layout/barnumbers.png'
        );
    });
});

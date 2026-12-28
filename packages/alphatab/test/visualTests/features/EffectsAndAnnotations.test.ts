import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { toRoman } from '@coderline/alphatab/rendering/effects/BeatBarreEffectInfo';
import { Settings } from '@coderline/alphatab/Settings';
import { StaveProfile } from '@coderline/alphatab/StaveProfile';
import { TestPlatform } from 'test/TestPlatform';
import { VisualTestHelper, VisualTestOptions, VisualTestRun } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('EffectsAndAnnotationsTests', () => {
    it('markers', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/markers.gp');
    });

    it('tempo', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/tempo.gp');
    });

    it('tempo-text', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\tempo 90 "First"
            .
            :4 3.3*4 | 3.3 3.3 {v f tempo 120 "Other" } 3.3 6.3
        `,
            'test-data/visual-tests/effects-and-annotations/tempo-text.png'
        );
    });

    it('ottavia-below', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\staff {score tabs}
            :4 0.6 {ot 8vb dy mf spd} 3.6 {ot 8vb} 0.5 {ot 8vb} 2.5 {ot 8vb spu} |
            0.4 {ot 15mb dy p cre} 2.4 {ot 15mb cre} 0.3 {ot 15mb cre} 2.3 {ot 15mb dy f} |
            5.1 0.6 {ot 8vb} 8.1 3.6 |
            0.6 {ot 8vb dy ff spd} 1.6 {ot 8vb} 3.6 5.6 {spu}
        `,
            'test-data/visual-tests/effects-and-annotations/ottavia-below.png'
        );
    });

    it('beat-tempo-change', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/beat-tempo-change.gp');
    });

    it('text', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/text.gp');
    });

    it('chords', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/chords.gp');
    });

    it('chords-duplicates', async () => {
        // This file was manually modified to contain 2 separate chords with the same details.
        await VisualTestHelper.runVisualTest('effects-and-annotations/chords-duplicates.gp');
    });

    it('vibrato', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/vibrato.gp');
    });

    it('dynamics', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/dynamics.gp');
    });

    it('tap', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/tap.gp');
    });

    it('fade-in', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/fade-in.gp');
    });

    it('fade', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/fade.gp');
    });

    it('let-ring', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/let-ring.gp');
    });

    it('palm-mute', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/palm-mute.gp');
    });

    it('bends', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/bends.gp');
    });

    it('bends-multi-note', async () => {
        // labels of the bends of one beat: equal values at the same height are drawn once, different values
        // are stacked with the highest value on top, also where the lower string bends higher (bars 2, 6, 10);
        // bars 1-4 bends, bars 5-8 bend-releases, bars 9-12 pre-bends
        await VisualTestHelper.runVisualTestTex(
            `
            \\track \\staff {tabs}
            :1 (7.3{b (0 4)} 8.2{b (0 4)}) | (7.3{b (0 4)} 8.2{b (0 2)}) |
            (7.4{b (0 4)} 7.3{b (0 2)} 8.2{b (0 4)}) | (7.3{b (0 2)} 8.2{b (0 6)}) |
            (7.3{b (0 4 0)} 8.2{b (0 4 0)}) | (7.3{b (0 4 0)} 8.2{b (0 2 0)}) |
            (7.3{b (0 4 2)} 8.2{b (0 4 1)}) | (7.3{b (0 4 2)} 8.2{b (0 2 1)}) |
            (7.3{b (4 4)} 8.2{b (4 4)}) | (7.3{b (4 4)} 8.2{b (2 2)}) |
            (7.3{b (2 6)} 8.2{b (4 6)}) | (7.3{b (4 0)} 8.2{b (2 0)})
        `,
            'test-data/visual-tests/effects-and-annotations/bends-multi-note.png'
        );
    });

    it('tremolo-bar', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/tremolo-bar.gp');
    });

    it('tremolo-picking', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/tremolo-picking.gp');
    });

    it('brush', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/brush.gp');
    });

    it('slides', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/slides.gp');
    });

    it('slides-line-break', async () => {
        const tex = '14.1.2 :8 17.2 15.1 14.1{h} 17.2{ss} | 18.2';
        const settings = new Settings();
        settings.display.barsPerRow = 1;

        const score = ScoreLoader.loadAlphaTex(tex);

        await VisualTestHelper.runVisualTestFull(
            new VisualTestOptions(
                score,
                [new VisualTestRun(400, 'test-data/visual-tests/effects-and-annotations/slides-line-break.png')],
                settings
            )
        );
    });

    it('trill', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/trill.gp');
    });

    it('pickStroke', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/pick-stroke.gp');
    });

    it('tuplets', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/tuplets.gp');
    });

    it('tuplets-joined-beams', async () => {
        // a plain eighth beamed into a triplet, a triplet beamed into plain eighths, two triplets under one beam,
        // a plain rest joined with a triplet of rests
        const bars = `:8 3.3{beam merge} 3.3{tu 3 beam merge} 3.3{tu 3} 3.3{tu 3} 3.3 r.4 |
            :8 3.3{tu 3} 3.3{tu 3} 3.3{tu 3 beam merge} 3.3{beam merge} 3.3 r r.4 |
            :8 3.3{tu 3} 3.3{tu 3} 3.3{tu 3 beam merge} 3.3{tu 3} 3.3{tu 3} 3.3{tu 3} r.2 |
            :8 r{beam merge} r{tu 3} r{tu 3} r{tu 3} 3.3 r.4`;
        await VisualTestHelper.runVisualTestTex(
            `\\track "A" \\staff {score slash numbered} ${bars} \\track "B" \\staff {tabs} ${bars}`,
            'test-data/visual-tests/effects-and-annotations/tuplets-joined-beams.png',
            undefined,
            o => {
                o.tracks = [0, 1];
            }
        );
    });

    it('tuplets-huge', async () => {
        await VisualTestHelper.runVisualTestTex(
            'C4 {tu 12 27} * 12',
            'test-data/visual-tests/effects-and-annotations/tuplets-huge.png'
        );
    });

    it('hidden-dots', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/hidden-dots.mxml');
    });

    it('tuplets-advanced', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/tuplets-advanced.gp', undefined, o => {
            o.tracks = [0, 1, 2];
        });
    });

    it('fingering', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/fingering.gp');
    });

    it('triplet-feel', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/triplet-feel.gp');
    });

    it('triplet-feel-and-capo-multi-voice', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\track "Piano"
            \\staff {score}
            \\capo 2
            \\tf t8
            \\voice
            :8 c5 d5 e5 f5 g5 a5 b5 c6 | \\tf t16 c5 d5 e5 f5 g5 a5 b5 c6
            \\voice
            :2 c4 c4 | c4 c4
            \\staff {score}
            \\capo 5
            \\clef F4
            :8 c3 d3 e3 f3 g3 a3 b3 c4 | c3 d3 e3 f3 g3 a3 b3 c4
            `,
            'test-data/visual-tests/effects-and-annotations/triplet-feel-and-capo-multi-voice.png'
        );
    });

    it('free-time', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/free-time.gp');
    });

    it('fingering-new', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/fingering-new.gp');
    });

    it('accentuations', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/accentuations.gp');
    });

    it('string-numbers', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/string-numbers.gp');
    });

    it('string-numbers-pitched', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/string-numbers-pitched.mxml');
    });

    it('string-annotation-tab', async () => {
        // tab positions from string + pitch, no fret number for notes without tab position
        const score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/musicxml4/string-annotation.xml'),
            new Settings()
        );
        const o = new VisualTestOptions(
            score,
            [new VisualTestRun(-1, 'test-data/visual-tests/effects-and-annotations/string-annotation-tab.png')],
            new Settings()
        );
        o.tracks = [0, 1];
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('beat-slash', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/beat-slash.gp');
    });

    it('sustain-pedal', async () => {
        await VisualTestHelper.runVisualTestFull(
            await VisualTestOptions.file('effects-and-annotations/sustain.gp', [
                new VisualTestRun(1200, 'test-data/visual-tests/effects-and-annotations/sustain-1200.png'),
                new VisualTestRun(850, 'test-data/visual-tests/effects-and-annotations/sustain-850.png'),
                new VisualTestRun(600, 'test-data/visual-tests/effects-and-annotations/sustain-600.png')
            ])
        );
    });

    it('sustain-pedal-alphatex', async () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex(
            `
        \\defaultBarNumberDisplay allBars
        \\tempo 120
        \\track "pno."
        :8 G4 { spd } G4 G4 { spu } G4 G4 { spd } G4 {spu} G4 G4 {spd} |
        G4 { spu } G4 G4 G4 G4 G4 G4 G4 |
        F5.1 { spd } | F5 | F5 |
        F5.4 F5.4 { spu } F5 F5 |
        G4.8 { spd } G4 G4 { spu } G4 G4 { spd } G4 G4 G4 {spu} |
        G4.4 G4.4 G4.4 {spd} G4.4 {spe}
        `,
            settings
        );
        score.stylesheet.hideDynamics = true;

        expect(score.tracks[0].staves[0].displayTranspositionPitch).toBe(0);

        await VisualTestHelper.runVisualTestFull(
            new VisualTestOptions(
                score,
                [
                    new VisualTestRun(1200, 'test-data/visual-tests/effects-and-annotations/sustain-1200.png'),
                    new VisualTestRun(850, 'test-data/visual-tests/effects-and-annotations/sustain-850.png'),
                    new VisualTestRun(600, 'test-data/visual-tests/effects-and-annotations/sustain-600.png')
                ],
                settings
            )
        );
    });

    it('dead-slap', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/dead-slap.gp');
    });

    it('golpe', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/golpe.gp');
    });

    it('golpe-tab', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/golpe-tab.gp');
    });

    it('roman-numbers', () => {
        expect(toRoman(0)).toBe('');
        expect(toRoman(1)).toBe('I');
        expect(toRoman(2)).toBe('II');
        expect(toRoman(3)).toBe('III');
        expect(toRoman(4)).toBe('IV');
        expect(toRoman(5)).toBe('V');
        expect(toRoman(6)).toBe('VI');
        expect(toRoman(7)).toBe('VII');
        expect(toRoman(8)).toBe('VIII');
        expect(toRoman(9)).toBe('IX');
        expect(toRoman(10)).toBe('X');
        expect(toRoman(11)).toBe('XI');
        expect(toRoman(12)).toBe('XII');
        expect(toRoman(13)).toBe('XIII');
        expect(toRoman(14)).toBe('XIV');
        expect(toRoman(15)).toBe('XV');
        expect(toRoman(16)).toBe('XVI');
        expect(toRoman(17)).toBe('XVII');
        expect(toRoman(18)).toBe('XVIII');
        expect(toRoman(19)).toBe('XIX');
        expect(toRoman(20)).toBe('XX');
        expect(toRoman(21)).toBe('XXI');
        expect(toRoman(22)).toBe('XXII');
        expect(toRoman(23)).toBe('XXIII');
        expect(toRoman(24)).toBe('XXIV');
        expect(toRoman(25)).toBe('XXV');
        expect(toRoman(26)).toBe('XXVI');
        expect(toRoman(27)).toBe('XXVII');
        expect(toRoman(28)).toBe('XXVIII');
        expect(toRoman(29)).toBe('XXIX');
    });

    it('barre', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/barre.gp');
    });

    it('ornaments', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/ornaments.gp');
    });

    it('rasgueado', async () => {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Parchment;
        await VisualTestHelper.runVisualTest('effects-and-annotations/rasgueado.gp', settings);
    });

    it('bend-vibrato-default', async () => {
        const inputFileData = await TestPlatform.loadFile(
            'test-data/visual-tests/effects-and-annotations/bend-vibrato.gp'
        );
        const settings = new Settings();
        const score = ScoreLoader.loadScoreFromBytes(inputFileData, settings);

        await VisualTestHelper.runVisualTestFull(
            new VisualTestOptions(
                score,
                [new VisualTestRun(-1, 'test-data/visual-tests/effects-and-annotations/bend-vibrato-default.png')],
                settings
            )
        );
    });

    it('bend-vibrato-songbook', async () => {
        const inputFileData = await TestPlatform.loadFile(
            'test-data/visual-tests/effects-and-annotations/bend-vibrato.gp'
        );
        const settings = new Settings();
        settings.setSongBookModeSettings();
        const score = ScoreLoader.loadScoreFromBytes(inputFileData, settings);

        await VisualTestHelper.runVisualTestFull(
            new VisualTestOptions(
                score,
                [new VisualTestRun(-1, 'test-data/visual-tests/effects-and-annotations/bend-vibrato-songbook.png')],
                settings
            )
        );
    });

    it('directions-simple', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/directions-simple.gp');
    });

    it('directions-symbols', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/directions-symbols.gp');
    });

    it('timer', async () => {
        await VisualTestHelper.runVisualTest('effects-and-annotations/timer.gp');
    });

    it('legato', async () => {
        await VisualTestHelper.runVisualTestTex(
            '3.3.4{ legatoOrigin } 10.3.4',
            'test-data/visual-tests/effects-and-annotations/legato.png'
        );
    });

    it('inscore-chord-diagrams', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
            \\chordDiagramsInScore true
            \\chord ("E" 0 0 1 2 2 0)
            \\chord ("C" 0 1 0 2 3 x)

            (0.1 0.2 1.3 2.4 2.5 0.6){ch "E"} r r r |
            (0.1 1.2 0.3 2.4 3.5){ch "C"} r r r |
            `,
            'test-data/visual-tests/effects-and-annotations/inscore-chord-diagrams.png'
        );
    });

    describe('tremolo-extended', async () => {
        function flagsTex(noteString: number) {
            return ['8', '16', '32']
                .map(
                    tp =>
                        `
                    // 1 bar
                    3.${noteString}.32 {beam split tp ${tp}} 
                    3.${noteString}.16 {beam split  tp ${tp}} 
                    3.${noteString}.8 {beam split  tp ${tp}} |

                    5.${noteString}.32 {beam split tp ${tp}} 
                    5.${noteString}.16 {beam split  tp ${tp}} 
                    5.${noteString}.8 {beam split  tp ${tp}} |

                    -21.${noteString}.32 {beam split tp ${tp}} 
                    -21.${noteString}.16 {beam split  tp ${tp}} 
                    -21.${noteString}.8 {beam split  tp ${tp}} |

                    -19.${noteString}.32 {beam split tp ${tp}} 
                    -19.${noteString}.16 {beam split  tp ${tp}} 
                    -19.${noteString}.8 {beam split  tp ${tp}} |

                    15.${noteString}.32 {beam split tp ${tp}} 
                    15.${noteString}.16 {beam split  tp ${tp}} 
                    15.${noteString}.8 {beam split  tp ${tp}} |

                    17.${noteString}.32 {beam split tp ${tp}} 
                    17.${noteString}.16 {beam split  tp ${tp}} 
                    17.${noteString}.8 {beam split  tp ${tp}} |
                    
                    39.${noteString}.32 {beam split tp ${tp}} 
                    39.${noteString}.16 {beam split  tp ${tp}} 
                    39.${noteString}.8 {beam split  tp ${tp}} |

                    41.${noteString}.32 {beam split tp ${tp}} 
                    41.${noteString}.16 {beam split  tp ${tp}} 
                    41.${noteString}.8 {beam split  tp ${tp}} |
                `
                )
                .join('\n');
        }

        it('flags-mixed', async () => {
            await VisualTestHelper.runVisualTestTex(
                `
                    \\track {defaultsystemslayout 8}
                    \\staff {score tabs numbered slash}
                    ${flagsTex(4)}
                `,
                'test-data/visual-tests/effects-and-annotations/tremolo-flags-mixed.png',
                undefined,
                o => {
                    o.settings.display.layoutMode = LayoutMode.Parchment;
                }
            );
        });

        it('flags-tab', async () => {
            await VisualTestHelper.runVisualTestTex(
                `
                    \\track {defaultsystemslayout 8}
                    \\staff {tabs}
                    ${flagsTex(4)}
                `,
                'test-data/visual-tests/effects-and-annotations/tremolo-flags.png',
                undefined,
                o => {
                    o.settings.display.layoutMode = LayoutMode.Parchment;
                }
            );
        });

        it('flags-tab-bottom', async () => {
            await VisualTestHelper.runVisualTestTex(
                `
                    \\track {defaultsystemslayout 8}
                    \\staff {tabs}
                    ${flagsTex(6)}
                `,
                'test-data/visual-tests/effects-and-annotations/tremolo-flags-bottom.png',
                undefined,
                o => {
                    o.settings.display.layoutMode = LayoutMode.Parchment;
                }
            );
        });

        async function test(tex: string, referenceFileName: string, configure?: (o: VisualTestOptions) => void) {
            await VisualTestHelper.runVisualTestTex(
                tex,
                `test-data/visual-tests/effects-and-annotations/${referenceFileName}.png`,
                undefined,
                configure
            );
        }

        describe('standard', () => {
            it('default-flags', async () =>
                await test(
                    `
                    \\staff {score slash}
                    C4.8 {tp 1} | C4.32 {tp 1} | 
                    C4.8 {tp 2} | C4.32 {tp 2} | 
                    C4.8 {tp 3} | C4.32 {tp 3} | 
                    C4.8 {tp 4} | C4.32 {tp 4} | 
                    C4.8 {tp 5} | C4.32 {tp 5} 
                `,
                    'tremolo-standard-default-flags'
                ));

            it('default-beams', async () =>
                await test(
                    `
                    \\staff {score slash}
                    C4.8 {tp 1} C4.8 {tp 1} | C4.32 {tp 1} C4.32 {tp 1} | 
                    C4.8 {tp 2} C4.8 {tp 2} | C4.32 {tp 2} C4.32 {tp 2} | 
                    C4.8 {tp 3} C4.8 {tp 3} | C4.32 {tp 3} C4.32 {tp 3} | 
                    C4.8 {tp 4} C4.8 {tp 4} | C4.32 {tp 4} C4.32 {tp 4} | 
                    C4.8 {tp 5} C4.8 {tp 5} | C4.32 {tp 5} C4.32 {tp 5} 
                `,
                    'tremolo-standard-default-beams'
                ));

            it('buzzroll-flags', async () =>
                await test(
                    `
                    \\staff {score slash}
                    C4.8 {tp (1 buzzRoll)} | C4.32 {tp (1 buzzRoll)} | 
                    C4.8 {tp (2 buzzRoll)} | C4.32 {tp (2 buzzRoll)} | 
                    C4.8 {tp (3 buzzRoll)} | C4.32 {tp (3 buzzRoll)} | 
                    C4.8 {tp (4 buzzRoll)} | C4.32 {tp (4 buzzRoll)} | 
                    C4.8 {tp (5 buzzRoll)} | C4.32 {tp (5 buzzRoll)} 
                `,
                    'tremolo-standard-buzzroll-flags'
                ));

            it('buzzroll-beams', async () =>
                await test(
                    `
                    \\staff {score slash}
                    C4.8 {tp (1 buzzRoll)} C4.8 {tp (1 buzzRoll)} | C4.32 {tp (1 buzzRoll)} C4.32 {tp (1 buzzRoll)} | 
                    C4.8 {tp (2 buzzRoll)} C4.8 {tp (2 buzzRoll)} | C4.32 {tp (2 buzzRoll)} C4.32 {tp (2 buzzRoll)} | 
                    C4.8 {tp (3 buzzRoll)} C4.8 {tp (3 buzzRoll)} | C4.32 {tp (3 buzzRoll)} C4.32 {tp (3 buzzRoll)} | 
                    C4.8 {tp (4 buzzRoll)} C4.8 {tp (4 buzzRoll)} | C4.32 {tp (4 buzzRoll)} C4.32 {tp (4 buzzRoll)} | 
                    C4.8 {tp (5 buzzRoll)} C4.8 {tp (5 buzzRoll)} | C4.32 {tp (5 buzzRoll)} C4.32 {tp (5 buzzRoll)} 
                `,
                    'tremolo-standard-buzzroll-beams'
                ));
        });
        describe('tabs', () => {
            it('default-flags', async () =>
                await test(
                    `
                    \\staff {tabs}
                    3.6.8 {tp 1} | 3.6.32 {tp 1} | 
                    3.6.8 {tp 2} | 3.6.32 {tp 2} | 
                    3.6.8 {tp 3} | 3.6.32 {tp 3} | 
                    3.6.8 {tp 4} | 3.6.32 {tp 4} |
                    3.6.8 {tp 5} | 3.6.32 {tp 5} 
                `,
                    'tremolo-tabs-default-flags'
                ));

            it('default-beams', async () =>
                await test(
                    `
                    \\staff {tabs}
                    3.6.8 {tp 1} 3.6.8 {tp 1} | 3.6.32 {tp 1} 3.6.32 {tp 1} | 
                    3.6.8 {tp 2} 3.6.8 {tp 2} | 3.6.32 {tp 2} 3.6.32 {tp 2} | 
                    3.6.8 {tp 3} 3.6.8 {tp 3} | 3.6.32 {tp 3} 3.6.32 {tp 3} | 
                    3.6.8 {tp 4} 3.6.8 {tp 4} | 3.6.32 {tp 4} 3.6.32 {tp 4} | 
                    3.6.8 {tp 5} 3.6.8 {tp 5} | 3.6.32 {tp 5} 3.6.32 {tp 5} 
                `,
                    'tremolo-tabs-default-beams'
                ));

            it('buzzroll-flags', async () =>
                await test(
                    `
                    \\staff {tabs}
                    3.6.8 {tp (1 buzzRoll)} | 3.6.32 {tp (1 buzzRoll)} | 
                    3.6.8 {tp (2 buzzRoll)} | 3.6.32 {tp (2 buzzRoll)} | 
                    3.6.8 {tp (3 buzzRoll)} | 3.6.32 {tp (3 buzzRoll)} | 
                    3.6.8 {tp (4 buzzRoll)} | 3.6.32 {tp (4 buzzRoll)} | 
                    3.6.8 {tp (5 buzzRoll)} | 3.6.32 {tp (5 buzzRoll)} 
                `,
                    'tremolo-tabs-buzzroll-flags'
                ));

            it('buzzroll-beams', async () =>
                await test(
                    `
                    \\staff {tabs}
                    3.6.8 {tp (1 buzzRoll)} 3.6.8 {tp (1 buzzRoll)} | 3.6.32 {tp (1 buzzRoll)} 3.6.32 {tp (1 buzzRoll)} | 
                    3.6.8 {tp (2 buzzRoll)} 3.6.8 {tp (2 buzzRoll)} | 3.6.32 {tp (2 buzzRoll)} 3.6.32 {tp (2 buzzRoll)} | 
                    3.6.8 {tp (3 buzzRoll)} 3.6.8 {tp (3 buzzRoll)} | 3.6.32 {tp (3 buzzRoll)} 3.6.32 {tp (3 buzzRoll)} | 
                    3.6.8 {tp (4 buzzRoll)} 3.6.8 {tp (4 buzzRoll)} | 3.6.32 {tp (4 buzzRoll)} 3.6.32 {tp (4 buzzRoll)} | 
                    3.6.8 {tp (5 buzzRoll)} 3.6.8 {tp (5 buzzRoll)} | 3.6.32 {tp (5 buzzRoll)} 3.6.32 {tp (5 buzzRoll)} 
                `,
                    'tremolo-tabs-buzzroll-beams'
                ));
        });
    });

    describe('lyrics', () => {
        it('single-line', async () => {
            await VisualTestHelper.runVisualTestTex(
                `
                \\lyrics "Do Re Mi Fa"
                C4 C4 C4 C4
                `,
                `test-data/visual-tests/effects-and-annotations/lyrics-single-line.png`
            );
        });

        it('multi-line', async () => {
            await VisualTestHelper.runVisualTestTex(
                `
                \\lyrics "Do Re Mi Fa"
                \\lyrics "Do  Mi "
                C4 C4 C4 C4
                `,
                `test-data/visual-tests/effects-and-annotations/lyrics-multi-line.png`
            );
        });

        it('multi-line-spacing', async () => {
            await VisualTestHelper.runVisualTestTex(
                `
                \\lyrics "Do Re Mi Fa"
                \\lyrics "Do  Mi "
                C4 C4 C4 C4
                `,
                `test-data/visual-tests/effects-and-annotations/lyrics-multi-line-spacing.png`,
                undefined,
                o => {
                    o.settings.display.lyricLinesPaddingBetween = 20;
                }
            );
        });

        describe('verse-rows', () => {
            const notes = ':4 0.1 0.1 0.1 0.1 | 0.1 0.1 0.1 0.1 | 0.1 0.1 0.1 0.1 | 0.1 0.1 :2 0.1 |';

            it('two-verses', async () => {
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\title "Two verses"
                    \\track "Guitar"
                    \\staff {score}
                    \\lyrics "Joy to the world, the Lord is come! Let earth re-ceive her King"
                    \\lyrics "He rules the world with truth and grace, And makes the na-tions prove"
                    ${notes}
                    `,
                    `test-data/visual-tests/effects-and-annotations/lyrics-verse-rows-two-verses.png`
                );
            });

            it('three-verses', async () => {
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\title "Three verses"
                    \\track "Guitar"
                    \\staff {score}
                    \\lyrics "Joy to the world, the Lord is come! Let earth re-ceive her King"
                    \\lyrics "He rules the world with truth and grace, And makes the na-tions prove"
                    \\lyrics "No more let sins and sor-rows grow, Nor thorns in-fest the ground"
                    ${notes}
                    `,
                    `test-data/visual-tests/effects-and-annotations/lyrics-verse-rows-three-verses.png`
                );
            });

            it('per-beat', async () => {
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\staff {score}
                    :4 0.1 {lyrics 0 "Joy" lyrics 1 "He"} 0.1 {lyrics 0 "to" lyrics 1 "rules"}
                    0.1 {lyrics 0 "the" lyrics 1 "the"} 0.1 {lyrics 0 "world," lyrics 1 "world"} |
                    0.1 {lyrics 0 "the" lyrics 1 "with"} 0.1 {lyrics 0 "Lord" lyrics 1 "truth"}
                    0.1 {lyrics 0 "is" lyrics 1 "and"} 0.1 {lyrics 0 "come!" lyrics 1 "grace,"}
                    `,
                    `test-data/visual-tests/effects-and-annotations/lyrics-verse-rows-per-beat.png`
                );
            });

            it('above-score-tab', async () => {
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\lyricsPlacement above
                    \\staff {score tabs}
                    \\lyrics "Joy to the world, the Lord is come! Let earth re-ceive her King"
                    \\lyrics "He rules the world with truth and grace, And makes the na-tions prove"
                    ${notes}
                    `,
                    `test-data/visual-tests/effects-and-annotations/lyrics-verse-rows-above-score-tab.png`
                );
            });

            it('tall-glyphs', async () => {
                // the second row grows for the emoji and the accented capitals, every row keeps one baseline
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\staff {score}
                    \\lyrics "Joy to the world, the Lord is come! Let earth re-ceive her King"
                    \\lyrics "He rules the 🤘 with Ärger and Ça-va, And makes the na-tions prove"
                    \\lyrics "No more let sins and sor-rows grow, Nor thorns in-fest the ground"
                    ${notes}
                    `,
                    `test-data/visual-tests/effects-and-annotations/lyrics-verse-rows-tall-glyphs.png`
                );
            });
        });

        describe('placement', () => {
            async function test(name: string, placement: string, staff: string) {
                await VisualTestHelper.runVisualTestTex(
                    `
                    \\lyricsPlacement ${placement}
                    \\lyrics "Do Re Mi Fa So La Ti Do"
                    \\lyrics "One Two Three Four"
                    \\staff {${staff}}
                    :4 3.3{b (0 4)} 5.3{v} 7.3 8.3 | 5.2{b (0 4 0)} 5.2 7.2{v} 8.2
                    `,
                    `test-data/visual-tests/effects-and-annotations/lyrics-placement-${name}.png`,
                    undefined,
                    o => {
                        // second system: the lyrics below must not run into it
                        o.settings.display.barsPerRow = 1;
                    }
                );
            }

            it('below-score-tab', async () => await test('below-score-tab', 'below', 'score tabs'));
            it('below-tab', async () => await test('below-tab', 'below', 'tabs'));
            it('below-score', async () => await test('below-score', 'below', 'score'));
            it('above-score-tab', async () => await test('above-score-tab', 'above', 'score tabs'));
            it('above-tab', async () => await test('above-tab', 'above', 'tabs'));
            it('hidden', async () => await test('hidden', 'hidden', 'score tabs'));
        });

        describe('runs', () => {
            async function test(name: string, tex: string, configure?: (o: VisualTestOptions) => void) {
                await VisualTestHelper.runVisualTestTex(
                    tex,
                    `test-data/visual-tests/effects-and-annotations/lyrics-runs-${name}.png`,
                    undefined,
                    configure
                );
            }

            it('hyphens', async () =>
                await test(
                    'hyphens',
                    `
                    \\staff {score}
                    \\lyrics "Hap-py birth-day to you, hap-py birth-day dear Ma-ri-a"
                    :4 C4 C4 D4 C4 | F4 E4 :2 r | :4 C4 C4 D4 C4 | :8 G4 F4 E4 D4 :4 C4 C4 |
                    `
                ));

            it('hyphen-across-barline', async () =>
                await test(
                    'hyphen-across-barline',
                    `
                    \\staff {score}
                    \\lyrics "Let earth and re-ceive her King, in-deed a-gain"
                    :4 C4 D4 E4 F4 | G4 A4 B4 C5 | :2 C5 :4 B4 A4 |
                    `
                ));

            it('hyphen-system-break', async () =>
                // "re-" ends the first system and "ceive" starts the second; the melisma of "glo-"
                // continues on the third system before "ri"
                await test(
                    'hyphen-system-break',
                    `
                    \\staff {score}
                    \\lyrics "Let earth and re-ceive her King glo- - - ri-a"
                    :4 C4 D4 E4 F4 | G4 A4 B4 C5 | :8 C5 B4 :4 A4 G4 F4 |
                    `,
                    o => {
                        o.settings.display.barsPerRow = 1;
                    }
                ));

            it('hyphen-melisma', async () =>
                await test(
                    'hyphen-melisma',
                    `
                    \\staff {score}
                    \\lyrics "Glo- - - - - - - ri-a in ex-cel-sis De-o"
                    :8 C5 B4 A4 G4 F4 E4 D4 E4 | :4 C4 D4 E4 F4 | :2 G4 :4 A4 B4 |
                    `
                ));

            it('extenders', async () =>
                // within a bar, across a barline, ending before a rest
                await test(
                    'extenders',
                    `
                    \\staff {score}
                    \\lyrics "love_ _ _ me, and the Ah_ _ _ men, sing_ _ _ now"
                    :4 C4 D4 E4 F4 | G4 A4 B4 C5 | D5 E5 C5 B4 | A4 G4 r F4 |
                    `
                ));

            it('extender-system-break', async () =>
                await test(
                    'extender-system-break',
                    `
                    \\staff {score}
                    \\lyrics "Let earth re-ceive love_ _ _ _ _ _ her King"
                    :4 C4 D4 E4 F4 | G4 A4 B4 C5 | D5 C5 :2 B4 |
                    `,
                    o => {
                        o.settings.display.barsPerRow = 1;
                    }
                ));

            it('three-verses', async () =>
                await test(
                    'three-verses',
                    `
                    \\staff {score}
                    \\lyrics "Glo- - - ri-a, love_ _ _ me"
                    \\lyrics "Joy to the world, the Lord is come_ _"
                    \\lyrics "He rules the world with truth and grace"
                    :4 C4 D4 E4 F4 | G4 A4 B4 C5 | :2 D5 C5 |
                    `
                ));

            it('elision', async () =>
                await test(
                    'elision',
                    `
                    \\staff {score}
                    \\lyrics "Ve-ni di~a cre-a-tor, che~ar_ _ _ dir"
                    :4 C4 D4 E4 F4 | G4 A4 B4 C5 | D5 :2 C5 |
                    `
                ));

            it('voices', async () =>
                // the second verse is sung on the second voice, held across the barline
                await test(
                    'voices',
                    `
                    \\staff {score}
                    \\lyrics "Glo- - ri-a in ex-cel-sis"
                    \\lyrics "A-men_ _ _ so" { voice 1 }
                    \\voice
                    :4 C5 D5 E5 F5 | G5 A5 B5 C5 |
                    \\voice
                    :2 C4 G3 | :4 C4 D4 E4 F4 |
                    `
                ));

            it('per-beat', async () =>
                // beat syllables in lyric syntax: connectors, spaces, escapes and elisions
                await test(
                    'per-beat',
                    `
                    \\staff {score}
                    :4 C4 {lyrics "re-"} D4 {lyrics "ceive"} E4 {lyrics "love_"} F4 |
                    G4 {lyrics "C\\\\+\\\\+"} A4 {lyrics "world,+and"} r B4 {lyrics "\\\\-x"} |
                    C5 {lyrics "di~a"} D5 {lyrics "a-"} E5 {lyrics "\\\\_men"} :4 F5
                    `
                ));

            it('above', async () =>
                await test(
                    'above',
                    `
                    \\lyricsPlacement above
                    \\staff {score}
                    \\lyrics "Glo- - - ri-a, love_ _ _ me, di~a"
                    \\lyrics "Joy to the world, the Lord is come_ _"
                    :4 C4 D4 E4 F4 | G4 A4 B4 C5 | :2 D5 C5 |
                    `,
                    o => {
                        o.settings.display.barsPerRow = 2;
                    }
                ));

            it('horizontal', async () =>
                // every bar is its own paint chunk unless a run links it to the previous bar
                await test(
                    'horizontal',
                    `
                    \\staff {score}
                    \\lyrics "Let earth re-ceive love_ _ _ _ _ _ her King glo- - - - ri-a"
                    :4 C4 D4 E4 F4 | G4 A4 B4 C5 | D5 C5 :2 B4 | :4 C4 D4 E4 F4 | :2 G4 A4 |
                    `,
                    o => {
                        o.settings.display.layoutMode = LayoutMode.Horizontal;
                        o.settings.display.barCountPerPartial = 1;
                    }
                ));
        });
    });

    describe('hopo-arcs', () => {
        async function test(test: string, tex: string) {
            await VisualTestHelper.runVisualTestTex(
                tex,
                `test-data/visual-tests/effects-and-annotations/hopo-arcs-${test}.png`
            );
        }

        it('at1', async () => await test('at1', ':4 5.3{h} 7.3 r r'));
        it('at2', async () => await test('at2', ':4 7.3{h} 5.3 r r'));
        it('at3', async () => await test('at3', ':4 5.3{h} 7.3 7.3{h} 5.3'));
        it('at4', async () => await test('at4', ':4 5.3{h} 7.3 8.4{h} 5.4'));
        it('at5', async () => await test('at5', ':4 5.3{h} 7.3{h} 5.3 r'));
        it('at6', async () => await test('at6', ':8 5.3{h} 7.3{h} 5.3{h} 7.3 r r r r'));
        it('at7', async () => await test('at7', ':4 5.3{sl} 7.3 r r'));
        it('at8', async () => await test('at8', ':4 5.3 7.3 5.3 7.3'));
        it('at9', async () => await test('at9', ':4 (5.3{h} 5.4) (7.3 7.4) r r'));
        it('at10', async () => await test('at10', ':4 (5.3 5.4{h}) (7.3 7.4) r r'));
        it('at11', async () => await test('at11', ':4 (5.3{h} 5.4{h}) (7.3 7.4) r r'));
        it('at12', async () => await test('at12', ':4 (5.3{h} 7.4{h}) (7.3 5.4) r r'));
        it('at13', async () => await test('at13', ':4 (5.3{h} 7.4{h}) (7.3{h} 5.4{h}) (5.3 7.4) r'));
        it('at14', async () => await test('at14', ':4 5.3 {h} 7.3{h} 5.3 | 5.4 {h} 7.4{h} 5.4'));

        // Pure descending pull-off chain
        it('pull-off-chain', async () => await test('pull-off-chain', ':4 9.3{h} 7.3{h} 5.3 r'));

        // Mixed hammer-on + legato slide in one chain — the core
        // "combined effects" case that motivated the redesign. Both
        // labels (H, sl.) appear above the single arc.
        it('mixed-h-slide', async () => await test('mixed-h-slide', ':4 5.3{h} 7.3{sl} 9.3 r'));
        it('mixed-slide-h-p', async () => await test('mixed-slide-h-p', ':4 5.3{sl} 7.3{h} 9.3{h} 7.3'));

        // Chain that swings up then down: H then P inside one arc
        it('asc-then-desc', async () => await test('asc-then-desc', ':4 5.3{h} 7.3{h} 9.3{h} 7.3{h} 5.3'));

        // Three-note chord with H/P chain on the upper string
        it('chord-with-chain', async () =>
            await test('chord-with-chain', ':4 (5.3{h} 5.4 5.5) (7.3{h} 7.4 7.5) (5.3 5.4 5.5) r'));

        // Chords: a single slur outside the chord, centered on the outer noteheads (Behind Bars)
        // destination chord with accidentals must not move the end anchor
        it('chord-slide-accidentals', async () =>
            await test('chord-slide-accidentals', ':4 (14.1{sl} 11.3{sl}) (16.1 13.3) r r'));
        // stems up: slur below the chord
        it('chord-stems-up', async () => await test('chord-stems-up', ':4 (3.5{h} 2.6{h}) (5.5 3.6) r r'));
        // opposite stem directions: slur ends at the stem end of the destination
        it('chord-opposite-stems', async () =>
            await test('chord-opposite-stems', ':4 (2.3{sl} 2.4{sl}) (14.3 14.4) r r'));
        // chains of different length within the chord: one slur over the longest chain
        it('chord-different-chain-lengths', async () =>
            await test('chord-different-chain-lengths', ':8 (5.1{h} 5.3{h}) (7.1{h} 7.3) (8.1 7.3) r r.2'));
        // hammer-on and legato slide in one chord: still a single slur
        it('chord-mixed-kinds', async () => await test('chord-mixed-kinds', ':4 (5.1{h} 5.3{sl}) (7.1 9.3) r r'));
        // slur on the outer notes, tie on the inner notes
        it('chord-with-tie', async () => await test('chord-with-tie', ':4 (5.1{h} 5.3) (7.1 -.3) r r'));
        // a beat played on another string ends the chain, the hammer-on before it has no destination (Guitar Pro)
        it('chain-across-other-string', async () =>
            await test('chain-across-other-string', ':8 5.5{h} 9.5{h} 12.5{h} 7.3 9.5{h} 12.5 r.4'));

        // Marks without a note on the same string on the next beat: a short arc without label (Guitar Pro)
        it('unconnected-hammer', async () =>
            await test('unconnected-hammer', ':4 5.3{h} r 7.3{h} 5.2 | (5.3{h} 5.4) 7.3{h} 9.3 5.3{h}'));
        // slides without target: a falling line, legato slides with a short arc
        it('unconnected-slides', async () =>
            await test('unconnected-slides', ':4 5.3{sl} r 7.3{ss} 5.2 | 5.3{sl} 7.3{sl} 9.3 5.3{ss}'));

        // Multi-voice: one slur per voice at the stem end (Behind Bars: double-stemmed writing)
        it('multi-voice', async () =>
            await test('multi-voice', '\\voice :4 5.1{h} 7.1 r.2 | \\voice :4 5.4{h} 7.4 r.2 |'));
        it('multi-voice-beamed', async () =>
            await test(
                'multi-voice-beamed',
                '\\voice :8 5.1{h} 7.1 5.1{h} 7.1 r.2 | \\voice :8 5.4{h} 7.4 5.4{h} 7.4 r.2 |'
            ));

        // Labels sit above the staff, centered between the beats of their segment.
        // across a bar line: centered between the beats in both bars
        it('labels-across-bar', async () => await test('labels-across-bar', ':2 r 5.3{h} | 7.3{h} 5.3'));
        // across a system break: on the first system, centered up to the system end; nothing on the continuation.
        // The pull-off crosses the break, the hammer-on stays on the first system; mixed kinds stack.
        it('labels-system-break', async () => {
            const settings = new Settings();
            settings.display.layoutMode = LayoutMode.Parchment;
            await VisualTestHelper.runVisualTestTex(
                '\\track { defaultSystemsLayout 1 } :4 r r 5.3{h} 7.3{h} | 5.3 r r (5.1{h} 5.2{sl}) | (7.1 9.2) r r r',
                'test-data/visual-tests/effects-and-annotations/hopo-arcs-labels-system-break.png',
                settings
            );
        });

        // Score-only — confirms the score slurs get their labels even
        // without the tab staff present.
        it('score-only', async () =>
            await test('score-only', '\\track "T" \\staff {score} :4 5.3{h} 7.3{h} 5.3{sl} 7.3'));

        // Tab-only — confirms the tab arcs get their labels in isolation.
        it('tab-only', async () => await test('tab-only', '\\track "T" \\staff {tabs} :4 5.3{h} 7.3{h} 5.3{sl} 7.3'));

        // Labels disabled via NotationSettings — arcs still render but
        // without H/P/sl. text above them.
        it('labels-disabled', async () => {
            const settings = new Settings();
            settings.notation.elements.set(NotationElement.EffectHammerOnPullOffText, false);
            settings.notation.elements.set(NotationElement.EffectSlideText, false);
            await VisualTestHelper.runVisualTestTex(
                ':4 5.3{h} 7.3{h} 5.3{sl} 7.3',
                'test-data/visual-tests/effects-and-annotations/hopo-arcs-labels-disabled.png',
                settings
            );
        });
    });

    describe('articulations', () => {
        const notes = `
            :4 3.3{st} 3.3{sti} 3.3{ten} 3.3{ac} |
            3.3{hac} 3.3{st ac} 3.3{sti hac} 3.3{ten st} |
            :8 (3.3{ac} 5.2{st}) (3.3{st} 5.2{st}) 5.3{h} 7.3{st} :4 0.6{ac} :8 2.5{sti} 3.5
        `;

        async function test(test: string, staff: string, configure?: (settings: Settings) => void) {
            const settings = new Settings();
            if (configure) {
                configure(settings);
            }
            await VisualTestHelper.runVisualTestTex(
                `\\track "T" \\staff {${staff}} ${notes}`,
                `test-data/visual-tests/effects-and-annotations/articulations-${test}.png`,
                settings
            );
        }

        it('tabs', async () => await test('tabs', 'tabs'));
        it('score-tabs', async () => await test('score-tabs', 'score tabs'));
        it('score', async () => await test('score', 'score'));
        it('slash', async () => await test('slash', 'slash'));
        it('numbered', async () => await test('numbered', 'numbered'));
        // the model shows standard notation, the profile renders only the tab
        it('profile-tab', async () =>
            await test('profile-tab', 'score tabs', s => {
                s.display.staveProfile = StaveProfile.Tab;
            }));
        it('hidden-tabs', async () =>
            await test('hidden-tabs', 'tabs', s => {
                s.notation.elements.set(NotationElement.EffectArticulations, false);
            }));
        it('hidden-score', async () =>
            await test('hidden-score', 'score', s => {
                s.notation.elements.set(NotationElement.EffectArticulations, false);
            }));
    });
});

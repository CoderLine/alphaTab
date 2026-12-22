import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { VisualTestHelper, type VisualTestOptions, VisualTestRun } from 'test/visualTests/VisualTestHelper';
import { describe, it } from 'vitest';

describe('TiesAndSlursTests', () => {
    async function test(name: string, tex: string, configure?: (o: VisualTestOptions) => void, width?: number) {
        await VisualTestHelper.runVisualTestTex(
            tex,
            `test-data/visual-tests/ties-and-slurs/${name}.png`,
            undefined,
            o => {
                o.runs[0].width = width ?? 600;
                if (configure) {
                    configure(o);
                }
            }
        );
    }

    describe('score-ties', () => {
        it('registers', async () =>
            await test('tie-registers', '\\staff {score} :4 C4 C4{t} G4 G4{t} | D5 D5{t} A5 A5{t}'));

        it('ledger-lines', async () =>
            await test('tie-ledger-lines', '\\staff {score} :4 A3 A3{t} E3 E3{t} | C6 C6{t} F6 F6{t}'));

        it('bass-clef', async () =>
            await test('tie-bass-clef', '\\staff {score} \\clef F4 :4 C2 C2{t} G2 G2{t} | D3 D3{t} C4 C4{t}'));

        it('chords', async () =>
            await test(
                'tie-chords',
                `\\staff {score}
                :2 (C4 E4 G4) (C4{t} E4{t} G4{t}) |
                (B4 D5 F5 A5) (B4{t} D5{t} F5{t} A5{t}) |
                (A3 E4 C5 G5) (A3{t} E4{t} C5{t} G5{t})`
            ));

        // odd counts: the middle tie goes opposite the stem
        it('chords-odd', async () =>
            await test(
                'tie-chords-odd',
                `\\staff {score}
                :2 (C4 E4 G4) (C4{t} E4{t} G4{t}) | (D5 F5 A5) (D5{t} F5{t} A5{t}) |
                (C4 E4 G4 B4 D5) (C4{t} E4{t} G4{t} B4{t} D5{t}) | (G4 B4 D5 F5 A5) (G4{t} B4{t} D5{t} F5{t} A5{t})`
            ));

        it('chord-partial', async () =>
            await test(
                'tie-chord-partial',
                '\\staff {score} :2 (C4 E4 G4) (C4 E4{t} G4{t}) | (D5 F5 A5) (D5{t} F5 A5)'
            ));

        it('dotted', async () =>
            await test(
                'tie-dotted',
                `\\staff {score}
                G4.4 {d} G4{t}.8 B4.4 {d} B4{t}.8 |
                (C4 E4 G4).2 {d} (C4{t} E4{t} G4{t}).4 |
                (D5 F5).2 {d} (D5{t} F5{t}).4`
            ));

        it('seconds', async () =>
            await test(
                'tie-seconds',
                '\\staff {score} :2 (C4 D4) (C4{t} D4{t}) | (F5 G5) (F5{t} G5{t}) | (E4 F4 G4) (E4{t} F4{t} G4{t})'
            ));

        it('unisons', async () =>
            await test(
                'tie-unisons',
                '\\staff {score} :2 (5.2 0.1) (5.2{t} 0.1{t}) | (2.3 7.4 0.1) (2.3{t} 7.4{t} 0.1{t})'
            ));

        it('multi-voice', async () =>
            await test(
                'tie-multi-voice',
                `\\staff {score}
                \\voice :2 E5 E5{t} | G4 G4{t} | (C5 E5) (C5{t} E5{t}) |
                \\voice :2 C4 C4{t} | F4 F4{t} | (F4 A4) (F4{t} A4{t}) |`
            ));

        it('across-bar', async () =>
            await test('tie-across-bar', '\\staff {score} :2 C4 G4 | G4{t} (C5 E5) | (C5{t} E5{t}) r'));

        it('short-squeezed', async () =>
            await test(
                'tie-short-squeezed',
                '\\staff {score} :16 C5 C5{t} D5 D5{t} E5 E5{t} F5 F5{t} G4 G4{t} A4 A4{t} B4 B4{t} C5 C5{t}',
                undefined,
                300
            ));

        // bar 1: whammy on the origin only; bar 2: whammy on origin and destination
        it('whammy', async () =>
            await test('tie-whammy', '\\staff {score tabs} :2 3.3{tb (0 -4)} -.3 | 5.2{tb (0 -4)} -.2{tb (-4 -4)}'));

        it('singles-and-chords', async () =>
            await test(
                'tie-singles-and-chords',
                '\\staff {score} :4 C4 C4{t} G4 G4{t} | (C4 E4 G4) (C4{t} E4{t} G4{t}) D5 D5{t} | :2 A5 A5{t}'
            ));
    });

    describe('score-slurs', () => {
        it('beamed-groups', async () =>
            await test(
                'slur-beamed-groups',
                `\\staff {score}
                :8 C4{slur s1} D4 E4 F4{slur s1} C5{slur s2} D5 E5 F5{slur s2} |
                :16 G4{slur s3} A4 B4 C5{slur s3} D5{slur s4} C5 B4 A4{slur s4} :4 r r`
            ));

        it('mixed-stems', async () =>
            await test(
                'slur-mixed-stems',
                `\\staff {score}
                :4 C4{slur s1} A5{slur s1} A5{slur s2} C4{slur s2} |
                E4{slur s3} G4 D5 A5{slur s3}`
            ));

        it('accidentals', async () =>
            await test(
                'slur-accidentals',
                `\\staff {score}
                :4 C#5{slur s1} D5 Eb5 F#5{slur s1} |
                Bb4{slur s2} C#4{slur s2} F#4{slur s3} Ab5{slur s3}`
            ));

        it('articulations', async () =>
            await test(
                'slur-articulations',
                `\\staff {score}
                :4 C5{slur s1 st} D5{st} E5{st} F5{slur s1 st} |
                G4{slur s2 ac} A4{ten} B4{ac} C5{slur s2 ten} |
                :8 E4{slur s3 st} F4{st} G4{st} A4{slur s3 st} C5{slur s4 ac} B4{ten} A4{ac} G4{slur s4 ten}`
            ));

        it('accents-at-ends', async () =>
            await test(
                'slur-accents-at-ends',
                `\\staff {score}
                :4 E4{slur s1 ac} F4{ac} G4 A4{slur s1 hac} |
                C5{slur s2 hac} D5{ac} E5 F5{slur s2 ac} |
                E4{slur s3 ac} F4 G4{legatoOrigin} A4{slur s3 ac} |
                C5{slur s4 st ac} D5 E5 F5{slur s4 st hac}`
            ));

        it('inner-chord-note', async () =>
            await test(
                'slur-inner-chord-note',
                '\\staff {score} :2 (C4 E4{slur s1} G4) (D4 F4{slur s1} A4) | (G4 B4{slur s2} D5) (A4 C5{slur s2} E5)'
            ));

        it('multi-voice', async () =>
            await test(
                'slur-multi-voice',
                `\\staff {score}
                \\voice :4 E5{slur s1} D5 C5 D5{slur s1} |
                \\voice :4 C4{slur s2} D4 E4 F4{slur s2} |`
            ));

        it('nested', async () =>
            await test(
                'slur-nested',
                '\\staff {score} :8 C5{slur outer} D5{slur inner1} E5 F5{slur inner1} G5 A5{slur inner2} G5{slur inner2} C5{slur outer}'
            ));

        it('over-tie', async () =>
            await test(
                'slur-over-tie',
                '\\staff {score} :4 E4{slur s1} G4 G4{t} C5{slur s1} | C5{slur s2} A4 A4{t}.2 | A4{t slur s2}.2 r.2'
            ));

        it('tuplet', async () =>
            await test(
                'slur-tuplet',
                `\\staff {score}
                :8 {tu 3} C5{slur s1} D5 E5 :4 F5{slur s1} :8 {tu 3} G4{slur s2} A4 B4{slur s2} r.4 |
                :8 {tu 3} E5{slur s3} D5 C5 :8 {tu 3} B4 A4 G4{slur s3} :2 r`
            ));

        it('beat-legato', async () =>
            await test(
                'slur-beat-legato',
                '\\staff {score tabs} :4 5.3{legatoOrigin} 7.3{legatoOrigin} 8.3 r | (5.3 5.4){legatoOrigin} (7.3 7.4) 9.2{legatoOrigin} 10.2'
            ));

        it('nested-shared-ends', async () =>
            await test(
                'slur-nested-shared-ends',
                '\\staff {score} :8 C5{slur outer slur inner1} D5 E5{slur inner1} F5 G5{slur inner2} A5 G5 C5{slur outer slur inner2}'
            ));

        it('wide-leaps', async () =>
            await test(
                'slur-wide-leaps',
                '\\staff {score} :2 F#4{slur s1} Ab5{slur s1} | :4 C5{slur s2} D5 E5 Bb5{slur s2}'
            ));

        it('off-center-peak', async () =>
            await test(
                'slur-off-center-peak',
                `\\staff {score}
                :8 C5{slur s1} A5 D5 D5 C5 D5 C5 C5{slur s1} | :8 C5{slur s2} D5 C5 C5 D5 C5 A5 C5{slur s2}`
            ));

        it('steep', async () =>
            await test(
                'slur-steep',
                '\\staff {score} :4 C4{slur s1} A5{slur s1} G5{slur s2} D4{slur s2} | :8 C4{slur s3} E4 G4 C5 E5 G5 C6 E6{slur s3}'
            ));

        it('long-phrase', async () =>
            await test(
                'slur-long-phrase',
                `\\staff {score}
                :8 E4{slur s1} G4 C5 E5 G5 E5 C5 G4 | F4 A4 C5 F5 A5 F5 C5 A4{slur s1}`
            ));
    });

    describe('forced-direction', () => {
        it('ties', async () =>
            await test(
                'forced-ties',
                `\\staff {score}
                :4 A4 A4{t up} C5 C5{- down} | :2 (C4 E4 G4) (C4{t up} E4{t up} G4{t up}) | (B5 D6) (B5{t down} D6{t down})`
            ));

        it('multi-voice', async () =>
            await test(
                'forced-multi-voice',
                '\\staff {score} \\voice :2 E5 E5{t down} | (C5 E5{slur (s1 down)}) G5{slur s1} \\voice :2 C4 C4{t up} | A4 F4'
            ));

        it('slurs', async () =>
            await test(
                'forced-slurs',
                `\\staff {score}
                :8 C5{slur (s1 down)} D5 E5 F5{slur s1} G4{slur (s2 up)} A4 B4 C5{slur s2} |
                :4 C4{slur (s3 down)} A5{slur s3} A5{slur (s4 down)} C4{slur s4}`
            ));

        it('legato', async () =>
            await test(
                'forced-legato',
                '\\staff {score tabs} :4 5.3{legatoOrigin down} 7.3 8.3 r | 3.5{legatoOrigin up} 5.5 r.2'
            ));

        it('across-system-break', async () =>
            await test(
                'forced-across-system-break',
                '\\staff {score} :2 C5 D5{slur (s1 down)} | E5 G4 | G4{t up slur s1} r',
                o => {
                    o.settings.display.barsPerRow = 1;
                }
            ));

        it('tab', async () =>
            await test('forced-tab', '\\staff {tabs} :4 5.2 -.2{t down} 5.5 -.5{t up} | 3.1 3.1{t down} r.2'));
    });

    describe('multi-system', () => {
        it('slur-two-systems', async () =>
            await test('slur-two-systems', '\\staff {score} :2 C5 D5{slur s1} | E5 F5{slur s1}', o => {
                o.settings.display.barsPerRow = 1;
            }));

        it('slur-three-systems', async () =>
            await test('slur-three-systems', '\\staff {score} :2 C5 D5{slur s1} | E5 F5 | G5 A5{slur s1}', o => {
                o.settings.display.barsPerRow = 1;
            }));

        it('tie-two-systems', async () =>
            await test('tie-two-systems', '\\staff {score} :2 C4 E5 | E5{t} (C4 G4) | (C4{t} G4{t}) r', o => {
                o.settings.display.barsPerRow = 1;
            }));

        it('tie-chain-three-systems', async () =>
            await test('tie-chain-three-systems', '\\staff {score} :1 A4 | A4{t} | A4{t}', o => {
                o.settings.display.barsPerRow = 1;
            }));

        it('tab-tie-two-systems', async () =>
            await test('tab-tie-two-systems', '\\staff {tabs} :2 5.3 7.2 | 7.2{t} 5.5 | 5.5{t} r', o => {
                o.settings.display.barsPerRow = 1;
            }));

        // the systems below one whose curves change its height on a resize move with it
        it('bars-per-row-resize', async () =>
            await test(
                'bars-per-row-resize-600',
                `\\staff {score} :4 C5 D5{slur s1} E5 F5 | G5 A5 B5 C6 | B5 A5 G5 F5{slur s1} | F5{t} E5 D5 C5 |
                :2 C6{slur s2} B5 | A5 G5{slur s2}`,
                o => {
                    o.settings.display.barsPerRow = 2;
                    o.runs.push(
                        new VisualTestRun(350, 'test-data/visual-tests/ties-and-slurs/bars-per-row-resize-350.png')
                    );
                }
            ));

        it('parchment', async () => {
            await test(
                'multi-system-parchment',
                '\\track { defaultSystemsLayout 1 } \\staff {score} :2 C5 E5{slur s1} | G5 C4 | E4 G4{t} | G4{t slur s1} r',
                o => {
                    o.settings.display.layoutMode = LayoutMode.Parchment;
                }
            );
        });

        it('display-range-outgoing', async () =>
            await test('display-range-outgoing', '\\staff {score} :2 C5 E5{slur s1} | G4 B4 | B4{t} C5{slur s1}', o => {
                o.settings.display.startBar = 1;
                o.settings.display.barCount = 2;
            }));

        it('display-range-incoming', async () =>
            await test(
                'display-range-incoming',
                '\\staff {score} :2 C5 E5{slur s1} | E5{t} G4 | B4 C5{slur s1} | D5 r',
                o => {
                    o.settings.display.startBar = 2;
                    o.settings.display.barCount = 3;
                }
            ));

        it('slur-three-systems-accidental', async () =>
            await test(
                'slur-three-systems-accidental',
                '\\staff {score} :2 C5 D5{slur s1} | E5 F5 | G5 A#5{slur s1}',
                o => {
                    o.settings.display.barsPerRow = 1;
                }
            ));
    });

    describe('tab', () => {
        it('ties', async () =>
            await test(
                'tab-ties',
                '\\staff {tabs} :4 5.3 5.3{t} 3.6 3.6{t} | (5.2 7.3) (5.2{t} 7.3{t}) 0.1 0.1{t} | (3.6 2.5 0.4) (3.6{t} 2.5{t} 0.4{t}) r.2'
            ));

        // strings 1 to 4 curve up, 5 to 7 down
        it('seven-strings', async () =>
            await test(
                'tab-seven-strings',
                `\\track \\staff {tabs} \\tuning E4 B3 G3 D3 A2 E2 B1
                :8 5.1{h} 7.1 5.2{h} 7.2 5.3{h} 7.3 5.4{h} 7.4 | 5.5{h} 7.5 5.6{h} 7.6 5.7{h} 7.7 3.4 -.4`
            ));

        // strings 1 and 2 curve up, 3 and 4 down
        it('bass', async () =>
            await test(
                'tab-bass',
                `\\track \\staff {tabs} \\tuning G2 D2 A1 E1
                :8 3.1{h} 5.1 3.2{h} 5.2 3.3{h} 5.3 3.4{h} 5.4 | :4 3.1 -.1 3.2 -.2 | 3.3 -.3 3.4 -.4`
            ));

        it('ties-not-primary', async () =>
            await test(
                'tab-ties-not-primary',
                '\\staff {score tabs} :4 5.3 5.3{t} 3.6 3.6{t} | (5.2 7.3) (5.2{t} 7.3{t}) r.2'
            ));

        // tab and numbered draw effect slurs only, note slurs stay in standard notation
        it('note-slurs', async () =>
            await test(
                'tab-numbered-note-slurs',
                '\\staff {score numbered tabs} :4 5.3{slur s1} 7.3 8.3 5.2{slur s1} | 3.6{slur s2} 5.6 7.5 5.5{slur s2}'
            ));

        it('left-hand-tap', async () =>
            await test('left-hand-tap', '\\staff {score tabs} :4 5.3 7.3{lht} 5.3 r | 12.1{lht} 8.1 5.1 5.4{lht}'));

        it('hopo-chain-two-systems', async () =>
            await test(
                'tab-hopo-chain-two-systems',
                '\\staff {score tabs} :4 r r 5.3{h} 7.3{h} | 8.3{h} 7.3{h} 5.3 r',
                o => {
                    o.settings.display.barsPerRow = 1;
                }
            ));
    });

    describe('numbered', () => {
        it('ties', async () =>
            await test(
                'numbered-ties',
                '\\staff {numbered} :4 C4 C4{t} E5 E5{t} | :2 G4 G4{t} | :4 A3 {d} A3{t}.8 r.2'
            ));

        it('effect-slurs', async () =>
            await test(
                'numbered-effect-slurs',
                '\\staff {numbered tabs} :4 5.3{h} 7.3{h} 5.3 r | :8 5.3{h} 7.3{h} 8.3{sl} 10.3 :4 (5.3{h} 5.4{h}) (7.3 7.4)'
            ));

        it('multi-voice-ties', async () =>
            await test(
                'numbered-multi-voice-ties',
                `\\staff {numbered}
                \\voice :2 E5 E5{t} | G4 G4{t} |
                \\voice :2 C4 C4{t} | F4 F4{t} |`
            ));

        it('left-hand-tap', async () =>
            await test('numbered-left-hand-tap', '\\staff {numbered tabs} :4 5.3 7.3{lht} 5.3 r'));
    });

    describe('slash', () => {
        it('ties', async () =>
            await test(
                'slash-ties',
                '\\staff {slash} :4 (C4 E4) (C4{t} E4{t}) G4 G4{t} | :2 (C4 E4 G4) (C4{t} E4{t} G4{t})'
            ));
    });

    describe('tied-bends', () => {
        const tex = '\\staff {score numbered tabs} :2 3.3{b (0 4)} -.3 | 5.2{b (0 2)} -.2{b (2 0)}';
        it('extend-on', async () =>
            await test('tied-bend-extend-on', tex, o => {
                o.settings.notation.extendBendArrowsOnTiedNotes = true;
            }));
        it('extend-off', async () =>
            await test('tied-bend-extend-off', tex, o => {
                o.settings.notation.extendBendArrowsOnTiedNotes = false;
            }));
    });

    describe('grand-staff', () => {
        it('slurs-and-ties', async () =>
            await test(
                'grand-staff-slurs-and-ties',
                `\\track "Piano" { instrument piano }
                \\staff {score}
                :4 C5{slur s1} D5 E5 F5{slur s1} | :2 G5 G5{t} |
                \\staff {score} \\clef F4
                :2 C3 C3{t} | :4 G2{slur s2} A2 B2 C3{slur s2} |`
            ));
    });
});

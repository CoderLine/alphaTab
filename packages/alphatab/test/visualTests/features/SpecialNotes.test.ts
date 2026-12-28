import { describe, it } from 'vitest';
import { TabRhythmMode } from '@coderline/alphatab/NotationSettings';
import { VisualTestHelper, VisualTestOptions, VisualTestRun } from 'test/visualTests/VisualTestHelper';

describe('SpecialNotesTests', () => {
    it('tied-notes', async () => {
        await VisualTestHelper.runVisualTest('special-notes/tied-notes.gp');
    });

    it('grace-notes', async () => {
        await VisualTestHelper.runVisualTest('special-notes/grace-notes.gp');
    });

    it('grace-notes-advanced', async () => {
        await VisualTestHelper.runVisualTest('special-notes/grace-notes-advanced.gp', undefined, o => {
            o.tracks = [0, 1];
        });
    });

    it('grace-resize', async () => {
        // grace resize regression: we have the repeating issue that
        // grace notes flick around to wrong positions during resizes
        // due to wrong size registrations. (#604)
        const options = await VisualTestOptions.file('special-notes/grace-notes-advanced.gp', [
            new VisualTestRun(1300, 'test-data/visual-tests/special-notes/grace-notes-advanced-1300.png'),
            new VisualTestRun(1300, 'test-data/visual-tests/special-notes/grace-notes-advanced-1300-2.png'),
            new VisualTestRun(800, 'test-data/visual-tests/special-notes/grace-notes-advanced-800.png')
        ]);
        options.tracks = [0, 1];
        await VisualTestHelper.runVisualTestFull(options);
    });

    it('grace-alignment', async () => {
        await VisualTestHelper.runVisualTest('special-notes/grace-notes-alignment.gp', undefined, o => {
            o.tracks = [0, 1];
        });
    });

    it('cue-size', async () => {
        // bar 1: equal durations take equal space at both sizes; bar 5: full and cue beats are beamed separately
        await VisualTestHelper.runVisualTestTex(
            `
            \\track "Sizes"
                \\staff {score tabs slash numbered}
                :8 2.2 3.3 2.2 3.3 2.2 {size cue} 3.3 {size cue} 2.2 {size cue} 3.3 {size cue} |
                2.2.4 {d} 4.4.8 2.2.4 {d size cue} 4.4.8 {size cue} |
                (2.2 3.3 4.4).4 (2.2 3.3 4.4).4 {size cue} (1.1 2.2).2 {size cue} |
                r.4 r.4 {size cue} 2.2.8 2.2.8 {size cue} r.8 {size cue} 2.2.16 {size cue} 2.2.16 {size cue} |
                :16 2.2 3.3 2.2 {size cue} 3.3 {size cue} 2.2 3.3 2.2 3.3 :2 2.2 |
                2.2 {gr} 3.3.4 2.2 {gr size full} 3.3.4 2.2 {gr} 2.2 {gr} 3.3.4 {size cue} 2.2 {gr size full} 3.3.4 {size cue}
            \\track "Voices"
                \\staff {score tabs slash numbered}
                \\voice
                :4 5.2 3.2 5.2 r | r 7.1 r.2
                \\voice
                :8 0.4 {size cue} 2.4 {size cue} 3.4 {size cue} 2.4 {size cue} :4 0.5 {size cue} r {size cue} |
                :4 r 0.5 {size cue} r.2
            `,
            'test-data/visual-tests/special-notes/cue-size.png',
            undefined,
            o => {
                o.tracks = [0, 1];
                o.settings.notation.rhythmMode = TabRhythmMode.ShowWithBeams;
            }
        );
    });

    it('dead-notes', async () => {
        await VisualTestHelper.runVisualTest('special-notes/dead-notes.gp');
    });

    it('ghost-notes', async () => {
        await VisualTestHelper.runVisualTest('special-notes/ghost-notes.gp');
    });

    it('beaming-mode', async () => {
        await VisualTestHelper.runVisualTest('special-notes/beaming-mode.gp');
    });

    it('beaming-anacrusis', async () => {
        // the pick-up forms the end of a full bar: first eighth is the offbeat of beat 1, the others form beat 2
        await VisualTestHelper.runVisualTestTex(
            `
            \\ts 2 4
            \\ac C4.8 D4.8 E4.8 |
            F4.4 G4.4 |
            A4.8 B4.8 C5.8 D5.8 |
            C4.2
            `,
            'test-data/visual-tests/special-notes/beaming-anacrusis.png'
        );
    });

    it('full-bar-notes-rests', async () => {
        await VisualTestHelper.runVisualTestTex(
            `
                C4 {slur s1} | C4 {slur s1} .1 | r.4 | r.1
                \\ts(3 8) C4{slur S2}.4 {d} | C4 {slur S2} |
                \\ts(4 4) C4{gr} C4.1
            `,
            'test-data/visual-tests/special-notes/full-bar-notes-rests.png'
        );
    });

    it('full-bar-notes-pickup', async () => {
        // the pick-up quarter is a single beat spanning its (shortened) bar but is not a full-bar note
        await VisualTestHelper.runVisualTestTex(
            `
                \\ac C4.4 | C4.1 | r.1 | D4.4
            `,
            'test-data/visual-tests/special-notes/full-bar-notes-pickup.png'
        );
    });

    describe('full-bar-centering', () => {
        const fullBarNotesRests = `
            C4 {slur s1} | C4 {slur s1} .1 | r.4 | r.1
            \\ts(3 8) C4{slur S2}.4 {d} | C4 {slur S2} |
            \\ts(4 4) C4{gr} C4.1
        `;

        it('notes-and-rests', async () => {
            await VisualTestHelper.runVisualTestTex(
                `\\fullBarCenteringMode notesAndRests . ${fullBarNotesRests}`,
                'test-data/visual-tests/special-notes/full-bar-centering-notes-and-rests.png'
            );
        });

        it('none', async () => {
            await VisualTestHelper.runVisualTestTex(
                `\\fullBarCenteringMode none . ${fullBarNotesRests}`,
                'test-data/visual-tests/special-notes/full-bar-centering-none.png'
            );
        });

        it('rests-multi-staff', async () => {
            // bar rests are centered while the other staff plays, whole notes stay at the start
            await VisualTestHelper.runVisualTestTex(
                `
                \\track "Flute"
                    \\staff { score }
                    C5.1 | C5.1 | r.1
                \\track "Oboe"
                    \\staff { score }
                    r.1 | :4 C4 r :2 r | :4 C4 D4 E4 F4
                `,
                'test-data/visual-tests/special-notes/full-bar-centering-rests-multi-staff.png',
                undefined,
                o => {
                    o.tracks = [0, 1];
                }
            );
        });

        it('rests-multi-voice', async () => {
            await VisualTestHelper.runVisualTestTex(
                `
                \\track "Piano"
                    \\staff { score }
                    \\voice :4 C5 D5 E5 F5 | r.1
                    \\voice r.1 | :2 C4 D4
                `,
                'test-data/visual-tests/special-notes/full-bar-centering-rests-multi-voice.png'
            );
        });

        it('tailored-rest', async () => {
            // a dotted half rest is aligned like its note value, a whole rest fills the bar in any time signature
            await VisualTestHelper.runVisualTestTex(
                `
                \\track "Piano"
                    \\staff { score }
                    \\ts (3 4) r.2{d} | r.1 | C4.2{d} | r.1
                `,
                'test-data/visual-tests/special-notes/full-bar-centering-tailored-rest.png'
            );
        });

        it('rests-mixed', async () => {
            // every voice of every track holds a single full-bar note or rest: only the rests are centered,
            // in the two voices of track 1 and across tracks 2 and 3
            await VisualTestHelper.runVisualTestTex(
                `
                \\track "Voices"
                    \\staff { score }
                    \\voice C5.1 | r.1
                    \\voice r.1 | C4.1
                \\track "Track 2"
                    \\staff { score }
                    C4.1 | r.1
                \\track "Track 3"
                    \\staff { score }
                    r.1 | C4.1
                `,
                'test-data/visual-tests/special-notes/full-bar-centering-rests-mixed.png',
                undefined,
                o => {
                    o.tracks = [0, 1, 2];
                }
            );
        });
    });
});

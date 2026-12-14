import { describe, it } from 'vitest';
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

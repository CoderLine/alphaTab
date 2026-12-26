/** @target web */
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';
import { VisualTestHelper } from '../visualTests/VisualTestHelper';

// Grace notes without a following beat in their voice stand right before the bar line, or before the beats which other
// voices and staves have at their time.
describe('GraceNotePlacement', () => {
    interface Placement {
        /** The right edges of the bars. */
        barEnds: number[];
        /** The right edges of the last grace notehead of each voice. */
        graceEnds: number[];
        /** The left edges of the first grace notehead of each voice. */
        graceStarts: number[];
        /** The edges of the noteheads which are no grace notes. */
        noteStarts: number[];
        noteEnds: number[];
    }

    /** The noteheads of the first bar. */
    async function place(
        tex: string,
        width: number = 600,
        notationMode: NotationMode = NotationMode.GuitarPro
    ): Promise<Placement> {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.core.engine = 'svg';
        settings.core.includeNoteBounds = true;
        settings.notation.notationMode = notationMode;
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.error.on(e => {
            throw e;
        });
        renderer.width = width;
        renderer.renderScore(
            score,
            score.tracks.map(t => t.index)
        );

        const placement: Placement = { barEnds: [], graceEnds: [], graceStarts: [], noteStarts: [], noteEnds: [] };
        for (const bar of renderer.boundsLookup!.staffSystems[0].bars[0].bars) {
            placement.barEnds.push(bar.visualBounds.x + bar.visualBounds.w);
            for (const beat of bar.beats) {
                const head = beat.notes![0].noteHeadBounds;
                if (beat.beat.graceType === GraceType.None) {
                    placement.noteStarts.push(head.x);
                    placement.noteEnds.push(head.x + head.w);
                } else {
                    if (beat.beat.graceIndex === 0) {
                        placement.graceStarts.push(head.x);
                    }
                    if (beat.beat.graceIndex === beat.beat.graceGroup!.beats.length - 1) {
                        placement.graceEnds.push(head.x + head.w);
                    }
                }
            }
        }
        return placement;
    }

    /** Expects all grace groups at the same small distance before the bar line, behind all other notes. */
    function expectAtBarLine(placement: Placement, groups: number): void {
        expect(placement.graceEnds.length).toBe(groups);
        for (const end of placement.graceEnds) {
            expect(placement.barEnds[0] - end).toBeGreaterThan(0);
            expect(placement.barEnds[0] - end).toBeLessThan(15);
            expect(end).toBeCloseTo(placement.graceEnds[0], 3);
        }
        expect(Math.min(...placement.graceStarts)).toBeGreaterThan(Math.max(...placement.noteEnds));
    }

    it('one-voice', async () => {
        expectAtBarLine(await place('C5.2 C5.2 D5 {gr} E5 {gr} | C5.1'), 1);
    });

    it('other-voice-with-later-notes', async () => {
        expectAtBarLine(await place('\\voice C5.2 C5.2 D5 {gr} E5 {gr} | C5.1 \\voice C4.4 C4.4 C4.4 C4.4 | C4.1'), 1);
    });

    it('two-voices-with-groups', async () => {
        expectAtBarLine(await place('\\voice C5.1 D5 {gr} E5 {gr} | C5.1 \\voice C4.2 C4.2 D4 {gr} E4 {gr} | C4.1'), 2);
    });

    it('two-tracks-with-groups', async () => {
        const tracks = (first: string, second: string) =>
            `\\track "A" \\staff {score} ${first} | C5.1 \\track "B" \\staff {score} ${second} | C4.1`;
        const one = await place(tracks('C5.1 D5 {gr} E5 {gr}', 'C4.1'));
        const two = await place(tracks('C5.1 D5 {gr} E5 {gr}', 'C4.1 D4 {gr} E4 {gr}'));
        expectAtBarLine(one, 1);
        expectAtBarLine(two, 2);
        // a second group shares the room of the first one
        expect(two.barEnds[0]).toBeCloseTo(one.barEnds[0], 3);
    });

    it('justified-systems', async () => {
        const tex = 'C5.2 C5.2 D5 {gr} E5 {gr} | C5.1 | C5.1 | C5.1 | C5.1 | C5.1 | C5.1';
        const wide = await place(tex, 900);
        const narrow = await place(tex, 400);
        expectAtBarLine(wide, 1);
        expectAtBarLine(narrow, 1);
        expect(wide.barEnds[0]).not.toBeCloseTo(narrow.barEnds[0], 0);
        expect(wide.barEnds[0] - wide.graceEnds[0]).toBeCloseTo(narrow.barEnds[0] - narrow.graceEnds[0], 3);
    });

    it('before-a-note-of-another-voice', async () => {
        const placement = await place('\\voice C5.2 D5 {gr} E5 {gr} | C5.1 \\voice C4.2 C4.2 | C4.1');
        const lastNote = Math.max(...placement.noteStarts);
        expect(lastNote - placement.graceEnds[0]).toBeGreaterThan(0);
        expect(lastNote - placement.graceEnds[0]).toBeLessThan(15);
    });

    it('simultaneous-grace-notes-stand-above-each-other', async () => {
        const pair = 'D5.16 {gr} E5.16 {gr}';
        const aligned = [
            // the last ones of groups with a flag, with beams and without both, inside and at the start of a bar
            [`C5.2 D5.16 {gr} C5.2`, `C5.2 ${pair} C5.2`],
            [`C5.2 D5.16 {gr} C5.2`, `C5.2 D5.4 {gr} C5.2`],
            [`D5.16 {gr} C5.2 C5.2`, `${pair} C5.2 C5.2`],
            // all of groups of equal size
            [`C5.2 ${pair} C5.2`, `C5.2 D5.16 {gr} F#5.16 {gr} C5.2`]
        ];
        for (const [first, second] of aligned) {
            const staves = await place(`\\track "A" \\staff {score} ${first} \\track "B" \\staff {score} ${second}`);
            const voices = await place(`\\staff {score} \\voice ${first} \\voice ${second}`);
            for (const placement of [staves, voices]) {
                expect(placement.graceEnds.length).toBe(2);
                expect(placement.graceEnds[1]).toBeCloseTo(placement.graceEnds[0], 3);
            }
        }
        const [first, second] = aligned[3];
        const equal = await place(`\\track "A" \\staff {score} ${first} \\track "B" \\staff {score} ${second}`);
        expect(equal.graceStarts[1]).toBeCloseTo(equal.graceStarts[0], 3);

        // the space at the start of the bar does not come between the grace notes of the longer group
        const alone = await place(`${pair} C5.2 C5.2`);
        const start = await place(
            `\\track "A" \\staff {score} D5.16 {gr} C5.2 C5.2 \\track "B" \\staff {score} ${pair} C5.2 C5.2`
        );
        expect(start.graceEnds[1] - start.graceStarts[1]).toBeCloseTo(alone.graceEnds[0] - alone.graceStarts[0], 3);
    });

    it('space-between-the-last-grace-note-and-its-main-note', async () => {
        for (const staves of ['tabs', 'numbered']) {
            for (const graces of ['3.1 {gr}', '3.1 {gr} 5.1 {gr}']) {
                const placement = await place(`\\staff {${staves}} 1.1.2 ${graces} 7.1.2`);
                expect(placement.noteStarts[1] - placement.graceEnds[0]).toBeGreaterThan(3);
            }
        }
        // the flag of a single grace note stands between the heads, beams do not
        const flag = await place('C5.2 C5 {gr} C5.2');
        const beams = await place('C5.2 C5 {gr} C5 {gr} C5.2');
        const difference = flag.noteStarts[1] - flag.graceEnds[0] - (beams.noteStarts[1] - beams.graceEnds[0]);
        expect(difference).toBeGreaterThan(3);
    });

    it('equal-durations-keep-equal-distances', async () => {
        // a bar at its natural width, and one stretched to fill the system; bars end on full pixels
        for (const nextBars of ['', ' | 1.1.1 | 1.1.1 | 1.1.1 | 1.1.1 | 1.1.1 | 1.1.1 | 1.1.1']) {
            for (const staves of ['score', 'tabs', 'score tabs']) {
                const quarters = (graces: string) =>
                    place(`\\staff {${staves}} 1.1.4 ${graces} 3.1.4 5.1.4 7.1.4${nextBars}`);
                const plain = await quarters('');
                for (const graces of ['3.1 {gr}', '3.1.16 {gr} 5.1.16 {gr} 3.1.16 {gr} 5.1.16 {gr}']) {
                    const x = (await quarters(graces)).noteStarts;
                    expect(x[1] - x[0]).toBeGreaterThan(plain.noteStarts[1] - plain.noteStarts[0] - 0.01);
                    expect(x[2] - x[1]).toBeCloseTo(x[1] - x[0], 0);
                    expect(x[3] - x[2]).toBeCloseTo(x[1] - x[0], 0);
                }
            }
        }
    });

    it('free-space-before-a-grace-note-is-used-first', async () => {
        const placement = await place('C5.2 C5 {gr} C5.2');
        const without = await place('C5.2 C5.2');
        expect(placement.barEnds[0]).toBeCloseTo(without.barEnds[0], 3);
        expect(placement.noteStarts[1]).toBeCloseTo(without.noteStarts[1], 3);
    });

    it('bent-grace-note-before-another-one', async () => {
        // the label of the bend needs room behind the first grace note only
        for (const staves of ['score tabs', 'tabs']) {
            const placement = await place(`\\staff {${staves}} 1.4.2 5.4 {b (0 4)} {gr} 6.4 {gr} 7.4.2`);
            for (let i = 0; i < placement.graceStarts.length; i++) {
                expect(placement.graceStarts[i]).toBeGreaterThan(placement.noteEnds[i * 2]);
                expect(placement.graceEnds[i]).toBeLessThan(placement.noteStarts[i * 2 + 1]);
            }
        }
    });

    it('bend-of-the-last-grace-note-in-the-songbook', async () => {
        const placement = await place('1.4.2 7.4.2 5.4 {b (0 4)} {gr} | 1.4.1', 600, NotationMode.SongBook);
        expect(placement.barEnds[0] - placement.graceEnds[0]).toBeLessThan(40);
        expect(placement.graceStarts[0]).toBeGreaterThan(placement.noteEnds[1]);
    });

    it('bends-in-the-songbook', async () => {
        // the grace notes with the note a bend adds behind each bent one, all in the order they are played
        const bent = '6.4 {b (0 4)} {gr}';
        for (const graces of [
            bent,
            `5.4 {gr} ${bent}`,
            `${bent} 5.4 {gr}`,
            `5.4 {gr} ${bent} 5.4 {gr}`,
            `${bent} ${bent}`
        ]) {
            const placement = await place(`1.4.2 ${graces} 7.4.2 | 1.4.1`, 600, NotationMode.SongBook);
            expect(placement.graceStarts[0]).toBeGreaterThan(placement.noteEnds[0]);
            expect(placement.graceEnds[0]).toBeGreaterThan(placement.graceStarts[0]);
            expect(placement.graceEnds[0]).toBeLessThan(placement.noteStarts[1]);
        }
    });

    /** The drawn first bar. */
    async function firstBar(tex: string): Promise<LineBarRenderer> {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        const renderer = new ScoreRenderer(settings);
        renderer.error.on(e => {
            throw e;
        });
        renderer.width = 600;
        renderer.renderScore(ScoreLoader.loadAlphaTex(tex, settings), [0]);
        return renderer.layout!.systems[0].allStaves[0].barRenderers[0] as LineBarRenderer;
    }

    /**
     * The smallest distance between the inner one of the two beams over the voice and the grace notes and rests under
     * them. The notes of the voice have the same height, so its beams are horizontal.
     */
    async function distanceToBeams(tex: string, voiceIndex: number = 0): Promise<number> {
        const bar = await firstBar(tex);
        const beats = bar.bar.voices[voiceIndex].beats;
        const side = bar.getBeatDirection(beats[0]) === BeamDirection.Up ? 1 : -1;
        const beams = bar.getBeamsHeightForCount(2, 1) - bar.smuflMetrics.beamSpacing;
        const inner = bar.getStemTipY(beats[0]) + side * beams;
        let distance = Number.POSITIVE_INFINITY;
        for (const beat of beats) {
            if (beat.isRest || beat.graceType !== GraceType.None) {
                const box = bar.getBeatContainer(beat)!;
                const edge = side > 0 ? box.getBoundingBoxTop() : box.getBoundingBoxBottom();
                distance = Math.min(distance, side * (edge - inner));
            }
            if (beat.graceType !== GraceType.None) {
                distance = Math.min(distance, side * (bar.getStemTipY(beat) - inner));
            }
        }
        return distance;
    }

    it('beams-stay-clear-of-grace-notes', async () => {
        for (const under of ['A5 {gr}', 'E5.16 {gr} F5.16 {gr}', 'A5 {gr} r.16', 'r.16 A5 {gr}']) {
            expect(await distanceToBeams(`\\staff {score} F4.16 ${under} F4.16`)).toBeGreaterThan(0);
        }
        expect(await distanceToBeams('\\staff {score} D5.16 E5.16 F4 {gr} F5.16 D5.16')).toBeGreaterThan(0);
        const voices =
            '\\staff {score} \\voice F5.16 A5.16 {gr} B5.16 {gr} F5.16 \\voice F5.16 C4.16 {gr} D4.16 {gr} F5.16';
        expect(await distanceToBeams(voices, 0)).toBeGreaterThan(0);
        expect(await distanceToBeams(voices, 1)).toBeGreaterThan(0);
    });

    it('beams-ignore-grace-notes-without-stems', async () => {
        const beamY = async (graces: string) => {
            const bar = await firstBar(`\\staff {tabs} 3.1.16 ${graces} 3.1.16`);
            return bar.getStemTipY(bar.bar.voices[0].beats[0]);
        };
        expect(await beamY('3.6.16 {gr}')).toBe(await beamY(''));
    });
});

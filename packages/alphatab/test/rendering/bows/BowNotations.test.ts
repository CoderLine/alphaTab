import type { Note } from '@coderline/alphatab/model/Note';
import { NoteXPosition, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { type Bow, BowEnd, BowKind } from '@coderline/alphatab/rendering/bows/Bow';
import { BowEnds } from '@coderline/alphatab/rendering/bows/BowEnds';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import type { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('BowNotationsTests', () => {
    async function render(
        tex: string,
        barsPerRow: number,
        forced: BeamDirection | null = null
    ): Promise<ScoreRenderer> {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.display.barsPerRow = barsPerRow;
        const score = await VisualTestHelper.loadTex(tex, settings);
        if (forced !== null) {
            // every direction the model can carry, on every note and beat
            for (const beat of score.tracks[0].staves[0].bars[0].voices[0].beats) {
                beat.legatoDirection = forced;
                for (const note of beat.notes) {
                    note.slurDirection = forced;
                    note.tieDirection = forced;
                }
            }
        }
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(score, [0]);
        return renderer;
    }

    function bowsOf(staff: RenderStaff): Bow[] {
        const bows: Bow[] = [];
        for (const r of staff.barRenderers) {
            const groups = r.bowGroupsOrNull;
            if (groups) {
                for (const list of groups) {
                    for (const b of list) {
                        bows.push(b);
                    }
                }
            }
        }
        return bows;
    }

    function firstStaff(renderer: ScoreRenderer, system: number): RenderStaff {
        return renderer.layout!.systems[system].allStaves[0];
    }

    it('tab-ties-curve-by-string-half', async () => {
        // strings 1 to 3 of six curve up, 4 to 6 down
        const renderer = await render('\\staff {tabs} :8 5.1 5.1{t} 5.3 5.3{t} 5.4 5.4{t} 5.6 5.6{t}', -1);
        const bows = bowsOf(firstStaff(renderer, 0));
        expect(bows.map(b => b.up)).toEqual([true, true, false, false]);
    });

    it('outer-tab-ties-to-a-number-not-drawn-are-horizontal', async () => {
        // the tied numbers are not written; each end lies where the number's edge would
        const renderer = await render('\\staff {tabs} :4 5.1 5.1{t} 5.3 5.3{t} 3.5 3.5{t} 2.6 2.6{t}', -1);
        const bows = bowsOf(firstStaff(renderer, 0));
        expect(bows.length).toBe(4);
        for (const b of bows) {
            const o = b.pieces[0].outline;
            expect((o[7] + o[15]) / 2).toBeCloseTo((o[1] + o[9]) / 2, 6);
        }
    });

    /** The directions of the tab ties per voice, `up` or `down`. */
    async function tabTies(voices: string[]): Promise<string> {
        const renderer = await render(`\\staff {tabs} \\voice ${voices.join(' \\voice ')}`, -1);
        const bows = bowsOf(firstStaff(renderer, 0));
        const directions = voices.map(_ => '-');
        for (const bow of bows) {
            directions[bow.startBeat.voice.index] = bow.up ? 'up' : 'down';
        }
        return directions.join(' ');
    }

    it('tab-ties-of-several-voices-curve-to-the-outside', async () => {
        expect(await tabTies([':2 5.1 5.1{t}', ':2 5.6 5.6{t}'])).toBe('up down');
        // also when the first voice is the lower one
        expect(await tabTies([':2 5.6 5.6{t}', ':2 5.1 5.1{t}'])).toBe('down up');
        expect(await tabTies([':1 3.1', ':1 3.6', ':2 5.3 5.3{t}'])).toBe('- - up');
        // the stems of the notation do not count
        expect(await tabTies([':2 5.1 {beam down} 5.1{t} {beam down}', ':2 5.6 {beam up} 5.6{t} {beam up}'])).toBe(
            'up down'
        );
    });

    it('tab-ties-turn-away-from-a-number-of-another-voice', async () => {
        expect(await tabTies([':2 5.1 5.1{t}', ':2 5.2 5.2{t}'])).toBe('up down');
        expect(await tabTies([':2 5.5 5.5{t}', ':2 5.6 5.6{t}'])).toBe('up down');
        // a number only at the end of the tie
        expect(await tabTies([':2 5.4 5.4{t}', ':2 r 5.5'])).toBe('up -');
        // a number of the same time on a string further away
        expect(await tabTies([':2 5.4 5.4{t}', ':2 5.6 r'])).toBe('down -');
    });

    it('tab-ties-of-a-chord-turn-together', async () => {
        const renderer = await render('\\staff {tabs} \\voice :2 (5.2 5.3) (5.2{t} 5.3{t}) \\voice :2 5.1 r', -1);
        expect(bowsOf(firstStaff(renderer, 0)).map(b => b.up)).toEqual([false, false]);
    });

    it('tab-chord-tie-with-a-fret-number-beyond-runs-beside-the-numbers', async () => {
        const renderer = await render('\\staff {tabs} :4 (5.2 7.3) (5.2{t} 7.3{t}) r.2', -1);
        const bows = bowsOf(firstStaff(renderer, 0));
        expect(bows.length).toBe(2);
        const outer = bows.filter(b => b.startNote!.fret === 5)[0];
        const inner = bows.filter(b => b.startNote!.fret === 7)[0];
        expect(outer.up && inner.up).toBe(true);
        const start = inner.startContainer!;
        expect(start.isOuterHead(outer.startNote!, true)).toBe(true);
        expect(start.isOuterHead(inner.startNote!, true)).toBe(false);
        // the inner tie starts after the column of fret numbers
        const o = inner.pieces[0].outline;
        expect((o[0] + o[8]) / 2).toBeGreaterThan(
            BowEnds.originX(start) + start.getNoteX(inner.startNote!, NoteXPosition.Right) - start.onNotes.x
        );
    });

    it('tab-effect-slurs-one-per-side-between-the-outermost-notes-to-the-furthest-destination', async () => {
        // strings 1 and 3 lie on the upper side, 4 and 6 on the lower one; string 1 hammers on twice, string 3 once
        const renderer = await render(
            '\\staff {tabs} :8 (5.1{h} 5.3{h} 5.4{h} 5.6{h}) (7.1{h} 7.3 7.4 7.6) (8.1 5.3 5.4 5.6) r r.2',
            -1
        );
        const bows = bowsOf(firstStaff(renderer, 0)).filter(b => b.kind === BowKind.Slur);
        expect(bows.length).toBe(2);
        const up = bows.filter(b => b.up)[0];
        const down = bows.filter(b => !b.up)[0];
        // the tex string 1 is the highest string, internal string 6
        expect([up.startNote!.string, up.endNote!.string, up.endBeat.index]).toEqual([6, 6, 2]);
        expect([down.startNote!.string, down.endNote!.string, down.endBeat.index]).toEqual([1, 1, 1]);
    });

    it('tab-ties-only-on-the-cascade-primary-staff', async () => {
        const renderer = await render('\\staff {score tabs} :4 5.3 5.3{t} r.2', -1);
        const system = renderer.layout!.systems[0];
        expect(bowsOf(system.allStaves[0]).length).toBe(1);
        expect(bowsOf(system.allStaves[1]).length).toBe(0);
    });

    it('slash-ties-connect-only-notes-of-the-first-voice', async () => {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.display.barsPerRow = 1;
        const score = await VisualTestHelper.loadTex(
            `\\staff {slash}
            \\voice (C4 E4).4 (C4{t} E4).4 r.2 | C4.1 | C4.1 | C4.1
            \\voice r.4 C5.4 G4.4 G4.4 | r.1 | C5.1 | r.1`,
            settings
        );
        const bars = score.tracks[0].staves[0].bars;
        const link = (from: Note, to: Note): void => {
            from.tieDestination = to;
            to.tieOrigin = from;
            to.isTieDestination = true;
        };
        const upper = bars[0].voices[0].beats;
        const lower = bars[0].voices[1].beats;
        // in the bar from the first to the second voice and back, then across bars in both directions
        link(upper[0].notes[1], lower[1].notes[0]);
        link(bars[1].voices[0].beats[0].notes[0], bars[2].voices[1].beats[0].notes[0]);
        link(bars[2].voices[1].beats[0].notes[0], bars[3].voices[0].beats[0].notes[0]);

        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(score, [0]);
        const systems = renderer.layout!.systems;
        const first = bowsOf(systems[0].allStaves[0]);
        expect(first.length).toBe(1);
        expect(first[0].startNote).toBe(upper[0].notes[0]);
        for (const system of systems) {
            expect(system.allStaves[0].openBows.length).toBe(0);
        }

        // rendering from the last bar meets only the tie from the bar before
        settings.display.startBar = 4;
        renderer.updateSettings(settings);
        renderer.renderScore(score, [0]);
        expect(bowsOf(renderer.layout!.systems[0].allStaves[0]).length).toBe(0);
    });

    it('numbered-chord-ties-stand-each-over-its-own-number', async () => {
        const renderer = await render('\\staff {numbered} (C4 E4 G4).2 (C4{t} E4{t} G4{t}).2', -1);
        const bows = bowsOf(firstStaff(renderer, 0));
        expect(bows.length).toBe(3);
        const start = bows[0].startContainer as BeatContainerGlyph;
        const beat = start.beat;
        const lowest = beat.notes[0];
        const middle = beat.notes[1];
        for (const b of bows) {
            expect(b.up).toBe(true);
            expect(start.isOuterHead(b.startNote!, true)).toBe(true);
            // the whole tie lies above the top of its own number
            expect(b.pieces[0].bottom).toBeLessThan(start.y + start.getNoteY(b.startNote!, NoteYPosition.Top));
        }
        // the tie of the lowest number lies in the gap below the next number up
        const low = bows.filter(b => b.startNote === lowest)[0];
        expect(low.pieces[0].top).toBeGreaterThan(start.y + start.getNoteY(middle, NoteYPosition.Bottom));
    });

    it('numbered-tied-bends-draw-a-level-tie-the-bend-glyphs-carry-it-in-score-and-tab', async () => {
        const renderer = await render(
            '\\staff {score numbered tabs} :2 3.3{b (0 4)} -.3 | 5.2{b (0 2)} -.2{b (2 0)}',
            -1
        );
        const staves = renderer.layout!.systems[0].allStaves;
        const ties = (staff: RenderStaff) => bowsOf(staff).filter(b => b.kind === BowKind.Tie);
        expect(ties(staves[0]).length).toBe(0);
        expect(ties(staves[2]).length).toBe(0);
        const numbered = ties(staves[1]);
        expect(numbered.length).toBe(2);
        for (const b of numbered) {
            expect(b.up).toBe(true);
            const o = b.pieces[0].outline;
            expect(o[1]).toBeCloseTo(o[7], 6);
        }
    });

    it('slash-tied-bends-draw-a-plain-tie', async () => {
        // slash draws no bend glyph to carry the held note (T1)
        const renderer = await render('\\staff {slash} :2 3.3{b (0 4)} -.3 | 5.2{b (0 2)} -.2{b (2 0)}', -1);
        const ties = bowsOf(firstStaff(renderer, 0)).filter(b => b.kind === BowKind.Tie);
        expect(ties.length).toBe(2);
    });

    it('numbered-rows-keep-room-for-a-slur-passing-over-a-system', async () => {
        // one bar per system: the second voice's slur starts on the first system, passes the second and ends on the
        // third; its row keeps the arc room on every system, also where no slur end lies
        const renderer = await render(
            '\\track \\staff {numbered} \\voice :8 C5 D5 E5 F5 G5 A5 B5 C6 | C5 D5 E5 F5 G5 A5 B5 C6 | ' +
                'C5 D5 E5 F5 G5 A5 B5 C6 \\voice :4 C4{slur s} D4 E4 F4 | :8 G4 A4 B4 C5 G4 A4 B4 C5 | :4 E4 F4 G4 C4{slur s}',
            1
        );
        const distances: number[] = [];
        for (let i = 0; i < 3; i++) {
            const r = firstStaff(renderer, i).barRenderers[0];
            const upper = r.bar.voices[0].beats[0].notes[0];
            const lower = r.bar.voices[1].beats[0].notes[0];
            distances.push(r.getNoteY(lower, NoteYPosition.Center) - r.getNoteY(upper, NoteYPosition.Center));
        }
        expect(firstStaff(renderer, 1).passingBows.length).toBe(1);
        expect(distances[1]).toBeGreaterThanOrEqual(distances[0] - 1e-6);
    });

    it('slash-draws-one-tie-per-beat-below', async () => {
        const renderer = await render('\\staff {slash} :2 (C4 E4) (C4{t} E4{t})', -1);
        const bows = bowsOf(firstStaff(renderer, 0));
        expect(bows.length).toBe(1);
        expect(bows[0].up).toBe(false);
    });

    it('tap-arcs-end-at-their-tapped-note', async () => {
        const renderer = await render('\\staff {tabs} :4 5.3 7.3{lht} 5.3 r', -1);
        const bows = bowsOf(firstStaff(renderer, 0));
        expect(bows.length).toBe(1);
        const tap = bows[0];
        expect(tap.kind).toBe(BowKind.Tap);
        expect(tap.up).toBe(true);
        expect(tap.startContainer).toBe(tap.endContainer);
        const o = tap.pieces[0].outline;
        expect((o[6] + o[14]) / 2 - (o[0] + o[8]) / 2).toBeCloseTo(
            tap.startContainer!.renderer.smuflMetrics.leftHandTabTieWidth,
            3
        );
        expect(tap.pieces[0].right).toBeGreaterThan(tap.pieces[0].left);
    });

    it('unconnected-arcs-start-over-their-note-and-rise-off-the-lines', async () => {
        // hammer-ons without a note on their string on the next beat: one short arc after each, in score and tab
        const renderer = await render('\\staff {score tabs} :4 5.3{h} r 7.3{h} 5.2', -1);
        const staves = renderer.layout!.systems[0].allStaves;
        for (let s = 0; s < 2; s++) {
            const arcs = bowsOf(staves[s]).filter(b => b.kind === BowKind.Unconnected);
            expect(arcs.length, `staff ${s}`).toBe(2);
            for (const arc of arcs) {
                const c = arc.startContainer!;
                const note = arc.startNote!;
                const metrics = c.renderer.smuflMetrics;
                const width = metrics.leftHandTabTieWidth;
                const piece = arc.pieces[0];
                const o = piece.outline;
                expect(arc.up, `staff ${s}`).toBe(true);
                expect(arc.endContainer).toBe(c);
                // from the note's centre, one tap-arc width long, level at the tie end height over the note (in score
                // moved off a staff line by at most half a staff space)
                const x0 = BowEnds.originX(c) + c.getNoteX(note, NoteXPosition.Center) - c.onNotes.x;
                expect((o[0] + o[8]) / 2, `staff ${s}`).toBeCloseTo(x0, 3);
                expect((o[6] + o[14]) / 2 - (o[0] + o[8]) / 2, `staff ${s}`).toBeCloseTo(width, 3);
                const end = new BowEnd();
                c.tieEnd(note, true, false, 0, end);
                const shift = Math.abs(end.y - (o[1] + o[9]) / 2);
                expect(shift, `staff ${s}`).toBeLessThan(s === 0 ? metrics.oneStaffSpace / 2 : 1e-6);
                expect((o[7] + o[15]) / 2, `staff ${s}`).toBeCloseTo((o[1] + o[9]) / 2, 6);
                // the whole arc lies above the note, its apex at least the default tie apex high (never flattened)
                expect(piece.bottom, `staff ${s}`).toBeLessThan(c.y + c.getNoteY(note, NoteYPosition.Top));
                const apex =
                    0.75 * BowShape.height(width, BowShape.tieLimit * metrics.oneStaffSpace, BowShape.tieRatio);
                expect((o[1] + o[9]) / 2 - piece.top, `staff ${s}`).toBeGreaterThan(apex);
            }
        }
    });

    it('effect-slurs-end-where-the-unconnected-arc-of-their-note-starts', async () => {
        // the chain 5-9-12 ends at the 12, whose hammer-on has no note on its string: one line through the 12
        const renderer = await render('\\staff {score tabs} :8 5.5{h} 9.5{h} 12.5{h} 7.3 9.5{h} 12.5 r.4', -1);
        const staves = renderer.layout!.systems[0].allStaves;
        for (let s = 0; s < 2; s++) {
            const bows = bowsOf(staves[s]);
            const arc = bows.find(b => b.kind === BowKind.Unconnected)!;
            const slur = bows.find(b => b.kind === BowKind.Slur && b.endNote === arc.startNote)!;
            expect(slur.startNote!.fret, `staff ${s}`).toBe(5);
            expect(slur.up, `staff ${s}`).toBe(arc.up);
            const sp = arc.startContainer!.renderer.smuflMetrics.oneStaffSpace;
            const o = slur.pieces[0].outline;
            const a = arc.pieces[0].outline;
            expect((o[6] + o[14]) / 2, `staff ${s}`).toBeCloseTo((a[0] + a[8]) / 2 - 0.1 * sp, 6);
            expect((o[7] + o[15]) / 2, `staff ${s}`).toBeCloseTo((a[1] + a[9]) / 2, 6);
        }
    });

    it('effect-slurs-and-tap-arcs-ignore-forced-directions', async () => {
        const tex = ['\\staff {tabs} :4 5.3{h} 7.3 7.3{lht} r', '\\staff {score} :4 5.3{h} 7.3 r r'];
        for (let t = 0; t < tex.length; t++) {
            const automatic = bowsOf(firstStaff(await render(tex[t], -1), 0));
            const forced = bowsOf(firstStaff(await render(tex[t], -1, BeamDirection.Down), 0));
            expect(forced.length, tex[t]).toBe(automatic.length);
            expect(automatic.length, tex[t]).toBeGreaterThan(0);
            for (let i = 0; i < forced.length; i++) {
                expect(forced[i].forced, tex[t]).toBe(null);
                expect(forced[i].up, tex[t]).toBe(automatic[i].up);
                expect(forced[i].up, tex[t]).toBe(true);
            }
        }
    });

    it('a-tie-into-a-whammy-keeps-both-pieces-across-a-break', async () => {
        const renderer = await render('\\staff {tabs} :1 3.3 | -.3{tb (0 -4)}', 1);
        const bows = bowsOf(firstStaff(renderer, 0));
        expect(bows.length).toBe(1);
        const bow = bows[0];
        expect(bow.endPiece).toBe(bow.pieces[1]);
        expect(bow.pieces.length).toBe(2);
        expect(firstStaff(renderer, 0).openBows.length).toBe(1);
        expect(firstStaff(renderer, 1).openBows.length).toBe(0);
    });
});

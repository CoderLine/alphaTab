import type { Beat } from '@coderline/alphatab/model/Beat';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Note } from '@coderline/alphatab/model/Note';
import { NoteXPosition, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { type Bow, BowKind } from '@coderline/alphatab/rendering/bows/Bow';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import type { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { ScoreBeatPreNotesGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreBeatPreNotesGlyph';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/**
 * A rendered single-staff score and its bows of one kind, read through the drawn pieces and the position getters.
 * Heights are in staff spaces beyond the top staff line on the side of the bow they are measured for.
 * @internal
 */
class DrawnBows {
    public readonly renderer: ScoreRenderer;
    public readonly bows: Bow[] = [];

    public constructor(renderer: ScoreRenderer, kind: BowKind) {
        this.renderer = renderer;
        for (const system of renderer.layout!.systems) {
            for (const staff of system.allStaves) {
                for (const bar of staff.barRenderers) {
                    const groups = bar.bowGroupsOrNull;
                    if (groups) {
                        for (const list of groups) {
                            for (const b of list) {
                                if (b.kind === kind) {
                                    this.bows.push(b);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    public static async draw(
        tex: string,
        kind: BowKind,
        notation: string = 'score',
        barsPerRow: number = -1
    ): Promise<DrawnBows> {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.display.barsPerRow = barsPerRow;
        const score = await VisualTestHelper.loadTex(`\\staff {${notation}} ${tex}`, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(score, [0]);
        return new DrawnBows(renderer, kind);
    }

    /** The only bow drawn. */
    public get bow(): Bow {
        expect(this.bows.length).toBe(1);
        return this.bows[0];
    }

    public beat(bar: number, voice: number, index: number): Beat {
        return this.renderer.score!.tracks[0].staves[0].bars[bar].voices[voice].beats[index];
    }

    public note(bar: number, voice: number, index: number): Note {
        return this.beat(bar, voice, index).notes[0];
    }

    public rendererOf(beat: Beat): LineBarRenderer {
        for (const system of this.renderer.layout!.systems) {
            for (const staff of system.allStaves) {
                for (const r of staff.barRenderers) {
                    if (r.bar === beat.voice.bar) {
                        return r as LineBarRenderer;
                    }
                }
            }
        }
        throw new Error('beat not rendered');
    }

    public get space(): number {
        return this.rendererOf(this.beat(0, 0, 0)).smuflMetrics.oneStaffSpace;
    }

    /** The staff-local x of `position` at `beat`. */
    public beatX(beat: Beat, position: BeatXPosition): number {
        const r = this.rendererOf(beat);
        return r.x + r.getBeatX(beat, position);
    }

    /** The staff-local x of `position` at `note`. */
    public noteX(note: Note, position: NoteXPosition): number {
        const r = this.rendererOf(note.beat);
        return r.x + r.getNoteX(note, position);
    }

    /** The height of the renderer-local `y` on the side of `bow`. */
    public height(bow: Bow, y: number): number {
        const top = this.rendererOf(bow.startBeat).getLineY(0);
        return (bow.up ? top - y : y - top) / this.space;
    }

    /** The height of the renderer-local `y` in the renderer of `beat` on the side of `bow`. */
    public heightAt(bow: Bow, beat: Beat, y: number): number {
        const top = this.rendererOf(beat).getLineY(0);
        return (bow.up ? top - y : y - top) / this.space;
    }

    /** The beat container drawing `beat`. */
    public container(beat: Beat): BeatContainerGlyph {
        return this.rendererOf(beat).getBeatContainer(beat) as BeatContainerGlyph;
    }

    /** The height of `position` at `note` on the side of `bow`. */
    public noteHeight(bow: Bow, note: Note, position: NoteYPosition): number {
        return this.height(bow, this.rendererOf(note.beat).getNoteY(note, position));
    }

    /** The height of the drawn outer edge of `bow` at the staff-local `x`. */
    public curveAt(bow: Bow, x: number): number {
        const o = bow.pieces[0].outline;
        const t = BowShape.tAtX(o, 0, x);
        return this.height(bow, BowShape.cubic(o[1], o[3], o[5], o[7], t));
    }

    /** The height of the farthest point of the drawn outer edge of `bow`. */
    public peak(bow: Bow): number {
        const o = bow.pieces[0].outline;
        let peak = Number.NEGATIVE_INFINITY;
        for (let i = 0; i <= 64; i++) {
            peak = Math.max(peak, this.height(bow, BowShape.cubic(o[1], o[3], o[5], o[7], i / 64)));
        }
        return peak;
    }

    /** The height of the middle of the drawn start (`atEnd` false) or end of `bow`. */
    public endHeight(bow: Bow, atEnd: boolean): number {
        const o = bow.pieces[0].outline;
        const k = atEnd ? 7 : 1;
        return this.height(bow, (o[k] + o[k + 8]) / 2);
    }

    /** The staff-local x of the outermost ink of the drawn start (`atEnd` false) or end of `bow`. */
    public endX(bow: Bow, atEnd: boolean): number {
        const o = bow.pieces[0].outline;
        return atEnd ? Math.max(o[6], o[14]) : Math.min(o[0], o[8]);
    }
}

describe('BowRenderedTests', () => {
    function slurs(tex: string): Promise<DrawnBows> {
        return DrawnBows.draw(tex, BowKind.Slur);
    }

    function ties(tex: string): Promise<DrawnBows> {
        return DrawnBows.draw(tex, BowKind.Tie);
    }

    /** How much higher the slur of `a` is than that of `b` before the heads of the beat `index` of the first bar. */
    function riseBeforeHeads(a: DrawnBows, b: DrawnBows, index: number): number {
        const beatA = a.beat(0, 0, index);
        const beatB = b.beat(0, 0, index);
        const xA = (a.beatX(beatA, BeatXPosition.PreNotes) + a.beatX(beatA, BeatXPosition.OnNotes)) / 2;
        const xB = (b.beatX(beatB, BeatXPosition.PreNotes) + b.beatX(beatB, BeatXPosition.OnNotes)) / 2;
        return a.curveAt(a.bow, xA) - b.curveAt(b.bow, xB);
    }

    /** How much higher the slur of `a` is than that of `b` at the centre of the note `index` of the bar `bar`. */
    function riseAtNote(a: DrawnBows, b: DrawnBows, bar: number, index: number): number {
        const xA = a.noteX(a.note(bar, 0, index), NoteXPosition.Center);
        const xB = b.noteX(b.note(bar, 0, index), NoteXPosition.Center);
        return a.curveAt(a.bow, xA) - b.curveAt(b.bow, xB);
    }

    function expectSameSlur(a: DrawnBows, b: DrawnBows): void {
        expect(Math.abs(a.peak(a.bow) - b.peak(b.bow))).toBeLessThan(0.05);
        expect(Math.abs(a.endHeight(a.bow, false) - b.endHeight(b.bow, false))).toBeLessThan(0.05);
        expect(Math.abs(a.endHeight(a.bow, true) - b.endHeight(b.bow, true))).toBeLessThan(0.05);
    }

    it('fingerings-are-obstacles-only-between-the-ends', async () => {
        // the thumb's "t" stands before the end note C6
        expectSameSlur(await slurs(':4 C5{slur s} D5 C6{slur s lf 1} r'), await slurs(':4 C5{slur s} D5 C6{slur s} r'));
        // before the inner C6 it is in the slur's way
        const fingered = await slurs(':4 C5{slur s} C6{lf 1} D5{slur s} r');
        const plain = await slurs(':4 C5{slur s} C6 D5{slur s} r');
        expect(riseBeforeHeads(fingered, plain, 1)).toBeGreaterThan(0.1);
    });

    it('the-opening-ghost-parenthesis-is-in-the-way', async () => {
        // the short slur over G5 would pass just above where the parenthesis of the ghost G5 stands
        const ghost = await slurs(':16 C5{slur s} G5{g} C5{slur s} r r r :2 r');
        const plain = await slurs(':16 C5{slur s} G5 C5{slur s} r r r :2 r');
        const beat = ghost.beat(0, 0, 1);
        const r = ghost.rendererOf(beat);
        const c = r.getBeatContainer(beat) as BeatContainerGlyph;
        const pre = c.preNotes as ScoreBeatPreNotesGlyph;
        const parenthesis = pre.parenthesis!;
        const top = ghost.height(ghost.bow, c.y + parenthesis.getBoundingBoxTop());
        const head = ghost.noteX(ghost.note(0, 0, 1), NoteXPosition.Left);
        const plainHead = plain.noteX(plain.note(0, 0, 1), NoteXPosition.Left);
        const left = r.x + r.beatGlyphsStart + c.x + pre.x + parenthesis.x - head;
        let ghostClearance = Number.POSITIVE_INFINITY;
        let plainClearance = Number.POSITIVE_INFINITY;
        for (let k = 0; k <= 8; k++) {
            const dx = left + (k / 8) * parenthesis.width;
            ghostClearance = Math.min(ghostClearance, ghost.curveAt(ghost.bow, head + dx) - top);
            plainClearance = Math.min(plainClearance, plain.curveAt(plain.bow, plainHead + dx) - top);
        }
        expect(ghostClearance).toBeGreaterThan(0);
        expect(ghostClearance - plainClearance).toBeGreaterThan(0.2);
    });

    it('tremolo-strokes-are-in-the-way', async () => {
        // the strokes stand above the whole note E4, in the way of the slur from C4 to C4
        const tremolo = await slurs(':1 C4{slur (s up)} | E4{tp 8} | C4{slur s}');
        const plain = await slurs(':1 C4{slur (s up)} | E4 | C4{slur s}');
        expect(riseAtNote(tremolo, plain, 1, 0)).toBeGreaterThan(0.1);
    });

    it('the-dead-slap-cross-is-in-the-way', async () => {
        // the cross spans the staff, in the way of the slur below G5 to G5
        const slap = await slurs(':4 G5{slur (s down)} r{ds} G5{slur s} r');
        const plain = await slurs(':4 G5{slur (s down)} r G5{slur s} r');
        const rise =
            slap.curveAt(slap.bow, slap.beatX(slap.beat(0, 0, 1), BeatXPosition.MiddleNotes)) -
            plain.curveAt(plain.bow, plain.beatX(plain.beat(0, 0, 1), BeatXPosition.MiddleNotes));
        expect(rise).toBeGreaterThan(0.1);
    });

    it('grace-slurs-ignore-their-own-grace-stems-and-beams', async () => {
        // the same notes as grace beats and as eighths, all stems up into the slur
        const grace = await slurs(':4 G4{gr slur (s up)} G5{gr} G4{gr} G4{slur s} r r');
        const eighths = await slurs(':8 G4{slur (s up) beam up} G5{beam up} G4{beam up} :4 G4{slur s} r r');
        for (const d of [grace, eighths]) {
            expect(d.curveAt(d.bow, d.noteX(d.note(0, 0, 1), NoteXPosition.Center))).toBeGreaterThan(
                d.noteHeight(d.bow, d.note(0, 0, 1), NoteYPosition.Top)
            );
        }
        const last = grace.note(0, 0, 2);
        const graceBeam = grace.height(grace.bow, grace.rendererOf(last.beat).getStemTipY(last.beat));
        expect(grace.curveAt(grace.bow, grace.noteX(last, NoteXPosition.Center))).toBeLessThan(graceBeam - 0.5);
        for (let i = 1; i < 3; i++) {
            const n = eighths.note(0, 0, i);
            const beam = eighths.height(eighths.bow, eighths.rendererOf(n.beat).getStemTipY(n.beat));
            expect(eighths.curveAt(eighths.bow, eighths.noteX(n, NoteXPosition.Center))).toBeGreaterThan(beam);
        }
    });

    it('voices-beyond-the-slur-on-its-side-are-ignored', async () => {
        // voice 1 slurs down through the A4s of voice 2
        const down = await slurs('\\voice :2 C5{slur (s down)} C5{slur s} \\voice :4 A4 A4 A4 A4');
        const a4 = down.note(0, 1, 1);
        expect(down.curveAt(down.bow, down.noteX(a4, NoteXPosition.Center))).toBeGreaterThan(
            down.noteHeight(down.bow, a4, NoteYPosition.Top)
        );
        expectSameSlur(down, await slurs('\\voice :2 C5{slur (s down)} C5{slur s} \\voice :4 C4 C4 C4 C4'));

        // voice 2 slurs up through the F4s of voice 1
        const up = await slurs('\\voice :2 F4 F4 \\voice :4 C4{slur (s up)} D4 D4 C4{slur s}');
        const f4 = up.note(0, 0, 1);
        expect(up.curveAt(up.bow, up.noteX(f4, NoteXPosition.Center))).toBeGreaterThan(
            up.noteHeight(up.bow, f4, NoteYPosition.Bottom)
        );
        expectSameSlur(up, await slurs('\\voice :2 C6 C6 \\voice :4 C4{slur (s up)} D4 D4 C4{slur s}'));
    });

    it('tuplet-brackets-between-the-ends-are-cleared', async () => {
        const inside = await slurs(':4 C4{slur (s up)} :8 {tu 3} E4 F4 G4 :4 C4{slur s}');
        const plain = await slurs(':4 C4{slur (s up)} :8 E4 F4 G4 :4 C4{slur s}');
        expect(riseAtNote(inside, plain, 0, 2)).toBeGreaterThan(0.1);
        // the triplet starts before the slur; its bracket over the G4 still lies between the ends
        const crossing = await slurs(':4 C4 :8 {tu 3} E4 F4{slur (s up)} G4 :4 C4{slur s}');
        const crossingPlain = await slurs(':4 C4 :8 E4 F4{slur (s up)} G4 :4 C4{slur s}');
        expect(crossing.peak(crossing.bow)).toBeGreaterThan(crossingPlain.peak(crossingPlain.bow) + 0.5);
    });

    it('points-over-an-attached-end-lift-that-end', async () => {
        // the tuplet bracket ends over the slur's end note
        const tuplet = await slurs(':8 {tu 3} C4{slur (s up)} E4 G4{slur s} :4 r');
        const plain = await slurs(':8 C4{slur (s up)} E4 G4{slur s} :4 r');
        expect(tuplet.endHeight(tuplet.bow, true) - plain.endHeight(plain.bow, true)).toBeGreaterThan(0.5);
    });

    it('a-tie-on-the-stem-side-starts-after-the-flag', async () => {
        const flagged = await ties('\\voice C5.8 C5{t}.4 r.8 r.2 \\voice :2 C4 C4');
        const quarter = await ties('\\voice C5.4 C5{t}.4 r.2 \\voice :2 C4 C4');
        for (const d of [flagged, quarter]) {
            expect(d.bow.up).toBe(true);
        }
        const flagWidth = flagged
            .rendererOf(flagged.bow.startBeat)
            .smuflMetrics.glyphWidths.get(MusicFontSymbol.Flag8thUp)!;
        const flagRight = flagged.beatX(flagged.bow.startBeat, BeatXPosition.Stem) + flagWidth;
        expect(flagged.endX(flagged.bow, false)).toBeGreaterThanOrEqual(flagRight);
        // without a flag the tie starts within the width a flag would take
        const unflaggedRight = quarter.beatX(quarter.bow.startBeat, BeatXPosition.Stem) + flagWidth;
        expect(quarter.endX(quarter.bow, false)).toBeLessThan(unflaggedRight);
    });

    it('inner-tie-ends-go-before-an-accidental-reaching-their-height', async () => {
        // the sharp of F#5 stands a third above the tied inner D5, its ink reaches down to the tie's height
        const sharp = await ties(':2 (C5 D5 F5) (C5 D5{t} F#5)');
        const natural = await ties(':2 (C5 D5 F5) (C5 D5{t} F5)');
        expect(sharp.endX(sharp.bow, true)).toBeLessThanOrEqual(sharp.beatX(sharp.bow.endBeat, BeatXPosition.PreNotes));
        const sharpGap = sharp.noteX(sharp.bow.endNote!, NoteXPosition.Left) - sharp.endX(sharp.bow, true);
        const naturalGap = natural.noteX(natural.bow.endNote!, NoteXPosition.Left) - natural.endX(natural.bow, true);
        expect(sharpGap - naturalGap).toBeGreaterThan(0.5 * sharp.space);
    });
    it('a-slur-with-nothing-in-the-way-keeps-its-shape', async () => {
        // all stems down; the inner note lies below the slur either way
        expectSameSlur(await slurs(':4 C5{slur s} B4 C5{slur s} r'), await slurs(':4 C5{slur s} C5 C5{slur s} r'));
    });

    it('a-high-inner-note-is-cleared', async () => {
        const d = await slurs(':4 C5{slur s} G5 C5{slur s} r');
        const g5 = d.note(0, 0, 1);
        const margin = d.curveAt(d.bow, d.noteX(g5, NoteXPosition.Center)) - d.noteHeight(d.bow, g5, NoteYPosition.Top);
        expect(margin).toBeGreaterThan(0.2);
    });

    it('the-end-accidental-lifts-the-end-on-a-short-slur', async () => {
        // the flat before the A flat belongs to the end: the end rises over it, the start stays
        const flat = await slurs(':4 F#4{slur s} Ab5{slur s} r r');
        const natural = await slurs(':4 F#4{slur s} A5{slur s} r r');
        const beat = flat.bow.endBeat;
        const r = flat.rendererOf(beat);
        const c = flat.container(beat);
        const pre = c.preNotes as ScoreBeatPreNotesGlyph;
        const accidentals = pre.accidentals!;
        const edge = flat.height(
            flat.bow,
            c.y + (flat.bow.up ? accidentals.getBoundingBoxTop() : accidentals.getBoundingBoxBottom())
        );
        const left = r.x + r.beatGlyphsStart + c.x + pre.x + accidentals.x;
        const shift =
            natural.beatX(natural.bow.endBeat, BeatXPosition.OnNotes) - flat.beatX(beat, BeatXPosition.OnNotes);
        let flatClearance = Number.POSITIVE_INFINITY;
        let naturalClearance = Number.POSITIVE_INFINITY;
        for (let k = 0; k <= 8; k++) {
            const x = left + (k / 8) * accidentals.width;
            flatClearance = Math.min(flatClearance, flat.curveAt(flat.bow, x) - edge);
            naturalClearance = Math.min(naturalClearance, natural.curveAt(natural.bow, x + shift) - edge);
        }
        expect(flatClearance).toBeGreaterThan(0);
        expect(flatClearance - naturalClearance).toBeGreaterThan(0.2);
        expect(Math.abs(flat.endHeight(flat.bow, false) - natural.endHeight(natural.bow, false))).toBeLessThan(0.05);
    });

    /**
     * How far a slur from a first system, given by its bar `start`, reaches beyond the outer one of its two ends at
     * its end `note` on the next system, in relation to its width there.
     */
    async function endPieceRise(start: string, note: string): Promise<number> {
        const d = await DrawnBows.draw(`:4 ${start} | ${note} r r r`, BowKind.Slur, 'score', 1);
        const piece = d.bow.endPiece!;
        const o = piece.outline;
        const rise = d.bow.up ? Math.min(o[1], o[7]) - piece.top : piece.bottom - Math.max(o[1], o[7]);
        return rise / (piece.right - piece.left);
    }

    it('an-end-piece-is-as-flat-before-an-accidental-as-without', async () => {
        const up = 'C5 D5 E5 F5{slur s}';
        const plain = await endPieceRise(up, 'C5{slur s}');
        for (const note of ['C#5{slur s}', 'Bb4{slur s}', '(Ab4 C#5 Eb5{slur s})']) {
            expect(await endPieceRise(up, note), note).toBeLessThan(plain + 0.1);
        }
        const down = 'G4 F4 E4 D4{slur s}';
        const plainBelow = await endPieceRise(down, 'F4{slur s}');
        expect(await endPieceRise(down, 'F#4{slur s}')).toBeLessThan(plainBelow + 0.1);
    });

    it('other-voices-at-the-ends-lift-the-ends', async () => {
        // voice 2's A5 at both beats stands in the columns of the ends of the voice-1 slur
        const d = await slurs('\\voice :2 C5{slur (s up)} C5{slur s} \\voice :2 A5 A5');
        const start = d.endHeight(d.bow, false) - d.noteHeight(d.bow, d.note(0, 1, 0), NoteYPosition.Top);
        const end = d.endHeight(d.bow, true) - d.noteHeight(d.bow, d.note(0, 1, 1), NoteYPosition.Top);
        expect(start).toBeGreaterThan(0);
        expect(end).toBeGreaterThan(0);
    });

    it('an-end-piece-at-crossed-voices-ends-beyond-the-other-voice', async () => {
        // one bar per system: the second voice's slur curves down from A5 although the first voice's C#5 lies below
        // it; the end piece attaches below the C#5 instead of threading between the two notes
        const d = await DrawnBows.draw(
            '\\voice :1 3.3{slur s1} | 3.3 | 3.3 | 3.3{slur s1} \\voice :1 5.1{slur s2} | 5.1 | 5.1 | 5.1{slur s2}',
            BowKind.Slur,
            'score',
            1
        );
        const slur = d.bows.find(b => b.startBeat.voice.index === 1)!;
        expect(slur.up).toBe(false);
        const lower = d.note(3, 0, 0);
        const bottom = d.rendererOf(lower.beat).getNoteY(lower, NoteYPosition.Bottom);
        const o = slur.endPiece!.outline;
        expect(o[15]).toBeGreaterThan(bottom);
    });

    it('tuplet-numbers-without-bracket-are-in-the-way', async () => {
        // a single triplet eighth draws its number above its stem, inside the slur
        const tuplet = await slurs(':4 C4{slur (s up)} :8 E4{tu 3} :4 C4{slur s} r');
        const plain = await slurs(':4 C4{slur (s up)} :8 E4 :4 C4{slur s} r');
        const rise = riseAtNote(tuplet, plain, 0, 1);
        expect(rise).toBeGreaterThan(0.1);
    });

    it('numbered-slurs-clear-high-dotted-inner-numbers-with-level-ends', async () => {
        const low = await DrawnBows.draw(':4 C4{slur s} D4 C4{slur s} r', BowKind.Slur, 'numbered');
        expectSameSlur(low, await DrawnBows.draw(':4 C4{slur s} C4 C4{slur s} r', BowKind.Slur, 'numbered'));
        const d = await DrawnBows.draw(':4 C4{slur s} D6 C4{slur s} r', BowKind.Slur, 'numbered');
        const beat = d.beat(0, 0, 1);
        const c = d.container(beat);
        // the octave dots stand above the number
        const top = d.heightAt(d.bow, beat, c.y + c.getOnNotesExtent(d.bow.up));
        const left = d.beatX(beat, BeatXPosition.OnNotes);
        const right = d.beatX(beat, BeatXPosition.PostNotes);
        let clearance = Number.POSITIVE_INFINITY;
        for (let k = 0; k <= 8; k++) {
            clearance = Math.min(clearance, d.curveAt(d.bow, left + (k / 8) * (right - left)) - top);
        }
        expect(clearance).toBeGreaterThan(0.2);
        expect(Math.abs(d.endHeight(d.bow, false) - d.endHeight(d.bow, true))).toBeLessThan(1e-6);
    });

    it('numbered-slurs-clear-the-tuplets-inside', async () => {
        const tuplet = await DrawnBows.draw(
            ':4 C4{slur s} :8 {tu 3} C4 C4 C4 :4 C4{slur s} r',
            BowKind.Slur,
            'numbered'
        );
        const plain = await DrawnBows.draw(':4 C4{slur s} :8 C4 C4 C4 :4 C4{slur s} r', BowKind.Slur, 'numbered');
        const x = (d: DrawnBows) => d.beatX(d.beat(0, 0, 2), BeatXPosition.MiddleNotes);
        const rise = tuplet.curveAt(tuplet.bow, x(tuplet)) - plain.curveAt(plain.bow, x(plain));
        expect(rise).toBeGreaterThan(0.1);
    });

    it('a-slur-toward-another-voice-clears-its-own-voice-only', async () => {
        // voice 1 slurs down toward voice 2: its own C5 between the ends is cleared, voice 2's A4s are not
        const own = '\\voice :4 G5{slur (s1 down)} C5 A5 G5{slur s1} | E5 E5 E5 E5 ';
        const d = await slurs(`${own}\\voice :1 C4 | C4`);
        const c5 = d.note(0, 0, 1);
        const cleared =
            d.curveAt(d.bow, d.noteX(c5, NoteXPosition.Center)) - d.noteHeight(d.bow, c5, NoteYPosition.Bottom);
        expect(cleared).toBeGreaterThan(0.2);
        const crowded = await slurs(`${own}\\voice :4 C4 A4 A4 C4 | C4 C4 C4 C4`);
        expectSameSlur(crowded, await slurs(`${own}\\voice :4 C4 C4 C4 C4 | C4 C4 C4 C4`));
        const a4 = crowded.note(0, 1, 1);
        const through =
            crowded.noteHeight(crowded.bow, a4, NoteYPosition.Bottom) -
            crowded.curveAt(crowded.bow, crowded.noteX(a4, NoteXPosition.Center));
        expect(through).toBeGreaterThan(0);
    });

    it('placeholder-voices-are-no-voices-beyond', async () => {
        // the third voice holds rests only; the second voice's slur down still clears its own F3
        const d = await slurs(
            '\\voice :4 E5 E5 E5 E5 | E5 E5 E5 E5 \\voice :4 C4 C4 C4 C4 | C4{slur s2} F3 C4 D4{slur s2} \\voice :1 r | r'
        );
        expect(d.bow.up).toBe(false);
        const f3 = d.note(1, 1, 1);
        const cleared =
            d.curveAt(d.bow, d.noteX(f3, NoteXPosition.Center)) - d.noteHeight(d.bow, f3, NoteYPosition.Bottom);
        expect(cleared).toBeGreaterThan(0.2);
    });
    it('grace-slurs-toward-another-voice-end-beside-the-main-note', async () => {
        // the upper voice's grace slur below its main note A4, with the lower voice's F4 just below that note
        for (const grace of ['ob', 'bb']) {
            const d = await slurs(`\\voice :4 G4{gr ${grace} slur (s down)} A4{slur s} r r \\voice :4 F4 r r r`);
            const f4 = d.note(0, 1, 0);
            const a4 = d.bow.endNote!;
            const gap = d.noteHeight(d.bow, f4, NoteYPosition.Top) - d.endHeight(d.bow, true);
            expect(gap).toBeGreaterThan(0);
            expect(d.endX(d.bow, true)).toBeLessThanOrEqual(d.noteX(a4, NoteXPosition.Left));
        }
    });
});

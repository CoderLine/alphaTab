import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import type { ScoreBeatContainerGlyph } from '@coderline/alphatab/rendering/ScoreBeatContainerGlyph';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * The first bar of a rendered standard notation staff.
 * @internal
 */
class RestLayout {
    private readonly _bar: ScoreBarRenderer;
    public readonly svg: string;

    public constructor(voices: string[], staff: string = '') {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        const tex = `\\track \\staff {score} ${staff} \\voice ${voices.join(' \\voice ')}`;
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        renderer.renderScore(score, [0]);
        this.svg = svg;
        this._bar = renderer.layout!.systems[0].allStaves[0].barRenderers[0] as ScoreBarRenderer;
    }

    private _top(beat: Beat): number {
        return beat.isRest
            ? this._bar.getRestY(beat, NoteYPosition.Top)
            : this._bar.voiceContainer.getHighestNoteY(beat, NoteYPosition.Top);
    }

    private _bottom(beat: Beat): number {
        return beat.isRest
            ? this._bar.getRestY(beat, NoteYPosition.Bottom)
            : this._bar.voiceContainer.getLowestNoteY(beat, NoteYPosition.Bottom);
    }

    /** Expects the beat of the voice to be moved by whole stave spaces, down for positive values. */
    public expectOffset(voiceIndex: number, beatIndex: number, spaces: number): void {
        const beat = this._bar.bar.voices[voiceIndex].beats[beatIndex];
        const container = this._bar.getBeatContainer(beat)! as ScoreBeatContainerGlyph;
        const offset = container.onNotes.y / this._bar.getScoreHeight(2);
        expect(offset, `voice ${voiceIndex + 1}`).toBeCloseTo(spaces, 5);
    }

    /** Expects a visible distance between the content of the upper voice and the one of the lower voice below it. */
    public expectAbove(upperVoiceIndex: number, lowerVoiceIndex: number): void {
        const upper = this._bar.bar.voices[upperVoiceIndex].beats[0];
        const lower = this._bar.bar.voices[lowerVoiceIndex].beats[0];
        const distance = (this._top(lower) - this._bottom(upper)) / this._bar.getScoreHeight(2);
        expect(distance).toBeGreaterThanOrEqual(0.35);
    }

    public countSymbol(codePoint: number): number {
        const parts = this.svg.split(`&#${codePoint};`);
        return parts.length - 1;
    }
}

describe('MultiVoiceRestsTests', () => {
    const restDoubleWhole = 0xe4e2;
    const restWhole = 0xe4e3;
    const restHalf = 0xe4e4;
    const restQuarter = 0xe4e5;

    /** Expects the offsets of the rests on the first beat of two voices and voice 1 above voice 2. */
    function expectOffsets(voice1: string, voice2: string, offset1: number, offset2: number): void {
        const layout = new RestLayout([voice1, voice2]);
        layout.expectOffset(0, 0, offset1);
        layout.expectOffset(1, 0, offset2);
        layout.expectAbove(0, 1);
    }

    it('voice-1-rest-above-note', () => {
        expectOffsets('r.4 E5.4 E5.2', 'B4.4 B4.4 B4.2', -3, 0);
        expectOffsets('r.2 E5.2', 'B4.2 B4.2', -1, 0);
        expectOffsets('r.4 C6.4 C6.2', 'A5.4 A5.4 A5.2', -6, 0);
        expectOffsets('r.2 C6.2', 'A5.2 A5.2', -4, 0);
        expectOffsets('r.1', 'B4.4 B4.4 B4.2', -1, 0);
    });

    it('voice-1-rest-free', () => {
        expectOffsets('r.4 E5.4 E5.2', 'D4.4 D4.4 D4.2', 0, 0);
        expectOffsets('r.1', 'D4.4 D4.4 D4.2', 0, 0);
    });

    it('voice-2-rest-below-note', () => {
        expectOffsets('C5.4 C5.4 C5.2', 'r.4 C4.4 C4.2', 0, 2);
        expectOffsets('B4.2 B4.2', 'r.2 C4.2', 0, 2);
        expectOffsets('E4.4 E4.4 E4.2', 'r.4 C4.4 C4.2', 0, 5);
        expectOffsets('C5.4 C5.4 C5.2', 'r.1', 0, 2);
        expectOffsets('B4.8 B4.8 B4.4 B4.2', 'r.8 D4.8 D4.4 D4.2', 0, 2);
    });

    it('voice-2-rest-below-note-without-stem', () => {
        expectOffsets('E4.1', 'r.1', 0, 4);
        expectOffsets('C4.1', 'r.4 A3.4 A3.2', 0, 6);
    });

    it('voice-2-rest-free', () => {
        const layout = new RestLayout(['A5.4 A5.4 A5.2', 'r.4 C4.4 C4.2']);
        layout.expectOffset(1, 0, 0);
    });

    it('distance-to-every-note', () => {
        // the end of the rest would touch the note one stave space closer to it
        expectOffsets('r.16 E5.16 E5.8 E5.4 E5.2', 'D4.4 D4.4 D4.2', -1, 0);
        expectOffsets('r.16 E5.16 E5.8 E5.4 E5.2', 'F4.4 F4.4 F4.2', -2, 0);
        expectOffsets('r.16 E5.16 E5.8 E5.4 E5.2', 'A4.4 A4.4 A4.2', -3, 0);
        expectOffsets('r.16 E5.16 E5.8 E5.4 E5.2', 'C5.4 C5.4 C5.2', -4, 0);
    });

    it('rest-between-two-voices-keeps-its-place', () => {
        // the rest nearly touches the note above, one space more would reach into the note below
        const layout = new RestLayout(['E5.4 E5.4 E5.2', 'r.8 C4.8 C4.4 C4.2', '', 'E4.4 E4.4 E4.2']);
        layout.expectOffset(1, 0, 0);
    });

    it('rest-during-a-held-note', () => {
        const lower = new RestLayout(['C4.2 C5.2', 'E3.4 r.4 E3.2']);
        lower.expectOffset(1, 1, 5);
        const upper = new RestLayout(['E5.4 r.4 E5.2', 'B4.2 B4.2']);
        upper.expectOffset(0, 1, -2);
        // the high quarter note has ended, the half note starting with it has not
        const several = new RestLayout(['B5.4 r.4 B5.2', 'B4.2 B4.2']);
        several.expectOffset(0, 1, -2);
    });

    it('rest-during-a-held-note-with-its-stem-on-the-same-side', () => {
        const layout = new RestLayout(['E5.4 r.4 E5.2', 'B4.2 {beam up} B4.2 {beam up}']);
        layout.expectOffset(0, 1, 0);
    });

    it('note-ending-at-the-rest-is-free', () => {
        const quarters = new RestLayout(['E5.4 r.4 E5.2', 'B4.4 C4.4 C4.2']);
        quarters.expectOffset(0, 1, 0);
        // tuplets of seven have fractional ticks: the end of the C4 before the rest is rounded to after its start
        const septuplets = (third: string) =>
            `B4.2 C4.16 {tu 7 4} C4.16 {tu 7 4} ${third}.16 {tu 7 4} ${'C4.16 {tu 7 4} '.repeat(4)} B4.4`;
        const layout = new RestLayout([septuplets('A5'), septuplets('r')]);
        layout.expectOffset(1, 3, 0);
    });

    it('rest-during-a-bar-rest', () => {
        const layout = new RestLayout(['r.1', 'D4.2 r.4 D4.4']);
        layout.expectOffset(0, 0, 0);
        layout.expectOffset(1, 1, 2);
    });

    it('different-rests-at-one-time', () => {
        expectOffsets('r.2 E5.2', 'r.4 D4.4 D4.2', 0, 2);
        expectOffsets('r.8 E5.8 E5.4 E5.2', 'r.4 D4.4 D4.2', 0, 3);
        expectOffsets('r.4 E5.4 E5.2', 'r.2 D4.2', 0, 3);
        expectOffsets('r.1', 'r.2 D4.2', 0, 1);
    });

    it('equal-rests-drawn-once', () => {
        const layout = new RestLayout(['r.4 E5.4 E5.2', 'r.4 D4.4 D4.2']);
        layout.expectOffset(0, 0, 0);
        layout.expectOffset(1, 0, 0);
        expect(layout.countSymbol(restQuarter)).toBe(1);
    });

    it('equal-rests-above-the-note-of-another-voice', () => {
        const layout = new RestLayout(['r.4 E5.4 E5.2', 'r.4 D4.4 D4.2', 'B4.4 A3.4 A3.2']);
        layout.expectOffset(0, 0, -6);
        expect(layout.countSymbol(restQuarter)).toBe(1);
    });

    it('three-voices', () => {
        const layout = new RestLayout(['B4.4 B4.4 B4.2', 'r.4 D4.4 D4.2', 'r.2 A3.2']);
        layout.expectOffset(1, 0, 3);
        layout.expectOffset(2, 0, 6);
        layout.expectAbove(0, 1);
        layout.expectAbove(1, 2);
    });

    it('third-voice-rest-stays-below-the-first-voice', () => {
        const layout = new RestLayout(['C5.4 C5.4 C5.2', 'C4.4 C4.4 C4.2', 'r.4 E4.4 E4.2']);
        layout.expectOffset(2, 0, 9);
        layout.expectAbove(0, 2);
        // also as the first beat of a beam
        const beamed = new RestLayout(['C5.4 C5.4 C5.2', 'C4.4 C4.4 C4.2', 'r.16 G4.16 G4.16 G4.16 G4.4 G4.2']);
        beamed.expectAbove(0, 2);
    });

    it('third-voice-rest-stands-above-the-fourth-voice', () => {
        const layout = new RestLayout(['', '', 'r.4 E5.4 E5.2', 'B4.4 B4.4 B4.2']);
        layout.expectOffset(2, 0, -3);
        layout.expectAbove(2, 3);
    });

    it('third-voice-rest-follows-a-written-direction', () => {
        const layout = new RestLayout(['C5.4 C5.4 C5.2', 'C4.4 C4.4 C4.2', 'r.4 E4.4 {beam up} E4.2 {beam up}']);
        layout.expectAbove(2, 0);
    });

    it('unmoved-rest-is-reserved', () => {
        const layout = new RestLayout(['A5.4 A5.4 A5.2', 'r.4 D4.4 D4.2', 'r.2 A3.2']);
        layout.expectOffset(1, 0, 0);
        layout.expectAbove(1, 2);
    });

    it('manual-position-is-kept', () => {
        const layout = new RestLayout(['C5.4 C5.4 C5.2', 'r.4 {restDisplayPitch B4} D4.4 D4.2']);
        layout.expectOffset(1, 0, 0);
    });

    it('automatic-rest-avoids-manual-rest', () => {
        const layout = new RestLayout(['r.4 E5.4 E5.2', 'r.2 {restDisplayPitch B4} D4.2']);
        layout.expectOffset(0, 0, -3);
        layout.expectOffset(1, 0, 0);
        layout.expectAbove(0, 1);
    });

    it('equal-rests-at-different-manual-positions', () => {
        const layout = new RestLayout(['r.4 {restDisplayPitch E5} E5.4 E5.2', 'r.4 {restDisplayPitch F4} D4.4 D4.2']);
        layout.expectOffset(0, 0, 0);
        layout.expectOffset(1, 0, 0);
        expect(layout.countSymbol(restQuarter)).toBe(2);
    });

    it('stem-direction-of-the-voice', () => {
        const upper = 'C5.4 {beam up} r.4 C5.2 {beam up}';
        const lower = 'E4.4 {beam down} B4.4 {beam down} E4.2 {beam down}';
        const upperRest = new RestLayout([lower, upper]);
        upperRest.expectOffset(1, 1, -3);

        const upperNotes = 'C5.4 {beam up} B4.4 {beam up} C5.2 {beam up}';
        const lowerWithRest = 'E4.4 {beam down} r.4 E4.2 {beam down}';
        const lowerRest = new RestLayout([lowerWithRest, upperNotes]);
        lowerRest.expectOffset(0, 1, 3);
    });

    it('stem-direction-of-leading-rests', () => {
        const upperNotes = 'C5.4 {beam up} B4.4 {beam up} C5.2 {beam up}';
        const layout = new RestLayout(['r.4 r.4 E4.2 {beam down}', upperNotes]);
        layout.expectOffset(0, 0, 2);
        layout.expectOffset(0, 1, 3);
    });

    it('stem-direction-of-the-beam-before-the-rest', () => {
        const lower = 'E4.4 {beam down} B4.4 {beam down} E4.2 {beam down}';
        const upper = 'C5.8 {beam up} D5.8 {beam down} r.4 C5.2';
        const layout = new RestLayout([lower, upper]);
        layout.expectOffset(1, 2, -3);
    });

    it('bar-rest-clears-the-whole-bar', () => {
        const upper = new RestLayout(['r.1', 'C5.4 D5.4 E5.4 F5.4']);
        upper.expectOffset(0, 0, -3);
        // the first note is only in the way of the rest above the later ones
        const highFirst = new RestLayout(['r.1', 'G5.4 {beam up} C5.4 {beam up} C5.2 {beam up}']);
        highFirst.expectOffset(0, 0, -6);
        const lower = new RestLayout(['F5.4 E5.4 C4.4 C5.4', 'r.1']);
        lower.expectOffset(1, 0, 5);
    });

    it('grace-notes-do-not-move-the-rest', () => {
        const own = new RestLayout(['C5.8 {gr} r.4 E5.4 E5.2', 'D4.4 D4.4 D4.2']);
        own.expectOffset(0, 1, 0);
        const other = new RestLayout(['C5.8 {gr} A5.4 E5.4 E5.2', 'r.4 D4.4 D4.2']);
        other.expectOffset(1, 0, 0);
    });

    it('bend-of-a-grace-note-moves-the-rest', () => {
        const plain = new RestLayout(['7.3.8 {gr} 9.3.4 9.3.4 9.3.2', 'r.4 0.4.4 0.4.2']);
        plain.expectOffset(1, 0, 1);
        // the line of the bend leads up to the tied note, close to the rest below it
        const bend = new RestLayout(['7.3{b (0 4)}.8 {gr} 7.3{t}.4 9.3.4 9.3.2', 'r.4 0.4.4 0.4.2']);
        bend.expectOffset(1, 0, 2);
    });

    it('rest-in-tuplet', () => {
        const layout = new RestLayout(['r.8 {tu 3} C5.8 {tu 3} C5.8 {tu 3} C5.4 C5.2', 'B4.4 B4.4 B4.2']);
        layout.expectOffset(0, 0, -2);
        layout.expectAbove(0, 1);
    });

    it('percussion', () => {
        const staff = '\\instrument percussion \\clef neutral \\articulation defaults';
        const above = new RestLayout(
            ['r.4 "Hi-Hat (closed)".4 r.2', '"Snare (hit)".4 "Snare (hit)".4 "Snare (hit)".2'],
            staff
        );
        above.expectOffset(0, 0, -3);
        above.expectAbove(0, 1);

        const free = new RestLayout(['"Hi-Hat (closed)".4 "Hi-Hat (closed)".4 r.2', 'r.4 "Kick (hit)".4 r.2'], staff);
        free.expectOffset(1, 0, 0);
    });

    /** Expects the number of the rests without and with a leger line. */
    function expectRests(layout: RestLayout, rest: number, plain: number, withLegerLine: number): void {
        expect(layout.countSymbol(rest)).toBe(plain);
        // the symbols with leger lines follow in the same order: double whole, whole and half
        expect(layout.countSymbol(rest + 0x11)).toBe(withLegerLine);
    }

    it('leger-lines-outside-the-staff', () => {
        // above
        expectRests(new RestLayout(['r.1', 'A5.4 A5.4 A5.2']), restWhole, 0, 1);
        expectRests(new RestLayout(['r.2 E5.2', 'A5.2 A5.2']), restHalf, 0, 1);
        // below
        expectRests(new RestLayout(['C4.2 C4.2', 'r.2 C4.2']), restHalf, 0, 1);
        // on the outer lines and inside
        expectRests(new RestLayout(['r.1', 'B4.4 B4.4 B4.2']), restWhole, 1, 0);
        expectRests(new RestLayout(['r.2 E5.2', 'D5.2 D5.2']), restHalf, 1, 0);
        expectRests(new RestLayout(['r.1']), restWhole, 1, 0);
    });

    it('leger-lines-of-manual-positions', () => {
        expectRests(new RestLayout(['r.2 {restdisplaypitch A5} C4.2']), restHalf, 0, 1);
        expectRests(new RestLayout(['r.2 {restdisplaypitch C4} C4.2']), restHalf, 0, 1);
        expectRests(new RestLayout(['r.2 {restdisplaypitch F5} C4.2']), restHalf, 1, 0);
        // between two lines there is no line to hold the rest
        expectRests(new RestLayout(['r.2 {restdisplaypitch B5} C4.2']), restHalf, 1, 0);
        // the double whole rest stands between two lines
        expectRests(new RestLayout(['\\ts (8 4) :-2 r {restdisplaypitch F5}']), restDoubleWhole, 0, 1);
    });

    it('no-leger-lines-of-short-rests', () => {
        const layout = new RestLayout(['r.4 C6.4 C6.2', 'A5.4 A5.4 A5.2']);
        expect(layout.countSymbol(restQuarter)).toBe(1);
    });
});

import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Note } from '@coderline/alphatab/model/Note';
import { BowKind, type NoteBox } from '@coderline/alphatab/rendering/bows/Bow';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { NumberedBeatGlyph, NumberedBeatPreNotesGlyph } from '@coderline/alphatab/rendering/glyphs/NumberedBeatGlyph';
import type { INumberedBeatDashGlyph } from '@coderline/alphatab/rendering/glyphs/NumberedDashBeatContainerGlyph';
import { NumberedNoteHeadGlyph } from '@coderline/alphatab/rendering/glyphs/NumberedNoteHeadGlyph';
import type { NumberedBarRenderer } from '@coderline/alphatab/rendering/NumberedBarRenderer';
import type { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * @internal
 */
export class NumberedBeatContainerGlyph extends BeatContainerGlyph {
    private _dashes?: INumberedBeatDashGlyph[];

    /** The dashes and further numbers that continue this beat, `null` without any. */
    public get dashesOrNull(): INumberedBeatDashGlyph[] | null {
        return this._dashes ?? null;
    }

    public constructor(beat: Beat) {
        super(beat);
        this.preNotes = new NumberedBeatPreNotesGlyph();
        this.onNotes = new NumberedBeatGlyph();
    }

    public addDash(dash: INumberedBeatDashGlyph) {
        let dashes = this._dashes;
        if (!dashes) {
            dashes = [];
            this._dashes = dashes;
        }
        dashes.push(dash);
    }

    /**
     * The height of the duration underlines below the numbers of this beat.
     */
    public underlinesHeight: number = 0;

    /**
     * The beat that follows this one in its beam group, rests included; null for the last beat of the group.
     */
    public nextInGroup: NumberedBeatContainerGlyph | null = null;

    public override doLayout(): void {
        const onNotes = this.onNotes as NumberedBeatGlyph;
        onNotes.renderer = this.renderer;
        onNotes.container = this;
        onNotes.prepareNotes();
        super.doLayout();
    }

    /** Ties and tap arcs of the written numbers; dashes and repeated numbers carry none. */
    protected override createTies(n: Note): void {
        if (this.showsNote(n)) {
            this.createNoteTies(n);
            this.addTap(n);
        }
    }

    /** Note slurs of every note, written or not, attach to the written numbers; effect slurs only at written ones. */
    protected override createBeatTies(): void {
        super.createBeatTies();
        this.createSlurs(false, true);
        this.createLegato(false);
        this.createSlurs(true, false);
    }

    /**
     * One slur per pair of beats, above their top numbers; when those are one note tied across, above the highest
     * pair of written numbers below them that are not tied, if there is one.
     */
    protected override connect(
        kind: BowKind,
        start: Beat,
        origin: Note | null,
        end: Beat,
        destination: Note | null,
        forced: BeamDirection | null
    ): void {
        let s = origin;
        let e = destination;
        if (kind === BowKind.Slur) {
            let a = this._writtenBelow(start, null);
            let b = this._writtenBelow(end, null);
            s = a ?? s;
            e = b ?? e;
            while (a !== null && b !== null && a.tieDestination === b) {
                a = this._writtenBelow(start, a);
                b = this._writtenBelow(end, b);
            }
            if (a !== null && b !== null) {
                s = a;
                e = b;
            }
        }
        super.connect(kind, start, s, end, e, forced);
    }

    protected override slurNote(beat: Beat): Note | null {
        return this._writtenBelow(beat, null);
    }

    /** The highest written note of `beat` below `below`, or of all its notes when `below` is `null`. */
    private _writtenBelow(beat: Beat, below: Note | null): Note | null {
        const notes = beat.notes;
        let top: Note | null = null;
        for (let i = 0; i < notes.length; i++) {
            const n = notes[i];
            if (
                this.showsNote(n) &&
                (below === null || n.realValue < below.realValue) &&
                (top === null || n.realValue > top.realValue)
            ) {
                top = n;
            }
        }
        return top;
    }

    /** One effect slur per destination beat. */
    public override effectSlurGroup(note: Note): number {
        const destination = note.effectSlurDestination;
        return destination !== null ? destination.beat.id : -1;
    }

    protected override showsNote(note: Note): boolean {
        return (this.renderer as NumberedBarRenderer).isNoteDisplayed(note);
    }

    public override tieUp(_note: Note): boolean {
        return true;
    }

    /** Every number is its own column: a tie stands over its own number, inside a chord too. */
    public override isOuterHead(_note: Note, _up: boolean): boolean {
        return true;
    }

    /**
     * The number widened above by {@link NumberedNoteHeadGlyph.arcNumberGap} over the digit, or
     * {@link NumberedNoteHeadGlyph.arcDotGap} over its high octave dots; below by the same gaps under the duration
     * underlines and the low octave dots. Read from the number's current slot; without a number, its centre.
     */
    public override noteBox(note: Note, box: NoteBox): void {
        super.noteBox(note, box);
        const on = this.onNotes as NumberedBeatGlyph;
        const head = on.chord !== null ? on.chord.getHead(note) : on.noteHead;
        const centre = box.centreY;
        box.top = centre;
        box.bottom = centre;
        if (head === null) {
            return;
        }
        const metrics = this.renderer.smuflMetrics;
        const dots = head.octaveDots;
        const sp = metrics.oneStaffSpace;
        box.top -=
            NumberedNoteHeadGlyph.getTopExtent(metrics, head.height, dots) +
            (dots > 0 ? NumberedNoteHeadGlyph.arcDotGap : NumberedNoteHeadGlyph.arcNumberGap) * sp;
        box.bottom +=
            Math.max(
                head.height / 2 + this.underlinesHeight,
                NumberedNoteHeadGlyph.getBottomExtent(metrics, head.height, dots, head.underlinesHeight)
            ) +
            (dots < 0 ? NumberedNoteHeadGlyph.arcDotGap : NumberedNoteHeadGlyph.arcNumberGap) * sp;
    }

    /**
     * Moves the numbers with their accidentals and dots to the current slots of the renderer;
     * the horizontal layout stays as it is.
     */
    public updateVerticalPositions(): void {
        (this.onNotes as NumberedBeatGlyph).updateVerticalPositions();
        this.invalidateNoteExtent();
    }

    protected override getBoundsVisualWidth(visualX: number, width: number): number {
        // extend bounds to include dashes
        const dashes = this._dashes;
        if (dashes) {
            const lastDash = dashes[dashes.length - 1];
            return lastDash.x + lastDash.contentWidth - visualX;
        }
        return width;
    }

    protected override getBoundsRealWidth(realX: number, width: number): number {
        const dashes = this._dashes;
        if (dashes) {
            const lastDash = dashes[dashes.length - 1];
            return lastDash.x + lastDash.width - realX;
        }
        return width;
    }
}

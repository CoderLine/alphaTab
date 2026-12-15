import type { Note } from '@coderline/alphatab/model/Note';
import { TabSlurGlyph } from '@coderline/alphatab/rendering/glyphs/TabSlurGlyph';
import type { NumberedBarRenderer } from '@coderline/alphatab/rendering/NumberedBarRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * A slur above the numbers. Its ends are level: both sit at the height the higher of the two end numbers needs.
 * @internal
 */
export class NumberedSlurGlyph extends TabSlurGlyph {
    private _forSlide: boolean;

    public constructor(slurEffectId: string, startNote: Note, endNote: Note, forSlide: boolean, forEnd: boolean) {
        super(slurEffectId, startNote, endNote, forEnd);
        this._forSlide = forSlide;
    }

    protected override calculateTieDirection(): BeamDirection {
        return BeamDirection.Up;
    }

    protected override calculateStartY(): number {
        const startNoteRenderer = this.lookupStartBeatRenderer() as NumberedBarRenderer;
        const endNoteRenderer = this.lookupEndBeatRenderer() as NumberedBarRenderer | null;
        const y = startNoteRenderer.getNoteArcY(this.startNote);
        if (!endNoteRenderer || endNoteRenderer.staff !== startNoteRenderer.staff) {
            return y;
        }
        return Math.min(y, endNoteRenderer.getNoteArcY(this.endNote));
    }

    protected override caclculateEndY(): number {
        const endNoteRenderer = this.lookupEndBeatRenderer() as NumberedBarRenderer | null;
        if (!endNoteRenderer) {
            return this.calculateStartY();
        }
        const startNoteRenderer = this.lookupStartBeatRenderer() as NumberedBarRenderer;
        const y = endNoteRenderer.getNoteArcY(this.endNote);
        if (endNoteRenderer.staff !== startNoteRenderer.staff) {
            return y;
        }
        return Math.min(y, startNoteRenderer.getNoteArcY(this.startNote));
    }

    public tryExpand(startNote: Note, endNote: Note, forSlide: boolean, forEnd: boolean): boolean {
        // same type required
        if (this._forSlide !== forSlide) {
            return false;
        }
        // same start and endbeat
        if (this.startNote.beat.id !== startNote.beat.id) {
            return false;
        }
        if (this.endNote.beat.id !== endNote.beat.id) {
            return false;
        }
        const isForEnd = this.renderer === this.lookupEndBeatRenderer();
        if (isForEnd !== forEnd) {
            return false;
        }
        // slurs arc above the numbers, so they attach to the highest note
        if (startNote.realValue > this.startNote.realValue) {
            this.startNote = startNote;
        }
        if (endNote.realValue > this.endNote.realValue) {
            this.endNote = endNote;
        }
        return true;
    }
}

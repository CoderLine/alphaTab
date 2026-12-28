import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Note } from '@coderline/alphatab/model/Note';
import type { BarBounds } from '@coderline/alphatab/rendering/utils/BarBounds';
import type { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import type { NoteBounds } from '@coderline/alphatab/rendering/utils/NoteBounds';

/**
 * Represents the bounds of a single beat.
 * @public
 */
export class BeatBounds {
    /**
     * Gets or sets the reference to the parent {@link BarBounds}.
     */
    public barBounds!: BarBounds;

    /**
     * Gets or sets the drawn area of this beat: from its first element, like an accidental, to the end of its notes.
     * @remarks
     * The top and bottom are those of the {@link barBounds}: notes above or below the staff reach out of them.
     */
    public visualBounds!: Bounds;

    /**
     * Gets or sets x-position where the timely center of the notes for this beat is.
     * This is where the cursor should be at the time when this beat is played.
     */
    public onNotesX: number = 0;

    /**
     * Gets or sets the whole area of this beat, including the space up to the next beat.
     * @remarks
     * The top and bottom are those of the {@link barBounds}.
     */
    public realBounds!: Bounds;

    /**
     * Gets or sets the beat related to this bounds.
     */
    public beat!: Beat;

    /**
     * Gets or sets the individual note positions of this beat (if {@link CoreSettings.includeNoteBounds} was set to true).
     */
    public notes: NoteBounds[] | null = null;

    /**
     * Adds a new note to this bounds.
     * @param bounds The note bounds to add.
     */
    public addNote(bounds: NoteBounds): void {
        bounds.beatBounds = this;
        if (!this.notes) {
            this.notes = [bounds];
        } else {
            this.notes.push(bounds);
        }
    }

    /**
     * Tries to find a note at the given position.
     * @param x The X-position of the note to find.
     * @param y The Y-position of the note to find.
     * @returns The note at the given position or null if no note was found, or the note lookup was not enabled before rendering.
     */
    public findNoteAtPos(x: number, y: number): Note | null {
        const notes = this.notes;
        if (!notes) {
            return null;
        }
        // perf: can be likely optimized
        // a beat is mostly vertically aligned, we could sort the note bounds by Y
        // and then do a binary search on the Y-axis.
        for (const note of notes) {
            const bottom: number = note.noteHeadBounds.y + note.noteHeadBounds.h;
            const right: number = note.noteHeadBounds.x + note.noteHeadBounds.w;
            if (note.noteHeadBounds.x <= x && note.noteHeadBounds.y <= y && x <= right && y <= bottom) {
                return note.note;
            }
        }
        return null;
    }

    /**
     * Finishes the lookup object and optimizes itself for fast access.
     */
    public finish(scale: number = 1) {
        this.realBounds.scaleWith(scale);
        this.visualBounds.scaleWith(scale);
        this.onNotesX *= scale;

        if (this.notes) {
            for (const n of this.notes!) {
                n.finish(scale);
            }
        }
    }
}

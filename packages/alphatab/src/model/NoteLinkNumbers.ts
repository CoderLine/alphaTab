import type { Note } from '@coderline/alphatab/model/Note';

/**
 * Numbers the notes connected by ties, slurs, slides, hammer-ons or pull-offs within one written score, starting at 0
 * in the order they are asked for.
 * @internal
 */
export class NoteLinkNumbers {
    private _numbers: Map<Note, number> = new Map<Note, number>();

    public numberOf(note: Note): number {
        if (!this._numbers.has(note)) {
            this._numbers.set(note, this._numbers.size);
        }
        return this._numbers.get(note)!;
    }
}

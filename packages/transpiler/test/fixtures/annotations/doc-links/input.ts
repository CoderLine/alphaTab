import { Glyph } from './rendering/Glyph';

/**
 * Covers `{@link}` references in doc comments: each is written as a link of the target where
 * the target emits the linked declaration, otherwise as its text.
 *
 * Types and members: {@link Note}, {@link Note.style}, {@link Note.render}, {@link Note.create},
 * {@link Glyph} and {@link Glyph.x} of another namespace, {@link NoteKind}, {@link NoteKind.Ghost},
 * {@link NoteListener.onNote}, {@link NoteHandler}, {@link Box} and {@link Box.map} (generic),
 * {@link Note.object} (a keyword in Kotlin).
 *
 * Labels: {@link Note.style | the style}, {@link Glyph the glyph}.
 *
 * Kinds: {@linkcode Note}, {@linkplain Note.style}.
 *
 * Web pages: {@link https://www.alphatab.net/docs?a=1&b=2}, {@link https://www.alphatab.net the website}.
 *
 * No counterpart: {@link WebOnly}, {@link Note.webOnly}, {@link Unknown},
 * {@link Map}, {@link import('./rendering/Glyph').Glyph.owner}.
 *
 * @public
 */
export class Note {
    /**
     * The style, set before {@link Note.render} runs.
     */
    public style: number = 0;

    public object: number = 0;

    /**
     * Renders the note.
     * @param box the {@link Box} receiving the {@link Glyph}
     */
    public render(box: Box<Glyph>): void {}

    public static create(): Note {
        return new Note();
    }

    /**
     * @target web
     */
    public webOnly(): void {}
}

/**
 * @public
 */
export enum NoteKind {
    Normal = 0,
    /**
     * Like {@link NoteKind.Normal}, played quieter.
     */
    Ghost = 1
}

/**
 * @public
 */
export interface NoteListener {
    onNote(note: Note): void;
}

/**
 * @public
 */
export type NoteHandler = (note: Note) => void;

/**
 * @public
 */
export class Box<T> {
    public value: T | null = null;

    public map<U>(f: (v: T) => U): U | null {
        return this.value === null ? null : f(this.value);
    }
}

/**
 * @target web
 * @public
 */
export class WebOnly {}

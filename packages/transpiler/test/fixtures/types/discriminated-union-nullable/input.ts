/**
 * A discriminated union for shape commands.
 * @discriminated kind shape.
 * @public
 */
export type ShapeCommand =
    | { kind: 'shape.circle'; radius: number }
    | { kind: 'shape.rect'; width: number; height: number }
    | { kind: 'shape.point' };

/**
 * @public
 */
export class ShapeLog {
    public items: ShapeCommand[] = [];

    public last(): ShapeCommand | null {
        return this.items.length > 0 ? this.items[this.items.length - 1] : null;
    }

    public firstSized(): ShapeCommand | undefined {
        return this.items.find(c => c.kind !== 'shape.point');
    }
}

/**
 * @public
 */
export interface NoteOn {
    type: 'noteOn';
    key: number;
}

/**
 * @public
 */
export interface NoteOff {
    type: 'noteOff';
    key: number;
}

/**
 * @discriminated type
 * @public
 */
export type NoteEvent = NoteOn | NoteOff;

/**
 * @public
 */
export class NoteLog {
    public events: NoteEvent[] = [];

    public firstAbove(key: number): NoteEvent | undefined {
        return this.events.find(e => e.key > key);
    }
}

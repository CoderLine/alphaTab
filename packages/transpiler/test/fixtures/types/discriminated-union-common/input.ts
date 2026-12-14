/**
 * @public
 */
export interface NoteEvent {
    ticks: number;
    type: 'note';
    channel: number;
    key: number;
}

/**
 * @public
 */
export interface TempoEvent {
    ticks: number;
    type: 'tempo';
    channel: number;
    bpm: number;
}

/**
 * Variants declared as named interfaces. `ticks` and `channel` exist on every
 * variant with the same type, so they are accessible on the union itself.
 * @discriminated type
 * @public
 */
export type TimedEvent = NoteEvent | TempoEvent;

/**
 * @public
 */
export class EventTools {
    public shift(events: TimedEvent[], delta: number): void {
        for (const e of events) {
            e.ticks += delta;
        }
    }

    public lastTick(events: TimedEvent[]): number {
        return events.length > 0 ? events[events.length - 1].ticks : 0;
    }

    public tempos(events: TimedEvent[]): TempoEvent[] {
        return events.filter(e => e.type === 'tempo');
    }

    public notes(events: TimedEvent[]): NoteEvent[] {
        return events.filter((e): e is NoteEvent => e.type === 'note');
    }

    public late(events: TimedEvent[]): TimedEvent[] {
        return events.filter(e => e.ticks > 10);
    }
}

/**
 * @public
 */
export class WideTarget {
    public temposAsEvents(events: TimedEvent[]): TimedEvent[] {
        const all: TimedEvent[] = events.filter(e => e.type === 'tempo');
        return all;
    }

    public firstTempoBpm(events: TimedEvent[]): number {
        const tempos = events.filter(e => e.type === 'tempo');
        return tempos.length > 0 ? tempos[0].bpm : 0;
    }
}

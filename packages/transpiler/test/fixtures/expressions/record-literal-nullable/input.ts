/**
 * @record
 * @public
 */
export interface TickRange {
    startTick: number;
    endTick: number;
}

/**
 * A record literal in a branch of a conditional whose target is nullable.
 * @public
 */
export class RangeFactory {
    public make(start: number, end: number): TickRange | null {
        const range: TickRange | null = end > 0 ? { startTick: start, endTick: end } : null;
        return range;
    }
}

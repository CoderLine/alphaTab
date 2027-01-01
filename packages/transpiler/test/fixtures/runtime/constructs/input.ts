/** @internal */
export class Range {
    public start: int32;
    public end: int32;

    /** @internal */
    public constructor(start: int32, end: int32) {
        this.start = start;
        this.end = end;
    }

    /**
     * `new Range(length)`
     * @constructs
     */
    public static withLength(length: number): Range {
        return new Range(0, Math.trunc(length) as int32);
    }

    /**
     * The range all values are in.
     * @constructs
     */
    public static of(values: number[], margin: number = 0): Range {
        const range = new Range(0, 0);
        for (const value of values) {
            range._include(Math.trunc(value) as int32);
        }
        range.end = Math.trunc(range.end + margin) as int32;
        return range;
    }

    private _include(value: int32): void {
        this.start = Math.min(this.start, value);
        this.end = Math.max(this.end, value);
    }
}

/** @target web */
type Constructor<E, A> = new (size: int32, last: E | null) => A;

/**
 * @expand
 * @internal
 */
export abstract class Block<E extends number> {
    public size: int32;
    public last: E | null;

    public constructor(size: int32, last: E | null) {
        this.size = size;
        this.last = last;
    }

    /** @constructs */
    public static filled<E extends number, A extends Block<E>>(this: Constructor<E, A>, value: E): A {
        const block = new this(1, value);
        block.size = 2;
        return block;
    }
}

/** @internal */
export class ShortBlock extends Block<int16> {}

/** @internal */
export class ConstructsUser {
    public create(): number {
        const range = Range.withLength(5);
        const block = ShortBlock.filled(3);
        return range.end + Range.of([1, 2, 3], 1).end + block.size;
    }
}

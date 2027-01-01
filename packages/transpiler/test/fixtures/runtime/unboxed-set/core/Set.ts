/** @internal */
export class SetCursor {
    private _rest: number;

    public constructor(count: number) {
        this._rest = count;
    }

    public moveNext(): boolean {
        this._rest--;
        return this._rest >= 0;
    }
}

/**
 * @expand
 * @public
 */
export class Set<T> implements Iterable<T> {
    private _last: T | null = null;

    public constructor() {}

    /** @constructs */
    public static fromItems<T>(items: Iterable<T> | null): Set<T> {
        const set = new Set<T>();
        if (items !== null) {
            for (const item of items!) {
                set.add(item);
            }
        }
        return set;
    }

    public has(item: T): boolean {
        return this._last === item;
    }

    public add(item: T): void {
        this._last = item;
    }

    public forEach(action: (item: T, key: T, set: Set<T>) => void): void {
        action(this._last!, this._last!, this);
    }

    /** @used
     * @internal */
    public *keys(): Iterable<T> {
        yield this._last!;
    }

    public *[Symbol.iterator](): Iterator<T> {
        const cursor = new SetCursor(1);
        while (cursor.moveNext()) {
            yield this._last!;
        }
    }
}

/** @target kotlin
 * @public */
export class DoubleSet extends Set<number> {}

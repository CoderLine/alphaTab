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
        if (this._last !== null) {
            yield this._last!;
        }
    }
}

/** @target kotlin
 * @public */
export class DoubleSet extends Set<number> {}

import { Map, MapCursor } from 'src/collections/Map';

/**
 * The items of a {@link Set} as the keys of a map. In Kotlin this is another name of the map itself. In C#, whose maps
 * have no key `null`, the keys are structs around the items.
 * @target web
 * @internal
 */
export class SetItems<T> extends Map<T, boolean> {
    public override cursor(): SetCursor<T> {
        return new SetCursor<T>(this);
    }
}

/**
 * @target web
 * @internal
 */
export class SetCursor<T> extends MapCursor<T, boolean> {}

/**
 * `Set` as ECMA-262 (24.2) defines it. It can change while a loop runs over it, see {@link Map}.
 * @partial
 * @public
 */
export class Set<T> implements Iterable<T> {
    private readonly _items: SetItems<T> = new SetItems<T>();

    public constructor() {}

    /**
     * `new Set(items)`
     * @constructs
     */
    public static fromItems<T>(items: Iterable<T> | null): Set<T> {
        const set = new Set<T>();
        if (items !== null) {
            for (const item of items!) {
                set.add(item);
            }
        }
        return set;
    }

    public get size(): number {
        return this._items.size;
    }

    public has(item: T): boolean {
        return this._items.has(item);
    }

    /** @result web */
    public add(item: T): Set<T> {
        this._items.set(item, true);
        return this;
    }

    /** @result web */
    public delete(item: T): boolean {
        return this._items.delete(item);
    }

    public clear(): void {
        this._items.clear();
    }

    public forEach(action: (item: T, key: T, set: Set<T>) => void): void {
        const cursor = this._items.cursor();
        while (cursor.moveNext()) {
            action(cursor.key, cursor.key, this);
        }
    }

    /** @internal */
    public values(): Iterable<T> {
        return this._items.keys();
    }

    /** @internal */
    public keys(): Iterable<T> {
        return this._items.keys();
    }

    /** @internal */
    public *entries(): Iterable<[T, T]> {
        const cursor = this._items.cursor();
        while (cursor.moveNext()) {
            yield [cursor.key, cursor.key];
        }
    }

    public *[Symbol.iterator](): Iterator<T> {
        const cursor = this._items.cursor();
        while (cursor.moveNext()) {
            yield cursor.key;
        }
    }
}

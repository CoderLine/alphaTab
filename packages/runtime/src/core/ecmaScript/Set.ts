import { Map } from 'src/collections/Map';

/**
 * What all classes of sets have in common: `value instanceof Set` asks for it in Kotlin.
 * @internal
 */
export interface ISet {
    readonly size: number;
}

/**
 * `Set` as ECMA-262 (24.2) defines it. It can change while a loop runs over it, see {@link Map}.
 * @partial
 * @expand
 * @public
 */
export class Set<T> implements ISet, Iterable<T> {
    private readonly _items: Map<T, boolean> = new Map<T, boolean>();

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

/**
 * Kotlin boxes the elements of a generic class. This class takes the place of `Set<number>` there.
 * @target kotlin
 * @public
 */
export class DoubleSet extends Set<number> {
    /** @constructs */
    public static withItems(...items: number[]): DoubleSet {
        const set = new DoubleSet();
        for (const item of items) {
            set.add(item);
        }
        return set;
    }
}

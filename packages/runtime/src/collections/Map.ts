import { Items } from 'src/collections/Items';
import { List } from 'src/collections/List';
import { NativeArrays } from 'src/core/NativeArrays';

/**
 * What {@link Map} asks the platform about its keys. The calls name no type argument, as in {@link Items}.
 * @partial
 * @internal
 */
export class MapKeys {
    /** @target web */
    private static readonly _objectHashes = new WeakMap<object, int32>();
    /** @target web */
    private static readonly _bits = new DataView(new ArrayBuffer(8));

    /**
     * The key as it is stored and compared: `-0` becomes 0.
     * @target web
     * @partial
     */
    public static normalize<K>(key: K): K {
        return key === 0 ? (0 as K) : key;
    }

    /**
     * A number from 0 on that is equal for equal keys. `NaN` is one key.
     * @target web
     * @partial
     */
    public static hash<K>(key: K): int32 {
        let hash: int32 = 0;
        if (typeof key === 'number') {
            MapKeys._bits.setFloat64(0, key);
            hash = Number.isNaN(key) ? 0 : MapKeys._bits.getInt32(0) ^ MapKeys._bits.getInt32(4);
        } else if (typeof key === 'string') {
            for (let i = 0; i < key.length; i++) {
                hash = (Math.imul(hash, 31) + key.charCodeAt(i)) | 0;
            }
        } else if (typeof key === 'object' && key !== null) {
            hash = MapKeys._objectHashes.get(key) ?? Math.trunc(Math.random() * 2147483647);
            MapKeys._objectHashes.set(key, hash);
        }
        return hash & 0x7fffffff;
    }
}

/**
 * How {@link Map} grows.
 * @internal
 */
export class MapCapacities {
    /** Primes, because typical keys are multiples of a number (ticks) or follow each other (indexes). */
    private static readonly _primes: int32[] = [
        17, 37, 79, 163, 331, 673, 1361, 2729, 5471, 10949, 21911, 43853, 87719, 175447, 350899, 701819, 1403641,
        2807303
    ];

    /** The next larger number of entries to make room for. */
    public static after(capacity: int32): int32 {
        if (capacity < 8) {
            return capacity < 2 ? capacity + 1 : capacity * 2;
        }
        for (const prime of MapCapacities._primes) {
            if (prime > capacity) {
                return prime;
            }
        }
        return capacity * 2 + 1;
    }
}

/**
 * The entries of a {@link Map} in the order their keys were added, with a hash table. Kotlin uses these members. In C#
 * and Python members with the same names are written by hand for their own dictionary.
 * @target web
 * @target kotlin
 * @expand
 * @public
 */
export abstract class MapStorage<K, V> {
    private _keys: NativeArray<K> = NativeArrays.create<K>(0);
    private _values: NativeArray<V> = NativeArrays.create<V>(0);
    /** Per entry whether it was removed; `null` if none was. */
    private _removed: NativeArray<boolean> | null = null;
    /** Per bucket the index + 1 of its first entry; `null` up to 8 entries, whose keys are compared one by one. */
    private _buckets: NativeArray<int32> | null = null;
    /** Per entry its hash, and the index + 1 of the next entry in its bucket. */
    private _links: NativeArray<int32> = NativeArrays.create<int32>(0);
    /** The entries including the removed ones. */
    private _used: int32 = 0;
    private _count: int32 = 0;

    /** @internal */
    public get count(): int32 {
        return this._count;
    }

    public has(key: K): boolean {
        return this._find(MapKeys.normalize(key)) >= 0;
    }

    public get(key: K): V | undefined {
        const index: int32 = this._find(MapKeys.normalize(key));
        if (index < 0) {
            return undefined;
        }
        return this._values[index];
    }

    /**
     * A new key goes to the end, also when it was removed before.
     * @internal
     */
    public put(key: K, value: V): void {
        const stored: K = MapKeys.normalize(key);
        let index: int32 = this._find(stored);
        if (index < 0) {
            if (this._used === this._keys.length) {
                this._grow();
            }
            index = this._append(stored);
        }
        this._values[index] = value;
    }

    /**
     * @returns whether the key existed.
     * @internal
     */
    public removeKey(key: K): boolean {
        const index: int32 = this._find(MapKeys.normalize(key));
        if (index < 0) {
            return false;
        }
        if (this._removed === null) {
            this._removed = NativeArrays.create<boolean>(this._keys.length);
        }
        this._removed![index] = true;
        this._keys[index] = undefined as unknown as K;
        this._values[index] = undefined as unknown as V;
        this._count--;
        if (this._buckets !== null) {
            this._unlink(this._buckets!, index);
        }
        return true;
    }

    /** @internal */
    public removeAll(): void {
        this._allocate(0);
        this._count = 0;
    }

    /**
     * The index of the entry behind the one at `index`, or -1.
     * @internal
     */
    public nextIndex(index: int32): int32 {
        let next: int32 = index + 1;
        while (next < this._used && this._isRemoved(next)) {
            next++;
        }
        return next < this._used ? next : -1;
    }

    /** @internal */
    public keyAt(index: int32): K {
        return this._keys[index];
    }

    /** @internal */
    public valueAt(index: int32): V {
        return this._values[index];
    }

    /** The index of the entry with a normalized key, or -1. */
    private _find(key: K): int32 {
        if (this._buckets === null) {
            for (let i: int32 = 0; i < this._used; i++) {
                if (Items.isSame(this._keys[i], key) && !this._isRemoved(i)) {
                    return i;
                }
            }
            return -1;
        }
        const buckets = this._buckets!;
        const links = this._links;
        const hash: int32 = MapKeys.hash(key);
        let index: int32 = buckets[(hash % buckets.length) as int32] - 1;
        while (index >= 0 && !(links[2 * index] === hash && Items.isSame(this._keys[index], key))) {
            index = links[2 * index + 1] - 1;
        }
        return index;
    }

    private _isRemoved(index: int32): boolean {
        return this._removed !== null && this._removed![index];
    }

    /** Adds the key of a new entry. The caller ensures the room and sets the value. */
    private _append(key: K): int32 {
        const index: int32 = this._used;
        this._used++;
        this._count++;
        this._keys[index] = key;
        if (this._buckets !== null) {
            const buckets = this._buckets!;
            const hash: int32 = MapKeys.hash(key);
            const bucket: int32 = (hash % buckets.length) as int32;
            this._links[2 * index] = hash;
            this._links[2 * index + 1] = buckets[bucket];
            buckets[bucket] = index + 1;
        }
        return index;
    }

    private _unlink(buckets: NativeArray<int32>, index: int32): void {
        const links = this._links;
        const bucket: int32 = (links[2 * index] % buckets.length) as int32;
        const next: int32 = links[2 * index + 1];
        if (buckets[bucket] === index + 1) {
            buckets[bucket] = next;
            return;
        }
        let previous: int32 = buckets[bucket] - 1;
        while (links[2 * previous + 1] !== index + 1) {
            previous = links[2 * previous + 1] - 1;
        }
        links[2 * previous + 1] = next;
    }

    private _allocate(capacity: int32): void {
        const isHashed = capacity > 8;
        this._keys = NativeArrays.create<K>(capacity);
        this._values = NativeArrays.create<V>(capacity);
        this._removed = null;
        this._buckets = isHashed ? NativeArrays.create<int32>(capacity) : null;
        this._links = isHashed ? NativeArrays.create<int32>(2 * capacity) : NativeArrays.create<int32>(0);
        this._used = 0;
    }

    /** Makes room for another entry and leaves out the removed ones. */
    private _grow(): void {
        const used: int32 = this._used;
        const keys = this._keys;
        const values = this._values;
        const removed = this._removed;
        this._allocate(this._count * 2 > used || used === 0 ? MapCapacities.after(used) : used);
        this._count = 0;
        for (let i: int32 = 0; i < used; i++) {
            if (removed === null || !removed![i]) {
                const index: int32 = this._append(keys[i]);
                this._values[index] = values[i];
            }
        }
    }
}

/**
 * A position in the entries of a {@link Map}, before the first one at the start.
 * @target web
 * @target kotlin
 * @expand
 * @internal
 */
export class MapEntries<K, V> {
    private readonly _storage: Map<K, V>;
    private _index: int32 = -1;

    public constructor(storage: Map<K, V>) {
        this._storage = storage;
    }

    public get key(): K {
        return this._storage.keyAt(this._index);
    }

    public get value(): V {
        return this._storage.valueAt(this._index);
    }

    /** @returns whether there is a next entry. */
    public moveNext(): boolean {
        const next: int32 = this._storage.nextIndex(this._index);
        if (next < 0) {
            return false;
        }
        this._index = next;
        return true;
    }
}

/**
 * An entry as a loop over a {@link Map} gets it in C# and Kotlin. In JavaScript it is `[key, value]`.
 * @target web
 * @target kotlin
 * @expand
 * @open
 * @public
 */
export class MapEntry<K, V> {
    private readonly _key: K;
    private readonly _value: V;

    public constructor(key: K, value: V) {
        this._key = key;
        this._value = value;
    }

    public get key(): K {
        return this._key;
    }

    public get value(): V {
        return this._value;
    }

    /** @constructs */
    public static empty<K, V>(): MapEntry<K, V> {
        return new MapEntry<K, V>(undefined as unknown as K, undefined as unknown as V);
    }

    public component1(): K {
        return this.key;
    }

    public component2(): V {
        return this.value;
    }
}

/**
 * A map with keys and values of any type.
 * @target web
 * @target kotlin
 * @public
 */
export interface IMap {
    readonly size: number;
    clear(): void;
}

/**
 * `Map` as ECMA-262 (24.1) defines it. The map can change while a loop runs over it: the loop skips removed entries
 * and visits new ones.
 *
 * In C# the class still derives from `Dictionary`, whose `Keys`, `Values` and iterator have other types. There the
 * members of JavaScript belong to the interface `IMap`.
 * @partial
 * @open
 * @expand
 * @public
 */
export class Map<K, V> extends MapStorage<K, V> implements IMap, Iterable<MapEntry<K, V>> {
    private _version: int32 = 0;
    /** Where the next removal is recorded for running loops; `null` if no loop ever ran. */
    private _removals: MapRemoval<K> | null = null;

    /**
     * @target web
     * @target kotlin
     */
    public constructor() {
        super();
    }

    /**
     * `new Map(entries)`
     * @constructs
     */
    public static fromEntries<K, V>(entries: Iterable<[K, V]>): Map<K, V> {
        const map = new Map<K, V>();
        for (const [key, value] of entries) {
            map.set(key, value);
        }
        return map;
    }

    /**
     * `new Map(map)`
     * @target kotlin
     * @constructs
     */
    public static copyOf<K, V>(other: Map<K, V>): Map<K, V> {
        const map = new Map<K, V>();
        const cursor = other.cursor();
        while (cursor.moveNext()) {
            map.set(cursor.key, cursor.value);
        }
        return map;
    }

    public get size(): number {
        return this.count;
    }

    /** @result web */
    public set(key: K, value: V): Map<K, V> {
        const count: int32 = this.count;
        this.put(key, value);
        if (this.count !== count) {
            this._version++;
        }
        return this;
    }

    /** @result web */
    public delete(key: K): boolean {
        if (!this.has(key)) {
            return false;
        }
        if (this._removals !== null) {
            const removed = new List<K>();
            removed.add(key);
            this._recordRemoval(removed);
        }
        this._version++;
        return this.removeKey(key);
    }

    /**
     * @targetName csharp RemoveEntries
     * @internal csharp
     */
    public clear(): void {
        if (this._removals !== null) {
            this._recordRemoval(this._allKeys());
        }
        this._version++;
        this.removeAll();
    }

    /**
     * @targetName kotlin forEachItem
     * @internal
     */
    public forEach(action: (value: V, key: K, map: Map<K, V>) => void): void {
        const cursor = this.cursor();
        while (cursor.moveNext()) {
            action(cursor.value, cursor.key, this);
        }
    }

    /**
     * @targetName csharp KeyItems
     * @internal csharp
     * @used
     */
    public *keys(): Iterable<K> {
        const cursor = this.cursor();
        while (cursor.moveNext()) {
            yield cursor.key;
        }
    }

    /**
     * @targetName csharp ValueItems
     * @internal csharp
     * @used
     */
    public *values(): Iterable<V> {
        const cursor = this.cursor();
        while (cursor.moveNext()) {
            yield cursor.value;
        }
    }

    /**
     * @targetName csharp TupleItems
     * @internal csharp
     * @used
     */
    public *entries(): Iterable<[K, V]> {
        const cursor = this.cursor();
        while (cursor.moveNext()) {
            yield [cursor.key, cursor.value];
        }
    }

    /**
     * A loop over the map. The one of JavaScript is {@link entries}.
     * @targetName csharp EntryItems
     * @internal csharp
     * @used
     */
    public *[Symbol.iterator](): Iterator<MapEntry<K, V>> {
        const cursor = this.cursor();
        while (cursor.moveNext()) {
            yield new MapEntry<K, V>(cursor.key, cursor.value);
        }
    }

    /**
     * Runs over the entries without an object per entry.
     * @internal
     * @used
     */
    public cursor(): MapCursor<K, V> {
        return new MapCursor<K, V>(this);
    }

    /**
     * Runs over the entries from the given position on. Valid until a key is added or removed.
     * @internal
     */
    public entriesFrom(position: int32): MapEntries<K, V> {
        const entries = new MapEntries<K, V>(this);
        for (let i: int32 = 0; i < position; i++) {
            entries.moveNext();
        }
        return entries;
    }

    /**
     * Changes with every added or removed key.
     * @internal
     */
    public get version(): int32 {
        return this._version;
    }

    /**
     * Where a cursor finds the removals from now on.
     * @internal
     */
    public watchRemovals(): MapRemoval<K> {
        if (this._removals === null) {
            this._removals = new MapRemoval<K>();
        }
        this._removals!.isWatched = true;
        return this._removals!;
    }

    private _recordRemoval(keys: List<K>): void {
        const removal = this._removals!;
        const next = new MapRemoval<K>();
        if (removal.isWatched) {
            removal.before = this._allKeys();
        }
        removal.keys = keys;
        removal.next = next;
        this._removals = next;
    }

    private _allKeys(): List<K> {
        const keys = new List<K>();
        const entries = this.entriesFrom(0);
        while (entries.moveNext()) {
            keys.add(entries.key);
        }
        return keys;
    }
}

/**
 * One removal from a {@link Map}, as running cursors need it. The last one of the chain is still empty.
 * @expand
 * @internal
 */
export class MapRemoval<K> {
    public next: MapRemoval<K> | null = null;
    /** The removed keys. */
    public keys: List<K> | null = null;
    /** Whether a cursor waits here and needs {@link before}. */
    public isWatched: boolean = false;
    /** All keys before the removal. */
    public before: List<K> | null = null;
}

/**
 * Runs over the entries of a {@link Map} that can change meanwhile. Starts before the first entry.
 * @expand
 * @internal
 */
export class MapCursor<K, V> {
    private readonly _map: Map<K, V>;
    private _entries: MapEntries<K, V>;
    private _version: int32;
    private _removals: MapRemoval<K>;
    private _visited: int32 = 0;

    public constructor(map: Map<K, V>) {
        this._map = map;
        this._removals = map.watchRemovals();
        this._version = map.version;
        this._entries = map.entriesFrom(0);
    }

    public get key(): K {
        return this._entries.key;
    }

    public get value(): V {
        return this._entries.value;
    }

    /** @returns whether there is a next entry. */
    public moveNext(): boolean {
        if (this._version !== this._map.version) {
            this._follow();
        }
        if (!this._entries.moveNext()) {
            return false;
        }
        this._visited++;
        return true;
    }

    /** Continues behind the visited entries that still exist: they are the first ones of the map. */
    private _follow(): void {
        if (this._removals.next !== null) {
            const visited = new Map<K, boolean>();
            const before = this._removals.before!;
            for (let i: int32 = 0; i < this._visited; i++) {
                visited.put(before.getAt(i), true);
            }
            while (this._removals.next !== null) {
                for (const key of this._removals.keys!) {
                    visited.removeKey(key);
                }
                this._removals = this._removals.next!;
            }
            this._visited = visited.count;
            this._map.watchRemovals();
        }
        this._version = this._map.version;
        this._entries = this._map.entriesFrom(this._visited);
    }
}

// Kotlin boxes the keys and values of a generic class. These classes take the place of the ones above there.

/** @target kotlin
 * @internal */
export class DoubleMapRemoval extends MapRemoval<number> {}

/** @target kotlin
 * @internal */
export class DoubleDoubleMapEntries extends MapEntries<number, number> {}

/** @target kotlin
 * @internal */
export class DoubleDoubleMapCursor extends MapCursor<number, number> {}

/** @target kotlin
 * @open
 * @public */
export class DoubleDoubleMapEntry extends MapEntry<number, number> {}

/** @target kotlin
 * @public */
export class DoubleDoubleMap extends Map<number, number> {}

/** @target kotlin
 * @internal */
export class DoubleBooleanMapEntries extends MapEntries<number, boolean> {}

/** @target kotlin
 * @internal */
export class DoubleBooleanMapCursor extends MapCursor<number, boolean> {}

/** @target kotlin
 * @open
 * @public */
export class DoubleBooleanMapEntry extends MapEntry<number, boolean> {}

/** @target kotlin
 * @public */
export class DoubleBooleanMap extends Map<number, boolean> {}

/** @target kotlin
 * @internal */
export class DoubleObjectMapEntries<V> extends MapEntries<number, V> {}

/** @target kotlin
 * @internal */
export class DoubleObjectMapCursor<V> extends MapCursor<number, V> {}

/** @target kotlin
 * @open
 * @public */
export class DoubleObjectMapEntry<V> extends MapEntry<number, V> {}

/** @target kotlin
 * @public */
export class DoubleObjectMap<V> extends Map<number, V> {}

/** @target kotlin
 * @internal */
export class ObjectDoubleMapEntries<K> extends MapEntries<K, number> {}

/** @target kotlin
 * @internal */
export class ObjectDoubleMapCursor<K> extends MapCursor<K, number> {}

/** @target kotlin
 * @open
 * @public */
export class ObjectDoubleMapEntry<K> extends MapEntry<K, number> {}

/** @target kotlin
 * @public */
export class ObjectDoubleMap<K> extends Map<K, number> {}

/** @target kotlin
 * @internal */
export class ObjectBooleanMapEntries<K> extends MapEntries<K, boolean> {}

/** @target kotlin
 * @internal */
export class ObjectBooleanMapCursor<K> extends MapCursor<K, boolean> {}

/** @target kotlin
 * @open
 * @public */
export class ObjectBooleanMapEntry<K> extends MapEntry<K, boolean> {}

/** @target kotlin
 * @public */
export class ObjectBooleanMap<K> extends Map<K, boolean> {}

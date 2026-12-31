import { Positions } from './core/Positions';

/**
 * The storage is written by hand in C#.
 * @target web
 * @target kotlin
 * @expand
 * @public
 */
export abstract class ListStorage<T> {
    private _items: NativeArray<T> = NativeArrays.create<T>(4);

    /** @internal */
    public get count(): int32 {
        return this._items.length;
    }

    /** @internal */
    public getAt(index: int32): T {
        return this._items[index];
    }

    /** @internal */
    public add(value: T): void {
        this._items[0] = value;
    }

    /** @internal */
    public toNative(): NativeArray<T> {
        return this._items;
    }
}

/**
 * @expand
 * @extensionMethods
 * @open
 * @public
 * @internal csharp
 */
export class List<T> extends ListStorage<T> implements Iterable<T> {
    public constructor() {
        super();
    }

    public *[Symbol.iterator](): Iterator<T> {
        for (let i: int32 = 0; i < this.count; i++) {
            yield this.getAt(i);
        }
    }

    /**
     * A missing element: `T?` needs two methods in C#.
     * @targetName kotlin popOrNull
     * @internal kotlin
     */
    public pop(): T | undefined {
        if (this.count === 0) {
            return undefined;
        }
        return this.getAt(0);
    }

    /**
     * @target kotlin
     * @targetName kotlin pop
     */
    public popExisting(): T {
        return this.pop()!;
    }

    /** @result web */
    public push(...items: T[]): number {
        for (const item of items) {
            this.add(item);
        }
        return this.count;
    }

    public map<R>(convert: (item: T, index: number, list: List<T>) => R): List<R> {
        const mapped = new List<R>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i), i, this));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToInt
     */
    public mapToInt(convert: (item: T) => int32): List<int32> {
        const mapped = new List<int32>();
        mapped.add(convert(this.getAt(0)));
        return mapped;
    }

    public slice(start: number = 0, end: number = 9): List<T> {
        const part = new List<T>();
        part.add(this.getAt(Positions.index(start + end)));
        return part;
    }

    /** The callback is passed on, so the method cannot be `inline`. */
    public some(test: (item: T, index: number, list: List<T>) => boolean): boolean {
        return List._any(this.map(test));
    }

    /**
     * Nobody calls it, so it is left out.
     * @internal
     */
    public unused(): void {}

    /**
     * Code written by hand calls it.
     * @used
     * @internal
     */
    public byHand(): void {}

    private static _any(values: List<boolean>): boolean {
        return values.count > 0;
    }

    /**
     * @target kotlin
     * @targetName kotlin splice
     * @hidden
     */
    public spliceWithoutResult(start: number): void {
        this.slice(start);
    }
}

/** @target kotlin
 * @public */
export class DoubleList extends List<number> {}
/** @target kotlin
 * @public */
export class IntList extends List<int32> {}
/** @target kotlin
 * @public */
export class BooleanList extends List<boolean> {}
/** @target kotlin
 * @public */
export class UByteList extends List<uint8> {
    public spread(): UnsignedArray<uint8> {
        return NativeArrays.toUnsigned<uint8>(this.toNative());
    }
}

/**
 * Keeps the internal members it calls.
 * @public
 */
export class ListUser {
    public use(items: string[]): number {
        items.push(...items);
        const last = items.slice().pop() ?? '';
        return items.some(i => i === last) ? items.map((_, i) => i).length : 0;
    }
}

/** @public */
export class Bytes {
    public slice(begin: number = 0, end: number = 9): Bytes {
        return begin < end ? this : new Bytes();
    }

    /** @targetName csharp KeyItems */
    public *keys(): Iterable<number> {
        yield 1;
    }
}

/** @partial
 * @internal */
class NativeArrays {
    /** @target web */
    public static create<T>(count: int32): NativeArray<T> {
        return new Array<T>(count) as unknown as NativeArray<T>;
    }
    /** @target web
     * @partial */
    public static toUnsigned<T>(array: NativeArray<T>): UnsignedArray<T> {
        return array;
    }
}

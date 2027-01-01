import { Positions } from './core/Positions';

/**
 * A type of its own in Kotlin only, whose function types box numbers.
 * @target web
 * @target kotlin
 * @expand
 * @public
 */
export type Order<T> = (a: T, b: T) => number;
/** @target kotlin
 * @public */
export type DoubleOrder = (a: number, b: number) => number;
/** @target kotlin
 * @internal */
export type BooleanOrder = (a: boolean, b: boolean) => number;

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

    public slice(start: number = 0, end: number = 9): List<T> {
        const part = new List<T>();
        part.add(this.getAt(Positions.index(start + end)));
        return part;
    }

    /** The callback is passed on, so the method cannot be `inline`. */
    public some(test: (item: T, index: number, list: List<T>) => boolean): boolean {
        return List._any(this.map(test));
    }

    /** Uses a private member, so it stays a call in the code of apps. */
    public every(check: (item: T, index: number, list: List<T>) => boolean): boolean {
        return check(this.getAt(0), 0, this) && List._any(this.map(_ => true));
    }

    public sort(compare: Order<T> | null = null): List<T> {
        if (compare === null) {
            return this.sort((_a, _b) => 0);
        }
        return compare(this.getAt(0), this.getAt(1)) > 0 ? this : this.slice();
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
}

/** @target kotlin
 * @public */
export class DoubleList extends List<number> {}
/** @target kotlin
 * @public */
export class BooleanList extends List<boolean> {}

/**
 * Keeps the internal members it calls.
 * @public
 */
export class ListUser {
    public use(items: string[]): number {
        items.push(...items);
        items.sort((a, b) => a.length - b.length);
        const last = items.slice().pop() ?? '';
        return items.some(i => i === last) ? items.map((_, i) => i).length : 0;
    }
}

/** @public */
export class Bytes implements Iterable<uint8> {
    public slice(begin: number = 0, end: number = 9): Bytes {
        return begin < end ? this : new Bytes();
    }

    /** @targetName csharp KeyItems */
    public *keys(): Iterable<number> {
        yield 1;
    }

    /** Kotlin has no iterator of its own for unsigned numbers. */
    public *[Symbol.iterator](): Iterator<uint8> {
        yield 2;
    }
}

/** @partial
 * @internal */
class NativeArrays {
    /** @target web */
    public static create<T>(count: int32): NativeArray<T> {
        return new Array<T>(count) as unknown as NativeArray<T>;
    }
}

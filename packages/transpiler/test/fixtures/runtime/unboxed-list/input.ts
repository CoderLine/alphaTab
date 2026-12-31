/**
 * @expand
 * @internal
 */
export class List<T> implements Iterable<T> {
    private _last: T = undefined as unknown as T;

    public add(item: T): List<T> {
        this._last = item;
        return this;
    }

    public last(): T {
        return this._last;
    }

    public *[Symbol.iterator](): Iterator<T> {
        yield this._last;
    }

    public *entries(): Iterator<[number, T]> {
        yield [0, this._last];
    }

    public convert<R>(convert: (item: T) => R): List<R> {
        const list = new List<R>();
        list.add(convert(this.last()));
        return list;
    }
}

/** @target kotlin
 * @internal */
export class DoubleList extends List<number> {}

/** @target kotlin
 * @internal */
export class IntList extends List<int32> {}

/** @internal */
export class ListUser {
    public numbers: List<number> = new List<number>();
    public nullable: List<number | null> = new List<number | null>();
    public names: List<string> = new List<string>().add('a');
    public array: number[] = [];

    public last(ints: List<int32>): number {
        const all = new List<List<number>>();
        all.add(this.numbers);
        return ints.last() + all.last().last();
    }
}

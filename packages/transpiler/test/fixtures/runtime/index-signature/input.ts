/** @public */
export class FloatWindow implements Iterable<number> {
    [index: number]: number;

    private _items: number[] = [1, 2];

    /** @internal */
    public getAt(index: int32): float32 {
        return Math.fround(this._items[index]) as float32;
    }

    /** @internal */
    public setAt(index: int32, value: float32): void {
        this._items[index] = value;
    }

    /** @internal */
    public toElement(value: number): float32 {
        return Math.fround(value) as float32;
    }

    public *[Symbol.iterator](): Iterator<number> {
        for (let i: int32 = 0; i < this._items.length; i++) {
            yield this.getAt(i);
        }
    }
}

/** @internal */
export class Names<T> {
    [index: number]: T;

    private _items: T[] = [];

    public getAt(index: int32): T {
        return this._items[index];
    }

    public setAt(index: int32, value: T): void {
        this._items[index] = value;
    }
}

/** @internal */
export class IndexUser {
    public sum(window: FloatWindow, names: Names<string>, position: number): number {
        let sum = 0;
        for (const value of window) {
            sum += value;
        }
        const index: int32 = 1;
        window[index] = sum;
        window[0] += 2;
        names[0] = names[index] + 'x';
        return window[index] + window[position];
    }
}

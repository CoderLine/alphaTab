/**
 * A window on numbers.
 * @expand
 * @internal
 */
export abstract class Numbers<E extends number> {
    protected readonly _items: E[];
    /** The numbers in front of these. */
    public previous: Numbers<E> | null = null;

    public constructor(items: E[]) {
        this._items = items;
    }

    /** The conversion of a stored number. */
    protected abstract toElement(value: number): E;
    protected abstract create(items: E[]): Numbers<E>;

    protected missing(): E {
        return undefined as unknown as E;
    }

    public first(): E {
        const items: E[] = this._items;
        return items.length > 0 ? items[0] : this.missing();
    }

    /** A copy that shares nothing. */
    public copy(): Numbers<E> {
        const copy = this.create(this._items.slice());
        copy.previous = this;
        return copy;
    }

    public forEach(action: (value: E, index: number, all: Numbers<E>) => void): void {
        for (let i: int32 = 0; i < this._items.length; i++) {
            action(this._items[i], i, this);
        }
    }
}

/** @internal */
export class Shorts extends Numbers<int16> {
    public static readonly size: number = 2;

    protected override toElement(value: number): int16 {
        return ((value << 16) >> 16) as int16;
    }

    protected override create(items: int16[]): Shorts {
        return new Shorts(items);
    }
}

/** @internal */
export class Floats extends Numbers<float32> {
    protected override toElement(value: number): float32 {
        return Math.fround(value) as float32;
    }

    protected override create(items: float32[]): Floats {
        return new Floats(items);
    }

    protected override missing(): float32 {
        return Math.fround(-1) as float32;
    }
}

/**
 * @expand
 * @internal
 */
export abstract class Box<T> {
    public items: T[] = [];
}

/** @internal */
export class OptionalTexts extends Box<string | null> {}

/** @internal */
export class ExpandUser {
    public sum(shorts: Shorts, floats: Floats): number {
        return shorts.copy().first() + floats.first();
    }
}

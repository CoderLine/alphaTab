/**
 * @expand
 * @open
 * @public
 */
export class Map<K, V> {
    private _key: K | null = null;
    private _value: V | null = null;

    public get(key: K): V | undefined {
        if (this._key !== key) {
            return undefined;
        }
        return this._value!;
    }

    /** Another method with variants, which nobody calls. */
    public getLast(isKnown: boolean): V | undefined {
        if (!isKnown) {
            return undefined;
        }
        return this._value!;
    }

    public has(key: K): boolean {
        return this._key === key;
    }

    /** @used
     * @internal */
    public cursor(): Map<K, V> {
        return this;
    }

    public keys(): Iterable<K> {
        return [this._key!];
    }

    public values(): Iterable<V> {
        return [this._value!];
    }
}

/** @target kotlin
 * @public */
export class ObjectDoubleMap<K> extends Map<K, number> {}
/** @target kotlin
 * @public */
export class DoubleDoubleMap extends Map<number, number> {}
/** @target kotlin
 * @public */
export class DoubleObjectMap<V> extends Map<number, V> {}
/** @target kotlin
 * @public */
export class ObjectBooleanMap<K> extends Map<K, boolean> {}

/** @internal */
export enum Side {
    Left = 1,
    Right = 2
}

/** @public */
export class Results {
    private static readonly _none: number = -1;
    private static _last: number = 0;

    public unboxed(widths: Map<string, number>, rows: Map<number, number>, fallback: number): number {
        let sum = widths.get('a')! * 2 + (rows.get(1) ?? 0) + (rows.get(2) ?? -1);
        sum += (widths.get('b') ?? fallback) + (widths.get('c') ?? Results._none);
        sum -= rows.get(rows.get(3)!)!;
        return sum;
    }

    /** Only numbers are objects that a lookup creates. */
    public others(names: Map<number, string>, flags: Map<string, boolean>, sides: Map<string, Side>): string {
        const name = names.get(1);
        const isSet = flags.get('a') ?? false;
        return name !== undefined && isSet && sides.get('b') === Side.Left ? name : names.get(2)!;
    }

    public boxed(widths: Map<string, number>, optional: Map<string, number> | undefined): number {
        const width = widths.get('a');
        const other = widths.get('b') ?? this._compute();
        const third = optional?.get('c') ?? Results._last;
        return (width === undefined ? 0 : width) + other + third;
    }

    public loops(widths: Map<string, number>, optional: Map<number, string> | undefined): number {
        let sum = 0;
        for (const width of widths.values()) {
            sum += width;
        }
        for (const key of optional!.keys()) {
            sum += key;
        }
        return sum;
    }

    public muted(widths: Map<string, number>): boolean {
        // transpiler-ignore boxed-number: runs once per song
        const width = widths.get('a');
        // transpiler-ignore boxed-number: applies to the whole statement
        if (width !== undefined) {
            return widths.get('b') === width;
        }
        return false;
    }

    public wrongComments(widths: Map<string, number>): number {
        // transpiler-ignore boxed-number
        const width = widths.get('a');
        // transpiler-ignore boxed-numbers: no such name
        const other = widths.get('b')!;
        // transpiler-ignore boxed-number: nothing to mute
        return width === undefined ? other : width;
    }

    private _compute(): number {
        return 1;
    }
}

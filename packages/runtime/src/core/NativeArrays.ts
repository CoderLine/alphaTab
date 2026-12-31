/**
 * The operations on {@link NativeArray} every platform supplies. In the browser a plain array stands for it, or a
 * `Uint8Array` for a block of bytes.
 * @partial
 * @internal
 */
export class NativeArrays {
    /**
     * An array with the default values of the platform: 0, `false` or `null`. The browser does not know `T` and
     * always takes 0. The transpiler prints the creation of the array itself.
     * @target web
     */
    public static create<T>(count: int32): NativeArray<T> {
        return new Array<number>(count).fill(0) as unknown as NativeArray<T>;
    }

    /**
     * Whether `index` is inside. It is the only range check of an access, so platforms write it in the form their
     * compiler recognizes.
     * @target web
     * @partial
     */
    public static has<T>(array: NativeArray<T>, index: int32): boolean {
        return index >= 0 && index < array.length;
    }

    /**
     * Copies `count` elements. Both ranges may overlap.
     * @target web
     * @partial
     */
    public static copy<T>(source: NativeArray<T>, from: int32, target: NativeArray<T>, to: int32, count: int32): void {
        for (let i = 0; i < count; i++) {
            // from the end if the target is behind, so that no element is overwritten before it is copied
            const offset = to > from ? count - 1 - i : i;
            target[to + offset] = source[from + offset];
        }
    }

    /**
     * Writes `value` to the elements from `from` up to `to`, `to` not included.
     * @target web
     * @partial
     */
    public static fill<T>(target: NativeArray<T>, value: T, from: int32, to: int32): void {
        for (let i = from; i < to; i++) {
            target[i] = value;
        }
    }

    /**
     * What a callback gets for an element of `array` that no longer exists: `undefined`. Platforms without it give
     * `null` for objects and `NaN` for floating point numbers. For all other types it is a `RangeError`, as for every
     * index that does not exist.
     * @target web
     * @partial
     */
    public static missing<T>(_array: NativeArray<T>): T {
        return undefined as T;
    }

    /**
     * The same elements as the unsigned array of Kotlin.
     * @target web
     * @partial
     */
    public static toUnsigned<T>(array: NativeArray<T>): UnsignedArray<T> {
        return array as UnsignedArray<T>;
    }

    /**
     * The same elements as an unsigned array of Kotlin has.
     * @target web
     * @partial
     */
    public static ofUnsigned<T>(array: UnsignedArray<T>): NativeArray<T> {
        return array;
    }
}

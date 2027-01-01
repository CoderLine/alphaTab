/**
 * The rules of ECMA-262 for indexes, positions and lengths, shared by lists, typed arrays and buffers.
 * @internal
 */
export class Positions {
    /** `ToIntegerOrInfinity` (7.1.5): without fraction. `NaN` and `-0` are 0. */
    private static _toWhole(value: number): number {
        // the sum of -0 and 0 is 0
        return Number.isNaN(value) ? 0 : Math.trunc(value) + 0;
    }

    /** `value` moved into 0 to `length`. */
    public static clamp(value: number, length: int32): int32 {
        if (value >= length) {
            return length;
        }
        return value > 0 ? value | 0 : 0;
    }

    /** The start or end of `slice`, `fill` and the like: negative values count from the end. */
    public static relative(position: number, length: int32): int32 {
        const whole = Positions._toWhole(position);
        return Positions.clamp(whole < 0 ? whole + length : whole, length);
    }

    /** The first index `lastIndexOf` looks at, -1 if there is none. */
    public static last(position: number, length: int32): int32 {
        const whole = Positions._toWhole(position);
        return (Positions.clamp((whole < 0 ? whole + length : whole) + 1, length) - 1) as int32;
    }

    /** The index `at` reads, -1 if it is outside. */
    public static at(index: number, length: int32): int32 {
        const whole = Positions._toWhole(index);
        const position = whole < 0 ? whole + length : whole;
        return position >= 0 && position < length ? (Math.trunc(position) as int32) : -1;
    }

    /**
     * The index of `items[index]` for an index that is not known to be whole, -1 if no element can have it: reading
     * `items[1.5]` is then the same error as every other missing index.
     * @used
     */
    public static index(index: number): int32 {
        const whole: int32 = index | 0;
        return whole === index ? whole : -1;
    }

    /** How an error names an index: {@link index} gives -1 also for one with a fraction. */
    public static nameOf(index: int32): string {
        return index === -1 ? '-1, or an index with a fraction,' : `${index}`;
    }

    /** `ToIndex` (7.1.22): whole and from 0 to 2^53 - 1; everything else is a `RangeError`. */
    public static toIndex(value: number): number {
        const whole = Positions._toWhole(value);
        if (whole < 0 || whole > 9007199254740991) {
            throw new RangeError(`Invalid index or length: ${value}`);
        }
        return whole;
    }

    /** `ToIndex`, with a `RangeError` also above `max`. */
    public static toLength(value: number, max: int32): int32 {
        const whole = Positions.toIndex(value);
        if (whole > max) {
            throw new RangeError(`Invalid index or length: ${value}`);
        }
        return Math.trunc(whole) as int32;
    }
}

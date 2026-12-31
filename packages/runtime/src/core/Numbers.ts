/**
 * Conversions of numbers as ECMA-262 defines them.
 * @internal
 */
export class Numbers {
    /** `ToInt32` (7.1.6): what `value | 0` and all bit operations do first. */
    public static toInt32(value: number): int32 {
        if (value >= -2147483648 && value <= 2147483647) {
            return (value | 0) as int32;
        }
        if (Number.isNaN(value) || value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY) {
            return 0;
        }
        return ((Math.trunc(value) % 4294967296) | 0) as int32;
    }
}

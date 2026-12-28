/**
 * Arguments of `int32` parameters that C# types as `int` by itself: the `Count`/`Length` of arrays
 * and strings, and sums of integer literals. Kotlin needs `length.toInt()` for the lists and
 * unsuffixed literals.
 * @internal
 */
export class FamilyIntArguments {
    public take(v: int32): int32 {
        return v;
    }

    public takeUnsigned(v: uint32): uint32 {
        return v;
    }

    public lengths(values: Array<number>, text: string, ints: int32[]): int32 {
        const n: int32 = values.length;
        return this.take(values.length) + this.take(text.length) + this.take(ints.length) + n;
    }

    public constants(): int32 {
        const u: uint32 = this.takeUnsigned(6 + 1);
        const f: float32 = 1 + 2;
        return this.take(346 + 5) + this.take(-1 + 4 + 2) + (u as int32) + ((f + 0) | 0);
    }

    public unchanged(values: Array<number>, text: string): number {
        return values.length + text.length + (346 + 5);
    }
}

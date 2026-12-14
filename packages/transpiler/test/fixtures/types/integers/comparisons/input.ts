/**
 * Comparisons with family operands (§9.4): `int32` against `number` relationally as is, `==`
 * against `number` in double, narrow against `int32` in `int`, and `uint32` against a signed
 * integer as a 64-bit compare.
 * @internal
 */
export class FamilyComparisons {
    public relational(i: int32, d: number, s: int16, b: uint8): boolean {
        return i < d && s >= i && b > 3 && d <= s && b < d;
    }

    public equality(i: int32, d: number, s: int16, f: float32): boolean {
        return i === d || s === 5 || s !== i || f === d || f == 0;
    }

    public unsigned(u: uint32, i: int32, v: uint32, b: uint8): boolean {
        return u < i || u === v || u >= 1 || u > b || u === 0xffffffff;
    }
}

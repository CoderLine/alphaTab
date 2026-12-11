/**
 * Arithmetic with family operands (§9.4): C#'s promotions, `/` and `%` in double, `float32`
 * operands widened to double, `uint32` mixed with `int32` in 64 bits, literals typed by the
 * promoted type, string conversion, and compound assignments.
 * @internal
 */
export class FamilyArithmetic {
    public sum(a: int32, b: int32): int32 {
        return a + b - 1;
    }

    public narrow(s1: int16, s2: int16): number {
        const i: int32 = s1 + s2;
        const d = s1 * s2;
        return i + d;
    }

    public mixedWithNumber(i: int32, d: number): number {
        return i * d + i / 2 + d / i;
    }

    public division(a: int32, b: int32): number {
        return a / b;
    }

    public remainder(a: int32, b: int32): number {
        const byLiteral: int32 = a % 4;
        return byLiteral + (a % b);
    }

    public floats(f: float32, g: float32, i: int32): number {
        return f * g + f * i + f;
    }

    public unsigned(u: uint32, v: uint32, b: uint8): uint32 {
        return u + v + 1 + b;
    }

    public mixedSignedness(u: uint32, i: int32): int32 {
        const wide = u + i;
        return (u - i) as int32;
    }

    public negate(s: int16, u: uint32): number {
        const a: int32 = -s;
        return a + -u;
    }

    public text(i: int32, f: float32): string {
        return 'i=' + i + `, f=${f}`;
    }

    public compound(i: int32, s: int16, u: uint32): int32 {
        i += 2;
        i -= s;
        i *= 3;
        u += 1;
        s += 1;
        s -= i;
        let f: float32 = 0;
        f += 1;
        return i + s;
    }

    public increments(i: int32, s: int16): int32 {
        i++;
        --s;
        return i + s;
    }

    public math(i: int32, j: int32): number {
        return Math.abs(i) + Math.max(i, j);
    }

    public conditional(c: boolean, i: int32, s: int16): int32 {
        const a: int32 = c ? i : 0;
        const b: int32 = c ? s : i;
        return a + b;
    }
}

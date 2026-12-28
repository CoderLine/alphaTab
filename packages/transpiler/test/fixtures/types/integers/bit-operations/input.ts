/**
 * Bit operations with family operands (§9.4 c): `uint32` operands reinterpreted as `int32`,
 * narrow operands widened to `int`, `>>>` as an unsigned shift with a `uint32` result, and
 * `| 0` / `>>> 0` stored into family slots.
 * @internal
 */
export class FamilyBits {
    public ints(a: int32, b: int32): int32 {
        return ((a & 0xff) | (b << 8)) ^ ~a;
    }

    public narrow(s: int16, b: uint8): int32 {
        return (s & 0x7fff) | (b << 16) | (s >> 2);
    }

    public unsignedOperands(u: uint32, i: int32): int32 {
        return (u & 0xffff0000) | (i >>> 1) | ~u;
    }

    public unsignedShift(i: int32, u: uint32, n: int32): uint32 {
        const a: uint32 = i >>> n;
        const b: uint32 = u >>> 0;
        return (a >>> 1) + b;
    }

    public fromNumber(x: number): int32 {
        const i: int32 = x | 0;
        const u: uint32 = x >>> 0;
        return i + ((u >>> 16) & 0xff);
    }

    public hash(h: int32, c: int32): int32 {
        return (h * 31 + c) | 0;
    }

    public toNumber(a: int32): number {
        return a & 1;
    }
}

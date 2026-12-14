/**
 * Explicit casts (§9.5): narrowing between integer types, `number` to integer from integral
 * expressions, `Math.fround(…)` and narrow integers to `float32`, family values to `number`.
 * Kotlin uses conversion functions, never `as`.
 * @internal
 */
export class FamilyCasts {
    public narrowing(i: int32, u: uint32): int32 {
        const a: int8 = i as int8;
        const b: uint8 = (i & 0xff) as uint8;
        const c: int16 = ((i << 16) >> 16) as int16;
        const d: uint16 = (i & 0xffff) as uint16;
        const e: uint32 = i as uint32;
        const f: int32 = u as int32;
        return a + b + c + d + f + (e as int32);
    }

    public fromNumber(x: number): int32 {
        const a: int32 = Math.floor(x) as int32;
        const b: int16 = Math.round(x) as int16;
        const c: uint8 = Math.trunc(x) as uint8;
        const d: int32 = (x | 0) as int32;
        const e: uint32 = (x >>> 0) as uint32;
        return a + b + c + d + (e as int32) + (Math.imul(a, b) as int32);
    }

    public toFloat(x: number, s: int16, b: uint8): number {
        const f: float32 = Math.fround(x) as float32;
        const g: float32 = s as float32;
        const h: float32 = b;
        return f + g + h + (5 as int16);
    }

    public toNumber(i: int32): number {
        return (i as number) / 3;
    }
}

/**
 * Typed arrays indexed by family integers (§9.7): `GetAt`/`SetAt` with the element's own type,
 * stores narrowing as JS's typed arrays do, compound assignments on side-effect-free indices,
 * and the `int` length. A `number` index keeps the indexer.
 * @internal
 */
export class FamilyTypedArrays {
    public reads(i16: Int16Array, u8: Uint8Array, f32: Float32Array, f64: Float64Array, u32: Uint32Array, k: int32): number {
        const s: int16 = i16[k];
        const b: uint8 = u8[k + 1];
        const f: float32 = f32[k];
        const u: uint32 = u32[k];
        return s + b + f + f64[k] + u;
    }

    public writes(i16: Int16Array, u8: Uint8Array, f32: Float32Array, k: int32, v: int32, x: number): void {
        i16[k] = v;
        i16[k] = 40000;
        i16[k] = 7;
        u8[k] = v & 0xff;
        u8[k] = x;
        f32[k] = x;
        f32[k] = Math.fround(x) as float32;
    }

    public compound(left: Float32Array, i16: Int16Array, j: int32, x: number, next: () => int32): void {
        left[j] += x;
        i16[j] -= 1;
        i16[next()] += 1;
    }

    public lengths(data: Float32Array, d: number): int32 {
        let sum: int32 = 0;
        for (let i: int32 = 0; i < data.length; i++) {
            sum += i;
        }
        const n: int32 = data.length;
        return sum + n + (data.length > d ? 1 : 0);
    }

    public doubleIndex(data: Float32Array, d: number): number {
        data[d] = 1;
        return data[d] + data.length;
    }
}

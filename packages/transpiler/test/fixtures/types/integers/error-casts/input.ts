/**
 * Casts that change a value even when it fits (§9.10 C2, C3): rejected by the transpiler.
 * @internal
 */
export class FamilyCastErrors {
    public truncating(x: number, y: number): int32 {
        const a: int32 = x as int32;
        const b: int16 = (x * 2) as int16;
        return a + b + ((x + y) as int32);
    }

    public rounding(x: number, i: int32): number {
        const f: float32 = x as float32;
        const g: float32 = i as float32;
        return f + g;
    }
}

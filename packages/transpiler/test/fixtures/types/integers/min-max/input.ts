/**
 * `Math.min`/`Math.max` of two `int32` operands compute in `int` (§3.0) where the result is used as
 * an integer: `System.Math.Min` in C#, `minOf` in Kotlin. A result stored as `number`, a `number`
 * operand, more operands or literals only keep the double function.
 * @internal
 */
export class FamilyMinMax {
    public clamp(a: int32, b: int32, s: int16, d: number): int32 {
        const low: int32 = Math.min(a, b);
        const high: int32 = Math.max(a + 1, 3);
        const narrow: int32 = Math.max(s, -1);
        const widened: number = Math.min(a, b);
        const mixed: number = Math.min(a, d);
        const three: number = Math.max(a, b, 3);
        const literals: number = Math.min(1, 2);
        const bits: int32 = Math.min(a, b) & 0xff;
        const sum: int32 = a + Math.max(b, 0);
        const nested: int32 = Math.min(Math.max(b, 0), 10);
        return low + high + narrow + bits + sum + nested + ((widened + mixed + three + literals) | 0);
    }
}

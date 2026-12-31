/**
 * Arrow functions with a written family return type keep it in Kotlin, which prints the return type
 * of an anonymous function.
 * @internal
 */
export class FamilyLambdas {
    public run(xs: Array<int32>): int32 {
        const total: int32 = xs.reduce((acc: int32, x: int32): int32 => acc + x, 0);
        const half: (x: int32) => float32 = (x: int32): float32 => Math.fround(x / 2) as float32;
        xs.sort((a: int32, b: int32): number => a - b);
        const plain = xs.map((x: int32): number => x / 2);
        return total + (half(3) | 0) + (plain[0] | 0);
    }
}

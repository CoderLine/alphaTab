/** @internal */
export class Modulo {
    public bucket(hash: int32, count: int32): int32 {
        const bucket: int32 = (hash % count) as int32;
        return ((bucket + (hash % 7)) % count) as int32;
    }

    public rest(a: int32, b: int32): number {
        return a % b;
    }
}

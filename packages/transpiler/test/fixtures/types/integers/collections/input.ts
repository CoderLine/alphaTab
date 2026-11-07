/**
 * Family types inside other types (§9.12): collection elements, map keys and values,
 * callback signatures and nullable values.
 * @internal
 */
export class FamilyCollections {
    public counts: int32[] = [];
    public bytes: Array<uint8> = [];
    public byKey: Map<int32, string> = new Map<int32, string>();
    public totals: Map<string, int32> = new Map<string, int32>();
    public ratios: Map<int16, float32> = new Map<int16, float32>();
    public callback: ((index: int32) => uint32) | null = null;

    public read(k: int32): int32 {
        const first: int32 = this.counts[k];
        const total: int32 = this.totals.get('a') ?? 0;
        return first + total + this.bytes[0];
    }

    public invoke(cb: (index: int32, value: float32) => void, i: int32): void {
        cb(i, 0);
        const mapped: uint32 = this.callback ? this.callback(i) : 0;
        this.counts.push(i);
        this.bytes.push(mapped as uint8);
    }

    public lambdas(): int32 {
        const square: (x: int32) => int32 = x => x * x;
        let sum: int32 = 0;
        for (const c of this.counts) {
            sum += square(c);
        }
        return sum;
    }
}

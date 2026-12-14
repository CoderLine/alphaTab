/**
 * The default of `??` takes the family type of the value it replaces, also where the whole
 * expression is an operand.
 * @internal
 */
export class FamilyNullish {
    public counts: Map<int32, int32> = new Map<int32, int32>();
    public ratios: Map<string, float32> = new Map<string, float32>();

    public increment(k: int32): void {
        this.counts.set(k, (this.counts.get(k) ?? 0) + 1);
    }

    public scaled(key: string): number {
        return (this.ratios.get(key) ?? 1) * 2;
    }

    public widened(weights: Map<string, uint8>): int32 {
        const w: int32 = weights.get('x') ?? 0;
        const r: number = this.ratios.get('y') ?? 1;
        return w + (r | 0);
    }

    public plain(m: Map<string, number>): number {
        return (m.get('a') ?? 0) + 1;
    }
}

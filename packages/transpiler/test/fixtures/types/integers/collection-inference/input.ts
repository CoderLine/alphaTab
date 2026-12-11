/**
 * Unannotated locals initialized with a family collection take its written element type: `new`
 * with type arguments, `slice`/`filter` of a family list, `map` with a written callback return type,
 * and a `for…of` over the keys and values of a family map.
 * @internal
 */
export class FamilyCollectionInference {
    public counts: int32[] = [];

    public lists(n: int32): int32 {
        const created = new Array<int32>(n);
        const copy = created.slice();
        const doubled = copy.map((x: int32): int32 => x * 2);
        const large = doubled.filter((x: int32) => x > 1);
        const field = this.counts;
        const first: int32 = created[0];
        return first + copy[0] + doubled[0] + large[0] + field[0];
    }

    public maps(): int32 {
        const totals = new Map<string, int32>();
        totals.set('a', 1);
        const byKey = new Map<int32, int16>();
        let sum: int32 = totals.get('a') ?? 0;
        for (const k of byKey.keys()) {
            sum += k;
        }
        for (const v of byKey.values()) {
            sum += v;
        }
        return sum;
    }

    public unchanged(n: number): number {
        const plain = new Array<number>(n);
        const copy = plain.slice();
        const mapped = copy.map(x => x * 2);
        return mapped[0];
    }
}

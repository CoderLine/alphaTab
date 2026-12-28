import { describe, expect, it } from 'vitest';

describe('numeric family collections', () => {
    it('Array<int32> created with a length counts in-degrees', () => {
        const targets: Array<int32> = [3, 1, 3, 4, 3, 1];
        const n: int32 = 5;
        const indegree = new Array<int32>(n);
        for (let i = 0; i < n; i++) {
            indegree[i] = 0;
        }
        for (const t of targets) {
            indegree[t]++;
        }
        --indegree[4];
        const counts: Array<number> = [];
        for (const d of indegree) {
            counts.push(d);
        }
        expect(indegree.length).toBe(5);
        expect(counts.join(',')).toBe('0,2,0,3,0');
        const single: Array<int32> = [7];
        expect(single.length).toBe(1);
        const first: number = single[0];
        expect(first).toBe(7);
    });

    it('Array<int32> push, indexOf and splice past the initial capacity', () => {
        const ids: Array<int32> = [];
        for (let i = 0; i < 9; i++) {
            ids.push(i * 11 - 20);
        }
        expect(ids.length).toBe(9);
        const idx = ids.indexOf(13);
        expect(idx).toBe(3);
        ids.splice(idx, 1);
        expect(ids.length).toBe(8);
        const third: number = ids[3];
        expect(third).toBe(24);
        const last: number = ids[ids.length - 1];
        expect(last).toBe(68);
        let sum: int32 = 0;
        for (const id of ids) {
            sum += id;
        }
        const total: number = sum;
        expect(total).toBe(203);
    });

    it('Array<uint8> keeps values above 127', () => {
        const bytes: Array<uint8> = [];
        let v: int32 = 1;
        for (let i = 0; i < 10; i++) {
            bytes.push((v & 0xff) as uint8);
            v = v * 3;
        }
        bytes[0] = 255;
        let sum: int32 = 0;
        for (const b of bytes) {
            sum += b;
        }
        expect(bytes.length).toBe(10);
        const last: number = bytes[9];
        expect(last).toBe(227);
        const total: number = sum;
        expect(total).toBe(1362);
        expect(bytes.indexOf(27)).toBe(3);
        expect(bytes.indexOf(28)).toBe(-1);
    });

    it('Map<int32, string> set, overwrite, delete and iteration', () => {
        const names: Map<int32, string> = new Map<int32, string>();
        for (let i = 0; i < 12; i++) {
            names.set(i * 7 - 21, `n${i}`);
        }
        names.set(0, 'zero');
        names.delete(14);
        expect(names.size).toBe(11);
        expect(names.has(14)).toBe(false);
        expect(names.has(-21)).toBe(true);
        expect(names.get(0) ?? 'missing').toBe('zero');
        expect(names.get(100) ?? 'missing').toBe('missing');
        let keySum: number = 0;
        for (const k of names.keys()) {
            keySum += k;
        }
        expect(keySum).toBe(196);
        const values: Array<string> = [];
        for (const value of names.values()) {
            values.push(value);
        }
        expect(values.join(',')).toBe('n0,n1,n2,zero,n4,n6,n7,n8,n9,n10,n11');
        const pairs: Array<string> = [];
        for (const [k, value] of names) {
            pairs.push(`${k}=${value}`);
        }
        expect(pairs.join(',')).toBe('-21=n0,-14=n1,-7=n2,0=zero,7=n4,21=n6,28=n7,35=n8,42=n9,49=n10,56=n11');
    });

    it('Map<string, int32> counts occurrences', () => {
        const totals: Map<string, int32> = new Map<string, int32>();
        const words: Array<string> = ['a', 'b', 'a', 'c', 'a', 'b', 'd', 'e'];
        for (const w of words) {
            totals.set(w, (totals.get(w) ?? 0) + 1);
        }
        expect(totals.size).toBe(5);
        const a: int32 = totals.get('a') ?? -1;
        const aCount: number = a;
        expect(aCount).toBe(3);
        const z: int32 = totals.get('z') ?? -1;
        const zCount: number = z;
        expect(zCount).toBe(-1);
        totals.delete('c');
        expect(totals.has('c')).toBe(false);
        const keys: Array<string> = [];
        for (const k of totals.keys()) {
            keys.push(k);
        }
        expect(keys.join(',')).toBe('a,b,d,e');
        let sum: int32 = 0;
        for (const count of totals.values()) {
            sum += count;
        }
        const total: number = sum;
        expect(total).toBe(7);
    });

    it('Map<int16, float32> keeps negative keys and float32 values', () => {
        const ratios: Map<int16, float32> = new Map<int16, float32>();
        for (let i = 0; i < 6; i++) {
            ratios.set((i * -1000) as int16, Math.fround(i / 8) as float32);
        }
        ratios.set(-32768, Math.fround(0.1) as float32);
        expect(ratios.size).toBe(7);
        const r: float32 = ratios.get(-3000) ?? (Math.fround(-1) as float32);
        const ratio: number = r;
        expect(ratio).toBe(0.375);
        const tenth: float32 = ratios.get(-32768) ?? (Math.fround(-1) as float32);
        const tenthValue: number = tenth;
        expect(tenthValue).toBe(0.10000000149011612);
        ratios.delete(0);
        expect(ratios.has(0)).toBe(false);
        expect(ratios.has(-5000)).toBe(true);
        let keySum: number = 0;
        let valueSum: number = 0;
        for (const [k, v] of ratios) {
            keySum += k;
            valueSum += v;
        }
        expect(keySum).toBe(-47768);
        expect(valueSum).toBe(1.9750000014901161);
    });

    it('unannotated locals keep the element type of family lists', () => {
        const created = new Array<int32>(4);
        for (let i = 0; i < 4; i++) {
            created[i] = i * 5 - 3;
        }
        const copy = created.slice();
        copy[0] = 100;
        const doubled = copy.map((x: int32): int32 => x * 2);
        const positive = doubled.filter((x: int32) => x > 0);
        const halves = created.map((x: int32): number => x / 2);
        const first: int32 = created[0];
        expect(first + 0).toBe(-3);
        expect(copy.join(',')).toBe('100,2,7,12');
        expect(doubled.join(',')).toBe('200,4,14,24');
        expect(positive.length).toBe(4);
        expect(halves.join(',')).toBe('-1.5,1,3.5,6');
        const unsigned: Array<uint8> = [200, 5, 255];
        const kept = unsigned.filter((b: uint8) => b > 100);
        const widened = unsigned.map((b: uint8): int32 => b + 1);
        expect(kept.join(',')).toBe('200,255');
        expect(widened.join(',')).toBe('201,6,256');
    });

    it('callbacks with family return types in reduce and sort', () => {
        const values: Array<int32> = [7, -2, 30, 4, -15];
        const total: int32 = values.reduce((acc: int32, v: int32): int32 => acc + v, 0);
        const totalValue: number = total;
        expect(totalValue).toBe(24);
        values.sort((a: int32, b: int32): number => a - b);
        expect(values.join(',')).toBe('-15,-2,4,7,30');
        const ratios = values.map((v: int32): float32 => Math.fround(v / 8) as float32);
        expect(ratios.join(',')).toBe('-1.875,-0.25,0.5,0.875,3.75');
    });

    it('for…of over keys and values of a family map and ?? in arithmetic', () => {
        const counts = new Map<int32, int16>();
        const keys: Array<int32> = [3, -8, 3, 40, -8, 3];
        for (const k of keys) {
            counts.set(k, ((counts.get(k) ?? 0) + 1) as int16);
        }
        let keySum: int32 = 0;
        for (const k of counts.keys()) {
            keySum += k;
        }
        let valueSum: int32 = 0;
        for (const v of counts.values()) {
            valueSum += v;
        }
        const keyTotal: number = keySum;
        const valueTotal: number = valueSum;
        expect(keyTotal).toBe(35);
        expect(valueTotal).toBe(6);
        const scaled: Map<string, float32> = new Map<string, float32>();
        scaled.set('a', Math.fround(0.5) as float32);
        expect((scaled.get('a') ?? 1) * 4).toBe(2);
        expect((scaled.get('b') ?? 1) * 4).toBe(4);
    });

    it('maps and lists from literals of family types', () => {
        const names = new Map<int32, string>([
            [-1, 'minus'],
            [70000, 'large'],
            [3, 'three']
        ]);
        expect(names.size).toBe(3);
        expect(names.get(70000) ?? 'missing').toBe('large');
        expect(names.get(-1) ?? 'missing').toBe('minus');
        const weights: Map<string, uint8> = new Map<string, uint8>([
            ['x', 200],
            ['y', 7]
        ]);
        const x: int32 = weights.get('x') ?? 0;
        const xValue: number = x;
        expect(xValue).toBe(200);
        const optional: Array<int32 | null> = [5];
        expect(optional.length).toBe(1);
        const firstOptional: int32 = optional[0] ?? -1;
        const firstValue: number = firstOptional;
        expect(firstValue).toBe(5);
    });

    it('Math.min/max of int32 values and int32 arguments from lengths and literal sums', () => {
        const a: int32 = 2000000000;
        const b: int32 = -7;
        const low: int32 = Math.min(a, b);
        const high: int32 = Math.max(a, b);
        const clamped: int32 = Math.min(Math.max(b, 0), 10);
        const lowValue: number = low;
        const highValue: number = high;
        const clampedValue: number = clamped;
        expect(lowValue).toBe(-7);
        expect(highValue).toBe(2000000000);
        expect(clampedValue).toBe(0);
        const values: Array<number> = [0.5, 1.5, 2.5];
        const text: string = 'four';
        const sum: int32 = NumericCollectionHelpers.addInts(values.length, text.length);
        const sumValue: number = sum;
        expect(sumValue).toBe(7);
        const constant: int32 = NumericCollectionHelpers.addInts(346 + 5, -1 + 2);
        const constantValue: number = constant;
        expect(constantValue).toBe(352);
    });
});

/** @internal */
class NumericCollectionHelpers {
    public static addInts(x: int32, y: int32): int32 {
        return x + y;
    }
}

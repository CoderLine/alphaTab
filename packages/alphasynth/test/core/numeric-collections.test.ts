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
        expect(bytes.indexOf(27 as uint8)).toBe(3);
        expect(bytes.indexOf(28 as uint8)).toBe(-1);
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

    it('lists of nullable family types', () => {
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

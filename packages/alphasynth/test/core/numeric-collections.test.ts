import { describe, expect, it } from 'vitest';

describe('numeric family collections', () => {
    it('Array<int32> created with a length counts in-degrees', () => {
        const targets: Array<int32> = [3, 1, 3, 4, 3, 1];
        const n: int32 = 5;
        const indegree: Array<int32> = new Array<int32>(n);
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
            const current: int32 = totals.get(w) ?? 0;
            totals.set(w, current + 1);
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
        let sum: number = 0;
        for (const count of totals.values()) {
            sum += count;
        }
        expect(sum).toBe(7);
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
});

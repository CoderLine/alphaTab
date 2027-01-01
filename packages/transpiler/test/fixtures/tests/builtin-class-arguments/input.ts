import { describe, expect, it } from 'vitest';

describe('BuiltinClassArguments', () => {
    it('passes lib classes as types', () => {
        const samples = new Int16Array(4);
        expect(samples).toBeInstanceOf(Int16Array);
        expect(() => samples.subarray(0, 1)).not.toThrow(RangeError);
    });
});

describe('UnknownValues', () => {
    it('types a list for an unknown value', () => {
        const values: unknown[] = [[1, 2], ['a']];
        const list: unknown = [1.5];
        expect(list).not.toBe(values);
        const set: unknown = new Set<number>([1]);
        expect(set instanceof Set).toBe(true);
    });
});

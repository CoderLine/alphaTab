import { describe, expect, it } from 'vitest';

describe('BuiltinClassArguments', () => {
    it('passes lib classes as types', () => {
        const samples = new Int16Array(4);
        expect(samples).toBeInstanceOf(Int16Array);
        expect(() => samples.subarray(0, 1)).not.toThrow(RangeError);
    });
});

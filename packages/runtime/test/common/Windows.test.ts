import { describe, expect, it } from 'vitest';
import { Digest } from './Digest';

/**
 * Random work through windows of six types on one buffer.
 * @internal
 */
class WindowRun {
    private readonly _digest: Digest;

    public constructor(seed: number) {
        this._digest = new Digest(seed);
    }

    public run(steps: number): number {
        const buffer = new ArrayBuffer(64);
        const bytes = new Uint8Array(buffer, 0, 64);
        const view = new DataView(buffer, 3, 50);
        for (let step = 0; step < steps; step++) {
            const a = this._digest.next(0, 24) - 12;
            const b = this._digest.next(0, 24) - 12;
            const value = (this._digest.next(0, 2000000) - 1000000) / 8;
            const at = this._digest.next(0, 4) * 8;
            const kind = this._digest.next(0, 12);
            const shorts = new Int16Array(buffer, at, 12);
            const words = new Uint16Array(buffer, at + 2, 12);
            const ints = new Int32Array(buffer, at + 4, 6);
            const floats = new Float32Array(buffer, at, 8);
            const doubles = new Float64Array(buffer, at, 4);
            if (kind === 0) {
                shorts.subarray(a, b).fill(value);
            } else if (kind === 1) {
                floats.fill(value, a, b);
            } else if (kind === 2) {
                doubles.set([value, value / 3], this._digest.next(0, 3));
            } else if (kind === 3) {
                ints.set(
                    ints.subarray(a, a + 3 > 0 && a < 0 ? 2147483647 : a + 3).slice(0, 3),
                    this._digest.next(0, 3)
                );
            } else if (kind === 4) {
                bytes.copyWithin(a, b, b + 30);
            } else if (kind === 5) {
                shorts.set(shorts.subarray(1, 9), 3);
                shorts.set(shorts.subarray(3, 11), 1);
            } else if (kind === 6) {
                words.reverse();
                bytes.subarray(a, b).reverse();
            } else if (kind === 7) {
                shorts.sort((x, y) => x - y);
                words.sort((x, y) => y - x);
            } else if (kind === 8) {
                view.setInt16(this._digest.next(0, 48), value, value > 0);
                view.setFloat32(this._digest.next(0, 46), value, value > 0);
                view.setFloat64(this._digest.next(0, 42), value, value < 0);
                view.setUint32(this._digest.next(0, 46), value, value < 0);
            } else if (kind === 9) {
                const mapped = shorts.map((x, i) => x * 3 + i);
                shorts.set(mapped);
                this._digest.see(mapped.buffer.byteLength + shorts.byteOffset + words.byteLength);
                this._digest.see(ints.filter((x, i) => x > i * 1000).length);
            } else if (kind === 10) {
                this._digest.see(shorts.indexOf(shorts[3], a));
                this._digest.see(shorts.lastIndexOf(shorts[5], b));
                this._digest.see(words.findIndex(x => x > 30000));
                this._digest.see(shorts.some(x => x > 32000) ? 1 : 0);
                this._digest.see(shorts.every(x => x < 32000) ? 1 : 0);
                this._digest.see(words.includes(words[2], a) ? 1 : 0);
                this._digest.see(ints.reduceRight((sum, x, i) => (sum + x * i) % 1000, 0));
            } else {
                const part = buffer.slice(a, b);
                this._digest.see(part.byteLength);
                this._digest.see(view.getInt16(this._digest.next(0, 48), value > 0));
                this._digest.see(view.getFloat32(this._digest.next(0, 46), value > 0));
                this._digest.see(view.getFloat64(this._digest.next(0, 42), value > 0));
                this._digest.see(view.getUint32(this._digest.next(0, 46), value > 0));
            }
            for (let i: int32 = 0; i < 64; i++) {
                this._digest.see(bytes[i]);
            }
            this._digest.see(floats[2]);
            this._digest.see(doubles[1]);
            this._digest.see(ints[3]);
            this._digest.see(shorts[a & 7]);
        }
        return this._digest.sum;
    }

    /**
     * Arrays that begin without a buffer: written before and after `buffer` is taken, seen through windows made
     * before that, through a `subarray` of a `subarray` and through a second type.
     */
    public runOwned(steps: number): number {
        let floats = new Float32Array(16);
        let ints = new Int32Array(8);
        let part = floats.subarray(2, 14);
        let inner = part.subarray(3, 9);
        let shorts = new Int16Array(12);
        for (let step = 0; step < steps; step++) {
            const kind = this._digest.next(0, 14);
            const value = (this._digest.next(0, 2000000) - 1000000) / 8;
            const index: int32 = this._digest.next(0, 6) | 0;
            if (kind === 0) {
                floats = new Float32Array(16);
                part = floats.subarray(2, 14);
                inner = part.subarray(3, 9);
                ints = new Int32Array(8);
                shorts = new Int16Array(12);
            } else if (kind === 1) {
                floats.set([value], index);
            } else if (kind === 2) {
                part.set([value], index);
            } else if (kind === 3) {
                inner.set([value], index % 6);
            } else if (kind === 4) {
                inner.fill(value, 1, 4);
            } else if (kind === 5) {
                const same = floats.buffer === inner.buffer && part.buffer === inner.buffer;
                this._digest.see(same ? 1 : 0);
                this._digest.see(inner.byteOffset * 100 + inner.byteLength + floats.buffer.byteLength);
            } else if (kind === 6) {
                const bytes = new Uint8Array(floats.buffer, 20, 8);
                bytes.set([0, 0, 128, 63], index % 5);
                this._digest.see(bytes[3]);
            } else if (kind === 7) {
                const other = new Int32Array(floats.buffer, 8, 8);
                other.fill(1065353216, 1, 3);
                this._digest.see(other[index]);
            } else if (kind === 8) {
                ints.fill(value);
                const low = new Int16Array(ints.buffer, 4, 6);
                low.set([value], index);
                this._digest.see(ints[1 + (index >> 1)]);
            } else if (kind === 9) {
                part.set(floats.subarray(index, index + 8), 2);
            } else if (kind === 10) {
                const copy = inner.slice(1);
                copy.fill(7);
                this._digest.see(copy.buffer === inner.buffer ? 1 : 0);
            } else if (kind === 11) {
                shorts.set(shorts.subarray(1, 9), 3);
                shorts.set([value], index);
                shorts.subarray(2, 10).reverse();
            } else if (kind === 12) {
                const view = new DataView(shorts.buffer, 2, 8);
                view.setInt16(index, value, true);
            } else {
                part.copyWithin(index, 2, 9);
                inner.sort((x, y) => x - y);
            }
            this._digest.see(floats.reduce((sum, x, i) => (sum + x * (i + 1)) % 100000, 0));
            this._digest.see(part.reduce((sum, x, i) => (sum + x * (i + 1)) % 100000, 0));
            this._digest.see(inner.reduce((sum, x, i) => (sum + x * (i + 1)) % 100000, 0));
            this._digest.see(ints.reduce((sum, x, i) => (sum + x * (i + 1)) % 100000, 0));
            this._digest.see(shorts.reduce((sum, x, i) => (sum + x * (i + 1)) % 100000, 0));
        }
        return this._digest.sum;
    }
}

describe('RuntimeWindowTests', () => {
    it('one-buffer', () => {
        expect(new WindowRun(6).run(2000)).toBe(611450);
    });

    it('before-and-after-the-buffer', () => {
        expect(new WindowRun(7).runOwned(4000)).toBe(324755);
    });

    it('missing-index', () => {
        const owner = new Int16Array([1, 2, 3]);
        const window = owner.subarray(1, 2);
        for (const array of [owner, window]) {
            expect(Digest.isMissing(() => array[array.length])).toBe(true);
            expect(Digest.isMissing(() => array[-1])).toBe(true);
            array[array.length] = 9;
            array[-1] = 9;
        }
        expect(owner.join(',')).toBe('1,2,3');
    });

    it('converts-numbers', () => {
        const values = [300, -1, 1.9, -1.9, NaN, Infinity, 4294967297, Number.MAX_SAFE_INTEGER * 4096, 0.1];
        expect(new Uint8Array(values).join(' ')).toBe('44 255 1 255 0 0 1 0 0');
        expect(new Int16Array(values).join(' ')).toBe('300 -1 1 -1 0 0 1 -4096 0');
        expect(new Int32Array(values).join(' ')).toBe('300 -1 1 -1 0 0 1 -4096 0');
        expect(new Float32Array(values)[8]).toBe(0.10000000149011612);
        const filled = new Uint32Array(2);
        expect(filled.fill(-1) === filled).toBe(true);
        expect(filled.join(' ')).toBe('4294967295 4294967295');
    });
});

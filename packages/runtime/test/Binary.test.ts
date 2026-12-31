import { ArrayBuffer as OwnArrayBuffer } from 'src/core/ecmaScript/ArrayBuffer';
import { DataView as OwnDataView } from 'src/core/ecmaScript/DataView';
import {
    Float32Array as OwnFloat32Array,
    Float64Array as OwnFloat64Array,
    Int8Array as OwnInt8Array,
    Int16Array as OwnInt16Array,
    Int32Array as OwnInt32Array,
    Uint8Array as OwnUint8Array,
    Uint8ClampedArray as OwnUint8ClampedArray,
    Uint16Array as OwnUint16Array,
    Uint32Array as OwnUint32Array
} from 'src/core/ecmaScript/TypedArray';
import { Positions } from 'src/core/Positions';
import * as calls from 'test/Calls';
import { Random } from 'test/Random';
import { describe, expect, it } from 'vitest';

const types = [
    [Int8Array, OwnInt8Array],
    [Uint8Array, OwnUint8Array],
    [Uint8ClampedArray, OwnUint8ClampedArray],
    [Int16Array, OwnInt16Array],
    [Uint16Array, OwnUint16Array],
    [Int32Array, OwnInt32Array],
    [Uint32Array, OwnUint32Array],
    [Float32Array, OwnFloat32Array],
    [Float64Array, OwnFloat64Array]
] as const;

/** An array of the browser and ours, which must stay equal. */
interface Pair {
    expected: any;
    actual: any;
}

/** The result of a call, or the name of its error. */
function resultOf(action: () => unknown): unknown {
    return calls.resultOf(() => plain(action()));
}

/** The elements of an array, the bytes of a buffer; any other value as it is. */
function plain(value: any): unknown {
    if (value instanceof ArrayBuffer) {
        return value.detached ? 'detached' : [...new Uint8Array(value)];
    }
    if (value instanceof OwnArrayBuffer) {
        return value.detached ? 'detached' : [...OwnUint8Array.onBuffer(value)];
    }
    return calls.plain(value);
}

/** Writes every `NaN` again: which bits it has is up to the engine, and other windows can see them. */
function unifyNaN(pair: Pair): void {
    Array.from(pair.expected.buffer.detached ? [] : pair.expected).forEach((value, i) => {
        if (Number.isNaN(value)) {
            pair.expected[i] = Number.NaN;
            pair.actual.setAt(i, Number.NaN);
        }
    });
}

function check(pair: Pair, call: (array: any) => unknown): void {
    expect(
        resultOf(() => call(pair.actual)),
        call.toString()
    ).toStrictEqual(resultOf(() => call(pair.expected)));
}

/** One call with the same arguments on both arrays. */
function callOf(random: Random): (array: any) => unknown {
    const [a, b, c] = [random.position(-12, 12), random.position(-12, 12), random.position(-12, 12)];
    const [value, limit] = [random.value(), random.whole(-9, 9)];
    const isLarge = (item: number, i: number) => item > i + limit;
    const changing = calls.changingCall(
        random,
        random.pick([l => l.fill(value, a), l => l.fill(value, a), l => l.buffer.detached || l.buffer.transfer()])
    );
    return random.pick<(array: any) => unknown>([
        ...[changing, changing, changing, changing],
        l => l.slice(a, b),
        l => l.fill(value, a, b),
        l => l.copyWithin(a, b, c),
        l => l.reverse(),
        l => l.sort(),
        l => l.sort((x: number, y: number) => (y || 0) - (x || 0) || 0),
        l => l.at(a),
        l => l.indexOf(l.at(a) ?? value, b),
        l => l.lastIndexOf(l.at(a) ?? value, b),
        l => l.lastIndexOf(l.at(a) ?? value),
        l => l.includes(l.at(a) ?? value, b),
        l => l.includes(value, b),
        l => l.indexOf(value, b),
        l => l.lastIndexOf(value, b),
        l => l.subarray(a, b).length,
        l => l.keys() === l,
        l => l.values() === l,
        l => l.entries() === l,
        l => l.find(isLarge),
        l => l.findIndex(isLarge),
        l => l.findLast(isLarge),
        l => l.findLastIndex(isLarge),
        l => l.some(isLarge),
        l => l.every(isLarge),
        l => l.filter(isLarge),
        l => l.map((item: number, i: number) => item * 1.7 + i),
        l => l.reduce((result: number, item: number, i: number) => result / 3 + item * i, 1),
        l => l.reduceRight((result: number, item: number, i: number) => result / 3 + item * i, 1),
        l => l.join('; '),
        l => l.toString(),
        l => [...l.entries()].concat([...l.keys()])
    ]);
}

/** Writes numbers into both arrays. */
function write(pair: Pair, random: Random): void {
    const values = [random.value(), random.value()].slice(0, random.whole(0, 3));
    const offset = random.whole(-1, 5);
    expect(resultOf(() => pair.actual.setList(values, offset))).toBe(resultOf(() => pair.expected.set(values, offset)));
}

describe('BinaryTests', () => {
    it('equals the arrays of the browser with windows of all types on one buffer', () => {
        const random = new Random(11);
        for (let run = 0; run < 500; run++) {
            const size = random.whole(0, 9) * 8 + random.pick([0, 0, 0, random.whole(0, 8)]);
            const buffer: Pair = { expected: new ArrayBuffer(size), actual: OwnArrayBuffer.withLength(size) };
            const windows = Array.from({ length: 3 }, (): Pair => {
                const [type, own] = random.pick(types);
                const start = random.whole(0, Math.floor(size / type.BYTES_PER_ELEMENT) + 1);
                const length = random.whole(0, Math.floor(size / type.BYTES_PER_ELEMENT) - start + 1);
                const offset = start * type.BYTES_PER_ELEMENT;
                return {
                    expected: new type(buffer.expected, offset, length),
                    actual: own.onBufferWithin(buffer.actual, offset, length)
                };
            });
            for (let step = 0; step < 12; step++) {
                const window = random.pick(windows);
                write(window, random);
                check(window, callOf(random));
                unifyNaN(window);
                expect(plain(buffer.actual)).toStrictEqual(plain(buffer.expected));
                const other = random.pick(windows);
                if (other.expected.constructor === window.expected.constructor) {
                    const offset = random.whole(-1, 5);
                    expect(resultOf(() => window.actual.set(other.actual, offset))).toBe(
                        resultOf(() => window.expected.set(other.expected, offset))
                    );
                }
                unifyNaN(window);
                check(window, l => l);
            }
        }
    });

    it('equals the arrays of the browser before and after the first use of the buffer', () => {
        const random = new Random(12);
        for (let run = 0; run < 1500; run++) {
            const [type, own] = random.pick(types);
            const length = random.whole(1, 12);
            const owner: Pair = { expected: new type(length), actual: own.withLength(length) };
            const [a, b, c] = [random.whole(-9, 9), random.whole(-9, 9), random.whole(-9, 9)];
            const window: Pair = { expected: owner.expected.subarray(a, b), actual: owner.actual.subarray(a, b) };
            const inner: Pair = { expected: window.expected.subarray(c), actual: window.actual.subarray(c) };
            const pairs = [owner, window, inner];
            const bufferAt = random.whole(0, 12);
            for (let step = 0; step < 12; step++) {
                if (step === bufferAt && !owner.expected.buffer.detached) {
                    const [viewType, ownViewType] = random.pick(types);
                    const count = Math.floor((length * type.BYTES_PER_ELEMENT) / viewType.BYTES_PER_ELEMENT);
                    pairs.push({
                        expected: new viewType(random.pick(pairs).expected.buffer, 0, count),
                        actual: ownViewType.onBufferWithin(random.pick(pairs).actual.buffer, 0, count)
                    });
                }
                const pair = random.pick(pairs);
                write(pair, random);
                const [other, offset] = [random.pick(pairs), Math.min(random.position(-1, 5), 99)];
                if (other.expected.constructor === pair.expected.constructor) {
                    expect(resultOf(() => pair.actual.set(other.actual, offset))).toBe(
                        resultOf(() => pair.expected.set(other.expected, offset))
                    );
                }
                check(pair, callOf(random));
                unifyNaN(pair);
                for (const { expected, actual } of pairs) {
                    expect(resultOf(() => actual)).toStrictEqual(resultOf(() => expected));
                    expect(actual.length).toBe(expected.length);
                    expect(actual.byteOffset).toBe(expected.byteOffset);
                    expect(actual.byteLength).toBe(expected.byteLength);
                }
            }
        }
    });

    it('has one buffer for all windows', () => {
        for (const [, own] of types) {
            const owner: any = own.withLength(8);
            const window = owner.subarray(2, 6);
            const inner = window.subarray(1);
            const buffer = inner.buffer;
            expect(owner.buffer).toBe(buffer);
            expect(window.buffer).toBe(buffer);
            expect(inner.byteOffset).toBe(3 * own.BYTES_PER_ELEMENT);
            expect(owner.slice().buffer).not.toBe(buffer);

            const moved = buffer.transfer();
            expect(moved.byteLength).toBe(8 * own.BYTES_PER_ELEMENT);
            for (const array of [owner, window, inner]) {
                expect(array.length).toBe(0);
                expect(array.byteOffset).toBe(0);
                expect(() => array.getAt(0)).toThrow('outside of an array');
                expect(() => own.fromTyped(array)).toThrow(TypeError);
                expect(() => own.withLength(8).set(array)).toThrow(TypeError);
                array.setAt(0, 1);
            }
            expect(plain(moved)).toStrictEqual(Array(moved.byteLength).fill(0));
        }
    });

    it('equals the buffer of the browser, with any window on it', () => {
        const random = new Random(15);
        for (let run = 0; run < 2000; run++) {
            const size = random.whole(0, 30);
            const buffer: Pair = { expected: new ArrayBuffer(size), actual: OwnArrayBuffer.withLength(size) };
            const length = random.position(-9, 30);
            expect(resultOf(() => OwnArrayBuffer.withLength(length))).toStrictEqual(
                resultOf(() => new ArrayBuffer(length))
            );
            for (let step = 0; step < 8; step++) {
                const [type, own] = random.pick(types);
                const [start, end, value] = [random.position(-9, 34), random.position(-9, 34), random.value()];
                check(buffer, b => b.slice(start, end));
                check(buffer, b => b.slice(start) === b);
                expect(resultOf(() => own.onBuffer(buffer.actual, start).fill(value))).toStrictEqual(
                    resultOf(() => new type(buffer.expected, start).fill(value))
                );
                expect(resultOf(() => own.onBufferWithin(buffer.actual, start, end).fill(step))).toStrictEqual(
                    resultOf(() => new type(buffer.expected, start, end).fill(step))
                );
                check(buffer, b => b);
                if (step > 4) {
                    check(buffer, random.pick([b => b.transfer(), b => b.transfer(end)]));
                    check(buffer, b => b.byteLength);
                }
            }
        }
    });

    it('uses the elements of a native array until the first use of the buffer', () => {
        const floats = [1, 2, 3];
        const array = OwnFloat32Array.wrap(floats);
        array.setAt(0, 7);
        expect(floats[0]).toBe(7);
        expect(array.buffer.byteLength).toBe(12);
        array.setAt(0, 8);
        expect(floats[0]).toBe(7);
        expect(array.getAt(0)).toBe(8);

        const bytes = new Uint8Array([1, 2, 3]);
        const byteArray = OwnUint8Array.wrap(bytes);
        byteArray.buffer;
        byteArray.setAt(0, 7);
        expect(bytes[0]).toBe(7);
    });

    it('reports an index that does not exist when reading and ignores it when writing', () => {
        for (const [, own] of types) {
            const owner: any = own.fromValues([1, 2, 3]);
            const window = owner.subarray(1, 2);
            for (const array of [owner, window, window.slice()]) {
                expect(() => array.getAt(array.length)).toThrow(RangeError);
                expect(() => array.getAt(-1)).toThrow(RangeError);
                expect(() => array.getAt(Positions.index(0.5))).toThrow(RangeError);
                array.setAt(array.length, 9);
                array.setAt(-1, 9);
            }
            expect(plain(owner)).toStrictEqual([1, 2, 3]);
        }
    });

    it('converts numbers like the browser', () => {
        const random = new Random(13);
        for (let i = 0; i < 2000; i++) {
            const value = random.value();
            for (const [type, own] of types) {
                expect(own.fromValues([value]).at(0), `${type.name} ${value}`).toBe(new type([value])[0]);
            }
        }
    });

    it('reads and writes like the DataView of the browser', () => {
        const random = new Random(14);
        const names = ['Int8', 'Uint8', 'Int16', 'Uint16', 'Int32', 'Uint32', 'Float32', 'Float64'];
        for (let run = 0; run < 500; run++) {
            const size = random.whole(0, 40);
            const buffer: Pair = { expected: new ArrayBuffer(size), actual: OwnArrayBuffer.withLength(size) };
            const window = [random.position(-1, 12), random.position(-1, size + 2)].slice(0, random.whole(0, 3));
            const view: Pair = {
                expected: resultOf(() => new DataView(buffer.expected, ...window)),
                actual: resultOf(() => new OwnDataView(buffer.actual, ...window))
            };
            if (typeof view.expected === 'string') {
                expect(view.actual).toBe(view.expected);
                continue;
            }
            for (let step = 0; step < 10; step++) {
                const [name, position] = [random.pick(names), random.position(-1, size)];
                const [value, isLittleEndian] = [random.value(), random.pick([true, false, undefined])];
                if (step === 8) {
                    check(view, v => v.buffer.transfer());
                }
                check(view, v => v[`set${name}`](position, value, isLittleEndian));
                check(view, v => v[`get${name}`](position, isLittleEndian));
                check(view, v => v.byteOffset);
                check(view, v => v.byteLength);
                expect(plain(buffer.actual)).toStrictEqual(plain(buffer.expected));
            }
            expect(resultOf(() => new OwnDataView(buffer.actual, ...window))).toBe(
                resultOf(() => new DataView(buffer.expected, ...window))
            );
        }
    });
});

import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { Expectation } from 'test/Expectation';

/**
 * Gets a value, a call of an assertion, and whether it passes without `not`. `null` stands for an assertion that fails
 * with and without `not`.
 * @internal
 */
export type ExpectationCheck = (
    label: string,
    actual: unknown,
    assertion: (e: Expectation) => void,
    passes: boolean | null
) => void;

/**
 * The assertions of the translated tests accept and reject the same values as vitest: `VitestExpectation.test.ts` runs
 * the table with the `expect` of vitest.
 * @internal
 */
export class ExpectationCases {
    /** Calls `check` for every assertion of the table. */
    public static run(check: ExpectationCheck): void {
        ExpectationCases._numbers(check);
        ExpectationCases._truth(check);
        ExpectationCases._equality(check);
        ExpectationCases._collections(check);
        ExpectationCases._errors(check);
    }

    private static _numbers(check: ExpectationCheck): void {
        const values: number[] = [Number.NaN, Number.NEGATIVE_INFINITY, -1.5, -0, 0, 1, 1.5, Number.POSITIVE_INFINITY];
        for (const a of values) {
            for (const b of values) {
                check(`${a} > ${b}`, a, e => e.toBeGreaterThan(b), a > b);
                check(`${a} >= ${b}`, a, e => e.toBeGreaterThanOrEqual(b), a >= b);
                check(`${a} < ${b}`, a, e => e.toBeLessThan(b), a < b);
                check(`${a} <= ${b}`, a, e => e.toBeLessThanOrEqual(b), a <= b);
                check(`${a} close to ${b}`, a, e => e.toBeCloseTo(b), a === b);
            }
        }
        // no number, no comparison
        const others: unknown[] = [null, '5', true, [5]];
        for (const a of others) {
            check('no number >', a, e => e.toBeGreaterThan(1), null);
            check('no number >=', a, e => e.toBeGreaterThanOrEqual(1), null);
            check('no number <', a, e => e.toBeLessThan(9), null);
            check('no number <=', a, e => e.toBeLessThanOrEqual(9), null);
        }
        check('1.004 close to 1', 1.004, e => e.toBeCloseTo(1), true);
        check('1.006 close to 1', 1.006, e => e.toBeCloseTo(1), false);
        check('half of the digit is too far', 1.5, e => e.toBeCloseTo(1, 0), false);
        check('6 digits', 1.0000004, e => e.toBeCloseTo(1, 6), true);
        check('-1 digits', 14, e => e.toBeCloseTo(10, -1), true);
        // numbers of other types are the same numbers
        check('float32', new Float32Array([0.5])[0], e => e.toBe(0.5), true);
        check('enum', PlayerState.Playing, e => e.toBe(1), true);
        check('number is an enum', 1, e => e.toBe(PlayerState.Playing), true);
    }

    private static _truth(check: ExpectationCheck): void {
        const falsy: unknown[] = [null, false, '', 0, -0, Number.NaN];
        for (const a of falsy) {
            check('falsy to be truthy', a, e => e.toBeTruthy(), false);
            check('falsy to be falsy', a, e => e.toBeFalsy(), true);
        }
        const empty: number[] = [];
        const truthy: unknown[] = [true, 'a', '0', 1, -0.5, empty, new Map<string, string>()];
        for (const a of truthy) {
            check('truthy to be truthy', a, e => e.toBeTruthy(), true);
            check('truthy to be falsy', a, e => e.toBeFalsy(), false);
            check('a value to be null', a, e => e.toBeNull(), false);
            check('a value to be undefined', a, e => e.toBeUndefined(), false);
            check('a value to be defined', a, e => e.toBeDefined(), true);
        }
        check('null to be null', null, e => e.toBeNull(), true);
        const missing: string | undefined = undefined;
        check('undefined to be undefined', missing, e => e.toBeUndefined(), true);
        check('undefined to be defined', missing, e => e.toBeDefined(), false);
        check('0 to be null', 0, e => e.toBeNull(), false);
        check('empty text to be null', '', e => e.toBeNull(), false);
    }

    private static _equality(check: ExpectationCheck): void {
        const list = [1];
        // every value equals itself only
        const values: unknown[] = [Number.NaN, -0, 0, 1, 1.5, '', '1', 'a', 'A', true, false, null, list];
        for (let i = 0; i < values.length; i++) {
            for (let j = 0; j < values.length; j++) {
                check(`value ${i} is value ${j}`, values[i], e => e.toBe(values[j]), i === j);
                check(`value ${i} equals value ${j}`, values[i], e => e.toEqual(values[j]), i === j);
            }
        }
        check('another list is not the same', list, e => e.toBe([1]), false);
        check('a joined text', ['a', 'b'].join(''), e => e.toBe('ab'), true);
    }

    private static _collections(check: ExpectationCheck): void {
        const numbers = [1, 2];
        check('numbers', numbers, e => e.toEqual([1, 2]), true);
        check('numbers of another order', numbers, e => e.toEqual([2, 1]), false);
        check('fewer numbers', numbers, e => e.toEqual([1]), false);
        check('more numbers', numbers, e => e.toEqual([1, 2, 3]), false);
        check('NaN in a list', [Number.NaN], e => e.toEqual([Number.NaN]), true);
        check('-0 in a list', [-0], e => e.toEqual([0]), false);
        const empty: number[] = [];
        check('empty lists', empty, e => e.toEqual(empty.slice()), true);
        check('texts', ['a', 'b'], e => e.toEqual(['a', 'b']), true);
        check('other texts', ['a', 'b'], e => e.toEqual(['a', 'c']), false);
        check('flags', [true, false], e => e.toEqual([true, false]), true);
        check('other flags', [true, false], e => e.toEqual([true, true]), false);
        check('a missing text', ['a', null], e => e.toEqual(['a', null]), true);
        check('no missing text', ['a', null], e => e.toEqual(['a', 'b']), false);
        check('lists in lists', [[1], [2, 3]], e => e.toEqual([[1], [2, 3]]), true);
        check('other lists in lists', [[1], [2, 3]], e => e.toEqual([[1], [2, 4]]), false);
        check('a list is no text', ['a'], e => e.toEqual('a'), false);

        const bytes = new Uint8Array([1, 2]);
        check('bytes', bytes, e => e.toEqual(new Uint8Array([1, 2])), true);
        check('other bytes', bytes, e => e.toEqual(new Uint8Array([1, 3])), false);
        check('bytes are no list', bytes, e => e.toEqual([1, 2]), false);
        check('a list is no bytes', numbers, e => e.toEqual(new Uint8Array([1, 2])), false);
        check('bytes are no floats', bytes, e => e.toEqual(new Float32Array([1, 2])), false);
        check('floats', new Float32Array([0.1]), e => e.toEqual(new Float32Array([0.1])), true);
        check('part of a buffer', bytes.subarray(1, 2), e => e.toEqual(new Uint8Array([2])), true);

        const map = new Map<string, number>([
            ['a', 1],
            ['b', 2]
        ]);
        const turned = new Map<string, number>([
            ['b', 2],
            ['a', 1]
        ]);
        check('maps of another order', map, e => e.toEqual(turned), true);
        check('a map with another key', map, e => e.toEqual(new Map<string, number>([['c', 1]])), false);
        turned.set('a', 3);
        check('a map with another value', map, e => e.toEqual(turned), false);
        turned.set('a', 1);
        turned.set('c', 1);
        check('a map with more entries', map, e => e.toEqual(turned), false);
        check('a map with fewer entries', turned, e => e.toEqual(map), false);
        const lists = new Map<number, number[]>([[1, [1, 2]]]);
        check('lists in maps', lists, e => e.toEqual(new Map<number, number[]>([[1, [1, 2]]])), true);
        check('other lists in maps', lists, e => e.toEqual(new Map<number, number[]>([[1, [1, 3]]])), false);
        check('a map is no list', map, e => e.toEqual(empty), false);

        const set = new Set<number>([1, 2]);
        check('sets of another order', set, e => e.toEqual(new Set<number>([2, 1])), true);
        check('a set with another item', set, e => e.toEqual(new Set<number>([1, 3])), false);
        check('a set with more items', set, e => e.toEqual(new Set<number>([1, 2, 3])), false);
        check('a set is no list', set, e => e.toEqual([1, 2]), false);
        check('a set of texts', new Set<string>(['a']), e => e.toEqual(new Set<string>(['a'])), true);

        check('list contains', numbers, e => e.toContain(2), true);
        check('list does not contain', numbers, e => e.toContain(3), false);
        check('list contains no text of the number', numbers, e => e.toContain('1'), false);
        check('list of flags contains', [true], e => e.toContain(true), true);
        check('list contains another list', [[1]], e => e.toContain([1]), false);
        check('NaN is never contained', [Number.NaN], e => e.toContain(Number.NaN), false);
        check('0 is -0', [-0], e => e.toContain(0), true);
        check('set contains', set, e => e.toContain(2), true);
        check('bytes contain', bytes, e => e.toContain(2), true);
        check('text contains', 'abc', e => e.toContain('bc'), true);
        check('text does not contain', 'abc', e => e.toContain('ac'), false);

        check('length of a list', numbers, e => e.toHaveLength(2), true);
        check('another length of a list', numbers, e => e.toHaveLength(3), false);
        check('length of a text', 'abc', e => e.toHaveLength(3), true);
        check('length of bytes', bytes, e => e.toHaveLength(2), true);
        check('a number has no length', 5, e => e.toHaveLength(1), null);
        check('a missing value has no length', null, e => e.toHaveLength(0), null);
    }

    private static _errors(check: ExpectationCheck): void {
        const fails = () => {
            throw new RangeError('out of range');
        };
        const works = () => {};
        check('any error', fails, e => e.toThrow(), true);
        check('no error', works, e => e.toThrow(), false);
        check('error of the class', fails, e => e.toThrow(RangeError), true);
        check('error of another class', fails, e => e.toThrow(TypeError), false);
        check('no error of the class', works, e => e.toThrow(RangeError), false);
        check('error with the text', fails, e => e.toThrow('of range'), true);
        check('error with another text', fails, e => e.toThrow('no range'), false);
        check('no error with the text', works, e => e.toThrow('range'), false);

        check('instance', new Int16Array(1), e => e.toBeInstanceOf(Int16Array), true);
        check('no instance', new Int16Array(1), e => e.toBeInstanceOf(Uint8Array), false);
        check('a missing value is no instance', null, e => e.toBeInstanceOf(Uint8Array), false);
    }
}

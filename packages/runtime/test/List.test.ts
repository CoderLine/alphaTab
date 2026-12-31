import { List, Lists } from 'src/collections/List';
import { changingCall, plain, resultOf } from 'test/Calls';
import { Random } from 'test/Random';
import { describe, expect, it } from 'vitest';

/** One call on an array and on a list. `make` creates further lists of the same class. */
type Operation = (list: any, make: (items: unknown[]) => any) => unknown;

function operationOf(random: Random): Operation {
    const [a, b, value] = [random.position(-9, 14), random.position(-9, 14), random.whole(-9, 14)];
    const items = Array.from({ length: random.whole(0, 5) }, () => random.pick([value, a, null, undefined, 'x', NaN]));
    const isLarge = (item: any) => item > value;
    const change = random.pick<Operation>([
        l => l.push(...items),
        l => l.unshift(value),
        l => l.pop(),
        l => l.shift(),
        l => l.splice(a, b),
        l => l.fill(value, a),
        () => {
            throw new RangeError();
        }
    ]);
    const changing = changingCall(random, l => change(l, () => null));
    return random.pick<Operation>([
        ...[changing, changing, changing, changing, changing, changing],
        l => l.push(...items),
        l => l.push(...items, ...items, ...items),
        l => l.pop(),
        l => l.shift(),
        l => l.unshift(...items),
        l => l.slice(a, b),
        l => l.slice(a),
        l => l.splice(a),
        l => l.splice(a, b, ...items),
        (l, make) => l.concat(make(items), make([value])),
        l => l.fill(value, a, b),
        l => l.copyWithin(a, b, value),
        l => l.reverse(),
        l => l.map((item: any, i: number) => `${item}${i}`),
        (l, make) => l.flatMap((item: any) => make([item, a])),
        l => l.filter((_: any, i: number) => i % 2 === 0),
        l => l.find(isLarge),
        l => l.findIndex(isLarge),
        l => l.findLast(isLarge),
        l => l.findLastIndex(isLarge),
        l => l.some(isLarge),
        l => l.every(isLarge),
        l => l.reduce((result: any, item: any) => `${result}${item}`, ''),
        l => l.reduceRight((result: any, item: any) => `${result}${item}`, ''),
        l => l.indexOf(value, a),
        l => l.lastIndexOf(value, a),
        l => l.lastIndexOf(value),
        l => l.lastIndexOf(NaN),
        l => l.includes(NaN),
        l => l.join(';'),
        l => l.toString(),
        l => l.sort(),
        l => l.sort((x: any, y: any) => (Number(x) || 0) - (Number(y) || 0)),
        l => l.at(a),
        l => [...l.entries()].concat([...l.keys()], [...l.values()])
    ]);
}

describe('ListTests', () => {
    it('equals the array of the browser', () => {
        const random = new Random(1);
        for (let run = 0; run < 1000; run++) {
            const array: unknown[] = [];
            const list = new List<unknown>();
            for (let step = 0; step < 40; step++) {
                const operation = operationOf(random);
                const expected = resultOf(() => operation(array, items => items));
                const actual = resultOf(() => operation(list, items => Lists.of(...items)));
                expect(actual, operation.toString()).toStrictEqual(expected);
                expect(plain(list), operation.toString()).toStrictEqual(array);
            }
        }
    });

    it('takes elements from any iterable', () => {
        expect(plain(Lists.from(new Set([3, 1])))).toStrictEqual([3, 1]);
    });

    it('sorts stable', () => {
        const random = new Random(2);
        for (const length of [8, 9, 100, 1000]) {
            const items = Array.from({ length }, (_, i) => ({ key: random.whole(0, 6), i }));
            const list = Lists.of(...items).sort((a, b) => a.key - b.key);
            expect(plain(list)).toStrictEqual(items.sort((a, b) => a.key - b.key));
        }
    });

    it('sorts blocks that are in order', () => {
        const random = new Random(3);
        for (const lengths of [[64], [100, 100], [7, 8, 9], [40, 1, 0, 300], [5, 16, 16, 3]]) {
            for (const step of [0, 1]) {
                const items: { key: number; i: number }[] = [];
                for (const length of lengths) {
                    let key = random.whole(0, 20);
                    for (let i = 0; i < length; i++) {
                        items.push({ key, i: items.length });
                        key += random.whole(0, 2) * step;
                    }
                }
                let calls = 0;
                const list = Lists.of(...items).sort((a, b) => {
                    calls++;
                    return a.key - b.key;
                });
                if (lengths.length === 1) {
                    expect(calls).toBe(items.length - 1);
                }
                expect(plain(list)).toStrictEqual(items.sort((a, b) => a.key - b.key));
            }
        }
    });

    it('keeps all elements with an inconsistent comparer', () => {
        const random = new Random(5);
        for (const length of [9, 16, 100]) {
            const items = Array.from({ length }, (_, i) => i);
            const list = Lists.of(...items).sort(() => random.whole(-1, 2));
            expect(plain(list.sort((a, b) => a - b))).toStrictEqual(items);
        }
    });

    it('stays as it was if the comparer throws', () => {
        const mixed = Array.from({ length: 40 }, (_, i) => (i * 7) % 40);
        const blocks = Array.from({ length: 40 }, (_, i) => i % 20);
        for (const items of [mixed, blocks]) {
            let calls = 0;
            const compareUntil = (last: number) => (a: number, b: number) => {
                calls++;
                if (calls > last) {
                    throw new Error('stop');
                }
                return a - b;
            };
            Lists.of(...items).sort(compareUntil(Number.POSITIVE_INFINITY));
            const all = calls;
            for (let last = 0; last < all; last++) {
                calls = 0;
                const list = Lists.of(...items);
                expect(() => list.sort(compareUntil(last))).toThrow('stop');
                expect(plain(list)).toStrictEqual(items);
            }
        }
    });

    it('takes NaN of a comparer as 0', () => {
        const random = new Random(4);
        for (const length of [7, 9, 20, 100]) {
            const items = Array.from({ length }, (_, i) => ({ key: random.pick([1, 2, Infinity]), i }));
            const list = Lists.of(...items).sort((a, b) => a.key - b.key);
            expect(plain(list)).toStrictEqual(items.sort((a, b) => a.key - b.key));
            expect(plain(Lists.of(...items).sort(() => NaN))).toStrictEqual(items);
        }
    });

    it('reports an index that does not exist when reading', () => {
        const list = Lists.of(1, 2);
        list.pop();
        expect(() => list.getAt(1)).toThrow(RangeError);
        expect(() => list.getAt(-1)).toThrow(RangeError);
        expect(new List<number>().pop()).toBeUndefined();
        expect(new List<number>().shift()).toBeUndefined();
        expect(list.find(item => item > 9)).toBeUndefined();
    });

    it('grows when writing behind the end', () => {
        const list = Lists.of(1);
        list.setAt(1, 2);
        list.setAt(9, 10);
        expect(list.length).toBe(10);
        expect(list.getAt(1)).toBe(2);
        expect(list.getAt(9)).toBe(10);
        expect(() => list.setAt(-1, 0)).toThrow(RangeError);
        // no holes: a callback gets the new elements between too
        const visited: number[] = [];
        list.forEach((_, i) => {
            visited.push(i);
        });
        expect(visited).toStrictEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('has the length it was created with', () => {
        expect(List.withLength<number>(3).length).toBe(3);
        expect(() => List.withLength<number>(-1)).toThrow(RangeError);
        expect(() => List.withLength<number>(1.5)).toThrow(RangeError);
    });

    it('stores what an array stores', () => {
        const random = new Random(3);
        const array: number[] = [];
        const storage = new List<number>();
        for (let step = 0; step < 3000; step++) {
            const index = random.whole(0, array.length + 1);
            const count = random.whole(0, Math.min(4, array.length - index + 1));
            switch (random.whole(0, 6)) {
                case 0:
                    array.push(step);
                    storage.add(step);
                    break;
                case 1:
                    array.splice(index, 0, step);
                    storage.insert(index, step);
                    break;
                case 2:
                    array.splice(index, count);
                    storage.removeRange(index, count);
                    break;
                case 3:
                    array.push(...array.slice(index, index + count));
                    storage.addRange(storage, index, count);
                    break;
                case 4:
                    storage.reserve(index);
                    break;
                default:
                    expect(storage.indexFrom(step - 5, index)).toBe(array.indexOf(step - 5, index));
            }
            expect(storage.count).toBe(array.length);
        }
        expect(array.map((_, i) => storage.getAt(i))).toStrictEqual(array);
    });
});

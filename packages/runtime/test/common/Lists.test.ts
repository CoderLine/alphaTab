import { describe, expect, it } from 'vitest';
import { Digest } from './Digest';

/** @internal */
class ListRun {
    private readonly _digest: Digest;

    public constructor(seed: number) {
        this._digest = new Digest(seed);
    }

    public numbers(steps: number): number {
        const digest = this._digest;
        let list: number[] = [];
        for (let step = 0; step < steps; step++) {
            const a = digest.next(-6, 12);
            const b = digest.next(-6, 12);
            const value = digest.next(-20, 20) / 2;
            switch (digest.next(0, 24)) {
                case 0:
                    list.push(value);
                    break;
                case 1:
                    list.push(value, a, b);
                    break;
                case 2:
                    list.push(...list.slice(a, b));
                    break;
                case 3:
                    digest.see(list.pop() ?? 99);
                    break;
                case 4:
                    digest.see(list.shift() ?? 99);
                    break;
                case 5:
                    list.unshift(value);
                    break;
                case 6:
                    digest.see(list.splice(a, b).length);
                    break;
                case 7:
                    digest.seeText(list.splice(a, 2, value, b).join(','));
                    break;
                case 8:
                    digest.see(list.splice(a).length);
                    break;
                case 9:
                    list = list.concat(list.slice(a), [value]).slice(0, 40);
                    break;
                case 10:
                    list.reverse();
                    break;
                case 11:
                    list.sort((x, y) => x - y);
                    break;
                case 12:
                    list = list.map(x => x + 1);
                    break;
                case 13:
                    digest.seeText(list.map((x, i) => `${x}:${i}`).join(';'));
                    break;
                case 14:
                    digest.see(list.map(x => x > value).filter(x => x).length);
                    break;
                case 15:
                    list = list.filter(x => x !== value);
                    break;
                case 16:
                    digest.see(list.filter((_, i) => i % 2 === 0).length);
                    digest.see(list.find(x => x > value) ?? 99);
                    digest.see(list.findIndex(x => x > value));
                    break;
                case 17:
                    digest.see(list.some(x => x === value) ? 1 : 0);
                    digest.see(list.every(x => x > value) ? 1 : 0);
                    digest.see(list.includes(value) ? 1 : 0);
                    break;
                case 18:
                    digest.see(list.reduce((sum, x) => sum + x, 0));
                    digest.see(list.reduce((sum, x, i) => (sum + x * i) % 1000, 1));
                    break;
                case 19:
                    digest.see(list.indexOf(value));
                    digest.see(list.lastIndexOf(value));
                    break;
                case 20:
                    list.fill(value, a, b);
                    break;
                case 21:
                    list[list.length] = value;
                    break;
                case 22:
                    list.push(NaN);
                    digest.see(list.indexOf(NaN));
                    digest.see(list.includes(NaN) ? 1 : 0);
                    list.pop();
                    break;
                default:
                    const pairs = list.flatMap(x => {
                        const pair: string[] = [`${x}`, `${value}`];
                        return pair;
                    });
                    digest.seeText(pairs.join(' '));
                    break;
            }
            for (const x of list) {
                digest.see(x);
            }
            digest.see(list.length);
        }
        return digest.sum;
    }

    public texts(steps: number): number {
        const digest = this._digest;
        const list: (string | null)[] = [];
        for (let step = 0; step < steps; step++) {
            const text = `t${digest.next(0, 9)}`;
            const at = digest.next(-4, 9);
            switch (digest.next(0, 10)) {
                case 0:
                    list.push(null);
                    break;
                case 1:
                    digest.seeText(list.pop() ?? 'none');
                    break;
                case 2:
                    digest.seeText(list.shift() ?? 'none');
                    break;
                case 3:
                    digest.see(list.indexOf(text) + 100 * list.lastIndexOf(text));
                    break;
                case 4:
                    list.splice(at, 1, text, null);
                    break;
                case 5:
                    digest.seeText(list.find(x => x === text) ?? 'none');
                    break;
                case 6:
                    digest.see(list.filter(x => x !== null).length);
                    break;
                case 7:
                    list.splice(0, digest.next(0, 3));
                    break;
                default:
                    list.push(text);
                    break;
            }
            digest.seeText(list.join('|'));
        }
        return digest.sum;
    }
}

/** @internal */
class Pair {
    public key: number;
    public id: number;

    public constructor(key: number, id: number) {
        this.key = key;
        this.id = id;
    }
}

/** @internal */
class Forms {
    public static isLarge(value: number): boolean {
        return value > 2;
    }

    public static nameOf(value: number): string {
        return `n${value}`;
    }
}

describe('RuntimeListTests', () => {
    it('functions-as-callbacks', () => {
        const list = [1, 2, 3, 4];
        expect(list.filter(Forms.isLarge).join(',')).toBe('3,4');
        expect(list.map(Forms.nameOf).join(',')).toBe('n1,n2,n3,n4');
        expect(list.some(Forms.isLarge)).toBe(true);
        expect(list.every(Forms.isLarge)).toBe(false);
        expect(list.findIndex(Forms.isLarge)).toBe(2);
    });

    it('spread-and-copies', () => {
        const names = ['a', 'b'];
        const more = ['c', 'd'];
        names.splice(1, 0, ...more);
        names.push(...more);
        names.unshift(more[1]);
        expect(names.join('')).toBe('dacdbcd');
        const numbers = [3, 1, 2];
        expect(Math.max(...numbers)).toBe(3);
        const pairs = [new Pair(1, 1), new Pair(2, 2)];
        const other = pairs.slice(0);
        pairs.pop();
        expect(other.length).toBe(2);
        expect(other.indexOf(pairs[0])).toBe(0);
        expect(other.map(p => p.key).join(',')).toBe('1,2');
        const grown: number[] = [];
        grown[grown.length] = 5;
        grown[grown.length] = 6;
        expect(grown.join(',')).toBe('5,6');
        const lengths: number[] = names.map(n => n.length);
        expect(lengths.reduce((sum, x) => sum + x, 0)).toBe(7);
        expect([...names, 'x', ...more].join('')).toBe('dacdbcdxcd');
        expect([...grown, 7].join(',')).toBe('5,6,7');
        const found = pairs.find(p => p.key > 5);
        expect(found === undefined).toBe(true);
    });

    it('numbers', () => {
        expect(new ListRun(1).numbers(4000)).toBe(641049);
    });

    it('texts', () => {
        expect(new ListRun(2).texts(3000)).toBe(528730);
    });

    it('sorts-stable', () => {
        for (const length of [7, 8, 9, 100, 1000]) {
            const digest = new Digest(length);
            const pairs: Pair[] = [];
            for (let i = 0; i < length; i++) {
                pairs.push(new Pair(digest.next(0, 6), i));
            }
            pairs.sort((a, b) => a.key - b.key);
            for (let i = 1; i < length; i++) {
                const before = pairs[i - 1];
                const after = pairs[i];
                expect(before.key < after.key || (before.key === after.key && before.id < after.id)).toBe(true);
            }
        }
    });

    it('sorts-blocks-in-order', () => {
        const pairs: Pair[] = [];
        const numbers: number[] = [];
        for (let i = 0; i < 300; i++) {
            const key = Math.floor((i % 100) / 3);
            pairs.push(new Pair(key, i));
            numbers.push(key);
        }
        pairs.sort((a, b) => a.key - b.key);
        numbers.sort((a, b) => b - a);
        for (let i = 1; i < 300; i++) {
            const before = pairs[i - 1];
            const after = pairs[i];
            expect(before.key < after.key || (before.key === after.key && before.id < after.id)).toBe(true);
            expect(numbers[i - 1] >= numbers[i]).toBe(true);
        }
    });

    it('sorts-by-text-without-comparer', () => {
        const list = [10, 9, 1, -2];
        // transpiler-ignore sort-without-comparison: the order without one is tested
        list.sort();
        expect(list.join(',')).toBe('-2,1,10,9');
        const texts = ['b', 'a', 'B', '10', '9'];
        // transpiler-ignore sort-without-comparison: the order without one is tested
        texts.sort();
        expect(texts.join(',')).toBe('10,9,B,a,b');
    });

    it('missing-index', () => {
        const list = [1, 2];
        list.pop();
        expect(Digest.isMissing(() => list[1])).toBe(true);
        expect(Digest.isMissing(() => list[-1])).toBe(true);
        expect(Digest.isMissing(() => list[0.5])).toBe(true);
        expect(Digest.isMissing(() => list[0])).toBe(false);
    });

    it('created-with-length', () => {
        const list = new Array<number>(3);
        list.fill(2);
        expect(list.length).toBe(3);
        expect(list.reduce((sum, x) => sum + x, 0)).toBe(6);
        const single = [5];
        expect(single.length).toBe(1);
        expect(single[0]).toBe(5);
    });

    it('booleans', () => {
        const list: boolean[] = [true, false];
        list.push(true);
        expect(list.filter(x => x).length).toBe(2);
        expect(list.indexOf(false)).toBe(1);
        expect(list.map(x => (x ? 1 : 0)).join('')).toBe('101');
        expect(list.join()).toBe('true,false,true');
        expect(list.pop() ?? false).toBe(true);
    });

    it('removes-null', () => {
        const pairs: (Pair | null)[] = [null, new Pair(1, 1), null, null];
        pairs.pop();
        pairs.shift();
        expect(pairs.length).toBe(2);
        expect(pairs.pop() === null).toBe(true);
        expect(pairs.shift()!.key).toBe(1);
        pairs.pop();
        pairs.shift();
        expect(pairs.length).toBe(0);
        const numbers = [1, 2, 3];
        expect(numbers.pop()! - numbers.shift()!).toBe(2);
        numbers.push(5, 6);
        expect(numbers.find(x => x > 2)! + (numbers.find(x => x > 9) ?? 1)).toBe(6);
        expect(numbers.find((x, i) => x > 2 && i > 1)!).toBe(6);
        numbers.splice(0);
        expect((numbers.pop() ?? 3) + (numbers.shift() ?? 4)).toBe(7);
    });

    it('changes-inside-callback', () => {
        const list = [1, 2, 3];
        const seen: number[] = [];
        list.forEach(x => {
            seen.push(x);
            list.push(x);
        });
        expect(seen.join(',')).toBe('1,2,3');
        expect(list.length).toBe(6);
    });

    it('changes-inside-loop', () => {
        const list = [1, 2, 3];
        const seen: number[] = [];
        for (const x of list) {
            if (x < 3) {
                list.push(x + 10);
            }
            for (const y of list) {
                if (y === x) {
                    seen.push(y);
                }
            }
        }
        expect(seen.join(',')).toBe('1,2,3,11,12');
        for (const _ of list) {
            list.pop();
        }
        expect(list.join(',')).toBe('1,2');
    });

    it('lists-in-lists', () => {
        const lists = [[1, 2], [3]];
        expect(lists.join(';')).toBe('1,2;3');
        const optional: (number | null)[] = [null, NaN, 2];
        expect(optional.indexOf(NaN)).toBe(-1);
        expect(optional.indexOf(2)).toBe(2);
    });
});

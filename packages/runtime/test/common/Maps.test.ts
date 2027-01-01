import { describe, expect, it } from 'vitest';
import { Digest } from './Digest';

/** @internal */
class MapRun {
    private readonly _digest: Digest;

    public constructor(seed: number) {
        this._digest = new Digest(seed);
    }

    private _key(): number {
        const key = this._digest.next(0, 40);
        return key === 0 ? NaN : key === 1 ? -0 : key < 20 ? key * 480 : key;
    }

    /** Changes a map also inside of its own loops. */
    public numbers(steps: number): number {
        const digest = this._digest;
        const map = new Map<number, number>();
        for (let step = 0; step < steps; step++) {
            const key = this._key();
            switch (digest.next(0, 9)) {
                case 0:
                    digest.see(map.get(key) ?? 99);
                    break;
                case 1:
                    digest.see(map.has(key) ? 1 : 0);
                    break;
                case 2:
                case 3:
                    map.delete(key);
                    break;
                case 4:
                    let visited = 0;
                    for (const [k, v] of map) {
                        digest.see(k);
                        digest.see(v);
                        const change = digest.next(0, 6);
                        if (change === 0) {
                            map.delete(this._key());
                        } else if (change === 1 && visited < 60) {
                            map.set(this._key(), visited);
                        } else if (change === 2) {
                            map.set(k, v + 1);
                        }
                        visited++;
                    }
                    break;
                case 5:
                    if (digest.next(0, 8) === 0) {
                        map.clear();
                    }
                    break;
                default:
                    map.set(key, step);
                    break;
            }
            digest.see(map.size);
            for (const k of map.keys()) {
                digest.see(k);
            }
            for (const v of map.values()) {
                digest.see(v);
            }
        }
        return digest.sum;
    }

    public texts(steps: number): number {
        const digest = this._digest;
        const map = new Map<string, string | null>();
        const flags = new Map<string, boolean>();
        const names = new Map<number, string>();
        const counts = new Map<string, number>();
        for (let step = 0; step < steps; step++) {
            const key = `k${digest.next(0, 30)}`;
            const id = digest.next(0, 30);
            if (digest.next(0, 3) === 0) {
                map.delete(key);
                flags.delete(key);
                names.delete(id);
                counts.delete(key);
            } else {
                map.set(key, id % 5 === 0 ? null : `${step}`);
                flags.set(key, id % 2 === 0);
                names.set(id, key);
                counts.set(key, (counts.get(key) ?? 0) + 1);
            }
            digest.seeText(map.get(key) ?? 'none');
            digest.seeText(names.get(id) ?? 'none');
            digest.see(flags.get(key) === undefined ? 3 : flags.get(key)! ? 1 : 0);
            digest.see(map.has(key) ? 1 : 0);
        }
        for (const [k, v] of map) {
            digest.seeText(k);
            digest.seeText(v ?? '-');
        }
        for (const [k, v] of flags) {
            digest.seeText(k);
            digest.see(v ? 1 : 0);
        }
        for (const [k, v] of names) {
            digest.see(k);
            digest.seeText(v);
        }
        for (const [k, v] of counts) {
            digest.seeText(k);
            digest.see(v);
        }
        return digest.sum;
    }

    public sets(steps: number): number {
        const digest = this._digest;
        const numbers = new Set<number>();
        const texts = new Set<string | null>(['a', null, 'a']);
        for (let step = 0; step < steps; step++) {
            const key = this._key();
            const id = digest.next(0, 20);
            const text = id < 4 ? null : `${id}`;
            if (digest.next(0, 3) === 0) {
                numbers.delete(key);
                texts.delete(text);
            } else {
                numbers.add(key);
                texts.add(text);
            }
            digest.see(texts.has(text) ? 1 : 0);
            digest.see(texts.has(null) ? 1 : 0);
            digest.see(numbers.has(key) ? 1 : 0);
            digest.see(numbers.size + 100 * texts.size);
            for (const n of numbers) {
                digest.see(n);
                if (digest.next(0, 9) === 0) {
                    numbers.delete(n);
                }
            }
            for (const t of texts) {
                digest.seeText(t ?? '-');
                switch (digest.next(0, 24)) {
                    case 0:
                        texts.delete(t);
                        break;
                    case 1:
                        texts.delete(t);
                        texts.add(t);
                        break;
                    case 2:
                        texts.delete(null);
                        texts.add(null);
                        break;
                    case 3:
                        texts.delete(`${id}`);
                        break;
                }
            }
            if (id === 7) {
                texts.clear();
            }
            texts.forEach(t => {
                digest.seeText(t ?? '-');
            });
        }
        return digest.sum;
    }
}

describe('RuntimeMapTests', () => {
    it('numbers', () => {
        expect(new MapRun(3).numbers(3000)).toBe(316345);
    });

    it('texts', () => {
        expect(new MapRun(4).texts(4000)).toBe(193948);
    });

    it('sets', () => {
        expect(new MapRun(5).sets(1500)).toBe(168663);
    });

    it('numbers-without-objects', () => {
        const texts = new Map<string, number>([['a', 1.5]]);
        expect(texts.get('a')! + 1).toBe(2.5);
        expect(texts.get('b') ?? -1).toBe(-1);
        expect(Digest.isMissing(() => texts.get('b')!)).toBe(true);
        const numbers = new Map<number, number>();
        for (let i = 0; i < 20; i++) {
            numbers.set(i, i * 2);
        }
        numbers.set(5, NaN);
        numbers.delete(6);
        let sum = 0;
        for (let i = 0; i < 25; i++) {
            const value = numbers.get(i) ?? sum;
            sum = Number.isNaN(value) ? 100 : value;
        }
        expect(sum).toBe(38);
        expect(Number.isNaN(numbers.get(5) ?? 1)).toBe(true);
        expect(numbers.get(numbers.get(2)!)!).toBe(8);
        expect(numbers.get(-0)!).toBe(0);
    });

    it('zero-and-nan-in-a-set', () => {
        const set = new Set<number>([-0, NaN, 0, NaN]);
        expect(set.size).toBe(2);
        expect(set.has(0)).toBe(true);
        expect(set.has(-0)).toBe(true);
        expect(set.has(NaN)).toBe(true);
        for (const value of set) {
            expect(Number.isNaN(value) || 1 / value > 0).toBe(true);
        }
        set.delete(-0);
        expect(set.has(0)).toBe(false);
    });

    it('created-with-entries', () => {
        const map = new Map<string, number>([
            ['a', 1],
            ['b', 2],
            ['a', 3]
        ]);
        expect(map.size).toBe(2);
        expect(map.get('a') ?? 0).toBe(3);
        expect(Array.from(map.keys()).join(',')).toBe('a,b');
        expect(
            Array.from(map.entries())
                .map(e => `${e[0]}${e[1]}`)
                .join(',')
        ).toBe('a3,b2');
        const copy = new Map<string, number>(map);
        map.clear();
        expect(copy.size).toBe(2);
    });

    it('conversions', () => {
        const rows = new Map<number, string[]>([
            [2, ['x']],
            [1, ['y', 'z']]
        ]);
        expect(
            Array.from(rows)
                .map(e => `${e[0]}${e[1].join('')}`)
                .join(',')
        ).toBe('2x,1yz');
        expect(Math.max(...rows.keys())).toBe(2);
        const keys = new Set<number>(rows.keys());
        expect(keys.has(1)).toBe(true);
        expect(Math.max(...keys)).toBe(2);
        expect(
            Array.from(keys)
                .map(k => k + 1)
                .join(',')
        ).toBe('3,2');
        let count = 0;
        for (const [key, row] of rows.entries()) {
            count += key * row.length;
        }
        expect(count).toBe(4);
        const names = new Set<string>(['b', 'a']);
        const sorted = Array.from(names);
        sorted.sort((a, b) => a.localeCompare(b));
        expect(sorted.join('')).toBe('ab');
        expect(Array.from(names.values()).join('')).toBe('ba');
        expect(Array.from(names.keys()).join('')).toBe('ba');
        expect((names as unknown) instanceof Set).toBe(true);
        expect((new Set<number>([1]) as unknown) instanceof Set).toBe(true);
        expect((new Map<number, number>() as unknown) instanceof Set).toBe(false);
        expect(
            Array.from(names.entries())
                .map(e => e[0] + e[1])
                .join(',')
        ).toBe('bb,aa');
        const flags = new Map<number, boolean>();
        flags.set(3, false);
        expect(flags.get(3) ?? true).toBe(false);
        expect(new Map<number, boolean>(flags).get(3) ?? true).toBe(false);
    });

    it('removed-key-moves-to-the-end', () => {
        const map = new Map<string, number>();
        map.set('a', 1);
        map.set('b', 2);
        map.delete('a');
        map.set('a', 3);
        expect(Array.from(map.keys()).join(',')).toBe('b,a');
    });
});

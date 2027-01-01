import { Map as OwnMap } from 'src/collections/Map';
import { Set as OwnSet } from 'src/core/ecmaScript/Set';
import { Random } from 'test/Random';
import { describe, expect, it } from 'vitest';

/** What the maps of the browser and ours have in common. */
interface AnyMap {
    readonly size: number;
    get(key: unknown): unknown;
    has(key: unknown): boolean;
    set(key: unknown, value: number): AnyMap;
    delete(key: unknown): boolean;
    clear(): void;
    forEach(action: (value: number, key: unknown, map: unknown) => void): void;
    keys(): Iterable<unknown>;
    values(): Iterable<number>;
    entries(): Iterable<[unknown, number]>;
}

interface AnySet {
    readonly size: number;
    has(item: unknown): boolean;
    add(item: unknown): AnySet;
    delete(item: unknown): boolean;
    clear(): void;
    forEach(action: (item: unknown, key: unknown, set: unknown) => void): void;
    keys(): Iterable<unknown>;
    values(): Iterable<unknown>;
    entries(): Iterable<unknown>;
    [Symbol.iterator](): Iterator<unknown>;
}

const objects = [{ id: 0 }, { id: 1 }, { id: 2 }];

function keyOf(random: Random): unknown {
    const number = random.whole(0, 60);
    return random.pick<unknown>([NaN, -0, 0, '1', 1, true, null, ...objects, number * 480, number, `key${number}`]);
}

function changeMap(map: AnyMap, random: Random): unknown {
    const key = keyOf(random);
    switch (random.whole(0, 12)) {
        case 0:
            return map.get(key);
        case 1:
            return map.has(key);
        case 2:
        case 3:
        case 4:
            return map.delete(key);
        case 5:
            return random.next() < 0.1 ? map.clear() : map.size;
        default:
            return map.set(key, random.whole(0, 100)).size;
    }
}

function changeSet(set: AnySet, random: Random): unknown {
    const item = keyOf(random);
    switch (random.whole(0, 8)) {
        case 0:
            return set.has(item);
        case 1:
        case 2:
        case 3:
            return set.delete(item);
        case 4:
            return random.next() < 0.1 ? set.clear() : set.size;
        default:
            return set.add(item).size;
    }
}

/** Everything a map shows while it is changed, also by its own loops. */
function useMap(map: AnyMap, random: Random): unknown[] {
    const seen: unknown[] = [];
    for (let step = 0; step < 80; step++) {
        seen.push(changeMap(map, random));
    }
    for (const entry of random.pick([map.keys(), map.values(), map.entries()])) {
        seen.push(entry);
        if (random.next() < 0.4) {
            seen.push(changeMap(map, random));
        }
        if (seen.length > 200) {
            break;
        }
    }
    map.forEach((value, key, self) => {
        seen.push([key, value, self === map]);
        if (random.next() < 0.3) {
            map.delete(key);
        }
    });
    return [...seen, ...map.entries()];
}

function useSet(set: AnySet, random: Random): unknown[] {
    const seen: unknown[] = [];
    for (let step = 0; step < 60; step++) {
        seen.push(changeSet(set, random));
    }
    for (const item of random.pick([set, set.keys(), set.values(), set.entries()])) {
        seen.push(item);
        if (random.next() < 0.4) {
            seen.push(changeSet(set, random));
        }
        if (seen.length > 160) {
            break;
        }
    }
    set.forEach((item, key, self) => {
        seen.push([item, key, self === set]);
        if (random.next() < 0.3) {
            set.delete(item);
        }
    });
    return [...seen, ...set];
}

describe('MapTests', () => {
    it('equals the map of the browser, also when it changes inside its own loop', () => {
        for (let seed = 0; seed < 1500; seed++) {
            const random = new Random(seed);
            const entries = Array.from({ length: seed % 5 }, (_, i): [unknown, number] => [keyOf(random), i]);
            const expected = useMap(new Map(entries), new Random(seed));
            expect(useMap(OwnMap.fromEntries(entries), new Random(seed)), `seed ${seed}`).toStrictEqual(expected);
        }
    });

    it('equals the set of the browser, also when it changes inside its own loop', () => {
        for (let seed = 0; seed < 1500; seed++) {
            const random = new Random(seed);
            const items = seed % 5 === 0 ? null : Array.from({ length: seed % 5 }, () => keyOf(random));
            const expected = useSet(new Set(items), new Random(seed));
            expect(useSet(OwnSet.fromItems(items), new Random(seed)), `seed ${seed}`).toStrictEqual(expected);
        }
    });

    it('visits keys added after everything was removed', () => {
        for (const map of [new Map<number, number>(), new OwnMap<number, number>()]) {
            map.set(1, 1).set(2, 2).set(3, 3);
            const visited: number[] = [];
            map.forEach((_: number, key: number) => {
                visited.push(key);
                if (key === 2) {
                    map.clear();
                    map.set(1, 1).set(4, 4);
                }
            });
            expect(visited).toStrictEqual([1, 2, 1, 4]);
        }
    });

    it('does not find a removed key', () => {
        const map = new OwnMap<number, number>();
        for (let key = 0; key < 20; key++) {
            map.set(key, key);
        }
        map.delete(0);
        expect(map.has(0)).toBe(false);
        expect(map.get(0)).toBeUndefined();
    });

    it('reuses the room of removed entries', () => {
        const storage: any = new OwnMap<number, number>();
        for (let key = 0; key < 100000; key++) {
            storage.put(key, key);
            storage.removeKey(key);
        }
        expect(storage._keys.length).toBeLessThan(10);
    });

    it('stores many entries in the order of their keys', () => {
        const storage = new OwnMap<number, string>();
        const expected = new Map<number, string>();
        for (let i = 0; i < 5000; i++) {
            const key = (i * 7919) % 3001;
            if (i % 3 === 0) {
                expect(storage.removeKey(key)).toBe(expected.delete(key));
            } else {
                storage.put(key, `${i}`);
                expected.set(key, `${i}`);
            }
        }
        expect(storage.count).toBe(expected.size);
        const entries = storage.entriesFrom(0);
        for (const [key, value] of expected) {
            expect(entries.moveNext()).toBe(true);
            expect([entries.key, entries.value]).toStrictEqual([key, value]);
            expect(storage.get(key)).toBe(value);
        }
        expect(entries.moveNext()).toBe(false);
    });
});

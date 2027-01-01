import { describe, expect, it } from 'vitest';

/** @internal */
enum Fruit {
    Apple = 2,
    Pear = 5
}

describe('RuntimeEnumTests', () => {
    function find(name: string): Fruit | undefined {
        return Fruit[name as keyof typeof Fruit];
    }

    function read(name: string): Fruit {
        return Fruit[name as keyof typeof Fruit];
    }

    it('finds members by name', () => {
        expect(read('Pear')).toBe(Fruit.Pear);
        expect(find('Apple')).toBe(Fruit.Apple);
        for (const unknown of ['apple', 'Plum', '', ' Apple', 'Apple,Pear']) {
            expect(find(unknown) === undefined).toBe(true);
            expect(Fruit[unknown as keyof typeof Fruit] ?? Fruit.Pear).toBe(Fruit.Pear);
        }
        expect(Fruit[Fruit.Pear]).toBe('Pear');
    });
});

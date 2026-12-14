import { describe, it } from 'vitest';

describe('Lazy', () => {
    let loaded = false;
    let count = 0;
    const limit = 3;
    let items: number[];

    function sum(values: number[]): number {
        let total = 0;
        for (const v of values) {
            total += v;
        }
        return total;
    }

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        count++;
        items = [1, 2];
    }

    it('loads once', () => {
        function twice(n: number): number {
            return n * 2;
        }
        ensureLoaded();
        ensureLoaded();
        if (count !== 1 || count > limit || sum(items) !== 3 || twice(count) !== 2) {
            throw new Error('fail');
        }
    });
});

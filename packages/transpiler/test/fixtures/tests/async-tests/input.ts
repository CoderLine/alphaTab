import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class Source {
    static async next(n: number): Promise<number | null> {
        return n > 0 ? n - 1 : null;
    }

    static fail(): Promise<number> {
        return Promise.reject(new Error('boom'));
    }
}

describe('AsyncTests', () => {
    describe('Nested', () => {
        it('waits', async () => {
            expect(await Source.next(2)).toBe(1);
        });
    });

    async function messageOf(promise: Promise<number>): Promise<string> {
        try {
            await promise;
            return '';
        } catch (e) {
            return (e as Error).message;
        }
    }

    it('catches a rejection', async () => {
        expect(await messageOf(Source.fail())).not.toBe('');
    });

    it('awaits an expression body', () => Source.next(0));
});

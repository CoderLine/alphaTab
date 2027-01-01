import { describe, expect, it } from 'vitest';

/**
 * What alphaTab uses of `Promise` besides `await`: its constructor and `reject`.
 */
describe('PromiseTests', () => {
    async function messageOf(promise: Promise<number>): Promise<string> {
        try {
            await promise;
            return '';
        } catch (e) {
            return (e as Error).message;
        }
    }

    it('runsExecutorSynchronously', async () => {
        const resolvers: Array<(v: number) => void> = [];
        const p = new Promise<number>((resolve: (v: number) => void, _reject: (e: Error) => void) => {
            resolvers.push(resolve);
        });
        expect(resolvers.length).toBe(1);
        resolvers[0](5);
        expect(await p).toBe(5);
    });

    it('settlesOnce', async () => {
        const p = new Promise<number>((resolve: (v: number) => void, reject: (e: Error) => void) => {
            resolve(1);
            resolve(2);
            reject(new Error('late'));
        });
        expect(await p).toBe(1);
    });

    it('rejects', async () => {
        const p = new Promise<number>((_resolve: (v: number) => void, reject: (e: Error) => void) => {
            reject(new Error('rejected'));
        });
        expect(await messageOf(p)).toBe('rejected');
        expect(await messageOf(Promise.reject(new Error('boom')))).toBe('boom');
    });

    it('throwingExecutorRejects', async () => {
        const p = new Promise<number>((_resolve: (v: number) => void, _reject: (e: Error) => void) => {
            throw new Error('executor');
        });
        expect(await messageOf(p)).toBe('executor');
    });
});

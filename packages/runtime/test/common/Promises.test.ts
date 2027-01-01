import { describe, expect, it } from 'vitest';

describe('RuntimePromiseTests', () => {
    it('waits for the callback of catch', async () => {
        const steps: string[] = [];
        const failed = new Promise<void>((_resolve, reject) => {
            reject(new Error('failed'));
        });
        await failed.catch((e: Error) => {
            steps.push(e.message);
        });
        steps.push('after');
        expect(steps.join(' ')).toBe('failed after');
    });
});

import { describe, it } from 'vitest';

describe('ReturnsPromise', () => {
    it('is not async', () => {
        return Promise.reject<number>(new Error('nobody waits'));
    });
});

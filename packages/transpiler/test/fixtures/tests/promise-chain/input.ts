import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class ChainSource {
    static next(n: number): Promise<number | null> {
        if (n > 0) {
            return Promise.resolve<number | null>(n - 1);
        }
        return Promise.resolve<number | null>(null);
    }

    static fail(): Promise<number> {
        return Promise.reject(new Error('boom'));
    }

    static drain(n: number, into: Array<number>): Promise<void> {
        return ChainSource.next(n).then((v: number | null) => {
            if (v === null) {
                return Promise.resolve();
            }
            into.push(v);
            return ChainSource.drain(v, into);
        });
    }
}

describe('PromiseChain', () => {
    it('awaits a returned chain', () => {
        const values: Array<number> = [];
        return ChainSource.drain(3, values).then(() => {
            expect(values.length).toBe(3);
        });
    });

    it('routes rejections to onRejected', () => {
        const values: Array<number> = [];
        if (values.length > 0) {
            return ChainSource.next(1).then((v: number | null) => {
                expect(v).toBe(0);
            });
        }
        return ChainSource.fail()
            .then(
                () => {
                    expect.fail('must be rejected');
                },
                (err: Error) => {
                    expect(err.message).toBe('boom');
                }
            )
            .then(() => ChainSource.next(1))
            .then((v: number | null) => v === 0);
    });

    it('awaits an expression body', () => ChainSource.next(0));

    it('keeps returns of nested callbacks', async () => {
        const v = await ChainSource.next(2).then((x: number | null) => {
            return x;
        });
        expect(v).toBe(1);
    });
});

import { describe, expect, it } from 'vitest';

/**
 * ECMAScript semantics of `Promise.prototype.then` that the C# and Kotlin runtimes must reproduce.
 */
describe('PromiseChainTests', () => {
    function resolved(value: number): Promise<number> {
        return Promise.resolve(value);
    }

    function rejected(message: string): Promise<number> {
        return Promise.reject(new Error(message));
    }

    it('settlesWithCallbackValue', () => {
        return resolved(1)
            .then((v: number) => v + 1)
            .then((v: number) => {
                expect(v).toBe(2);
            });
    });

    it('flattensReturnedPromise', () => {
        return resolved(2)
            .then((v: number) => resolved(v * 10))
            .then((v: number) => {
                expect(v).toBe(20);
            });
    });

    it('rejectionSkipsOnFulfilled', () => {
        let fulfilled = false;
        let message = '';
        return rejected('boom')
            .then((_v: number) => {
                fulfilled = true;
            })
            .then(
                () => {
                    fulfilled = true;
                },
                (e: Error) => {
                    message = e.message;
                }
            )
            .then(() => {
                expect(fulfilled).toBe(false);
                expect(message).toBe('boom');
            });
    });

    it('throwingCallbackRejects', () => {
        let onRejectedCalled = false;
        return resolved(1)
            .then(
                (v: number) => {
                    if (v > 0) {
                        throw new Error('thrown');
                    }
                },
                (_e: Error) => {
                    onRejectedCalled = true;
                }
            )
            .then(
                () => {
                    expect.fail('the chain must be rejected');
                },
                (e: Error) => {
                    expect(e.message).toBe('thrown');
                    expect(onRejectedCalled).toBe(false);
                }
            );
    });

    it('resolvesWithoutValue', () => {
        let called = false;
        return Promise.resolve()
            .then(() => {
                called = true;
            })
            .then(() => {
                expect(called).toBe(true);
            });
    });

    it('runsExecutorSynchronously', () => {
        const resolvers: Array<(v: number) => void> = [];
        const p = new Promise<number>((resolve: (v: number) => void, _reject: (e: Error) => void) => {
            resolvers.push(resolve);
        });
        expect(resolvers.length).toBe(1);
        resolvers[0](5);
        return p.then((v: number) => {
            expect(v).toBe(5);
        });
    });

    it('throwingExecutorRejects', () => {
        const p = new Promise<number>((_resolve: (v: number) => void, _reject: (e: Error) => void) => {
            throw new Error('executor');
        });
        return p.then(
            () => {
                expect.fail('the promise must be rejected');
            },
            (e: Error) => {
                expect(e.message).toBe('executor');
            }
        );
    });

    it('awaitsChainResult', async () => {
        const v = await resolved(3).then((x: number) => resolved(x + 1));
        expect(v).toBe(4);
    });
});

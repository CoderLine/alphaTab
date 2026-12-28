import { InProcessWorkQueue } from '@coderline/alphasynth/player/InProcessWorkQueue';
import { describe, expect, it } from 'vitest';

describe('InProcessWorkQueueTests', () => {
    it('keeps work until the start and runs it behind the first work', () => {
        const queue = new InProcessWorkQueue();
        const log: string[] = [];
        queue.enqueue(() => {
            log.push('early');
        });
        expect(log.join(' ')).toBe('');
        expect(queue.isStarted).toBe(false);

        queue.start(() => {
            log.push('init');
        });
        queue.start(() => {
            log.push('second start');
        });

        expect(log.join(' ')).toBe('init early');
        expect(queue.isStarted).toBe(true);
    });

    it('runs work added by running work behind it, scheduled work first', () => {
        const queue = new InProcessWorkQueue();
        const log: string[] = [];
        queue.start(() => {});
        queue.enqueue(() => {
            queue.enqueue(() => {
                log.push('queued');
            });
            queue.schedule(() => {
                log.push('scheduled');
            });
            log.push('outer');
        });
        expect(log.join(' ')).toBe('outer scheduled queued');
    });

    it('runs the queued work also when work throws', () => {
        const queue = new InProcessWorkQueue();
        const log: string[] = [];
        queue.start(() => {});
        expect(() => {
            queue.enqueue(() => {
                queue.enqueue(() => {
                    log.push('queued');
                });
                throw new Error('failed');
            });
        }).toThrow();
        expect(log.join(' ')).toBe('queued');

        queue.enqueue(() => {
            log.push('next');
        });
        expect(log.join(' ')).toBe('queued next');
    });

    it('runs the last work of an idle queue at once and nothing afterwards', () => {
        const queue = new InProcessWorkQueue();
        const log: string[] = [];
        queue.enqueue(() => {
            log.push('dropped');
        });
        queue.destroy(() => {
            log.push('last');
        });
        queue.destroy(() => {
            log.push('second destroy');
        });
        queue.start(() => {
            log.push('start');
        });
        queue.enqueue(() => {
            log.push('late');
        });
        expect(log.join(' ')).toBe('last');
    });

    it('runs the last work behind the running work', () => {
        const queue = new InProcessWorkQueue();
        const log: string[] = [];
        queue.start(() => {});
        queue.enqueue(() => {
            queue.enqueue(() => {
                log.push('dropped');
            });
            queue.destroy(() => {
                log.push('last');
            });
            log.push('running');
        });
        expect(log.join(' ')).toBe('running last');
    });

    it('runs the last work also when the running work throws', () => {
        const queue = new InProcessWorkQueue();
        const log: string[] = [];
        queue.start(() => {});
        expect(() => {
            queue.enqueue(() => {
                queue.destroy(() => {
                    log.push('last');
                });
                throw new Error('failed');
            });
        }).toThrow();
        expect(log.join(' ')).toBe('last');
    });
});

import { EventEmitter, EventEmitterOfT } from '@coderline/alphasynth/player/EventEmitter';
import { describe, expect, it } from 'vitest';

describe('EventEmitterTests', () => {
    it('calls-listener-added-while-triggering', () => {
        const log: string[] = [];
        const emitter = new EventEmitter();
        emitter.on(() => {
            log.push('first');
            if (log.length === 1) {
                emitter.on(() => {
                    log.push('added');
                });
            }
        });
        emitter.trigger();
        expect(log.join(' ')).toBe('first added');
        emitter.trigger();
        expect(log.join(' ')).toBe('first added first added');
    });

    it('calls-listener-with-argument-added-while-triggering', () => {
        const log: string[] = [];
        const emitter = new EventEmitterOfT<string>();
        emitter.on(value => {
            log.push(`first ${value}`);
            if (log.length === 1) {
                emitter.on(v => {
                    log.push(`added ${v}`);
                });
            }
        });
        emitter.trigger('a');
        expect(log.join(', ')).toBe('first a, added a');
    });
});

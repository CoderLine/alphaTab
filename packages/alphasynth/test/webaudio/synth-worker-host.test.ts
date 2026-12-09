import { SynthWorkerHost } from '@coderline/alphasynth/webaudio/SynthWorkerHost';
import type { ISynthWorkerScope } from '@coderline/alphasynth/webaudio/WebTransportProtocol';
import { describe, expect, it } from 'vitest';

describe('SynthWorkerHost', () => {
    it('gives the handler the clock the page observes media times on', () => {
        const scope = {
            addEventListener: () => {},
            postMessage: () => {}
        } as unknown as ISynthWorkerScope;
        const handler = SynthWorkerHost.install(scope);
        expect(handler.clock).not.toBeNull();
        const before = performance.timeOrigin + performance.now();
        const now = handler.clock!.now();
        const after = performance.timeOrigin + performance.now();
        expect(now).toBeGreaterThanOrEqual(before);
        expect(now).toBeLessThanOrEqual(after);
    });
});

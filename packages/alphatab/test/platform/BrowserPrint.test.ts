/**
 * @target web
 */
import { AlphaTabApi } from '@coderline/alphatab/platform/javascript/AlphaTabApi';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('BrowserPrintTests', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('a-blocked-print-window-is-reported-as-error', () => {
        vi.stubGlobal('window', { open: () => null });
        // the constructor requires a browser
        const api = Object.create(AlphaTabApi.prototype) as AlphaTabApi;
        const errors: Error[] = [];
        api.onError = e => errors.push(e);

        api.print();
        expect(errors.length).toBe(1);
        expect(errors[0].message).toContain('blocked');
    });
});

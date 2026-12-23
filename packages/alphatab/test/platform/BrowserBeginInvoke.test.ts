/**
 * @target web
 */
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeWindow } from './javascript/host/FakeDom';

describe('BrowserBeginInvokeTests', () => {
    let window: FakeWindow;
    let document: { hidden: boolean };
    let facade: BrowserPlatformFacade;

    beforeEach(() => {
        window = new FakeWindow();
        document = { hidden: false };
        vi.stubGlobal('window', window);
        vi.stubGlobal('document', document);
        vi.stubGlobal('setTimeout', window.setTimeout.bind(window));
        // the constructor requires a browser
        facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
        (facade as unknown as Record<string, unknown>)._invokes = [];
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('runs-on-an-animation-frame-while-shown-and-on-a-timer-while-hidden', () => {
        const ran: string[] = [];
        facade.beginInvoke(() => ran.push('shown'));
        expect(window.frames.length).toBe(1);
        expect(window.timeouts.size).toBe(0);
        window.frames[0](0);

        document.hidden = true;
        facade.beginInvoke(() => ran.push('hidden'));
        expect(window.frames.length).toBe(1);
        window.runTimeouts(0);
        expect(ran).toEqual(['shown', 'hidden']);
    });

    it('keeps-the-order-when-the-page-is-hidden-before-the-frame', () => {
        const ran: string[] = [];
        facade.beginInvoke(() => ran.push('a'));
        document.hidden = true;
        facade.beginInvoke(() => ran.push('b'));
        facade.beginInvoke(() => ran.push('c'));
        window.runTimeouts(0);
        window.frames[0](0);
        expect(ran).toEqual(['a', 'b', 'c']);
    });
});

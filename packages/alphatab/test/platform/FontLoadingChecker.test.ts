/**
 * Tests for waiting on web fonts with a fake `document.fonts`, so web-only.
 *
 * @target web
 */

import { type ILogger, Logger } from '@coderline/alphatab/Logger';
import { WebFontCollector } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import { FontLoadingChecker } from '@coderline/alphatab/util/FontLoadingChecker';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface PendingLoad {
    font: string;
    text: string;
    resolve: (faces: unknown[]) => void;
    reject: (e: unknown) => void;
}

class CollectingLogger implements ILogger {
    public readonly warnings: string[] = [];
    public readonly errors: string[] = [];

    public debug(): void {}

    public info(): void {}

    public warning(_category: string, msg: string): void {
        this.warnings.push(msg);
    }

    public error(_category: string, msg: string): void {
        this.errors.push(msg);
    }
}

describe('FontLoadingCheckerTests', () => {
    let previousLog: ILogger;
    let log: CollectingLogger;

    beforeEach(() => {
        previousLog = Logger.log;
        log = new CollectingLogger();
        Logger.log = log;
        vi.stubGlobal('window', globalThis);
        vi.useFakeTimers();
    });

    afterEach(() => {
        Logger.log = previousLog;
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    /**
     * A font set whose `check()` reports every font as available, like Chromium for a family that is also
     * installed locally, while the loads stay pending until the test settles them.
     */
    function fakeFonts(loads: PendingLoad[], check: () => boolean = () => true) {
        return {
            ready: Promise.resolve(),
            check,
            load: (font: string, text: string) =>
                new Promise<unknown[]>((resolve, reject) => {
                    loads.push({ font, text, resolve, reject });
                })
        };
    }

    /**
     * Settles the pending promises and runs the zero-delay timers the checker schedules between families, which
     * the fake timers run after 1 ms.
     */
    async function next(): Promise<void> {
        await vi.advanceTimersByTimeAsync(1);
        await vi.advanceTimersByTimeAsync(1);
    }

    function start(
        families: string[],
        variants: string[]
    ): { checker: FontLoadingChecker; loaded: string[]; loads: PendingLoad[] } {
        const loads: PendingLoad[] = [];
        const checker = new FontLoadingChecker({ fonts: fakeFonts(loads) } as unknown as Document, families, variants);
        const loaded: string[] = [];
        checker.fontLoaded.on(f => loaded.push(f));
        checker.checkForFontAvailability();
        return { checker, loaded, loads };
    }

    it('waits-for-every-variant-although-check-reports-available', async () => {
        const { checker, loaded, loads } = start(['Web Font', 'sans-serif'], ['normal normal', 'italic normal']);
        await next();

        expect(loads.map(l => l.font)).toEqual(['normal normal 1em "Web Font"', 'italic normal 1em "Web Font"']);
        expect(loads.map(l => l.text)).toEqual([FontLoadingChecker.sampleText, FontLoadingChecker.sampleText]);
        expect(checker.isFontLoaded).toBe(false);

        loads[0].resolve([{ style: 'normal' }]);
        await next();
        expect(checker.isFontLoaded).toBe(false);

        loads[1].resolve([{ style: 'italic' }]);
        await next();
        expect(loaded).toEqual(['Web Font']);
        expect(loads.length).toBe(2);
        expect(log.warnings).toEqual([]);
    });

    it('loads-the-latin-sample-text', () => {
        for (const c of FontLoadingChecker.sampleText) {
            const codePoint = c.codePointAt(0)!;
            expect(codePoint >= 0x20 && codePoint <= 0x24f).toBe(true);
        }
        expect(/[Ā-ɏ]/.test(FontLoadingChecker.sampleText)).toBe(true);
    });

    it('switches-to-the-next-family-when-the-regular-face-fails', async () => {
        const { checker, loaded, loads } = start(['Web Font', 'sans-serif'], ['italic bold', 'normal normal']);
        await next();

        loads[0].reject(new Error('network'));
        await next();
        expect(loads.map(l => l.font)).toEqual([
            'normal normal 1em "Web Font"',
            'italic bold 1em "Web Font"',
            'normal normal 1em sans-serif',
            'italic bold 1em sans-serif'
        ]);
        expect(checker.isFontLoaded).toBe(false);

        loads[1].reject(new Error('network'));
        loads[2].resolve([]);
        loads[3].resolve([]);
        await next();
        expect(loaded).toEqual(['sans-serif']);
        expect(log.warnings).toEqual([]);
    });

    it('loads-a-single-family-whose-bold-face-fails', async () => {
        const { loaded, loads } = start(['Web Font'], ['normal normal', 'normal bold']);
        await next();

        loads[1].reject(new Error('404'));
        loads[0].resolve([{ style: 'normal' }]);
        await next();

        expect(loaded).toEqual(['Web Font']);
        expect(loads.length).toBe(2);
        expect(log.errors).toEqual([]);
        expect(log.warnings).toEqual(["[Web Font] Could not load the face 'normal bold', the browser synthesizes it"]);
    });

    it('takes-the-first-variant-as-regular-face-without-normal-normal', async () => {
        const bold = start(['Web Font', 'serif'], ['normal bold', 'italic bold']);
        await next();
        bold.loads[1].reject(new Error('404'));
        bold.loads[0].resolve([]);
        await next();
        expect(bold.loaded).toEqual(['Web Font']);

        const failing = start(['Web Font', 'serif'], ['normal bold', 'italic bold']);
        await next();
        failing.loads[0].reject(new Error('404'));
        await next();
        expect(failing.loads.map(l => l.font).slice(2)).toEqual(['normal bold 1em serif', 'italic bold 1em serif']);
    });

    it('stops-waiting-for-other-variants-after-the-limit', async () => {
        const { loaded, loads } = start(['Web Font', 'sans-serif'], ['normal normal', 'italic normal']);
        await next();

        loads[0].resolve([{ style: 'normal' }]);
        await vi.advanceTimersByTimeAsync(WebFontCollector.budgetMillis - 1);
        expect(loaded).toEqual([]);

        await vi.advanceTimersByTimeAsync(1);
        expect(loaded).toEqual(['Web Font']);
        expect(log.warnings).toEqual([
            "[Web Font] Rendering starts without the faces 'italic normal', which did not load within 3 seconds"
        ]);
        expect(loads.length).toBe(2);
    });

    it('names-the-family-it-waits-for-in-the-warnings', async () => {
        const { loaded, loads } = start(['Web Font', 'Second Font'], ['normal normal']);
        await next();

        await vi.advanceTimersByTimeAsync(5000);
        await next();
        expect(log.warnings).toEqual(["Could not load font 'Web Font' within 5 seconds"]);
        expect(loads.map(l => l.font)).toEqual([
            'normal normal 1em "Web Font"',
            'normal normal 1em "Web Font"',
            'normal normal 1em "Second Font"'
        ]);

        // the abandoned family settles late without effect
        loads[0].reject(new Error('timeout'));
        await next();
        expect(loads.length).toBe(3);

        await vi.advanceTimersByTimeAsync(10000);
        expect(log.warnings).toEqual([
            "Could not load font 'Web Font' within 5 seconds",
            "Could not load font 'Second Font' within 5 seconds",
            "Could not load font 'Second Font' within 10 seconds"
        ]);

        loads[2].resolve([]);
        await next();
        expect(loaded).toEqual(['Second Font']);
        await vi.advanceTimersByTimeAsync(10000);
        expect(log.warnings.length).toBe(3);
        expect(log.errors).toEqual([]);
    });

    it('does-not-report-a-loaded-regular-face-while-another-variant-loads', async () => {
        const { loaded, loads } = start(['Web Font', 'sans-serif'], ['normal normal', 'normal bold']);
        await vi.advanceTimersByTimeAsync(3000);
        loads[0].resolve([{ style: 'normal' }]);
        await vi.advanceTimersByTimeAsync(5000);
        expect(loaded).toEqual(['Web Font']);
        expect(log.warnings).toEqual([
            "[Web Font] Rendering starts without the faces 'normal bold', which did not load within 3 seconds"
        ]);
    });

    it('loads-its-family-although-another-font-of-the-page-stays-pending', async () => {
        const loads: PendingLoad[] = [];
        const ready = new Promise<void>(() => {});
        const checker = new FontLoadingChecker({ fonts: { ...fakeFonts(loads), ready } } as unknown as Document, [
            'Web Font',
            'sans-serif'
        ]);
        const loaded: string[] = [];
        checker.fontLoaded.on(f => loaded.push(f));
        checker.checkForFontAvailability();
        await vi.advanceTimersByTimeAsync(4999);
        expect(loads.length).toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(loads.map(l => l.font)).toEqual(['normal normal 1em "Web Font"']);

        await vi.advanceTimersByTimeAsync(4000);
        loads[0].resolve([]);
        await next();
        expect(loaded).toEqual(['Web Font']);
        expect(log.warnings).toEqual([]);
    });

    it('reports-a-failed-font-once-and-to-later-handlers', async () => {
        const { checker, loads } = start(['Web Font'], ['normal normal']);
        const failures: Error[] = [];
        checker.fontLoadFailed.on(e => failures.push(e));
        await next();
        expect(failures).toEqual([]);

        const error = new Error('404');
        loads[0].reject(error);
        await next();
        await vi.advanceTimersByTimeAsync(20000);
        expect(failures).toEqual([error]);
        expect(loads.length).toBe(1);

        checker.fontLoadFailed.on(e => failures.push(e));
        expect(failures).toEqual([error, error]);
        expect(checker.isFontLoaded).toBe(false);
    });

    it('asks-again-for-a-slow-font-without-reporting-it', async () => {
        const { checker, loaded, loads } = start(['Web Font'], ['normal normal']);
        const failures: Error[] = [];
        checker.fontLoadFailed.on(e => failures.push(e));
        await next();
        await vi.advanceTimersByTimeAsync(10000);
        expect(loads.map(l => l.font)).toEqual([
            'normal normal 1em "Web Font"',
            'normal normal 1em "Web Font"',
            'normal normal 1em "Web Font"'
        ]);

        loads[0].resolve([]);
        await next();
        expect(loaded).toEqual(['Web Font']);
        expect(failures).toEqual([]);
    });

    it('waits-5-seconds-for-the-next-family-after-a-failure', async () => {
        const { loads } = start(['Web Font', 'Second Font'], ['normal normal']);
        await vi.advanceTimersByTimeAsync(3000);
        loads[0].reject(new Error('network'));
        await next();
        expect(loads.length).toBe(2);

        await vi.advanceTimersByTimeAsync(4000);
        expect(log.warnings).toEqual([]);

        await vi.advanceTimersByTimeAsync(1000);
        expect(log.warnings).toEqual(["Could not load font 'Second Font' within 5 seconds"]);
        expect(log.errors).toEqual([]);
    });

    it('checks-the-fonts-of-the-given-document', async () => {
        const fail = () => {
            throw new Error('global document used');
        };
        vi.stubGlobal('document', {
            fonts: { ready: Promise.resolve(), check: fail, load: fail },
            createElement: fail,
            body: { appendChild: fail, removeChild: fail }
        });
        const loads: PendingLoad[] = [];
        let checks = 0;
        const added: unknown[] = [];
        const own = {
            // the first check fails, so the checker also adds its test element
            fonts: fakeFonts(loads, () => checks++ > 0),
            createElement: () => ({ style: {}, appendChild: () => {} }),
            body: {
                appendChild: (e: unknown) => added.push(e),
                removeChild: (e: unknown) => added.splice(added.indexOf(e), 1)
            }
        } as unknown as Document;

        const checker = new FontLoadingChecker(own, ['Web Font'], ['normal normal']);
        const loaded: string[] = [];
        checker.fontLoaded.on(f => loaded.push(f));
        checker.checkForFontAvailability();
        await next();
        loads[0].resolve([]);
        await next();
        expect(added.length).toBe(1);

        await vi.advanceTimersByTimeAsync(200);
        expect(added.length).toBe(0);
        expect(loaded).toEqual(['Web Font']);
        expect(checks).toBe(2);
    });
});

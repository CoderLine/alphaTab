/**
 * Tests for waiting on web fonts with a fake `document.fonts`, so web-only.
 *
 * @target web
 */

import { FontLoadingChecker } from '@coderline/alphatab/util/FontLoadingChecker';
import { afterEach, describe, expect, it, vi } from 'vitest';

interface PendingLoad {
    font: string;
    resolve: (faces: unknown[]) => void;
    reject: (e: unknown) => void;
}

describe('FontLoadingCheckerTests', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    /**
     * A font set whose `check()` reports every font as available, like Chromium for a family that is also
     * installed locally, while the loads stay pending until the test settles them.
     */
    function fakeFonts(): PendingLoad[] {
        const loads: PendingLoad[] = [];
        vi.stubGlobal('window', globalThis);
        vi.stubGlobal('document', {
            fonts: {
                ready: Promise.resolve(),
                check: () => true,
                load: (font: string) =>
                    new Promise<unknown[]>((resolve, reject) => {
                        loads.push({ font, resolve, reject });
                    })
            }
        });
        return loads;
    }

    function flush(): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, 0));
    }

    function start(families: string[], variants: string[]): { checker: FontLoadingChecker; loaded: string[] } {
        const checker = new FontLoadingChecker(families, variants);
        const loaded: string[] = [];
        checker.fontLoaded.on(f => loaded.push(f));
        checker.checkForFontAvailability();
        return { checker, loaded };
    }

    it('waits-for-every-variant-although-check-reports-available', async () => {
        const loads = fakeFonts();
        const { checker, loaded } = start(['Web Font', 'sans-serif'], ['normal normal', 'italic normal']);
        await flush();

        expect(loads.map(l => l.font)).toEqual(['normal normal 1em "Web Font"', 'italic normal 1em "Web Font"']);
        expect(checker.isFontLoaded).toBe(false);

        const regular = { style: 'normal' };
        const italic = { style: 'italic' };
        loads[0].resolve([regular]);
        await flush();
        expect(checker.isFontLoaded).toBe(false);

        loads[1].resolve([italic]);
        await flush();
        expect(loaded).toEqual(['Web Font']);
        expect(checker.loadedFaces).toEqual([regular, italic]);
        expect(loads.length).toBe(2);
    });

    it('switches-to-the-next-family-only-when-a-load-fails', async () => {
        const loads = fakeFonts();
        const { checker, loaded } = start(['Web Font', 'sans-serif'], ['normal normal']);
        await flush();

        loads[0].reject(new Error('network'));
        await flush();
        await flush();
        expect(loads.map(l => l.font)).toEqual(['normal normal 1em "Web Font"', 'normal normal 1em sans-serif']);
        expect(checker.isFontLoaded).toBe(false);

        loads[1].resolve([]);
        await flush();
        expect(loaded).toEqual(['sans-serif']);
        expect(checker.loadedFaces).toEqual([]);
    });
});

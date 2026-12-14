/**
 * Pins how the web platform loads the score data of `load`.
 *
 * @target web
 */
import { AlphaTabSource } from '@coderline/alphatab/AlphaTabSource';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it, vi } from 'vitest';

describe('BrowserScoreLoadTests', () => {
    function createFacade(): BrowserPlatformFacade {
        // the constructor requires a browser; load only needs the API object for its settings
        const facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
        (facade as unknown as Record<string, unknown>)._api = { settings: new Settings() };
        return facade;
    }

    it('asset-sources-load-as-urls-relative-to-the-page', () => {
        const facade = createFacade();
        const loadAsync = vi.spyOn(ScoreLoader, 'loadScoreAsync').mockImplementation(() => {});
        try {
            const accepted = facade.load(
                AlphaTabSource.asset('files/song.gp'),
                () => {},
                () => {}
            );
            expect(accepted).toBe(true);
            expect(loadAsync).toHaveBeenCalledTimes(1);
            expect(loadAsync.mock.calls[0][0]).toBe('files/song.gp');
        } finally {
            loadAsync.mockRestore();
        }
    });
});

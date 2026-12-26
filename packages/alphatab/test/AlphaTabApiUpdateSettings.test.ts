import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('AlphaTabApiUpdateSettingsTests', () => {
    function createApi(): AlphaTabApiBase<unknown> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        const facade = new TestPlatformFacade();
        facade.host.width = 800;
        return TestUiFacade.createTestApi(facade, settings);
    }

    it('with-change-applies-and-renders-once', () => {
        const api = createApi();
        api.tex('C4.4 D4.4 E4.4 F4.4');
        let renders = 0;
        let updates = 0;
        api.renderStarted.on(_ => {
            renders++;
        });
        api.settingsUpdated.on(() => {
            updates++;
        });

        api.updateSettings(s => {
            s.display.scale = 0.5;
        });
        expect(api.settings.display.scale).toBe(0.5);
        expect(updates).toBe(1);
        expect(renders).toBe(1);
        api.destroy();
    });

    it('without-change-applies-and-does-not-render', () => {
        const api = createApi();
        api.tex('C4.4 D4.4 E4.4 F4.4');
        let renders = 0;
        let updates = 0;
        api.renderStarted.on(_ => {
            renders++;
        });
        api.settingsUpdated.on(() => {
            updates++;
        });

        api.settings.display.scale = 0.5;
        api.updateSettings();
        expect(updates).toBe(1);
        expect(renders).toBe(0);
        api.destroy();
    });

    it('passes-the-touch-hold-time-to-the-host', () => {
        const api = createApi();
        expect(api.surface.touchHoldTime(400)).toBe(400);
        api.settings.player.touchHoldTimeInMilliseconds = 250;
        expect(api.surface.touchHoldTime(400)).toBe(250);
        api.settings.player.touchHoldTimeInMilliseconds = null;
        expect(api.surface.touchHoldTime(400)).toBe(400);
        api.destroy();
    });

    it('with-change-does-not-render-when-no-score-is-loaded', () => {
        const api = createApi();
        let renders = 0;
        let updates = 0;
        api.renderStarted.on(_ => {
            renders++;
        });
        api.settingsUpdated.on(() => {
            updates++;
        });

        api.updateSettings(s => {
            s.display.scale = 0.5;
        });
        expect(api.settings.display.scale).toBe(0.5);
        expect(updates).toBe(1);
        expect(renders).toBe(0);
        api.destroy();
    });
});

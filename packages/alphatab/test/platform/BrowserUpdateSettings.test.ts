/**
 * Pins the settings objects `updateSettings` of the web API object accepts besides a function.
 *
 * @target web
 */
import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { AlphaTabApi } from '@coderline/alphatab/platform/javascript/AlphaTabApi';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('BrowserUpdateSettingsTests', () => {
    let api: AlphaTabApi;
    let settings: Settings;
    let renders = 0;
    let updates = 0;

    beforeEach(() => {
        settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        settings.display.barsPerRow = 2;
        settings.display.resources.smuflFontFamilyName = 'alphaTab1';
        settings.notation.elements.set(NotationElement.ScoreTitle, false);
        const platform = new TestPlatformFacade();
        platform.host.width = 800;
        // the constructor of the web class requires a browser
        api = Object.setPrototypeOf(TestUiFacade.createTestApi(platform, settings), AlphaTabApi.prototype);
        api.tex('C4.4 D4.4 E4.4 F4.4');
        renders = 0;
        updates = 0;
        api.renderStarted.on(() => {
            renders++;
        });
        api.settingsUpdated.on(() => {
            updates++;
        });
    });

    afterEach(() => {
        api.destroy();
    });

    /**
     * The settings changed in place by applying `change` once and without a render.
     */
    function apply(change: SettingsJson | Settings): Settings {
        api.updateSettings(change);
        expect(updates).toBe(1);
        expect(renders).toBe(0);
        expect(api.settings).toBe(settings);
        return api.settings;
    }

    it('own-settings-are-applied-and-stay-the-same', () => {
        const scrollElement = {} as HTMLElement;
        settings.player.scrollElement = scrollElement;
        settings.display.scale = 2;
        const before = JsonConverter.settingsToJson(settings);
        apply(settings);
        settings.core.smuflFontSources = null;
        expect(JsonConverter.settingsToJson(settings)).toBe(before);
        expect(settings.player.scrollElement).toBe(scrollElement);
    });

    it('a-partial-object-changes-only-its-values', () => {
        apply({ display: { scale: 2 } });
        expect(settings.display.scale).toBe(2);
        expect(settings.display.barsPerRow).toBe(2);
        expect(settings.notation.elements.get(NotationElement.ScoreTitle)).toBe(false);
    });

    it('a-copy-of-the-own-settings-changes-only-its-values', () => {
        apply({ ...settings, display: { ...settings.display, scale: 2 } } as unknown as SettingsJson);
        expect(settings.display.scale).toBe(2);
        expect(settings.display.barsPerRow).toBe(2);
        expect(settings.notation.elements.get(NotationElement.ScoreTitle)).toBe(false);
    });

    it('another-settings-instance-replaces-all-values-but-the-loaded-music-font', () => {
        const other = new Settings();
        other.display.scale = 2;
        apply(other);
        expect(settings.display.scale).toBe(2);
        expect(settings.display.barsPerRow).toBe(-1);
        expect(settings.display.resources.smuflFontFamilyName).toBe('alphaTab1');
    });

    it('a-function-still-changes-and-renders', () => {
        api.updateSettings(s => {
            s.display.scale = 2;
        });
        expect(settings.display.scale).toBe(2);
        expect(updates).toBe(1);
        expect(renders).toBe(1);
    });
});

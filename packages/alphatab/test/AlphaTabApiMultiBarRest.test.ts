/**
 * The multi-bar rest groups the cursor follows (tick cache) must be the ones the layout renders,
 * also after the layout mode changes at runtime.
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import type { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { ScoreRendererWrapper } from '@coderline/alphatab/rendering/ScoreRendererWrapper';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('AlphaTabApiMultiBarRestTests', () => {
    function describeGroups(info: Map<number, number[]> | null): string {
        if (!info) {
            return 'none';
        }
        const keys: number[] = [];
        for (const key of info.keys()) {
            keys.push(key);
        }
        keys.sort((a, b) => a - b);
        const parts: string[] = [];
        for (const key of keys) {
            parts.push(`${key}:${info.get(key)!.join(',')}`);
        }
        return parts.join(' ');
    }

    function layoutGroups(api: AlphaTabApiBase<unknown>): string {
        const wrapper = api.renderer as unknown as ScoreRendererWrapper;
        return describeGroups((wrapper.instance as unknown as ScoreRenderer).layout!.multiBarRestInfo);
    }

    function tickCacheGroups(api: AlphaTabApiBase<unknown>): string {
        return describeGroups(api.tickCache!.multiBarRestInfo);
    }

    async function renderAndWait(api: AlphaTabApiBase<unknown>, action: () => void): Promise<void> {
        const rendered = Promise.withResolvers<boolean>();
        const unsubscribe = api.postRenderFinished.on(() => rendered.resolve(true));
        try {
            action();
            await rendered.promise;
        } finally {
            unsubscribe();
        }
    }

    it('tick-cache-follows-layout-mode', async () => {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.player.playerMode = PlayerMode.Disabled;
        settings.display.layoutMode = LayoutMode.Page;

        const score = ScoreLoader.loadAlphaTex('\\track { multiBarRest } :1 C4 | r | r | r | r | r | r | C4', settings);
        score.tracks[0].addLineBreaks(2);
        score.tracks[0].addLineBreaks(4);

        const platform = new TestPlatformFacade();
        platform.host.width = 1300;
        const api = TestUiFacade.createTestApi(platform, settings);
        try {
            await renderAndWait(api, () => api.renderScore(score, [0]));
            // Page ignores the forced breaks
            expect(layoutGroups(api)).toBe('1:2,3,4,5,6');
            expect(tickCacheGroups(api)).toBe(layoutGroups(api));

            await renderAndWait(api, () => {
                api.settings.display.layoutMode = LayoutMode.Parchment;
                api.updateSettings();
                api.render();
            });
            // Parchment ends the groups at the forced breaks before bars 2 and 4
            expect(layoutGroups(api)).toBe('2:3 4:5,6');
            expect(tickCacheGroups(api)).toBe(layoutGroups(api));

            await renderAndWait(api, () => {
                api.settings.display.layoutMode = LayoutMode.Page;
                api.updateSettings();
                api.render();
            });
            expect(layoutGroups(api)).toBe('1:2,3,4,5,6');
            expect(tickCacheGroups(api)).toBe(layoutGroups(api));
        } finally {
            api.destroy();
        }
    });
});

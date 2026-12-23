import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { EventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { PlayerMode, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import { Settings } from '@coderline/alphatab/Settings';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { TestHost } from 'test/platform/hosted/HostedFakes';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('AlphaTabApiScrollAxisTests', () => {
    const viewportWidth = 600;
    const viewportHeight = 160;
    const scrollOffsetX = -30;
    const scrollOffsetY = -20;
    const initialScrollLeft = 7;
    const initialScrollTop = 0;
    const targetBarIndex = 10;
    const contentLeft = 1000;
    const contentTop = 300;

    async function createApi(layoutMode: LayoutMode, scrollMode: ScrollMode): Promise<AlphaTabApiBase<unknown>> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.display.layoutMode = layoutMode;
        settings.display.barsPerRow = 2;
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        settings.player.enableCursor = true;
        settings.player.scrollMode = scrollMode;
        settings.player.scrollOffsetX = scrollOffsetX;
        settings.player.scrollOffsetY = scrollOffsetY;

        let tex = '';
        for (let i = 0; i < 16; i++) {
            tex += 'C4 D4 E4 F4 | ';
        }
        const score = ScoreLoader.loadAlphaTex(tex, settings);

        const facade = new TestPlatformFacade();
        facade.host.width = viewportWidth;
        facade.host.height = viewportHeight;
        const api = TestUiFacade.createTestApi(facade, settings);
        const rendered = Promise.withResolvers<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        api.error.on(e => rendered.reject(e));
        api.renderScore(score, [0]);
        await rendered.promise;
        return api;
    }

    function targetBeat(api: AlphaTabApiBase<unknown>): Beat {
        return api.score!.tracks[0].staves[0].bars[targetBarIndex].voices[0].beats[1];
    }

    function targetBeatBounds(api: AlphaTabApiBase<unknown>): BeatBounds {
        return api.boundsLookup!.findBeat(targetBeat(api))!;
    }

    async function placeCursorAtTarget(api: AlphaTabApiBase<unknown>): Promise<void> {
        const bounds = targetBeatBounds(api).realBounds;
        const x = bounds.x + bounds.w / 2;
        const y = bounds.y + bounds.h / 2;
        api.surface.pointerDown(x, y);
        api.surface.pointerUp(x, y);

        // the cursor is placed in an invoke queued by the click
        const cursorPlaced = Promise.withResolvers<boolean>();
        api.uiFacade.beginInvoke(() => cursorPlaced.resolve(true));
        await cursorPlaced.promise;
    }

    function resetScroll(api: AlphaTabApiBase<unknown>): IContainer {
        const scroll = api.uiFacade.getScrollContainer();
        scroll.scrollLeft = initialScrollLeft;
        scroll.scrollTop = initialScrollTop;
        return scroll;
    }

    function expectHorizontalScroll(api: AlphaTabApiBase<unknown>, expectedScrollLeft: number) {
        const scroll = api.uiFacade.getScrollContainer();
        expect(scroll.scrollLeft).toBe(expectedScrollLeft);
        expect(scroll.scrollTop).toBe(initialScrollTop);
    }

    function expectVerticalScroll(api: AlphaTabApiBase<unknown>, expectedScrollTop: number) {
        const scroll = api.uiFacade.getScrollContainer();
        expect(scroll.scrollLeft).toBe(initialScrollLeft);
        expect(scroll.scrollTop).toBe(expectedScrollTop);
    }

    async function testScrollToCursor(
        layoutMode: LayoutMode,
        scrollMode: ScrollMode,
        expectScroll: (api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) => void
    ) {
        const api = await createApi(layoutMode, scrollMode);
        await placeCursorAtTarget(api);

        resetScroll(api);
        api.scrollToCursor();
        expectScroll(api, targetBeatBounds(api));

        api.destroy();
    }

    async function testPause(
        layoutMode: LayoutMode,
        scrollMode: ScrollMode,
        expectScroll: (api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) => void
    ) {
        const api = await createApi(layoutMode, scrollMode);
        await placeCursorAtTarget(api);

        resetScroll(api);
        (api.player!.stateChanged as EventEmitterOfT<PlayerStateChangedEventArgs>).trigger(
            new PlayerStateChangedEventArgs(PlayerState.Paused, false)
        );
        expectScroll(api, targetBeatBounds(api));

        api.destroy();
    }

    function expectHorizontalContinuous(api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) {
        expectHorizontalScroll(api, beatBounds.barBounds.masterBarBounds.realBounds.x + scrollOffsetX);
    }

    function expectHorizontalSmooth(api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) {
        expectHorizontalScroll(api, beatBounds.onNotesX + scrollOffsetX);
    }

    function expectVerticalSystemTop(api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) {
        // the alphaTab container is the scroll container in the test facade and has no offset within it
        expectVerticalScroll(api, beatBounds.barBounds.masterBarBounds.realBounds.y + scrollOffsetY);
    }

    it('scroll-to-cursor-horizontal-continuous', async () => {
        await testScrollToCursor(LayoutMode.Horizontal, ScrollMode.Continuous, (api, beatBounds) =>
            expectHorizontalContinuous(api, beatBounds)
        );
    });

    it('scroll-to-cursor-horizontal-off-screen', async () => {
        await testScrollToCursor(LayoutMode.Horizontal, ScrollMode.OffScreen, (api, beatBounds) =>
            expectHorizontalContinuous(api, beatBounds)
        );
    });

    it('scroll-to-cursor-horizontal-smooth', async () => {
        await testScrollToCursor(LayoutMode.Horizontal, ScrollMode.Smooth, (api, beatBounds) =>
            expectHorizontalSmooth(api, beatBounds)
        );
    });

    it('scroll-to-cursor-page-continuous', async () => {
        await testScrollToCursor(LayoutMode.Page, ScrollMode.Continuous, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    it('scroll-to-cursor-page-off-screen', async () => {
        await testScrollToCursor(LayoutMode.Page, ScrollMode.OffScreen, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    it('scroll-to-cursor-page-smooth', async () => {
        await testScrollToCursor(LayoutMode.Page, ScrollMode.Smooth, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    it('pause-horizontal-continuous', async () => {
        await testPause(LayoutMode.Horizontal, ScrollMode.Continuous, (api, beatBounds) =>
            expectHorizontalContinuous(api, beatBounds)
        );
    });

    it('pause-horizontal-smooth', async () => {
        await testPause(LayoutMode.Horizontal, ScrollMode.Smooth, (api, beatBounds) =>
            expectHorizontalSmooth(api, beatBounds)
        );
    });

    it('pause-page-continuous', async () => {
        await testPause(LayoutMode.Page, ScrollMode.Continuous, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    it('pause-page-smooth', async () => {
        await testPause(LayoutMode.Page, ScrollMode.Smooth, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    function host(api: AlphaTabApiBase<unknown>): TestHost {
        return (api.uiFacade as TestUiFacade).testPlatform.host;
    }

    async function testContentBeforeScore(
        layoutMode: LayoutMode,
        scrollMode: ScrollMode,
        expectScroll: (api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) => void
    ) {
        const api = await createApi(layoutMode, scrollMode);
        await placeCursorAtTarget(api);
        host(api).contentLeft = contentLeft;
        host(api).contentTop = contentTop;

        resetScroll(api);
        api.scrollToCursor();
        expectScroll(api, targetBeatBounds(api));

        api.destroy();
    }

    function expectHorizontalBehindContent(api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) {
        expectHorizontalScroll(api, contentLeft + beatBounds.barBounds.masterBarBounds.realBounds.x + scrollOffsetX);
    }

    function expectVerticalBelowContent(api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) {
        expectVerticalScroll(api, contentTop + beatBounds.barBounds.masterBarBounds.realBounds.y + scrollOffsetY);
    }

    it('content-before-score-horizontal-continuous', async () => {
        await testContentBeforeScore(LayoutMode.Horizontal, ScrollMode.Continuous, (api, beatBounds) =>
            expectHorizontalBehindContent(api, beatBounds)
        );
    });

    it('content-before-score-horizontal-off-screen', async () => {
        await testContentBeforeScore(LayoutMode.Horizontal, ScrollMode.OffScreen, (api, beatBounds) =>
            expectHorizontalBehindContent(api, beatBounds)
        );
    });

    it('content-before-score-horizontal-smooth', async () => {
        await testContentBeforeScore(LayoutMode.Horizontal, ScrollMode.Smooth, (api, beatBounds) =>
            expectHorizontalScroll(api, contentLeft + beatBounds.onNotesX + scrollOffsetX)
        );
    });

    it('content-before-score-page-continuous', async () => {
        await testContentBeforeScore(LayoutMode.Page, ScrollMode.Continuous, (api, beatBounds) =>
            expectVerticalBelowContent(api, beatBounds)
        );
    });

    it('content-before-score-page-off-screen', async () => {
        await testContentBeforeScore(LayoutMode.Page, ScrollMode.OffScreen, (api, beatBounds) =>
            expectVerticalBelowContent(api, beatBounds)
        );
    });

    it('content-before-score-page-smooth', async () => {
        await testContentBeforeScore(LayoutMode.Page, ScrollMode.Smooth, (api, beatBounds) =>
            expectVerticalBelowContent(api, beatBounds)
        );
    });

    it('off-screen-keeps-a-visible-bar-below-content', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.OffScreen);
        await placeCursorAtTarget(api);
        host(api).contentTop = contentTop;

        const bar = targetBeatBounds(api).barBounds.masterBarBounds.visualBounds;
        const visibleScrollTop = contentTop + bar.y - 5;
        const scroll = api.uiFacade.getScrollContainer();
        scroll.scrollTop = visibleScrollTop;
        api.scrollToCursor();
        expect(scroll.scrollTop).toBe(visibleScrollTop);

        api.destroy();
    });

    it('off-screen-keeps-a-visible-bar-behind-content', async () => {
        const api = await createApi(LayoutMode.Horizontal, ScrollMode.OffScreen);
        await placeCursorAtTarget(api);
        host(api).contentLeft = contentLeft;

        const bar = targetBeatBounds(api).barBounds.masterBarBounds.visualBounds;
        const visibleScrollLeft = contentLeft + bar.x - 5;
        const scroll = api.uiFacade.getScrollContainer();
        scroll.scrollLeft = visibleScrollLeft;
        api.scrollToCursor();
        expect(scroll.scrollLeft).toBe(visibleScrollLeft);

        api.destroy();
    });

    /** The scrollable width beyond the score, from the content size of the surface. */
    function overflowX(api: AlphaTabApiBase<unknown>): number {
        const model = api.surface.renderSurface;
        return model.contentWidth - Math.ceil(model.totalWidth);
    }

    /** The scrollable height beyond the score, from the content size of the surface. */
    function overflowY(api: AlphaTabApiBase<unknown>): number {
        const model = api.surface.renderSurface;
        return model.contentHeight - Math.ceil(model.totalHeight);
    }

    it('overflow-horizontal-smooth', async () => {
        const api = await createApi(LayoutMode.Horizontal, ScrollMode.Smooth);

        host(api).width = viewportWidth + 100;
        expect(overflowX(api)).toBe(viewportWidth + 100 + scrollOffsetX);
        expect(overflowY(api)).toBe(0);

        api.settings.player.scrollMode = ScrollMode.Off;
        api.updateSettings();
        expect(overflowX(api)).toBe(0);
        expect(overflowY(api)).toBe(0);

        api.destroy();
    });

    it('overflow-page-smooth', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.Smooth);

        host(api).height = viewportHeight + 100;
        expect(overflowY(api)).toBe(viewportHeight + 100 + scrollOffsetY);
        expect(overflowX(api)).toBe(0);

        api.settings.player.scrollMode = ScrollMode.Off;
        api.updateSettings();
        expect(overflowY(api)).toBe(0);
        expect(overflowX(api)).toBe(0);

        api.destroy();
    });

    it('overflow-horizontal-smooth-without-resize', async () => {
        const api = await createApi(LayoutMode.Horizontal, ScrollMode.Smooth);
        expect(overflowX(api)).toBe(viewportWidth + scrollOffsetX);
        expect(overflowY(api)).toBe(0);
        api.destroy();
    });

    it('overflow-page-smooth-without-resize', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.Smooth);
        expect(overflowY(api)).toBe(viewportHeight + scrollOffsetY);
        expect(overflowX(api)).toBe(0);
        api.destroy();
    });

    it('overflow-when-smooth-is-switched-on', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.Continuous);
        api.settings.player.scrollMode = ScrollMode.Smooth;
        api.updateSettings();
        expect(overflowY(api)).toBe(viewportHeight + scrollOffsetY);
        expect(overflowX(api)).toBe(0);
        api.destroy();
    });

    it('no-overflow-without-smooth-scrolling', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.Continuous);

        host(api).height = viewportHeight + 100;
        host(api).width = viewportWidth + 100;
        expect(overflowX(api)).toBe(0);
        expect(overflowY(api)).toBe(0);

        api.destroy();
    });
});

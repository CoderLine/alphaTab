import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { EventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { MidiTickLookupFindBeatResultCursorMode } from '@coderline/alphatab/midi/MidiTickLookup';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { PlayerMode, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import type { IScrollHandler } from '@coderline/alphatab/ScrollHandlers';
import { Settings } from '@coderline/alphatab/Settings';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import { Completion } from 'test/Completion';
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
        let tex = '';
        for (let i = 0; i < 16; i++) {
            tex += 'C4 D4 E4 F4 | ';
        }
        return await createScoreApi(tex, s => {
            s.display.layoutMode = layoutMode;
            s.player.scrollMode = scrollMode;
        });
    }

    async function createScoreApi(
        tex: string,
        configure: (settings: Settings) => void
    ): Promise<AlphaTabApiBase<unknown>> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.display.barsPerRow = 2;
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        settings.player.enableCursor = true;
        settings.player.scrollOffsetX = scrollOffsetX;
        settings.player.scrollOffsetY = scrollOffsetY;
        configure(settings);

        const score = ScoreLoader.loadAlphaTex(tex, settings);

        const facade = new TestPlatformFacade();
        facade.host.width = viewportWidth;
        facade.host.height = viewportHeight;
        const api = TestUiFacade.createTestApi(facade, settings);
        const rendered = new Completion<boolean>();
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
        const cursorPlaced = new Completion<boolean>();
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

    /** Without a player, no cursor was ever placed. */
    async function testScrollToBeat(
        layoutMode: LayoutMode,
        scrollMode: ScrollMode,
        expectScroll: (api: AlphaTabApiBase<unknown>, beatBounds: BeatBounds) => void
    ) {
        const api = await createApi(layoutMode, scrollMode);
        api.settings.player.playerMode = PlayerMode.Disabled;
        api.updateSettings();

        resetScroll(api);
        expect(api.scrollToBeat(targetBeat(api))).toBe(true);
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

    it('scroll-to-beat-horizontal-continuous', async () => {
        await testScrollToBeat(LayoutMode.Horizontal, ScrollMode.Continuous, (api, beatBounds) =>
            expectHorizontalContinuous(api, beatBounds)
        );
    });

    it('scroll-to-beat-horizontal-off-screen', async () => {
        await testScrollToBeat(LayoutMode.Horizontal, ScrollMode.OffScreen, (api, beatBounds) =>
            expectHorizontalContinuous(api, beatBounds)
        );
    });

    it('scroll-to-beat-horizontal-smooth', async () => {
        await testScrollToBeat(LayoutMode.Horizontal, ScrollMode.Smooth, (api, beatBounds) =>
            expectHorizontalSmooth(api, beatBounds)
        );
    });

    it('scroll-to-beat-horizontal-off', async () => {
        await testScrollToBeat(LayoutMode.Horizontal, ScrollMode.Off, (api, beatBounds) =>
            expectHorizontalContinuous(api, beatBounds)
        );
    });

    it('scroll-to-beat-page-continuous', async () => {
        await testScrollToBeat(LayoutMode.Page, ScrollMode.Continuous, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    it('scroll-to-beat-page-off-screen', async () => {
        await testScrollToBeat(LayoutMode.Page, ScrollMode.OffScreen, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    it('scroll-to-beat-page-smooth', async () => {
        await testScrollToBeat(LayoutMode.Page, ScrollMode.Smooth, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    it('scroll-to-beat-page-off', async () => {
        await testScrollToBeat(LayoutMode.Page, ScrollMode.Off, (api, beatBounds) =>
            expectVerticalSystemTop(api, beatBounds)
        );
    });

    it('scroll-to-beat-off-screen-keeps-a-visible-bar', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.OffScreen);
        const bar = targetBeatBounds(api).barBounds.masterBarBounds.visualBounds;
        const scroll = api.uiFacade.getScrollContainer();
        scroll.scrollTop = bar.y - 5;
        expect(api.scrollToBeat(targetBeat(api))).toBe(true);
        expect(scroll.scrollTop).toBe(bar.y - 5);
        api.destroy();
    });

    it('scroll-to-beat-calls-the-custom-handler', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.Off);
        const handler = new RecordingScrollHandler();
        api.customScrollHandler = handler;
        resetScroll(api);
        expect(api.scrollToBeat(targetBeat(api))).toBe(true);
        expect(handler.forced.length).toBe(1);
        expect(handler.forced[0]).toBe(targetBeatBounds(api));
        expectVerticalScroll(api, initialScrollTop);
        api.destroy();
    });

    function barTop(api: AlphaTabApiBase<unknown>, masterBarIndex: number): number {
        return api.boundsLookup!.findMasterBarByIndex(masterBarIndex)!.realBounds.y + scrollOffsetY;
    }

    function firstBeat(api: AlphaTabApiBase<unknown>, trackIndex: number, barIndex: number): Beat {
        return api.score!.tracks[trackIndex].staves[0].bars[barIndex].voices[0].beats[0];
    }

    it('scroll-to-beat-of-a-track-not-shown', async () => {
        const bars = 'C4*4 | C4*4 | C4*4 | C4*4 | C4*4 | C4*4';
        const api = await createScoreApi(`\\track "A" ${bars} \\track "B" ${bars}`, s => {
            s.display.layoutMode = LayoutMode.Page;
        });
        const beat = firstBeat(api, 1, 4);
        expect(api.boundsLookup!.findBeat(beat)).toBe(null);

        const handler = new RecordingScrollHandler();
        api.customScrollHandler = handler;
        expect(api.scrollToBeat(beat)).toBe(true);
        const bounds = handler.forced[0];
        const bar = api.boundsLookup!.findMasterBarByIndex(4)!.bars[0];
        expect(bounds.beat).toBe(beat);
        expect(bounds.barBounds).toBe(bar);
        expect(bounds.onNotesX).toBe(bar.realBounds.x);

        api.customScrollHandler = undefined;
        resetScroll(api);
        expect(api.scrollToBeat(beat)).toBe(true);
        expectVerticalScroll(api, barTop(api, 4));
        api.destroy();
    });

    it('scroll-to-beat-in-a-multi-bar-rest', async () => {
        const api = await createScoreApi(
            '\\track "A" {multiBarRest} C4*4 | C4*4 | C4*4 | r.1 | r.1 | r.1 | C4*4',
            s => {
                s.player.playerMode = PlayerMode.Disabled;
                s.display.barsPerRow = 1;
            }
        );
        expect(api.boundsLookup!.findMasterBarByIndex(5)).toBe(null);

        for (let i = 3; i < 6; i++) {
            resetScroll(api);
            expect(api.scrollToBeat(firstBeat(api, 0, i))).toBe(true);
            expectVerticalScroll(api, barTop(api, 3));
        }
        expect(api.scrollToBeat(firstBeat(api, 0, 6))).toBe(true);
        expectVerticalScroll(api, barTop(api, 6));
        expect(barTop(api, 6)).toBeGreaterThan(barTop(api, 3));
        api.destroy();
    });

    it('scroll-to-beat-outside-the-displayed-bars', async () => {
        const api = await createScoreApi('C4*4 | C4*4 | C4*4 | C4*4 | C4*4 | C4*4', s => {
            s.display.startBar = 2;
            s.display.barCount = 3;
        });
        resetScroll(api);
        expect(api.scrollToBeat(firstBeat(api, 0, 0))).toBe(false);
        expect(api.scrollToBeat(firstBeat(api, 0, 5))).toBe(false);
        expectVerticalScroll(api, initialScrollTop);
        api.destroy();
    });

    it('scroll-to-beat-before-the-first-render', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        const score = ScoreLoader.loadAlphaTex('C4*4', settings);
        const api = TestUiFacade.createTestApi(new TestPlatformFacade(), settings);
        expect(api.scrollToBeat(score.tracks[0].staves[0].bars[0].voices[0].beats[0])).toBe(false);
        api.destroy();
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

/**
 * A scroll handler recording the bounds it is asked to scroll to.
 * @internal
 */
class RecordingScrollHandler implements IScrollHandler {
    public readonly forced: BeatBounds[] = [];

    public forceScrollTo(currentBeatBounds: BeatBounds): void {
        this.forced.push(currentBeatBounds);
    }

    public onBeatCursorUpdating(
        _startBeat: BeatBounds,
        _endBeat: BeatBounds | undefined,
        _cursorMode: MidiTickLookupFindBeatResultCursorMode,
        _actualBeatCursorStartX: number,
        _actualBeatCursorEndX: number,
        _actualBeatCursorTransitionDuration: number
    ): void {}

    [Symbol.dispose](): void {}
}

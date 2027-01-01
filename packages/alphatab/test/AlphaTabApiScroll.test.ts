import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { FlatSyncPoint } from '@coderline/alphatab/model/Automation';
import { PlayerMode, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import type {
    ExternalMediaSynthOutput,
    IExternalMediaHandler,
    IExternalMediaSynthOutput
} from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { Completion } from 'test/Completion';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * Which updates move the scroll container of the API: renders keep the scroll position unless
 * the song plays.
 */
describe('AlphaTabApiScrollTests', () => {
    /** Four bars at 120 BPM (2000 ms per bar) below a title. */
    const tex = '\\title "Song Title" \\tempo 120 . C4.4*4 | D4.4*4 | E4.4*4 | F4.4*4';

    async function createApi(configure: (settings: Settings) => void): Promise<AlphaTabApiBase<unknown>> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledExternalMedia;
        settings.player.enableCursor = true;
        settings.display.barsPerRow = 1;
        configure(settings);

        const facade = new TestPlatformFacade();
        facade.host.width = 800;
        facade.host.height = 300;
        const api = TestUiFacade.createTestApi(facade, settings);
        const rendered = new Completion<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        api.error.on(e => rendered.reject(e));
        api.renderScore(ScoreLoader.loadAlphaTex(tex, settings), [0]);
        await rendered.promise;
        await cursorUpdated(api);
        return api;
    }

    /** Waits for the cursor updates the API queued in the UI thread. */
    async function cursorUpdated(api: AlphaTabApiBase<unknown>): Promise<void> {
        for (let i = 0; i < 3; i++) {
            const invoked = new Completion<boolean>();
            api.uiFacade.beginInvoke(() => invoked.resolve(true));
            await invoked.promise;
        }
    }

    async function rerender(api: AlphaTabApiBase<unknown>): Promise<void> {
        const rendered = new Completion<boolean>();
        const unsubscribeRender = api.postRenderFinished.on(() => rendered.resolve(true));
        const unsubscribeError = api.error.on(e => rendered.reject(e));
        try {
            api.render();
            await rendered.promise;
        } finally {
            unsubscribeRender();
            unsubscribeError();
        }
        await cursorUpdated(api);
    }

    function attachMedia(api: AlphaTabApiBase<unknown>): ScrollTestMediaHandler {
        const output = api.player!.output as ExternalMediaSynthOutput;
        const handler = new ScrollTestMediaHandler(output);
        output.handler = handler;
        return handler;
    }

    function systemY(api: AlphaTabApiBase<unknown>, barIndex: number): number {
        return api.boundsLookup!.findMasterBarByIndex(barIndex)!.realBounds.y;
    }

    async function testLoadKeepsTheBeginningInView(layoutMode: LayoutMode, scrollMode: ScrollMode): Promise<void> {
        const api = await createApi(s => {
            s.display.layoutMode = layoutMode;
            s.player.scrollMode = scrollMode;
        });
        const scroll = api.uiFacade.getScrollContainer();

        expect(scroll.scrollTop).toBe(0);
        expect(scroll.scrollLeft).toBe(0);

        api.destroy();
    }

    async function testRenderWhilePausedKeepsTheScrollPosition(
        layoutMode: LayoutMode,
        scrollMode: ScrollMode
    ): Promise<void> {
        const api = await createApi(s => {
            s.display.layoutMode = layoutMode;
            s.player.scrollMode = scrollMode;
        });
        attachMedia(api);
        api.tickPosition = 3 * 3840;
        await cursorUpdated(api);

        const scroll = api.uiFacade.getScrollContainer();
        scroll.scrollTop = 17;
        scroll.scrollLeft = 23;

        await rerender(api);

        expect(scroll.scrollTop).toBe(17);
        expect(scroll.scrollLeft).toBe(23);

        api.destroy();
    }

    it('load-keeps-the-beginning-in-view-page-continuous', () =>
        testLoadKeepsTheBeginningInView(LayoutMode.Page, ScrollMode.Continuous));
    it('load-keeps-the-beginning-in-view-page-offscreen', () =>
        testLoadKeepsTheBeginningInView(LayoutMode.Page, ScrollMode.OffScreen));
    it('load-keeps-the-beginning-in-view-page-smooth', () =>
        testLoadKeepsTheBeginningInView(LayoutMode.Page, ScrollMode.Smooth));
    it('load-keeps-the-beginning-in-view-horizontal-continuous', () =>
        testLoadKeepsTheBeginningInView(LayoutMode.Horizontal, ScrollMode.Continuous));
    it('load-keeps-the-beginning-in-view-horizontal-offscreen', () =>
        testLoadKeepsTheBeginningInView(LayoutMode.Horizontal, ScrollMode.OffScreen));
    it('load-keeps-the-beginning-in-view-horizontal-smooth', () =>
        testLoadKeepsTheBeginningInView(LayoutMode.Horizontal, ScrollMode.Smooth));

    it('render-while-paused-keeps-the-scroll-position-page-continuous', () =>
        testRenderWhilePausedKeepsTheScrollPosition(LayoutMode.Page, ScrollMode.Continuous));
    it('render-while-paused-keeps-the-scroll-position-page-offscreen', () =>
        testRenderWhilePausedKeepsTheScrollPosition(LayoutMode.Page, ScrollMode.OffScreen));
    it('render-while-paused-keeps-the-scroll-position-page-smooth', () =>
        testRenderWhilePausedKeepsTheScrollPosition(LayoutMode.Page, ScrollMode.Smooth));
    it('render-while-paused-keeps-the-scroll-position-horizontal-continuous', () =>
        testRenderWhilePausedKeepsTheScrollPosition(LayoutMode.Horizontal, ScrollMode.Continuous));
    it('render-while-paused-keeps-the-scroll-position-horizontal-offscreen', () =>
        testRenderWhilePausedKeepsTheScrollPosition(LayoutMode.Horizontal, ScrollMode.OffScreen));
    it('render-while-paused-keeps-the-scroll-position-horizontal-smooth', () =>
        testRenderWhilePausedKeepsTheScrollPosition(LayoutMode.Horizontal, ScrollMode.Smooth));

    it('render-while-playing-follows-the-cursor', async () => {
        const api = await createApi(s => {
            s.player.scrollMode = ScrollMode.Continuous;
        });
        const media = attachMedia(api);
        api.play();
        // bar 3 plays from 4000 ms to 6000 ms
        media.report(5000);
        await cursorUpdated(api);
        expect(api.playerState).toBe(PlayerState.Playing);

        const scroll = api.uiFacade.getScrollContainer();
        expect(scroll.scrollTop).toBe(systemY(api, 2));
        expect(systemY(api, 2)).toBeGreaterThan(0);

        api.settings.display.barsPerRow = 2;
        api.updateSettings();
        await rerender(api);

        // bar 3 starts the second system of the new layout
        expect(systemY(api, 2)).toBe(systemY(api, 3));
        expect(scroll.scrollTop).toBe(systemY(api, 2));

        api.destroy();
    });

    it('scroll-to-cursor-in-post-render-finished-uses-the-new-layout', async () => {
        const api = await createApi(s => {
            s.player.scrollMode = ScrollMode.Continuous;
        });
        attachMedia(api);
        api.tickPosition = 3 * 3840;
        await cursorUpdated(api);

        const oldY = systemY(api, 3);
        const scroll = api.uiFacade.getScrollContainer();
        api.postRenderFinished.on(() => {
            api.scrollToCursor();
        });
        api.settings.display.barsPerRow = 2;
        api.updateSettings();
        await rerender(api);

        expect(systemY(api, 3)).toBeGreaterThan(0);
        expect(systemY(api, 3)).toBeLessThan(oldY);
        expect(scroll.scrollTop).toBe(systemY(api, 3));

        api.destroy();
    });

    async function playSmoothBehindContent(layoutMode: LayoutMode): Promise<AlphaTabApiBase<unknown>> {
        const api = await createApi(s => {
            s.display.layoutMode = layoutMode;
            s.player.scrollMode = ScrollMode.Smooth;
        });
        const media = attachMedia(api);
        const host = (api.uiFacade as TestUiFacade).testPlatform.host;
        host.contentLeft = 70;
        host.contentTop = 90;
        api.play();
        // the second beat of bar 3 plays from 4500 ms to 5000 ms
        media.report(4500);
        await cursorUpdated(api);
        return api;
    }

    it('smooth-scrolls-below-content-page', async () => {
        const api = await playSmoothBehindContent(LayoutMode.Page);
        const host = (api.uiFacade as TestUiFacade).testPlatform.host;
        const system = api.boundsLookup!.findMasterBarByIndex(2)!.realBounds;

        // a jump to the start of the system, then its height over time
        const scrolls = host.scrollOffsets.length;
        expect(host.scrollOffsets[scrolls - 2]).toBe(90 + system.y);
        expect(host.scrollOffsets[scrolls - 1]).toBe(90 + system.y + system.h);
        api.destroy();
    });

    async function testSmoothRowDuration(playbackSpeed: number, expectedDuration: number): Promise<void> {
        const api = await createApi(s => {
            s.player.scrollMode = ScrollMode.Smooth;
        });
        const media = attachMedia(api);
        const host = (api.uiFacade as TestUiFacade).testPlatform.host;
        api.playbackSpeed = playbackSpeed;
        api.play();
        media.report(4500);
        await cursorUpdated(api);

        expect(host.scrollDurations[host.scrollDurations.length - 1]).toBe(expectedDuration);
        api.destroy();
    }

    it('smooth-scrolls-row-in-its-time', async () => {
        await testSmoothRowDuration(1, 2000);
    });

    it('smooth-scrolls-row-in-its-time-at-half-speed', async () => {
        await testSmoothRowDuration(0.5, 4000);
    });

    it('smooth-scrolls-row-in-its-time-at-double-speed', async () => {
        await testSmoothRowDuration(2, 1000);
    });

    it('smooth-scrolls-row-in-the-time-of-the-recording', async () => {
        const api = await createApi(s => {
            s.player.scrollMode = ScrollMode.Smooth;
        });
        const media = attachMedia(api);
        const host = (api.uiFacade as TestUiFacade).testPlatform.host;
        // bar 3 takes 4000 ms and bar 4 takes 1000 ms
        const syncPoints: FlatSyncPoint[] = [
            { barIndex: 0, barOccurence: 0, barPosition: 0, millisecondOffset: 0 },
            { barIndex: 2, barOccurence: 0, barPosition: 0, millisecondOffset: 4000 },
            { barIndex: 3, barOccurence: 0, barPosition: 0, millisecondOffset: 8000 },
            { barIndex: 3, barOccurence: 0, barPosition: 1, millisecondOffset: 9000 }
        ];
        api.score!.applyFlatSyncPoints(syncPoints);
        api.updateSyncPoints();
        api.play();
        media.report(5000);
        await cursorUpdated(api);
        expect(host.scrollDurations[host.scrollDurations.length - 1]).toBeCloseTo(4000, 5);

        media.report(8500);
        await cursorUpdated(api);
        expect(host.scrollDurations[host.scrollDurations.length - 1]).toBeCloseTo(1000, 5);
        api.destroy();
    });

    it('smooth-scrolls-horizontal-at-half-speed-without-cursor', async () => {
        const api = await createApi(s => {
            s.display.layoutMode = LayoutMode.Horizontal;
            s.player.scrollMode = ScrollMode.Smooth;
            s.player.enableCursor = false;
        });
        const media = attachMedia(api);
        const host = (api.uiFacade as TestUiFacade).testPlatform.host;
        api.playbackSpeed = 0.5;
        api.play();
        // the second beat of bar 3 takes 500 ms at normal speed
        media.report(4500);
        await cursorUpdated(api);
        expect(host.scrollDurations[host.scrollDurations.length - 1]).toBe(1000);

        api.settings.display.scale = 2;
        api.updateSettings();
        await rerender(api);
        expect(host.scrollDurations[host.scrollDurations.length - 1]).toBe(1000);
        api.destroy();
    });

    it('smooth-scrolls-behind-content-horizontal', async () => {
        const api = await playSmoothBehindContent(LayoutMode.Horizontal);
        const host = (api.uiFacade as TestUiFacade).testPlatform.host;
        const beats = api.score!.tracks[0].staves[0].bars[2].voices[0].beats;

        const scrolls = host.scrollOffsets.length;
        expect(host.scrollOffsets[scrolls - 2]).toBe(70 + api.boundsLookup!.findBeat(beats[1])!.onNotesX);
        expect(host.scrollOffsets[scrolls - 1]).toBe(70 + api.boundsLookup!.findBeat(beats[2])!.onNotesX);
        api.destroy();
    });
});

/**
 * An external media whose time moves only when the test reports one.
 * @internal
 */
class ScrollTestMediaHandler implements IExternalMediaHandler {
    private readonly _output: IExternalMediaSynthOutput;
    public backingTrackDuration: number = 8000;
    public playbackRate: number = 1;
    public masterVolume: number = 1;

    public constructor(output: IExternalMediaSynthOutput) {
        this._output = output;
    }

    public report(time: number): void {
        this._output.updatePosition(time);
    }

    public seekTo(_time: number): void {}
    public play(): void {}
    public pause(): void {}
}

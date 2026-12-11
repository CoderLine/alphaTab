import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { EventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { PlayerMode, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IMouseEventArgs } from '@coderline/alphatab/platform/IMouseEventArgs';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import { Settings } from '@coderline/alphatab/Settings';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class ScrollTestMouseEventArgs implements IMouseEventArgs {
    private readonly _x: number;
    private readonly _y: number;

    public readonly isLeftMouseButton: boolean = true;

    public constructor(x: number, y: number) {
        this._x = x;
        this._y = y;
    }

    public getX(_relativeTo: IContainer): number {
        return this._x;
    }

    public getY(_relativeTo: IContainer): number {
        return this._y;
    }

    public preventDefault(): void {}
}

describe('AlphaTabApiScrollAxisTests', () => {
    const viewportWidth = 600;
    const viewportHeight = 160;
    const scrollOffsetX = -30;
    const scrollOffsetY = -20;
    const initialScrollLeft = 7;
    const initialScrollTop = 0;
    const targetBarIndex = 10;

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

        const facade = new TestUiFacade();
        facade.rootContainer.width = viewportWidth;
        facade.rootContainer.height = viewportHeight;
        const api = new AlphaTabApiBase<unknown>(facade, settings);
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
        const args = new ScrollTestMouseEventArgs(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
        (api.canvasElement.mouseDown as EventEmitterOfT<IMouseEventArgs>).trigger(args);
        (api.canvasElement.mouseUp as EventEmitterOfT<IMouseEventArgs>).trigger(args);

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

    it('overflow-horizontal-smooth', async () => {
        const api = await createApi(LayoutMode.Horizontal, ScrollMode.Smooth);
        const facade = api.uiFacade as TestUiFacade;

        facade.rootContainer.width = viewportWidth + 100;
        expect(facade.canvasOverflow).toBe(viewportWidth + 100 + scrollOffsetX);
        expect(facade.canvasOverflowIsVertical).toBe(false);

        api.settings.player.scrollMode = ScrollMode.Off;
        api.updateSettings();
        expect(facade.canvasOverflow).toBe(0);
        expect(facade.canvasOverflowIsVertical).toBe(false);

        api.destroy();
    });

    it('overflow-page-smooth', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.Smooth);
        const facade = api.uiFacade as TestUiFacade;

        facade.rootContainer.height = viewportHeight + 100;
        expect(facade.canvasOverflow).toBe(viewportHeight + 100 + scrollOffsetY);
        expect(facade.canvasOverflowIsVertical).toBe(true);

        api.settings.player.scrollMode = ScrollMode.Off;
        api.updateSettings();
        expect(facade.canvasOverflow).toBe(0);
        expect(facade.canvasOverflowIsVertical).toBe(true);

        api.destroy();
    });

    it('no-overflow-without-smooth-scrolling', async () => {
        const api = await createApi(LayoutMode.Page, ScrollMode.Continuous);
        const facade = api.uiFacade as TestUiFacade;

        facade.rootContainer.height = viewportHeight + 100;
        facade.rootContainer.width = viewportWidth + 100;
        expect(facade.canvasOverflow).toBe(-1);

        api.destroy();
    });
});

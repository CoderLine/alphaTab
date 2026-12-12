import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabSource } from '@coderline/alphatab/AlphaTabSource';
import {
    type ICursorHandler,
    NonAnimatingCursorHandler,
    ToNextBeatAnimatingCursorHandler
} from '@coderline/alphatab/CursorHandler';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { MidiTickLookupFindBeatResultCursorMode } from '@coderline/alphatab/midi/MidiTickLookup';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import type { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { SurfacePointerEventArgs } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { RenderPlaceholderState, RenderSurfaceChange } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IMouseEventArgs } from '@coderline/alphatab/platform/IMouseEventArgs';
import { InitialSource } from '@coderline/alphatab/platform/IPlatformFacade';
import type { IScoreRenderer, RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import type { BoundsLookup } from '@coderline/alphatab/rendering/utils/BoundsLookup';
import type { IScrollHandler } from '@coderline/alphatab/ScrollHandlers';
import { Settings } from '@coderline/alphatab/Settings';
import { DeferredLoadPlatformFacade } from 'test/DeferredLoadPlatformFacade';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * A renderer whose events the test raises, like a rendering worker answering late.
 * @internal
 */
class ManualRenderer implements IScoreRenderer {
    public readonly requested: string[] = [];
    public boundsLookup: BoundsLookup | null = null;
    public width: number = 0;

    public render(_renderHints?: RenderHints): void {}

    public resizeRender(): void {}

    public renderScore(_score: Score | null, _trackIndexes: number[] | null, _renderHints?: RenderHints): void {}

    public renderResult(resultId: string): void {
        this.requested.push(resultId);
    }

    public updateSettings(_settings: Settings): void {}

    public destroy(): void {}

    public readonly preRender: IEventEmitterOfT<boolean> = new EventEmitterOfT<boolean>();
    public readonly renderFinished: IEventEmitterOfT<RenderFinishedEventArgs> =
        new EventEmitterOfT<RenderFinishedEventArgs>();
    public readonly partialRenderFinished: IEventEmitterOfT<RenderFinishedEventArgs> =
        new EventEmitterOfT<RenderFinishedEventArgs>();
    public readonly partialLayoutFinished: IEventEmitterOfT<RenderFinishedEventArgs> =
        new EventEmitterOfT<RenderFinishedEventArgs>();
    public readonly postRenderFinished: IEventEmitter = new EventEmitter();
    public readonly error: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();

    public startLayout(): void {
        (this.preRender as EventEmitterOfT<boolean>).trigger(false);
    }

    public layout(id: string, sessionId: number, y: number): void {
        (this.partialLayoutFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(
            ManualRenderer._result(id, sessionId, y)
        );
    }

    public rendered(id: string, sessionId: number, y: number): void {
        const result = ManualRenderer._result(id, sessionId, y);
        result.renderResult = `image of ${id}`;
        (this.partialRenderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(result);
    }

    public finishLayout(sessionId: number): void {
        const result = new RenderFinishedEventArgs();
        result.renderSessionId = sessionId;
        result.totalWidth = 800;
        result.totalHeight = 400;
        (this.renderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(result);
    }

    private static _result(id: string, sessionId: number, y: number): RenderFinishedEventArgs {
        const result = new RenderFinishedEventArgs();
        result.id = id;
        result.renderSessionId = sessionId;
        result.y = y;
        result.width = 800;
        result.height = 200;
        result.totalWidth = 800;
        result.totalHeight = 400;
        return result;
    }
}

/**
 * A test platform rendering with a {@link ManualRenderer}.
 * @internal
 */
class ManualRendererPlatform extends TestPlatformFacade {
    public readonly renderer: ManualRenderer = new ManualRenderer();

    public constructor() {
        super();
        this.areWorkersSupported = true;
        this.host.width = 800;
        this.host.height = 400;
    }

    public override createWorkerRenderer(): IScoreRenderer {
        return this.renderer;
    }
}

/**
 * A test UI facade counting the legacy view objects it creates.
 * @internal
 */
class CountingUiFacade extends TestUiFacade {
    public readonly created: string[] = [];
    public mouseEventArgsCreated: number = 0;

    public override createMouseEventArgs(pointer: SurfacePointerEventArgs): IMouseEventArgs {
        this.mouseEventArgsCreated++;
        return super.createMouseEventArgs(pointer);
    }

    protected override createRootContainer(): IContainer {
        this.created.push('root');
        return super.createRootContainer();
    }

    protected override createCanvasContainer(): IContainer {
        this.created.push('canvas');
        return super.createCanvasContainer();
    }

    protected override createScrollContainer(): IContainer {
        this.created.push('scroll');
        return super.createScrollContainer();
    }

    protected override createCursors(): Cursors {
        this.created.push('cursors');
        return super.createCursors();
    }
}

/**
 * The scroll handler of the `customScrollHandler` reference documentation.
 * @internal
 */
class DocumentedScrollHandler implements IScrollHandler {
    private readonly _api: AlphaTabApiBase<unknown>;

    public constructor(api: AlphaTabApiBase<unknown>) {
        this._api = api;
    }

    public [Symbol.dispose](): void {}

    public forceScrollTo(currentBeatBounds: BeatBounds): void {
        const scroll = this._api.uiFacade.getScrollContainer();
        this._api.uiFacade.scrollToY(scroll, currentBeatBounds.barBounds.masterBarBounds.realBounds.y, 0);
    }

    public onBeatCursorUpdating(
        startBeat: BeatBounds,
        _endBeat: BeatBounds | undefined,
        _cursorMode: MidiTickLookupFindBeatResultCursorMode,
        _actualBeatCursorStartX: number,
        _actualBeatCursorEndX: number,
        _actualBeatCursorTransitionDuration: number
    ): void {
        const scroll = this._api.uiFacade.getScrollContainer();
        this._api.uiFacade.scrollToY(scroll, startBeat.barBounds.masterBarBounds.realBounds.y, 0);
    }
}

describe('AlphaTabApiSurfaceTests', () => {
    function workerSettings(): Settings {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.useWorkers = true;
        return settings;
    }

    function cursorSettings(): Settings {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.display.layoutMode = LayoutMode.Page;
        settings.display.barsPerRow = 2;
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        settings.player.enableCursor = true;
        return settings;
    }

    async function turn(platform: TestPlatformFacade): Promise<void> {
        const done = Promise.withResolvers<boolean>();
        platform.beginInvoke(() => done.resolve(true));
        await done.promise;
    }

    async function renderScore(api: AlphaTabApiBase<unknown>, platform: TestPlatformFacade): Promise<void> {
        let tex = '';
        for (let i = 0; i < 8; i++) {
            tex += 'C4 D4 E4 F4 | ';
        }
        const score = ScoreLoader.loadAlphaTex(tex, api.settings);
        const rendered = Promise.withResolvers<boolean>();
        const unsubscribe = api.postRenderFinished.on(() => rendered.resolve(true));
        api.error.on(e => rendered.reject(e));
        api.renderScore(score, [0]);
        await rendered.promise;
        unsubscribe();
        await turn(platform);
    }

    function beatInSystem(api: AlphaTabApiBase<unknown>, barIndex: number): Beat {
        return api.score!.tracks[0].staves[0].bars[barIndex].voices[0].beats[0];
    }

    async function click(api: AlphaTabApiBase<unknown>, platform: TestPlatformFacade, beat: Beat): Promise<void> {
        const bounds = api.boundsLookup!.findBeat(beat)!.realBounds;
        const x = bounds.x + bounds.w / 2;
        const y = bounds.y + bounds.h / 2;
        platform.host.pointerDown(x, y);
        platform.host.pointerUp(x, y);
        // the cursor is placed in an invoke queued by the click
        await turn(platform);
    }

    it('drops-a-result-of-an-older-render-session', () => {
        const platform = new ManualRendererPlatform();
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        const renderer = platform.renderer;
        const model = api.engine.surface.renderSurface;

        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.finishLayout(1);
        expect(renderer.requested).toEqual(['a']);

        // a partial update lays out the same partial again
        renderer.startLayout();
        renderer.layout('a', 2, 0);
        expect(renderer.requested).toEqual(['a', 'a']);

        // the answer to the request of the first session arrives after the second layout
        renderer.rendered('a', 1, 0);
        expect(model.stateAt(0)).toBe(RenderPlaceholderState.RenderRequested);
        expect(model.imageAt(0)).toBe(null);
        expect(model.isRenderRequested('a')).toBe(true);

        renderer.rendered('a', 2, 0);
        renderer.finishLayout(2);
        expect(model.count).toBe(1);
        expect(model.stateAt(0)).toBe(RenderPlaceholderState.RenderDone);
        expect((model.imageAt(0) as RenderFinishedEventArgs).renderSessionId).toBe(2);

        api.destroy();
    });

    it('applies-results-from-another-thread-in-order-on-the-ui-thread', () => {
        const platform = new ManualRendererPlatform();
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        const renderer = platform.renderer;
        const model = api.engine.surface.renderSurface;
        const log: string[] = [];
        api.renderStarted.on(() => log.push('renderStarted'));
        api.renderFinished.on(() => log.push(`renderFinished:${model.count}`));
        model.addChangeListener((change, index) => {
            if (change === RenderSurfaceChange.Added) {
                log.push(`added:${model.resultIdAt(index)}`);
            }
        });

        platform.isUiThread = false;
        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.layout('b', 1, 200);
        renderer.finishLayout(1);

        expect(log).toEqual([]);
        expect(model.count).toBe(0);
        expect(platform.uiThread.pending).toBe(4);

        platform.isUiThread = true;
        platform.uiThread.runAll();
        expect(log).toEqual(['renderStarted', 'added:a', 'added:b', 'renderFinished:2']);
        expect(renderer.requested).toEqual(['a', 'b']);

        api.destroy();
    });

    it('custom-scroll-handler-of-the-documentation-scrolls-the-host', async () => {
        const platform = new TestPlatformFacade();
        platform.host.width = 600;
        platform.host.height = 160;
        const api = TestUiFacade.createTestApi(platform, cursorSettings());
        await renderScore(api, platform);
        api.customScrollHandler = new DocumentedScrollHandler(api);

        const beat = beatInSystem(api, 4);
        await click(api, platform, beat);
        platform.host.scrollY = 0;
        api.scrollToCursor();

        const expectedY = api.boundsLookup!.findBeat(beat)!.barBounds.masterBarBounds.realBounds.y;
        expect(expectedY).toBeGreaterThan(0);
        expect(platform.host.scrollY).toBe(expectedY);
        expect(api.uiFacade.getScrollContainer().scrollTop).toBe(expectedY);

        api.destroy();
    });

    async function cursorsWith(handler: ICursorHandler | undefined): Promise<number[]> {
        const platform = new TestPlatformFacade();
        platform.host.width = 600;
        const api = TestUiFacade.createTestApi(platform, cursorSettings());
        await renderScore(api, platform);
        api.customCursorHandler = handler;

        await click(api, platform, beatInSystem(api, 3));
        const cursors = api.engine.surface.cursors;
        const bar = cursors.barCursor!;
        const beat = cursors.beatCursor!;
        const values = [bar.x, bar.y, bar.w, bar.h, beat.x, beat.y, beat.w, beat.h, cursors.beatCursorTargetX];
        api.destroy();
        return values;
    }

    it('built-in-cursor-handlers-place-the-cursors-like-the-built-in-placements', async () => {
        const builtIn = await cursorsWith(undefined);
        expect(builtIn[2]).toBeGreaterThan(0);
        expect(await cursorsWith(new ToNextBeatAnimatingCursorHandler())).toEqual(builtIn);
        expect(await cursorsWith(new NonAnimatingCursorHandler())).toEqual(builtIn);
    });

    it('creates-the-legacy-view-objects-only-when-used', async () => {
        const platform = new TestPlatformFacade();
        platform.host.width = 600;
        const facade = new CountingUiFacade(platform);
        const api = new AlphaTabApiBase<unknown>(facade, cursorSettings());
        await renderScore(api, platform);
        await click(api, platform, beatInSystem(api, 1));
        expect(facade.created).toEqual([]);
        expect(facade.mouseEventArgsCreated).toBe(0);

        expect(api.container.width).toBe(600);
        expect(api.canvasElement.width).toBe(api.engine.surface.renderSurface.totalWidth);
        expect(facade.created).toEqual(['root', 'canvas']);

        const positions: number[] = [];
        const unsubscribe = api.canvasElement.mouseDown.on(e => {
            positions.push(e.getX(api.canvasElement));
        });
        platform.host.pointerDown(12, 34);
        platform.host.pointerUp(12, 34);
        expect(positions).toEqual([12]);
        expect(facade.mouseEventArgsCreated).toBe(1);

        unsubscribe();
        platform.host.pointerDown(12, 34);
        platform.host.pointerUp(12, 34);
        expect(facade.mouseEventArgsCreated).toBe(1);

        api.customCursorHandler = new NonAnimatingCursorHandler();
        expect(facade.created).toEqual(['root', 'canvas', 'cursors']);

        api.destroy();
    });

    it('loads-the-initial-source-of-the-platform-through-the-engine-once-visible', async () => {
        const platform = new DeferredLoadPlatformFacade();
        platform.host.isVisible = false;
        platform.initial = new InitialSource(AlphaTabSource.url('deferred:initial'), [1]);
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        await turn(platform);
        expect(platform.initialSourceCalls).toBe(0);

        platform.host.setVisible(true);
        expect(platform.initialSourceCalls).toBe(1);
        expect(platform.loads.length).toBe(1);
        expect(platform.loads[0].data).toBe('deferred:initial');
        expect(api.engine.isLoadPending).toBe(true);

        platform.loads[0].success(ScoreLoader.loadAlphaTex('\\track "A" C4 \\track "B" D4', api.settings));
        expect(api.engine.isLoadPending).toBe(false);
        expect(api.tracks.length).toBe(1);
        expect(api.tracks[0].index).toBe(1);

        api.destroy();
    });
});

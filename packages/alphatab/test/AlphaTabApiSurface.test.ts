import type { AlphaSkiaImage } from '@coderline/alphaskia';
import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabSource } from '@coderline/alphatab/AlphaTabSource';
import {
    type ICursorHandler,
    NonAnimatingCursorHandler,
    ToNextBeatAnimatingCursorHandler
} from '@coderline/alphatab/CursorHandler';
import { Environment } from '@coderline/alphatab/Environment';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { Logger } from '@coderline/alphatab/Logger';
import type { MidiTickLookupFindBeatResultCursorMode } from '@coderline/alphatab/midi/MidiTickLookup';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import type { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { SurfacePointerEventArgs } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { RenderSurfaceChange } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IMouseEventArgs } from '@coderline/alphatab/platform/IMouseEventArgs';
import { InitialSource } from '@coderline/alphatab/platform/IPlatformFacade';
import type { IScoreRenderer, RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import type { BoundsLookup } from '@coderline/alphatab/rendering/utils/BoundsLookup';
import type { IScrollHandler } from '@coderline/alphatab/ScrollHandlers';
import { Settings } from '@coderline/alphatab/Settings';
import { DeferredLoadPlatformFacade } from 'test/DeferredLoadPlatformFacade';
import { renderedResultIds } from 'test/platform/hosted/HostedFakes';
import { ManualDispatcher, TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { WarningCollectingLogger } from 'test/WarningCollectingLogger';
import { describe, expect, it } from 'vitest';

/**
 * A renderer whose events the test raises, like a rendering worker answering late.
 * @internal
 */
class ManualRenderer implements IScoreRenderer {
    public readonly requested: string[] = [];
    public boundsLookup: BoundsLookup | null = null;
    public width: number = 0;
    /** The number of full renders asked for. */
    public renders: number = 0;
    /** The number of resize renders asked for. */
    public resizeRenders: number = 0;

    public render(_renderHints?: RenderHints): void {
        this.renders++;
    }

    public resizeRender(): void {
        this.resizeRenders++;
    }

    public renderScore(_score: Score | null, _trackIndexes: number[] | null, _renderHints?: RenderHints): void {
        this.renders++;
    }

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

    public rendered(id: string, sessionId: number, y: number, renderScale: number = 1): void {
        const result = ManualRenderer._result(id, sessionId, y);
        result.renderScale = renderScale;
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
 * A {@link ManualRendererPlatform} whose throttled actions run only when the test flushes them.
 * @internal
 */
class ManualThrottlePlatform extends ManualRendererPlatform {
    public readonly throttled: ManualDispatcher = new ManualDispatcher();

    public override throttle(action: () => void, _delay: number): () => void {
        let isPending = false;
        return () => {
            if (isPending) {
                return;
            }
            isPending = true;
            this.throttled.post(() => {
                isPending = false;
                action();
            });
        };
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

    function rasterWorkerSettings(): Settings {
        const settings = new Settings();
        settings.core.engine = 'skia';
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

    async function renderScore(
        api: AlphaTabApiBase<unknown>,
        platform: TestPlatformFacade,
        bars: number = 8
    ): Promise<void> {
        let tex = '';
        for (let i = 0; i < bars; i++) {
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
        const model = api.surface.renderSurface;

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
        expect(model.imageAt(0)).toBe(null);
        expect(model.isRenderRequested('a')).toBe(true);

        renderer.rendered('a', 2, 0);
        renderer.finishLayout(2);
        expect(model.count).toBe(1);
        expect(model.isImageStale(0)).toBe(false);
        expect((model.imageAt(0) as RenderFinishedEventArgs).renderSessionId).toBe(2);

        api.destroy();
    });

    it('reports-an-engine-the-host-cannot-draw-once-until-the-engine-changes', () => {
        const platform = new ManualRendererPlatform();
        platform.host.images.canDraw = false;
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        const renderer = platform.renderer;
        const model = api.surface.renderSurface;
        const errors: Error[] = [];
        api.error.on(e => {
            errors.push(e);
        });

        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.layout('b', 1, 200);
        renderer.finishLayout(1);
        renderer.rendered('a', 1, 0);
        renderer.rendered('b', 1, 200);
        expect(errors.length).toBe(1);
        expect(errors[0].message).toContain('"svg"');

        model.setVisibleAt(0, false);
        model.setVisibleAt(0, true);
        expect(renderer.requested).toEqual(['a', 'b']);

        // a relayout, e.g. after a resize or with another score
        renderer.startLayout();
        renderer.layout('a', 2, 0);
        renderer.layout('b', 2, 200);
        renderer.finishLayout(2);
        expect(renderer.requested).toEqual(['a', 'b']);
        expect(errors.length).toBe(1);

        api.applySettings(s => {
            s.core.engine = 'skia';
        });
        renderer.startLayout();
        renderer.layout('a', 3, 0);
        renderer.finishLayout(3);
        renderer.rendered('a', 3, 0);
        expect(renderer.requested).toEqual(['a', 'b', 'a']);
        expect(errors.length).toBe(2);
        expect(errors[1].message).toContain('"skia"');

        api.applySettings(s => {
            s.core.engine = 'svg';
        });
        renderer.startLayout();
        renderer.layout('a', 4, 0);
        renderer.finishLayout(4);
        renderer.rendered('a', 4, 0);
        expect(errors.length).toBe(3);
        expect(errors[2].message).toContain('"svg"');

        api.destroy();
    });

    it('applies-results-from-another-thread-in-order-on-the-ui-thread', () => {
        const platform = new ManualRendererPlatform();
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        const renderer = platform.renderer;
        const model = api.surface.renderSurface;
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

        expect(log.length).toBe(0);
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
        const cursors = api.surface.cursors;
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

    it('creates-the-legacy-view-objects-other-than-the-api-fields-only-when-used', async () => {
        const platform = new TestPlatformFacade();
        platform.host.width = 600;
        const facade = new CountingUiFacade(platform);
        const api = new AlphaTabApiBase<unknown>(facade, cursorSettings());
        await renderScore(api, platform);
        await click(api, platform, beatInSystem(api, 1));
        expect(facade.created).toEqual(['root', 'canvas']);
        expect(facade.mouseEventArgsCreated).toBe(0);

        expect(api.container.width).toBe(600);
        expect(api.canvasElement.width).toBe(api.surface.renderSurface.totalWidth);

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

    it('loads-the-initial-source-of-the-platform-once-visible', async () => {
        const platform = new DeferredLoadPlatformFacade();
        platform.host.isVisible = false;
        platform.initial = new InitialSource(AlphaTabSource.url('deferred:initial'), [1]);
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        await turn(platform);
        expect(platform.initialSourceCalls).toBe(0);

        platform.host.changeVisibility(true);
        expect(platform.initialSourceCalls).toBe(1);
        expect(platform.loads.length).toBe(1);
        expect(platform.loads[0].data).toBe('deferred:initial');
        expect(api.isLoadPending).toBe(true);

        platform.loads[0].success(ScoreLoader.loadAlphaTex('\\track "A" C4 \\track "B" D4', api.settings));
        expect(api.isLoadPending).toBe(false);
        expect(api.tracks.length).toBe(1);
        expect(api.tracks[0].index).toBe(1);

        api.destroy();
    });

    it('warns-about-a-visible-host-without-width-but-not-about-a-hidden-one', async () => {
        const previousLog = Logger.log;
        const log = new WarningCollectingLogger();
        Logger.log = log;
        try {
            const platform = new DeferredLoadPlatformFacade();
            platform.host.isVisible = false;
            platform.host.width = 0;
            const api = TestUiFacade.createTestApi(platform, workerSettings());
            await turn(platform);
            expect(log.warnings.length).toBe(0);

            platform.host.changeVisibility(true);
            expect(log.warnings.length).toBe(1);
            expect(log.warnings[0]).toContain('width');
            api.destroy();
        } finally {
            Logger.log = previousLog;
        }
    });

    it('renders-a-score-loaded-before-the-platform-can-render-once', async () => {
        const platform = new TestPlatformFacade();
        platform.canRender = false;
        platform.host.width = 800;
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        const api = TestUiFacade.createTestApi(platform, settings);
        let started = 0;
        let finished = 0;
        api.renderStarted.on(() => {
            started++;
        });
        api.renderFinished.on(() => {
            finished++;
        });
        api.tex('C4 D4 E4 F4');
        await turn(platform);
        expect(started).toBe(0);

        const rendered = Promise.withResolvers<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        api.error.on(e => rendered.reject(e));
        platform.canRender = true;
        (platform.canRenderChanged as EventEmitter).trigger();
        await rendered.promise;
        await turn(platform);
        expect(started).toBe(1);
        expect(finished).toBe(1);

        api.destroy();
    });

    it('drops-a-result-rendered-at-an-outdated-scale-and-requests-it-again', async () => {
        const platform = new ManualThrottlePlatform();
        const api = TestUiFacade.createTestApi(platform, rasterWorkerSettings());
        await turn(platform);
        const renderer = platform.renderer;
        const model = api.surface.renderSurface;
        let resizes = 0;
        api.resize.on(() => {
            resizes++;
        });

        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.layout('b', 1, 200);
        renderer.finishLayout(1);
        renderer.rendered('a', 1, 0);
        expect(renderer.requested).toEqual(['a', 'b']);

        // b is in flight while the host moves to a display of other scaling
        platform.host.changeRenderScale(2);
        expect(renderer.requested).toEqual(['a', 'b']);
        expect(model.isImageStale(0)).toBe(true);

        renderer.rendered('b', 1, 200, 1);
        expect(model.imageAt(1)).toBe(null);
        expect(renderer.requested).toEqual(['a', 'b', 'b']);

        platform.throttled.runAll();
        expect(renderer.requested).toEqual(['a', 'b', 'b', 'a']);
        expect(model.imageAt(0)).not.toBe(null);

        renderer.rendered('a', 1, 0, 2);
        renderer.rendered('b', 1, 200, 2);
        expect(renderedResultIds(model)).toEqual(['a', 'b']);
        expect((model.imageAt(0) as RenderFinishedEventArgs).renderScale).toBe(2);
        expect(renderer.resizeRenders).toBe(0);
        expect(resizes).toBe(0);

        api.destroy();
    });

    it('requests-nothing-on-a-scale-change-for-svg', async () => {
        const platform = new ManualThrottlePlatform();
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        await turn(platform);
        const renderer = platform.renderer;
        const model = api.surface.renderSurface;

        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.finishLayout(1);
        renderer.rendered('a', 1, 0);

        platform.host.changeRenderScale(2);
        platform.throttled.runAll();
        expect(renderer.requested).toEqual(['a']);
        expect(model.isImageStale(0)).toBe(false);
        expect(model.imageAt(0)).not.toBe(null);

        api.destroy();
    });

    it('coalesces-a-scale-change-with-a-resize-of-the-same-turn', async () => {
        const platform = new ManualThrottlePlatform();
        const api = TestUiFacade.createTestApi(platform, rasterWorkerSettings());
        await turn(platform);
        const renderer = platform.renderer;
        let resizes = 0;
        api.resize.on(() => {
            resizes++;
        });
        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.finishLayout(1);
        renderer.rendered('a', 1, 0);

        // browser zoom: the device scale and the root width change together
        platform.host.changeRenderScale(2);
        platform.host.width = 600;
        platform.throttled.runAll();
        expect(resizes).toBe(1);
        expect(renderer.resizeRenders).toBe(1);
        expect(renderer.width).toBe(600);
        expect(platform.throttled.pending).toBe(0);
        // the relayout replaces the partials, so the outdated ones are not requested again
        expect(renderer.requested).toEqual(['a']);

        api.destroy();
    });

    it('ignores-a-collapse-to-width-zero', async () => {
        const platform = new ManualThrottlePlatform();
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        await turn(platform);
        const renderer = platform.renderer;
        let resizes = 0;
        api.resize.on(() => {
            resizes++;
        });

        platform.host.width = 0;
        platform.throttled.runAll();
        expect(resizes).toBe(0);
        expect(renderer.resizeRenders).toBe(0);
        expect(renderer.width).toBe(800);

        platform.host.width = 800;
        platform.throttled.runAll();
        expect(resizes).toBe(0);
        expect(renderer.resizeRenders).toBe(0);

        platform.host.width = 0;
        platform.throttled.runAll();
        platform.host.width = 600;
        platform.throttled.runAll();
        expect(resizes).toBe(1);
        expect(renderer.resizeRenders).toBe(1);
        expect(renderer.width).toBe(600);

        api.destroy();
    });

    it('requests-the-visible-images-on-a-scale-change-with-a-resize-the-layout-ignores', async () => {
        const platform = new ManualThrottlePlatform();
        const settings = rasterWorkerSettings();
        settings.display.layoutMode = LayoutMode.Horizontal;
        const api = TestUiFacade.createTestApi(platform, settings);
        await turn(platform);
        const renderer = platform.renderer;
        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.finishLayout(1);
        renderer.rendered('a', 1, 0);

        platform.host.changeRenderScale(2);
        platform.host.width = 600;
        platform.throttled.runAll();
        expect(renderer.resizeRenders).toBe(1);
        expect(renderer.requested).toEqual(['a', 'a']);

        api.destroy();
    });

    it('renders-again-on-a-scale-change-without-lazy-loading', async () => {
        const platform = new ManualThrottlePlatform();
        const settings = rasterWorkerSettings();
        settings.core.enableLazyLoading = false;
        const api = TestUiFacade.createTestApi(platform, settings);
        await turn(platform);
        const renderer = platform.renderer;
        let resizes = 0;
        api.resize.on(() => {
            resizes++;
        });
        api.renderScore(ScoreLoader.loadAlphaTex('C4 D4 E4 F4', api.settings), [0]);
        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.rendered('a', 1, 0);
        renderer.finishLayout(1);
        const renders = renderer.renders;

        platform.host.changeRenderScale(2);
        expect(renderer.renders).toBe(renders);
        platform.throttled.runAll();
        expect(renderer.renders).toBe(renders + 1);
        expect(renderer.requested.length).toBe(0);
        expect(resizes).toBe(0);

        api.destroy();
    });

    it('applies-lazy-loading-changes-without-a-render', async () => {
        const platform = new ManualRendererPlatform();
        const api = TestUiFacade.createTestApi(platform, workerSettings());
        await turn(platform);
        const renderer = platform.renderer;
        renderer.startLayout();
        renderer.layout('a', 1, 0);
        renderer.finishLayout(1);
        renderer.rendered('a', 1, 0);
        const model = api.surface.renderSurface;
        expect(model.imageAt(0)).not.toBe(null);

        api.settings.core.enableLazyLoading = false;
        model.setVisibleAt(0, false);
        expect(model.imageAt(0)).not.toBe(null);

        api.settings.core.enableLazyLoading = true;
        model.setVisibleAt(0, false);
        expect(model.imageAt(0)).toBe(null);

        api.destroy();
    });

    async function testRenderInsideRenderFinished(layoutMode: LayoutMode) {
        const platform = new TestPlatformFacade();
        platform.host.width = 800;
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.useWorkers = false;
        settings.display.layoutMode = layoutMode;
        const api = TestUiFacade.createTestApi(platform, settings);
        const scales = [1.25, 1.5, 1.75, 2];
        const results: RenderFinishedEventArgs[] = [];
        api.renderFinished.on(e => {
            results.push(e);
            if (results.length <= scales.length) {
                api.settings.display.scale = scales[results.length - 1];
                api.updateSettings();
                api.render();
            }
        });
        await renderScore(api, platform, 24);

        expect(results.length).toBe(scales.length + 1);
        const last = results[results.length - 1];
        expect(last.totalHeight).toBeGreaterThan(results[0].totalHeight);
        const model = api.surface.renderSurface;
        expect(model.totalWidth).toBe(last.totalWidth);
        expect(model.totalHeight).toBe(last.totalHeight);
        expect(model.count).toBeGreaterThan(1);
        const bounds = new Bounds();
        for (let i = 0; i < model.count; i++) {
            model.boundsInto(i, bounds);
            expect(bounds.x + bounds.w).toBeLessThanOrEqual(model.totalWidth);
            expect(bounds.y + bounds.h).toBeLessThanOrEqual(model.totalHeight);
        }
        api.destroy();
    }

    it('a-render-inside-render-finished-keeps-the-size-of-the-last-render-page', async () => {
        await testRenderInsideRenderFinished(LayoutMode.Page);
    });

    it('a-render-inside-render-finished-keeps-the-size-of-the-last-render-horizontal', async () => {
        await testRenderInsideRenderFinished(LayoutMode.Horizontal);
    });

    it('two-engines-render-at-their-own-scale', async () => {
        await VisualTestHelper.prepareAlphaSkia();
        const highDpiFactor = Environment.highDpiFactor;
        const scales = [1.5, 2];
        const apis: AlphaTabApiBase<unknown>[] = [];
        const platforms: TestPlatformFacade[] = [];
        for (const scale of scales) {
            const platform = new TestPlatformFacade();
            platform.host.width = 800;
            platform.host.height = 2000;
            platform.host.renderScale = scale;
            const settings = new Settings();
            settings.core.engine = 'skia';
            platforms.push(platform);
            apis.push(TestUiFacade.createTestApi(platform, settings));
        }
        for (let i = 0; i < apis.length; i++) {
            await renderScore(apis[i], platforms[i]);
        }

        for (let i = 0; i < apis.length; i++) {
            const model = apis[i].surface.renderSurface;
            expect(model.count).toBeGreaterThan(0);
            for (let index = 0; index < model.count; index++) {
                const result = model.imageAt(index) as RenderFinishedEventArgs;
                expect(result.renderScale).toBe(scales[i]);
                const image = result.renderResult as AlphaSkiaImage;
                expect(Math.abs(image.width - result.width * scales[i])).toBeLessThan(1.01);
                expect(Math.abs(image.height - result.height * scales[i])).toBeLessThan(1.01);
            }
        }
        expect(Environment.highDpiFactor).toBe(highDpiFactor);

        for (const api of apis) {
            api.destroy();
        }
    });
});

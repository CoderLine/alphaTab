import { Environment } from '@coderline/alphatab/Environment';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { Logger } from '@coderline/alphatab/Logger';
import type { Score } from '@coderline/alphatab/model/Score';
import type { Track } from '@coderline/alphatab/model/Track';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { RenderScaleCanvas } from '@coderline/alphatab/platform/RenderScaleCanvas';
import { Profiler } from '@coderline/alphatab/profiling/Profiler';
import type { IScoreRenderer, RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { ScoreLayout } from '@coderline/alphatab/rendering/layout/ScoreLayout';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import type { BoundsLookup } from '@coderline/alphatab/rendering/utils/BoundsLookup';
import { BoundsLookupObjectWriter } from '@coderline/alphatab/rendering/utils/BoundsLookupObjectWriter';
import type { IBoundsLookupWriter } from '@coderline/alphatab/rendering/utils/IBoundsLookupWriter';
import { TextMeasures } from '@coderline/alphatab/rendering/utils/TextMeasures';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * This is the main wrapper of the rendering engine which
 * can render a single track of a score object into a notation sheet.
 * @public
 */
export class ScoreRenderer implements IScoreRenderer {
    private _currentLayoutMode: LayoutMode = LayoutMode.Page;
    private _currentRenderEngine: string | null = null;
    private _renderedTracks: Track[] | null = null;

    public canvas: ICanvas | null = null;
    public score: Score | null = null;
    public tracks: Track[] | null = null;
    /**
     * @internal
     */
    public layout: ScoreLayout | null = null;
    public settings: Settings;
    public boundsLookup: BoundsLookup | null = null;
    /**
     * The sink the layout writes the bounds into. By default it fills {@link boundsLookup}; with any other
     * writer {@link boundsLookup} stays null.
     * @internal
     */
    public boundsWriter: IBoundsLookupWriter;
    /**
     * Measures all texts of the layout, in place of {@link ICanvas.measureText}.
     * @internal
     */
    public readonly textMeasures: TextMeasures = new TextMeasures();
    public width: number = 0;

    /**
     * The render session of the results produced now; it advances right before every `preRender`.
     * @internal
     */
    public renderSessionId: number = 0;

    private _renderScale: number = 0;
    private _layoutRenderScale: number = 0;

    /**
     * The raster density of the built-in raster canvases, which the results are stamped with. Without a set
     * density (0) it is `Environment.highDpiFactor`.
     * @internal
     */
    public get renderScale(): number {
        return this._renderScale > 0 ? this._renderScale : Environment.highDpiFactor;
    }

    /**
     * @internal
     */
    public set renderScale(value: number) {
        this._renderScale = value;
        this._applyRenderScale();
    }

    /**
     * Initializes a new instance of the {@link ScoreRenderer} class.
     * @param settings The settings to use for rendering.
     */
    public constructor(settings: Settings) {
        this.settings = settings;
        this.boundsWriter = new BoundsLookupObjectWriter(this);
        this._recreateCanvas();
        this._recreateLayout();
    }

    public destroy(): void {
        this.score = null;
        this.canvas?.destroy();
        this.canvas = null;
        this.textMeasures.clear();
        this.layout = null;
        this.boundsLookup = null;
        this.tracks = null;
    }

    private _recreateCanvas(): boolean {
        if (this._currentRenderEngine !== this.settings.core.engine) {
            this.canvas?.destroy();
            this.canvas = Environment.getRenderEngineFactory(this.settings.core.engine).createCanvas();
            this._currentRenderEngine = this.settings.core.engine;
            this._applyRenderScale();
            return true;
        }
        return false;
    }

    private _applyRenderScale(): void {
        const canvas: unknown = this.canvas;
        if (canvas instanceof RenderScaleCanvas) {
            canvas.renderScale = this._renderScale;
        }
    }

    private _recreateLayout(): boolean {
        if (!this.layout || this._currentLayoutMode !== this.settings.display.layoutMode) {
            this.layout = Environment.getLayoutEngineFactory(this.settings.display.layoutMode).createLayout(this);
            this._currentLayoutMode = this.settings.display.layoutMode;
            return true;
        }
        return false;
    }

    public renderScore(score: Score | null, trackIndexes: number[] | null, renderHints?: RenderHints): void {
        try {
            this.score = score;
            let tracks: Track[] | null = null;

            if (score != null && trackIndexes != null) {
                if (!trackIndexes) {
                    tracks = score.tracks.slice(0);
                } else {
                    tracks = [];
                    for (const track of trackIndexes) {
                        if (track >= 0 && track < score.tracks.length) {
                            tracks.push(score.tracks[track]);
                        }
                    }
                }
                if (tracks.length === 0 && score.tracks.length > 0) {
                    tracks.push(score.tracks[0]);
                }
            }

            this.tracks = tracks;
            this.render(renderHints);
        } catch (e) {
            (this.error as EventEmitterOfT<Error>).trigger(e as Error);
        }
    }

    /**
     * Initiates rendering fof the given tracks.
     * @param tracks The tracks to render.
     */
    public renderTracks(tracks: Track[]): void {
        if (tracks.length === 0) {
            this.score = null;
        } else {
            this.score = tracks[0].score;
        }
        this.tracks = tracks;
        this.render();
    }

    public updateSettings(settings: Settings): void {
        this.settings = settings;
    }

    public renderResult(resultId: string): void {
        try {
            const layout = this.layout;
            if (layout) {
                Logger.trace('Rendering', `Request render of lazy partial ${resultId}`);
                layout.renderLazyPartial(resultId);
            } else {
                Logger.debug('Rendering', `Request render of lazy partial ${resultId} ignored, no layout exists`);
            }
        } catch (e) {
            (this.error as EventEmitterOfT<Error>).trigger(e as Error);
        }
    }

    public render(renderHints?: RenderHints): void {
        if (this._renderProfiled(renderHints)) {
            this._notifyRenderFinished();
        }
    }

    /**
     * Renders within the 'render.total' profiling frame.
     * The finished events are raised by the caller once all profiling frames are closed:
     * listeners might start a new render right away (e.g. on another thread).
     * @returns whether the rendering finished (and the finished events need to be raised).
     */
    private _renderProfiled(renderHints?: RenderHints): boolean {
        Profiler.begin('render.total');
        const finished = this._render(renderHints);
        Profiler.end('render.total');
        return finished;
    }

    private _render(renderHints?: RenderHints): boolean {
        if (this.width === 0) {
            Logger.debug('Rendering', 'AlphaTab skipped rendering because of width=0 (hidden element or no width)');
            return false;
        }
        // For partial renders we preserve the existing bounds so bars outside the re-layouted
        // range keep them - the layout will clear the changed range before the paint pass
        // writes fresh entries for it.
        this.boundsWriter.begin(renderHints?.firstChangedMasterBar !== undefined);
        this._recreateCanvas();
        this.canvas!.lineWidth = 1;
        this.canvas!.settings = this.settings;

        if (!this.tracks || this.tracks.length === 0 || !this.score) {
            Logger.debug('Rendering', 'Clearing rendered tracks because no score or tracks are set');
            this._onPreRender(false);
            this._renderedTracks = null;
            Logger.trace('Rendering', 'Clearing finished');
        } else {
            Logger.debug('Rendering', `Rendering ${this.tracks.length} tracks`);
            for (let i = 0; i < this.tracks.length; i++) {
                const track: Track = this.tracks[i];
                Logger.trace('Rendering', `Track ${i}: ${track.name}`);
            }
            this._onPreRender(false);
            this._recreateLayout();
            this._layoutAndRender(renderHints);
            Logger.trace('Rendering', 'Rendering finished');
        }
        return true;
    }

    public resizeRender(): void {
        Profiler.begin('resize.total');
        let finished = false;
        if (this._recreateLayout() || this._recreateCanvas() || this._renderedTracks !== this.tracks || !this.tracks) {
            Logger.debug('Rendering', 'Starting full rerendering due to layout or canvas change');
            finished = this._renderProfiled();
        } else if (Environment.getLayoutEngineFactory(this._currentLayoutMode).supportsResize) {
            Logger.debug('Rendering', 'Starting optimized rerendering for resize');
            this.boundsWriter.begin(false);
            this._onPreRender(true);
            this.canvas!.settings = this.settings;
            Profiler.begin('resize.layoutResize');
            this.layout!.resize();
            Profiler.end('resize.layoutResize');
            this._layoutRenderScale = this.renderScale;
            finished = true;
        } else if (!this.settings.core.enableLazyLoading && this._layoutRenderScale !== this.renderScale) {
            Logger.debug('Rendering', 'Starting full rerendering due to a render scale change without lazy loading');
            finished = this._renderProfiled();
        } else {
            Logger.debug('Rendering', 'Current layout does not support dynamic resizing, nothing was done');
        }
        Logger.trace('Rendering', 'Resize finished');
        Profiler.end('resize.total');
        if (finished) {
            this._notifyRenderFinished();
        }
    }

    private _layoutAndRender(renderHints?: RenderHints): void {
        Logger.debug('Rendering', `Rendering at scale ${this.settings.display.scale} with layout ${this.layout!.name}`);
        Profiler.begin('render.layoutAndRender');
        this.layout!.layoutAndRender(renderHints);
        Profiler.end('render.layoutAndRender');
        this._renderedTracks = this.tracks;
        this._layoutRenderScale = this.renderScale;
    }

    private _notifyRenderFinished() {
        this._onRenderFinished();
        (this.postRenderFinished as EventEmitter).trigger();
    }

    public readonly preRender: IEventEmitterOfT<boolean> = new EventEmitterOfT<boolean>();
    public readonly renderFinished: IEventEmitterOfT<RenderFinishedEventArgs> =
        new EventEmitterOfT<RenderFinishedEventArgs>();
    public readonly partialRenderFinished: IEventEmitterOfT<RenderFinishedEventArgs> =
        new EventEmitterOfT<RenderFinishedEventArgs>();
    public readonly partialLayoutFinished: IEventEmitterOfT<RenderFinishedEventArgs> =
        new EventEmitterOfT<RenderFinishedEventArgs>();
    public readonly postRenderFinished: IEventEmitter = new EventEmitter();
    public readonly error: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();

    private _onPreRender(resize: boolean) {
        this.renderSessionId++;
        (this.preRender as EventEmitterOfT<boolean>).trigger(resize);
    }

    private _onRenderFinished() {
        this.boundsWriter.finish(this.settings.display.scale);
        const e = new RenderFinishedEventArgs();
        e.renderSessionId = this.renderSessionId;
        e.renderScale = this.renderScale;
        e.totalHeight = this.layout!.height;
        e.totalWidth = this.layout!.width;
        e.renderResult = this.canvas!.onRenderFinished();
        (this.renderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(e);
    }
}

import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import type { Score } from '@coderline/alphatab/model/Score';
import { AlphaTabWorkerScoreRenderer } from '@coderline/alphatab/platform/worker/AlphaTabWorkerScoreRenderer';
import type { IScoreRenderer, RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { BoundsLookup } from '@coderline/alphatab/rendering/utils/BoundsLookup';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * A {@link IScoreRenderer} implementation wrapping and underling other {@link IScoreRenderer}
 * allowing dynamic changing of the underlying instance without loosing aspects like the
 * event listeners.
 * @internal
 */
export class ScoreRendererWrapper implements IScoreRenderer {
    private _instance?: IScoreRenderer;
    private _instanceEventUnregister?: (() => void)[];
    private _settings?: Settings;
    private _width: number = 0;
    private _score: Score | null = null;
    private _trackIndexes: number[] | null = null;
    private _renderSessionId: number = 0;
    /** The render session the current instance started at; its results are forwarded with ids above it. */
    private _sessionOffset: number = 0;
    private _renderScale: number = 1;

    public get instance(): IScoreRenderer | undefined {
        return this._instance;
    }

    public set instance(value: IScoreRenderer | undefined) {
        this._instance = value;
        this._sessionOffset = this._renderSessionId;

        // unregister all events from previous instance
        const unregister = this._instanceEventUnregister;
        if (unregister) {
            for (const e of unregister) {
                e();
            }
        }

        if (value) {
            // regsiter to events of new player and forward them to existing listeners
            const newUnregister: (() => void)[] = [];
            const sessionOffset = this._sessionOffset;
            newUnregister.push(
                value.preRender.on(v => {
                    this._renderSessionId++;
                    (this.preRender as EventEmitterOfT<boolean>).trigger(v);
                })
            );
            newUnregister.push(
                value.renderFinished.on(v => {
                    v.renderSessionId += sessionOffset;
                    (this.renderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(v);
                })
            );
            newUnregister.push(
                value.partialRenderFinished.on(v => {
                    v.renderSessionId += sessionOffset;
                    (this.partialRenderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(v);
                })
            );
            newUnregister.push(
                value.partialLayoutFinished.on(v => {
                    v.renderSessionId += sessionOffset;
                    (this.partialLayoutFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(v);
                })
            );
            newUnregister.push(value.postRenderFinished.on(() => (this.postRenderFinished as EventEmitter).trigger()));
            newUnregister.push(value.error.on(v => (this.error as EventEmitterOfT<Error>).trigger(v)));

            this._instanceEventUnregister = newUnregister;

            if (this._settings) {
                value.updateSettings(this._settings!);
            }
            this._applyRenderScale(value);
            value.width = this._width;
            if (this._score !== null) {
                value.renderScore(this._score, this._trackIndexes);
            }
        } else {
            this._instanceEventUnregister = undefined;
        }
    }

    /**
     * The render session of the last `preRender`. It never repeats, also across instances: the wrapper forwards the
     * results of an instance with their session ids moved past the sessions of the instances before, so results of
     * older sessions can be told apart on delivery.
     * @internal
     */
    public get renderSessionId(): number {
        return this._renderSessionId;
    }

    /**
     * The raster density the instance renders and stamps its results at.
     * @internal
     */
    public get renderScale(): number {
        return this._renderScale;
    }

    public set renderScale(value: number) {
        this._renderScale = value;
        const instance = this._instance;
        if (instance) {
            this._applyRenderScale(instance);
        }
    }

    private _applyRenderScale(instance: IScoreRenderer): void {
        if (instance instanceof ScoreRenderer) {
            instance.renderScale = this._renderScale;
        } else if (instance instanceof AlphaTabWorkerScoreRenderer) {
            instance.renderScale = this._renderScale;
        }
    }

    public get boundsLookup(): BoundsLookup | null {
        return this._instance ? this._instance!.boundsLookup : null;
    }

    public get width(): number {
        return this._instance ? this._instance!.width : 0;
    }

    public set width(value: number) {
        this._width = value;
        if (this._instance) {
            this._instance.width = value;
        }
    }

    public render(renderHints?: RenderHints): void {
        this._instance?.render(renderHints);
    }

    public resizeRender(): void {
        this._instance?.resizeRender();
    }

    public renderScore(score: Score | null, trackIndexes: number[] | null, renderHints?: RenderHints): void {
        this._score = score;
        this._trackIndexes = trackIndexes;
        this._instance?.renderScore(score, trackIndexes, renderHints);
    }

    public renderResult(resultId: string): void {
        this._instance?.renderResult(resultId);
    }

    public updateSettings(settings: Settings): void {
        this._settings = settings;
        this._instance?.updateSettings(settings);
    }

    public destroy(): void {
        this._instance?.destroy();
        this.instance = undefined;
        this._score = null;
        this._trackIndexes = null;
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
}

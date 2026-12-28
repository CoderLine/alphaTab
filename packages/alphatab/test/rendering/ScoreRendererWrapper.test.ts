import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import type { Score } from '@coderline/alphatab/model/Score';
import type { IScoreRenderer, RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRendererWrapper } from '@coderline/alphatab/rendering/ScoreRendererWrapper';
import type { BoundsLookup } from '@coderline/alphatab/rendering/utils/BoundsLookup';
import type { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * A renderer counting its render sessions from 1 and stamping its results with them, like the score renderer.
 * @internal
 */
class SessionStampingRenderer implements IScoreRenderer {
    private _sessionId: number = 0;
    public boundsLookup: BoundsLookup | null = null;
    public width: number = 0;

    public render(_renderHints?: RenderHints): void {}

    public resizeRender(): void {}

    public renderScore(_score: Score | null, _trackIndexes: number[] | null, _renderHints?: RenderHints): void {}

    public renderResult(_resultId: string): void {}

    public updateSettings(_settings: Settings): void {}

    public destroy(): void {}

    /**
     * Starts a session and lays out, renders and finishes one partial of it.
     */
    public renderSession(): void {
        this._sessionId++;
        (this.preRender as EventEmitterOfT<boolean>).trigger(false);
        (this.partialLayoutFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(this._result());
        (this.partialRenderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(this._result());
        (this.renderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(this._result());
    }

    private _result(): RenderFinishedEventArgs {
        const result = new RenderFinishedEventArgs();
        result.renderSessionId = this._sessionId;
        return result;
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

describe('ScoreRendererWrapperTests', () => {
    it('render-sessions-stay-unique-across-instances', () => {
        const wrapper = new ScoreRendererWrapper();
        const sessions: number[] = [];
        wrapper.preRender.on(_ => {
            sessions.push(wrapper.renderSessionId);
        });
        wrapper.partialLayoutFinished.on(r => {
            sessions.push(r.renderSessionId);
        });
        wrapper.partialRenderFinished.on(r => {
            sessions.push(r.renderSessionId);
        });
        wrapper.renderFinished.on(r => {
            sessions.push(r.renderSessionId);
        });

        const first = new SessionStampingRenderer();
        wrapper.instance = first;
        first.renderSession();
        first.renderSession();
        expect(sessions).toEqual([1, 1, 1, 1, 2, 2, 2, 2]);

        const second = new SessionStampingRenderer();
        wrapper.instance = second;
        second.renderSession();
        expect(wrapper.renderSessionId).toBe(3);
        expect(sessions).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);

        wrapper.destroy();
    });
});

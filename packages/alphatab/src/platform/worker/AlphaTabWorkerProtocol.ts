import type { WorkerFontFace } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import type { FontSizeDefinition } from '@coderline/alphatab/platform/svg/FontSizes';
import type { RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';

/**
 * @internal
 * @discriminated cmd alphaTab.
 */
export type IAlphaTabWorkerMessage =
    // main -> worker
    // settings: Map trees, plain-object trees (PlainObjectWriter) on web
    // score: a Map tree, on web a MessagePack Uint8Array (WorkerScoreEncoding) sent in the transfer list
    | { cmd: 'alphaTab.initialize'; settings: unknown; renderScale: number }
    | { cmd: 'alphaTab.updateSettings'; settings: unknown }
    | { cmd: 'alphaTab.render'; renderHints: RenderHints | undefined }
    | { cmd: 'alphaTab.resizeRender' }
    | { cmd: 'alphaTab.renderResult'; resultId: string }
    | { cmd: 'alphaTab.setWidth'; width: number }
    | { cmd: 'alphaTab.setRenderScale'; renderScale: number }
    | {
          cmd: 'alphaTab.renderScore';
          scoreId: number;
          score: unknown;
          trackIndexes: number[] | null;
          fontSizes: Map<string, FontSizeDefinition>;
          /**
           * The font faces for measuring text which this worker has not received yet. The worker registers them
           * before it renders the score; `undefined` if there are none.
           * @target web
           */
          fonts?: WorkerFontFace[];
          renderHints: RenderHints | undefined;
      }
    // worker -> main
    | { cmd: 'alphaTab.preRender'; resize: boolean }
    | { cmd: 'alphaTab.partialRenderFinished'; result: RenderFinishedEventArgs }
    | { cmd: 'alphaTab.partialLayoutFinished'; result: RenderFinishedEventArgs }
    | { cmd: 'alphaTab.renderFinished'; result: RenderFinishedEventArgs }
    | { cmd: 'alphaTab.postRenderFinished'; scoreId: number; boundsLookup: Map<string, unknown> | null }
    // web only: a BoundsLookupWire Float64Array, sent in the transfer list
    | { cmd: 'alphaTab.postRenderFinishedWire'; scoreId: number; boundsLookup: unknown }
    // sent after every 'alphaTab.resizeRender', also when it produced no render
    | { cmd: 'alphaTab.resizeRenderFinished' }
    | { cmd: 'alphaTab.error'; error: Error };

/**
 * @internal
 */
export interface IAlphaTabWorker<T> {
    postMessage(message: T): void;
    addEventListener(event: 'message', handler: (ev: MessageEvent<T>) => void): void;
    removeEventListener(event: 'message', handler: (ev: MessageEvent<T>) => void): void;
    terminate(): void;
}

/**
 * @internal
 */
export interface IAlphaTabWorkerGlobalScope<T> {
    postMessage(message: T): void;
    addEventListener(event: 'message', handler: (ev: MessageEvent<T>) => void): void;
    removeEventListener(event: 'message', handler: (ev: MessageEvent<T>) => void): void;
}

/**
 * @internal
 */
export interface IAlphaTabRenderingWorker extends IAlphaTabWorker<IAlphaTabWorkerMessage> {}

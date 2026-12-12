import type { IAlphaTabRenderingWorker } from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * The factories of the web workers and audio worklets alphaTab starts in the browser. The web entry module sets
 * them once through `Environment.initializeMain`; they stay unset in workers, worklets and without that entry.
 * @target web
 * @internal
 */
export class WebWorkerFactories {
    public static createAlphaTabWebWorker: (settings: Settings) => IAlphaTabRenderingWorker;

    public static createAlphaSynthWebWorker: (settings: Settings) => Worker;

    public static createAlphaSynthAudioWorklet: (context: AudioContext, settings: Settings) => Promise<void>;
}

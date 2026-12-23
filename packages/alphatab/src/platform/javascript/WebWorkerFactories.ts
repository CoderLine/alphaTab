import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import type { IAlphaTabRenderingWorker } from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * The factories of the web workers and audio worklets alphaTab starts in the browser. The web entry module sets
 * them once through `Environment.initializeMain`; they stay unset in workers, worklets and without that entry.
 * @target web
 * @internal
 */
export class WebWorkerFactories {
    public static createAlphaTabWebWorker: (
        settings: Settings,
        onStartFailed: (error: Error) => void
    ) => IAlphaTabRenderingWorker;

    public static createAlphaSynthWebWorker: (settings: Settings, onStartFailed: (error: Error) => void) => Worker;

    public static createAlphaSynthAudioWorklet: (context: AudioContext, settings: Settings) => Promise<void>;

    /**
     * Calls `onStartFailed` if `worker` raises an `error` event before its first message. A started worker reports its
     * errors in messages.
     */
    public static watchStart(worker: Worker, name: string, onStartFailed: (error: Error) => void): Worker {
        const onError = (e: ErrorEvent) => {
            // without a message the browser did not load the script itself
            const details = e.message ? ` (${e.message})` : '';
            onStartFailed(
                new AlphaTabError(
                    AlphaTabErrorType.General,
                    `The web worker '${name}' did not start${details}. Its script was not found (check core.scriptFile or the bundler setup) or the Content Security Policy of the page blocks it (check worker-src).`
                )
            );
        };
        worker.addEventListener('error', onError, { once: true });
        worker.addEventListener('message', () => worker.removeEventListener('error', onError), { once: true });
        return worker;
    }
}

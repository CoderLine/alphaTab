import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { AlphaTabSource } from '@coderline/alphatab/AlphaTabSource';
import type { IEventEmitter } from '@coderline/alphatab/EventEmitter';
import type { Score } from '@coderline/alphatab/model/Score';
import type { IScoreRenderer } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';

/**
 * The score a platform displays on its own once the API object is first visible, such as the `core.file` or
 * `core.tex` content of the web.
 * @internal
 */
export class InitialSource {
    public readonly source: AlphaTabSource;

    /**
     * The tracks to render, as the API takes them; `undefined` renders the first track.
     */
    public readonly trackIndexes: number[] | undefined;

    public constructor(source: AlphaTabSource, trackIndexes: number[] | undefined) {
        this.source = source;
        this.trackIndexes = trackIndexes;
    }
}

/**
 * The services the API object needs from its platform: workers, players, loading, UI-thread dispatch and timing.
 * The view is not part of it: hosts attach to `api.surface`.
 * @param <TSettings> The settings type of the API object.
 * @internal
 */
export interface IPlatformFacade<TSettings> {
    /**
     * Called once by the API object while it is constructed, before its first resize: platforms subscribe to the
     * API object here and hosts created with the platform attach to its surface.
     */
    initialize(api: AlphaTabApiBase<TSettings>): void;

    destroy(): void;

    readonly areWorkersSupported: boolean;

    createWorkerRenderer(): IScoreRenderer;

    /**
     * The player of `PlayerMode.EnabledSynthesizer`; the API object applies its switches and volumes after creation.
     */
    createWorkerPlayer(): IAlphaSynth | null;

    /**
     * The player of the backing-track modes, which the API object keeps when the mode changes between them.
     */
    createBackingTrackPlayer(): IAlphaSynth | null;

    /**
     * The player of the external-media modes, which the API object keeps when the mode changes between them.
     */
    createExternalMediaPlayer(): IAlphaSynth | null;

    /**
     * An audio exporter, used while no player exists.
     */
    createWorkerAudioExporter(synth: IAlphaSynth | null): IAudioExporterWorker;

    /**
     * Starts loading the score `data` describes.
     * @returns false if the data is not supported and nothing was started.
     */
    load(data: unknown, success: (score: Score) => void, error: (error: Error) => void): boolean;

    /**
     * Starts loading the sound font `data` describes into the player.
     * @returns false if the data is not supported and nothing was started.
     */
    loadSoundFont(data: unknown, append: boolean): boolean;

    /**
     * Whether rendering can start; false while assets like fonts are still loading.
     */
    readonly canRender: boolean;

    readonly canRenderChanged: IEventEmitter;

    /**
     * Whether the caller runs on the UI thread. The web is always on it.
     */
    readonly isUiThread: boolean;

    /**
     * Runs `action` on the UI thread. Actions posted from one thread run in the order they were posted.
     */
    postToUi(action: () => void): void;

    /**
     * Runs `action` later on the UI thread (the web: in the next animation frame).
     */
    beginInvoke(action: () => void): void;

    /**
     * A function that runs `action` once no further call came in for `delay` milliseconds.
     */
    throttle(action: () => void, delay: number): () => void;

    /**
     * The delay in milliseconds after which a resize of the root re-renders.
     */
    readonly resizeThrottle: number;

    /**
     * The monotonic time in milliseconds.
     */
    now(): number;

    /**
     * Frees the raw result of a render no host takes, such as a native image.
     */
    discardRenderResult(result: RenderFinishedEventArgs): void;

    /**
     * The score to display on first visibility, or `null`. Asked once.
     */
    initialSource(): InitialSource | null;

    /**
     * Raises an event of the API object on the platform side (the web: DOM and jQuery events on the root element).
     * @param nativeEvent The platform input event the event originates from, if any.
     */
    triggerEvent(name: string, details: unknown, nativeEvent?: unknown): void;
}

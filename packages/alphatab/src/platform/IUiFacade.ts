import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { IEventEmitter } from '@coderline/alphatab/EventEmitter';
import type { Score } from '@coderline/alphatab/model/Score';
import type { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IMouseEventArgs } from '@coderline/alphatab/platform/IMouseEventArgs';
import type { IScoreRenderer } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import type { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';

/**
 * This interface represents the UI abstraction between alphaTab and the corresponding UI framework being used.
 * @param <TSettings> The type of that holds the settings passed from the UI layer.
 * @public
 */
export interface IUiFacade<TSettings> {
    /**
     * Gets the root UI element that holds the whole alphaTab control.
     */
    readonly rootContainer: IContainer;

    /**
     * Gets a value indicating whether the UI framework supports worker based rendering.
     */
    readonly areWorkersSupported: boolean;

    /**
     * Gets or sets whether the UI is ready to render the music notation. On some platforms where pre-loading of assets is done asynchronously,
     * rendering might need to be deferred.
     */
    readonly canRender: boolean;

    /**
     * Gets the resize throttling in milliseconds. Then the music sheet is resized, the re-rendering is deferred until this timeout is reached.
     */
    readonly resizeThrottle: number;

    /**
     * Initializes the UI using the given alphaTab API and settings object.
     * @param api The alphaTab API wrapper responsible for UI interaction.
     * @param settings The settings object holding the settings from the UI layer.
     */
    initialize(api: AlphaTabApiBase<TSettings>, settings: TSettings): void;

    /**
     * Tells the UI layer to destroy the alphaTab controls and restore the initial state.
     */
    destroy(): void;

    /**
     * Creates the canvas element that wraps all individually rendered partials.
     * @returns The canvas element that wraps all individually rendered partials.
     */
    createCanvasElement(): IContainer;

    /**
     * Tells the UI layer to trigger an event with the given name and details.
     * @param container The element on which the event should be triggered.
     * @param eventName The event that should be triggered.
     * @param details The object holding the details about the event.
     * @param originalEvent The original event related to this custom event.
     */
    triggerEvent(container: IContainer, eventName: string, details: unknown, originalEvent?: IMouseEventArgs): void;

    /**
     * Tells the UI layer to do the initial rendering.
     */
    initialRender(): void;

    /**
     * Tells the UI layer to append the given render results to the UI. At this point
     * the partial result is not actually rendered yet, only the layouting process
     * completed.
     * @param renderResults The rendered partial that should be added to the UI. null indicates the rendering finished.
     */
    beginAppendRenderResults(renderResults: RenderFinishedEventArgs | null): void;

    /**
     * Tells the UI layer to update the given render results within the UI.
     * @param renderResults The rendered partial that should be updated within the UI.
     */
    beginUpdateRenderResults(renderResults: RenderFinishedEventArgs): void;

    /**
     * Tells the UI layer to create the worker renderer. This method is the UI layer supports worker rendering and worker rendering is not disabled via setting.
     * @returns
     */
    createWorkerRenderer(): IScoreRenderer;

    /**
     * Tells the UI layer to create the player of `PlayerMode.EnabledSynthesizer`, a player without media whose
     * synthesizer plays the song (on a worker or thread where the platform has one). The API applies its
     * synthesizer and media switches and volumes to the player after creation (`IAlphaSynth.isSynthesizerEnabled`
     * and related members). The built-in facades create it with `AlphaSynth.createWithPlatformOutput` (web) or
     * `AlphaSynth.createWithAudioDevice` (.NET, Android).
     * @returns
     */
    createWorkerPlayer(): IAlphaSynth | null;

    /**
     * Tells the UI layer to create a new audio exporter.
     * @param synth The currently active alphaSynth that might be used for synthesizing.
     * If the provided synthesizer is already an active player worker (created via {@link createWorkerPlayer}),
     * it can reuse the already initialized state.
     * @remarks
     * The API calls it only when no player exists (`PlayerMode.Disabled`, or a facade returning no player); a
     * player creates its exporters itself (`IAlphaSynth.createAudioExporter`).
     * @returns
     */
    createWorkerAudioExporter(synth: IAlphaSynth | null): IAudioExporterWorker;

    /**
     * Tells the UI layer to create a player which can play backing tracks
     * (`PlayerMode.EnabledBackingTrack` and `PlayerMode.EnabledBackingTrackWithSynthesizer`, which are presets of
     * the same player). The API keeps the player when the mode changes between the two and switches its
     * synthesizer and backing track with `IAlphaSynth.isSynthesizerEnabled` and `IAlphaSynth.isMediaEnabled`. The
     * built-in facades load the synthesizer's sound font when the player is ready or the synthesizer is enabled.
     * @returns
     */
    createBackingTrackPlayer(): IAlphaSynth | null;

    /**
     * Tells the UI layer to create a player which follows an external media source
     * (`PlayerMode.EnabledExternalMedia` and `PlayerMode.EnabledExternalMediaWithSynthesizer`, which are presets
     * of the same player). The media is controlled through the player's output, an `IExternalMediaSynthOutput`.
     * The API keeps the player when the mode changes between the two and switches its synthesizer and media with
     * `IAlphaSynth.isSynthesizerEnabled` and `IAlphaSynth.isMediaEnabled`. The built-in facades load the
     * synthesizer's sound font when the player is ready or the synthesizer is enabled.
     * @since 1.10.0
     * @returns
     */
    createExternalMediaPlayer(): IAlphaSynth | null;

    /**
     * Creates the cursor objects that are used to highlight the currently played beats and bars.
     * @returns
     */
    createCursors(): Cursors | null;

    /**
     * Destroys the cursor objects that are used to highlight the currently played beats and bars.
     */
    destroyCursors(): void;

    /**
     * Tells the UI layer to invoke the given action.
     * @param action
     */
    beginInvoke(action: () => void): void;

    /**
     * Creates a throttled/debounced version of the provided action.
     * @param action The action to call.
     * @param delay The delay to wait for additional call before actually executing.
     * @returns A function which executes the provided action after the given delay.
     * If multiple calls are made before the action is started, the already scheduled
     * action is cancelled and a new one is scheduled after the given delay.
     * If called endlessly, the action is never executed.
     *
     * Already executing actions will not be cancelled but will complete before another action executes.
     */
    throttle(action: () => void, delay: number): () => void;

    /**
     * Tells the UI layer to remove all highlights from highlighted music notation elements.
     */
    removeHighlights(): void;

    /**
     * Tells the UI layer to highlight the music notation elements with the given ID.
     * @param groupId The group id that identifies the elements to be highlighted.
     * @param masterBarIndex The index of the related masterbar of the highlighted group.
     */
    highlightElements(groupId: string, masterBarIndex: number): void;

    /**
     * Creates a new UI element that is used to display the selection rectangle.
     * @returns
     */
    createSelectionElement(): IContainer | null;

    /**
     * Gets the UI element that is used for scrolling during playback.
     * @returns
     */
    getScrollContainer(): IContainer;

    /**
     * Calculates the relative offset of a container to the scroll element.
     * @param scrollElement The parent scroll element to which the relative position is computed.
     * @param container The container element for which the relative position is calculated.
     * @returns
     */
    getOffset(scrollElement: IContainer | null, container: IContainer): Bounds;

    /**
     * Initiates a vertical scroll on the given element.
     * @param scrollElement The element on which the scrolling should happen.
     * @param offset The absolute scroll offset to which scrolling should happen.
     * @param speed How fast the scrolling from the current offset to the given one should happen in milliseconds.
     */
    scrollToY(scrollElement: IContainer, offset: number, speed: number): void;

    /**
     * Initiates a horizontal scroll on the given element.
     * @param scrollElement The element on which the scrolling should happen.
     * @param offset The absolute scroll offset to which scrolling should happen.
     * @param speed How fast the scrolling from the current offset to the given one should happen in milliseconds.
     */
    scrollToX(scrollElement: IContainer, offset: number, speed: number): void;

    /**
     * Stops any ongoing scrolling of the given element.
     * @param scrollElement The element which might be scrolling dynamically.
     */
    stopScrolling(scrollElement: IContainer): void;

    /**
     * Attempts a load of the score represented by the given data object.
     * @param data The data object to decode
     * @param success The action to call if the score was loaded
     * @param error The action to call if any error during loading ocurred.
     * @returns true if the data object is supported and a load was initiated, otherwise false
     */
    load(data: unknown, success: (score: Score) => void, error: (error: Error) => void): boolean;

    /**
     * Attempts a load of the score represented by the given data object.
     * @param data The data object to decode
     * @param append Whether to fully replace or append the data from the given soundfont.
     * @returns true if the data object is supported and a load was initiated, otherwise false
     */
    loadSoundFont(data: unknown, append: boolean): boolean;

    /**
     * Updates the overflows needed to ensure the smooth scrolling
     * can reach the "end" at the desired position.
     * @param canvasElement The canvas element.
     * @param offset The offset we need
     * @param isVertical Whether we have a vertical or horizontal overflow
     * @remarks
     * Without these overflows we might not have enough scroll space
     * and we cannot reach a "sticky cursor" behavior.
     */
    setCanvasOverflow(canvasElement: IContainer, overflow: number, isVertical: boolean): void;

    /**
     * This events is fired when the {@link canRender} property changes.
     */
    readonly canRenderChanged: IEventEmitter;

    /**
     * This event is fired when {@link rootContainer} became visible when it was invisible at the time rendering was initiated.
     */
    readonly rootContainerBecameVisible: IEventEmitter;
}

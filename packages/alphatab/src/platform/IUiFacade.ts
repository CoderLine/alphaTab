import type { IEventEmitter } from '@coderline/alphatab/EventEmitter';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * The UI services of an alphaTab API object, as `AlphaTabApiBase.uiFacade` provides them.
 * @remarks
 * Since 1.10 alphaTab creates the UI facade of its controls itself: custom implementations of this interface are
 * not supported. The remaining members are kept for code calling them. The scroll members (`getScrollContainer`,
 * `getOffset`, `scrollToX`, `scrollToY`, `stopScrolling`) are how a custom scroll handler scrolls in 1.x; 2.0
 * replaces them. The other members are deprecated.
 * @param <TSettings> The type of that holds the settings passed from the UI layer.
 * @public
 */
// biome-ignore lint/correctness/noUnusedVariables: the type parameter stays for the existing signatures using it
export interface IUiFacade<TSettings> {
    /**
     * Gets the root UI element that holds the whole alphaTab control.
     * @deprecated The same object as `AlphaTabApiBase.container`; both will be removed in 2.0.
     */
    readonly rootContainer: IContainer;

    /**
     * Gets a value indicating whether the UI framework supports worker based rendering.
     * @deprecated Part of the internal platform services; will be removed in 2.0.
     */
    readonly areWorkersSupported: boolean;

    /**
     * Gets or sets whether the UI is ready to render the music notation. On some platforms where pre-loading of assets is done asynchronously,
     * rendering might need to be deferred.
     * @deprecated Part of the internal platform services; will be removed in 2.0.
     */
    readonly canRender: boolean;

    /**
     * Gets the resize throttling in milliseconds. Then the music sheet is resized, the re-rendering is deferred until this timeout is reached.
     * @deprecated Part of the internal platform services; will be removed in 2.0.
     */
    readonly resizeThrottle: number;

    /**
     * Tells the UI layer to invoke the given action.
     * @param action
     * @deprecated Part of the internal platform services; will be removed in 2.0.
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
     * @deprecated Part of the internal platform services; will be removed in 2.0.
     */
    throttle(action: () => void, delay: number): () => void;

    /**
     * Gets the UI element that is used for scrolling during playback.
     * @returns
     * @remarks
     * This is how a custom scroll handler (`AlphaTabApiBase.customScrollHandler`) scrolls in 1.x; 2.0 replaces it.
     */
    getScrollContainer(): IContainer;

    /**
     * Calculates the relative offset of a container to the scroll element: the scroll position that shows the start of
     * the container at the start of the scroll element. The border of the scroll element is not part of the offset, and
     * the offset is 0 when both elements are the same.
     * @param scrollElement The parent scroll element to which the relative position is computed.
     * @param container The container element for which the relative position is calculated.
     * @returns
     * @remarks
     * This is how a custom scroll handler (`AlphaTabApiBase.customScrollHandler`) scrolls in 1.x; 2.0 replaces it.
     */
    getOffset(scrollElement: IContainer | null, container: IContainer): Bounds;

    /**
     * Initiates a vertical scroll on the given element.
     * @param scrollElement The element on which the scrolling should happen.
     * @param offset The absolute scroll offset to which scrolling should happen.
     * @param speed How fast the scrolling from the current offset to the given one should happen in milliseconds.
     * @remarks
     * This is how a custom scroll handler (`AlphaTabApiBase.customScrollHandler`) scrolls in 1.x; 2.0 replaces it.
     */
    scrollToY(scrollElement: IContainer, offset: number, speed: number): void;

    /**
     * Initiates a horizontal scroll on the given element.
     * @param scrollElement The element on which the scrolling should happen.
     * @param offset The absolute scroll offset to which scrolling should happen.
     * @param speed How fast the scrolling from the current offset to the given one should happen in milliseconds.
     * @remarks
     * This is how a custom scroll handler (`AlphaTabApiBase.customScrollHandler`) scrolls in 1.x; 2.0 replaces it.
     */
    scrollToX(scrollElement: IContainer, offset: number, speed: number): void;

    /**
     * Stops any ongoing scrolling of the given element.
     * @param scrollElement The element which might be scrolling dynamically.
     * @remarks
     * This is how a custom scroll handler (`AlphaTabApiBase.customScrollHandler`) scrolls in 1.x; 2.0 replaces it.
     */
    stopScrolling(scrollElement: IContainer): void;

    /**
     * This events is fired when the {@link canRender} property changes.
     * @deprecated Part of the internal platform services; will be removed in 2.0.
     */
    readonly canRenderChanged: IEventEmitter;

    /**
     * This event is fired when {@link rootContainer} became visible when it was invisible at the time rendering was initiated.
     * A listener registered while the container is visible is called at once.
     * @deprecated Will be removed in 2.0.
     */
    readonly rootContainerBecameVisible: IEventEmitter;
}

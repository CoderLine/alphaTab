import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';

/**
 * Converts rendered partials into the images a host draws.
 * @internal
 */
export interface IRenderImageAdapter {
    /**
     * Creates the image for a rendered partial, or `null` when the host cannot draw this kind of result. The API
     * object reports a `null` for a result with content through its `error` event.
     * Takes ownership of `result.renderResult`: it is disposed here unless it becomes the image.
     */
    create(result: RenderFinishedEventArgs): unknown | null;

    /**
     * Frees an image returned by {@link create} which is no longer drawn.
     */
    release(image: unknown): void;

    /**
     * The area (device pixels²) of images kept for placeholders that are not visible. 0 releases them at once.
     */
    readonly retentionBudget: number;
}

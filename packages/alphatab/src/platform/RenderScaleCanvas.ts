/**
 * A built-in canvas drawing raster images at the render scale of its renderer. Custom `ICanvas`
 * implementations do not receive the render scale.
 * @internal
 */
export abstract class RenderScaleCanvas {
    /**
     * The raster density the renderer sets next to `ICanvas.settings`; 0 or less renders at
     * `Environment.highDpiFactor`, read at `beginRender`.
     */
    public renderScale: number = 0;
}

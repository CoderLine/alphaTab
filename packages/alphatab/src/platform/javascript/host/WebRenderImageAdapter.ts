import type { IRenderImageAdapter } from '@coderline/alphatab/platform/hosted/IRenderImageAdapter';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';

/**
 * Turns rendered partials into the DOM nodes a placeholder shows: SVG markup is parsed, canvas elements are used
 * as they are.
 * @remarks
 * Images not shown are kept up to {@link viewportBudget} viewport areas; the viewport is the root of the
 * placeholder visibility observer.
 * @target web
 * @internal
 */
export class WebRenderImageAdapter implements IRenderImageAdapter {
    public static readonly viewportBudget: number = 2;

    private readonly _document: Document;
    private readonly _renderScale: () => number;
    private _viewportArea: number = 1920 * 1080;

    /**
     * @param renderScale The raster density the images are rendered at.
     */
    public constructor(document: Document, renderScale: () => number) {
        this._document = document;
        this._renderScale = renderScale;
    }

    /**
     * Device pixels², in the units the render surface measures retained images in.
     */
    public get retentionBudget(): number {
        const scale = this._renderScale();
        return WebRenderImageAdapter.viewportBudget * this._viewportArea * scale * scale;
    }

    /**
     * Sets the viewport size (CSS pixels) the retention budget derives from. Empty sizes are ignored.
     */
    public setViewport(width: number, height: number): void {
        if (width > 0 && height > 0) {
            this._viewportArea = width * height;
        }
    }

    /**
     * @returns The nodes to show (`Node[]`), or `null` for a result without SVG markup or DOM node.
     */
    public create(result: RenderFinishedEventArgs): unknown | null {
        const body: unknown = result.renderResult;
        if (typeof body === 'string') {
            const host = this._document.createElement('div');
            host.innerHTML = body;
            return Array.from(host.childNodes);
        }
        if (body !== null && typeof body === 'object' && 'nodeType' in body) {
            return [body as Node];
        }
        return null;
    }

    public release(_image: unknown): void {
        // DOM nodes are reclaimed once no placeholder holds them
    }
}

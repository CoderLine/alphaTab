import type { RenderSurfaceModel } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import type { WebRenderImageAdapter } from '@coderline/alphatab/platform/javascript/host/WebRenderImageAdapter';

/**
 * Reports the visibility of the placeholders to the render surface from an `IntersectionObserver`,
 * and sizes the retention budget of the image adapter from the observer's root bounds.
 * @remarks
 * Placeholders are observed only while the model renders lazily. Every layout of a placeholder observes it again,
 * so its current visibility is reported for the new result id.
 * Placeholders within half a viewport count as visible, so their images are ready before they scroll into view.
 * @target web
 * @internal
 */
export class WebVisibilityFeeder {
    private static readonly _thresholds: number[] = [0, 0.01, 1];

    private readonly _window: Window & typeof globalThis;
    private readonly _model: RenderSurfaceModel;
    private readonly _images: WebRenderImageAdapter;
    private _observer: IntersectionObserver | null = null;
    private _indexes: Map<Element, number> = new Map<Element, number>();

    public constructor(window: Window & typeof globalThis, model: RenderSurfaceModel, images: WebRenderImageAdapter) {
        this._window = window;
        this._model = model;
        this._images = images;
    }

    public observe(element: HTMLElement, index: number): void {
        if (!this._model.lazyLoading()) {
            return;
        }
        let observer = this._observer;
        if (observer === null) {
            observer = new this._window.IntersectionObserver(entries => this._onIntersection(entries), {
                threshold: WebVisibilityFeeder._thresholds,
                // unlike rootMargin it also applies to nested scroll containers
                scrollMargin: '50%'
            });
            this._observer = observer;
        } else {
            observer.unobserve(element);
        }
        this._indexes.set(element, index);
        observer.observe(element);
    }

    public unobserve(element: HTMLElement): void {
        if (this._indexes.delete(element)) {
            this._observer!.unobserve(element);
        }
    }

    public disconnect(): void {
        this._observer?.disconnect();
        this._observer = null;
        this._indexes.clear();
    }

    private _onIntersection(entries: IntersectionObserverEntry[]): void {
        const model = this._model;
        for (const e of entries) {
            const index = this._indexes.get(e.target);
            if (index === undefined || index >= model.count) {
                continue;
            }
            const rootBounds = e.rootBounds;
            if (rootBounds) {
                this._images.setViewport(rootBounds.width, rootBounds.height);
            }
            model.setVisibleAt(index, e.isIntersecting);
        }
    }
}

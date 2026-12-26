import type { IHostRoot } from '@coderline/alphatab/platform/hosted/IHostRoot';

/**
 * The alphaTab element as the layout box of the web host (CSS pixels).
 * @remarks
 * Size changes are reported from a `ResizeObserver`. An element seen without a layout box (e.g. `display: none`)
 * counts as visible again only once it intersects the viewport, so a hidden element shown outside of the viewport
 * stays invisible until it is scrolled into view.
 * @target web
 * @internal
 */
export class WebHostRoot implements IHostRoot {
    private static readonly _thresholds: number[] = [0, 0.01, 1];

    public readonly element: HTMLElement;
    private readonly _window: Window & typeof globalThis;
    private readonly _changed: () => void;
    private _resizeObserver: ResizeObserver | null = null;
    private _intersectionObserver: IntersectionObserver | null = null;
    private _awaitsIntersection: boolean = false;
    private _width: number = 0;
    private _border: number = 0;

    /**
     * @param changed Called when the size or the visibility of the element changed.
     */
    public constructor(element: HTMLElement, window: Window & typeof globalThis, changed: () => void) {
        this.element = element;
        this._window = window;
        this._changed = changed;
    }

    public get width(): number {
        // the observer has no size for an inline element (e.g. a custom element without `display`)
        return this.element.clientWidth === 0 ? Math.max(0, this.element.offsetWidth - this._border) : this._width;
    }

    public get height(): number {
        return this.element.offsetHeight;
    }

    public get isVisible(): boolean {
        return this._hasLayoutBox() && !this._awaitsIntersection;
    }

    public start(): void {
        this.stop();
        const element = this.element;
        this._awaitsIntersection = !this._hasLayoutBox();
        // the first report of the observer comes after the start of the first render
        const style = this._window.getComputedStyle(element);
        const padding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
        this._border = Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth) || 0;
        this._width = Math.max(0, element.offsetWidth - this._border - padding) || 0;
        this._resizeObserver = new this._window.ResizeObserver(entries => {
            // the element's own scroll bar is no resize, the layout could switch it on and off without end
            const scrollBar = element.offsetWidth - element.clientWidth - this._border;
            const width = entries[0].contentRect.width + scrollBar;
            // the first size is based on whole pixels, less than one pixel is no resize
            if (Math.abs(width - this._width) >= 1) {
                this._width = width;
            }
            if (!this._hasLayoutBox()) {
                this._awaitsIntersection = true;
            }
            this._changed();
        });
        this._resizeObserver.observe(element);

        const intersectionObserver = new this._window.IntersectionObserver(
            entries => {
                for (const e of entries) {
                    if (e.isIntersecting && this._awaitsIntersection) {
                        this._awaitsIntersection = false;
                        this._changed();
                        return;
                    }
                }
            },
            { threshold: WebHostRoot._thresholds }
        );
        this._intersectionObserver = intersectionObserver;
        intersectionObserver.observe(element);
    }

    public stop(): void {
        this._resizeObserver?.disconnect();
        this._resizeObserver = null;
        this._intersectionObserver?.disconnect();
        this._intersectionObserver = null;
    }

    private _hasLayoutBox(): boolean {
        const element = this.element;
        return !!element.offsetWidth || !!element.offsetHeight || !!element.getClientRects().length;
    }
}

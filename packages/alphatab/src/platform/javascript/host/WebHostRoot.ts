import type { IHostRoot } from '@coderline/alphatab/platform/hosted/IHostRoot';

/**
 * The alphaTab element as the layout box of the web host (CSS pixels).
 * @remarks
 * Changes are reported from a `ResizeObserver`, and from an `IntersectionObserver` the first time the element
 * intersects the viewport after {@link start}, the moment a hidden element became visible.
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

    /**
     * @param changed Called when the size or the visibility of the element changed.
     */
    public constructor(element: HTMLElement, window: Window & typeof globalThis, changed: () => void) {
        this.element = element;
        this._window = window;
        this._changed = changed;
    }

    public get width(): number {
        return this.element.offsetWidth;
    }

    public get height(): number {
        return this.element.offsetHeight;
    }

    public get isVisible(): boolean {
        const element = this.element;
        return !!element.offsetWidth || !!element.offsetHeight || !!element.getClientRects().length;
    }

    public start(): void {
        this.stop();
        const element = this.element;
        this._resizeObserver = new this._window.ResizeObserver(() => this._changed());
        this._resizeObserver.observe(element);

        const intersectionObserver = new this._window.IntersectionObserver(
            entries => {
                for (const e of entries) {
                    if (e.isIntersecting) {
                        intersectionObserver.unobserve(element);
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
}

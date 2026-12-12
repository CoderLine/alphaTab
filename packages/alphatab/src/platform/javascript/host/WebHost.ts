import type { PlayerSettings } from '@coderline/alphatab/PlayerSettings';
import type { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { RenderSurfaceChange } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import { WebCursorPainter } from '@coderline/alphatab/platform/javascript/host/WebCursorPainter';
import { WebHostRoot } from '@coderline/alphatab/platform/javascript/host/WebHostRoot';
import { WebPointerInput } from '@coderline/alphatab/platform/javascript/host/WebPointerInput';
import { WebRenderImageAdapter } from '@coderline/alphatab/platform/javascript/host/WebRenderImageAdapter';
import { WebScrollPort } from '@coderline/alphatab/platform/javascript/host/WebScrollPort';
import { WebSurfacePainter } from '@coderline/alphatab/platform/javascript/host/WebSurfacePainter';
import { WebVisibilityFeeder } from '@coderline/alphatab/platform/javascript/host/WebVisibilityFeeder';

/**
 * Displays an {@link AlphaTabSurface} in the DOM of an alphaTab element: placeholders in `.at-surface`, cursors in
 * `.at-cursors`, scrolling through `player.scrollElement` and mouse input on the surface element.
 * @remarks
 * The `.at-surface` element is created and appended to the alphaTab element on construction. Every global
 * (observers, animation frames, media queries, device pixel ratio) is taken from the element's window, so a host in
 * another window (e.g. the print popup) uses that window's. The host attaches with the window's device pixel ratio
 * as render scale and attaches again when it changes; coordinates are CSS pixels (coordinate scale 1).
 * @target web
 * @internal
 */
export class WebHost {
    public readonly rootElement: HTMLElement;
    public readonly surfaceElement: HTMLElement;
    public readonly root: WebHostRoot;
    public readonly port: WebScrollPort;
    public readonly images: WebRenderImageAdapter;
    public readonly painter: WebSurfacePainter;
    public readonly cursors: WebCursorPainter;

    private readonly _window: Window & typeof globalThis;
    private readonly _input: WebPointerInput;
    private _surface: AlphaTabSurface | null = null;
    private _feeder: WebVisibilityFeeder | null = null;
    private _renderScaleQuery: MediaQueryList | null = null;
    private _unsubscribeLayout: (() => void) | null = null;

    /**
     * Called after another host took the surface or the API object was destroyed; this host stopped by then.
     */
    public onDetached: (() => void) | null = null;

    /**
     * @param surfaceClassName The class of the music font added to `.at-surface` (`at` plus the font suffix).
     * @param player The current player settings.
     */
    public constructor(rootElement: HTMLElement, surfaceClassName: string, player: () => PlayerSettings) {
        this.rootElement = rootElement;
        this._window = rootElement.ownerDocument.defaultView as Window & typeof globalThis;

        const surfaceElement = rootElement.ownerDocument.createElement('div');
        surfaceElement.classList.add('at-surface', surfaceClassName);
        surfaceElement.style.fontSize = '0';
        surfaceElement.style.overflow = 'hidden';
        surfaceElement.style.lineHeight = '0';
        surfaceElement.style.position = 'relative';
        rootElement.appendChild(surfaceElement);
        this.surfaceElement = surfaceElement;

        this.root = new WebHostRoot(rootElement, this._window, () => {
            this.port.invalidateOffset();
            this._surface?.rootChanged();
        });
        this.port = new WebScrollPort(rootElement, this._window, player, () => this._surface?.viewportChanged());
        this.images = new WebRenderImageAdapter(rootElement.ownerDocument, () => this._surface?.renderScale ?? 1);
        this.painter = new WebSurfacePainter(surfaceElement);
        this.cursors = new WebCursorPainter(rootElement);
        this._input = new WebPointerInput(surfaceElement);
    }

    public get isAttached(): boolean {
        return this._surface !== null;
    }

    /**
     * The window whose globals this host uses.
     */
    public get window(): Window & typeof globalThis {
        return this._window;
    }

    /**
     * Attaches to `surface`, which reports placeholder visibility from this host from now on.
     */
    public attach(surface: AlphaTabSurface): void {
        if (this._surface === surface) {
            return;
        }
        this.detach();
        this._surface = surface;
        surface.useViewportVisibility = false;

        const feeder = new WebVisibilityFeeder(this._window, surface.renderSurface, this.images);
        this._feeder = feeder;
        this.painter.placeholderLaidOut = (element, index) => feeder.observe(element, index);
        this.painter.placeholderRemoved = element => feeder.unobserve(element);
        this.painter.attach(surface.renderSurface);
        this._unsubscribeLayout = surface.renderSurface.addChangeListener(change => {
            if (change === RenderSurfaceChange.LayoutFinished) {
                this._layoutFinished();
            }
        });
        this.cursors.attach(surface.cursors);
        this._input.attach(surface);
        this.root.start();
        this.port.start();

        this._attachSurface();
    }

    /**
     * Detaches from the surface: its images are released, the layout and the elements stay.
     */
    public detach(): void {
        const surface = this._surface;
        if (surface === null) {
            return;
        }
        surface.detach(this.port);
        surface.useViewportVisibility = true;
        this._stop();
    }

    /**
     * Applies the size of the finished layout to `.at-surface` and `.at-cursors`. The API object finishes the layout
     * after the app's `renderFinished` handlers ran, as the DOM timing has it.
     */
    private _layoutFinished(): void {
        const surface = this._surface;
        if (surface === null) {
            return;
        }
        this.painter.layoutFinished();
        const model = surface.renderSurface;
        this.cursors.setSize(model.totalWidth * model.coordinateScale, model.totalHeight * model.coordinateScale);
    }

    private _attachSurface(): void {
        const surface = this._surface!;
        const renderScale = this._window.devicePixelRatio;
        this._watchRenderScale(renderScale);
        surface.attach(this.root, this.port, this.images, renderScale, 1, this._onSurfaceDetached);
    }

    private readonly _onSurfaceDetached = () => {
        this._stop();
        this.onDetached?.();
    };

    /**
     * Each resolution query matches one ratio, so it is replaced after every change.
     */
    private _watchRenderScale(renderScale: number): void {
        this._unwatchRenderScale();
        if (typeof this._window.matchMedia !== 'function') {
            return;
        }
        const query = this._window.matchMedia(`(resolution: ${renderScale}dppx)`);
        query.addEventListener('change', this._onRenderScaleChanged);
        this._renderScaleQuery = query;
    }

    private _unwatchRenderScale(): void {
        this._renderScaleQuery?.removeEventListener('change', this._onRenderScaleChanged);
        this._renderScaleQuery = null;
    }

    private readonly _onRenderScaleChanged = () => {
        if (this._surface !== null) {
            this._attachSurface();
        }
    };

    private _stop(): void {
        if (this._surface === null) {
            return;
        }
        this._unwatchRenderScale();
        this._input.detach();
        this.port.stop();
        this.root.stop();
        this.cursors.detach();
        this._unsubscribeLayout?.();
        this._unsubscribeLayout = null;
        this.painter.detach();
        this.painter.placeholderLaidOut = () => {};
        this.painter.placeholderRemoved = () => {};
        this._feeder?.disconnect();
        this._feeder = null;
        this._surface = null;
    }
}

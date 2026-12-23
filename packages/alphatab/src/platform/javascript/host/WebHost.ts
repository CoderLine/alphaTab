import type { PlayerSettings } from '@coderline/alphatab/PlayerSettings';
import type { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { RenderSurfaceChange } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import { SurfaceConnection } from '@coderline/alphatab/platform/hosted/SurfaceConnection';
import { WebCursorPainter } from '@coderline/alphatab/platform/javascript/host/WebCursorPainter';
import { WebHostRoot } from '@coderline/alphatab/platform/javascript/host/WebHostRoot';
import { WebPointerInput } from '@coderline/alphatab/platform/javascript/host/WebPointerInput';
import { WebRenderImageAdapter } from '@coderline/alphatab/platform/javascript/host/WebRenderImageAdapter';
import { WebScrollPort } from '@coderline/alphatab/platform/javascript/host/WebScrollPort';
import { WebSurfacePainter } from '@coderline/alphatab/platform/javascript/host/WebSurfacePainter';
import { WebVisibilityFeeder } from '@coderline/alphatab/platform/javascript/host/WebVisibilityFeeder';

/**
 * Displays an {@link AlphaTabSurface} in the DOM of an alphaTab element: placeholders in `.at-surface`, cursors in
 * `.at-cursors`, scrolling through `player.scrollElement` and pointer input on the surface element. Everything goes
 * through its {@link SurfaceConnection}; the placeholder visibility comes from its own observers.
 * @remarks
 * The `.at-surface` element is created and appended to the alphaTab element on construction. Every global
 * (observers, animation frames, media queries, device pixel ratio) is taken from the element's window, so a host in
 * another window (e.g. the print popup) uses that window's. The host attaches with the window's device pixel ratio
 * as render scale and attaches again when it changes; port units are CSS pixels (coordinate scale 1).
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
    private readonly _fitsWidth: () => boolean;
    private readonly _input: WebPointerInput;
    private readonly _connection: SurfaceConnection;
    private _feeder: WebVisibilityFeeder | null = null;
    private _renderScaleQuery: MediaQueryList | null = null;

    /**
     * @param surfaceClassName The class of the music font added to `.at-surface` (`at` plus the font suffix).
     * @param player The current player settings.
     * @param fitsWidth Whether the current layout fits the width of the root.
     */
    public constructor(
        rootElement: HTMLElement,
        surfaceClassName: string,
        player: () => PlayerSettings,
        fitsWidth: () => boolean
    ) {
        this.rootElement = rootElement;
        this._fitsWidth = fitsWidth;
        this._window = rootElement.ownerDocument.defaultView as Window & typeof globalThis;

        const surfaceElement = rootElement.ownerDocument.createElement('div');
        surfaceElement.classList.add('at-surface', surfaceClassName);
        surfaceElement.style.fontSize = '0';
        surfaceElement.style.overflow = 'hidden';
        surfaceElement.style.lineHeight = '0';
        surfaceElement.style.position = 'relative';
        rootElement.appendChild(surfaceElement);
        this.surfaceElement = surfaceElement;

        this.root = new WebHostRoot(rootElement, this._window, () => this._connection.rootChanged());
        this.port = new WebScrollPort(rootElement, this._window, player, () => this._connection.viewportChanged());
        this.images = new WebRenderImageAdapter(
            rootElement.ownerDocument,
            () => this._connection.surface?.renderScale ?? 1
        );
        const painter = new WebSurfacePainter(surfaceElement);
        const cursors = new WebCursorPainter(rootElement);
        this.painter = painter;
        this.cursors = cursors;

        const connection = new SurfaceConnection(this.port, this.images, this.root);
        connection.useViewportVisibility = false;
        connection.retentionBudget = () => this.images.retentionBudget;
        connection.connected = () => {
            const surface = connection.surface!;
            painter.attach(surface.renderSurface);
            cursors.attach(surface.cursors);
        };
        connection.contentChanged = (change, index) => {
            painter.changed(change, index);
            if (change === RenderSurfaceChange.LayoutFinished) {
                this._layoutFinished();
            }
        };
        connection.cursorsChanged = change => cursors.changed(change);
        connection.highlighted = (index, groupId) => painter.highlight(index, groupId);
        connection.highlightsCleared = () => painter.clearHighlights();
        connection.disconnected = () => this._stop();
        this._connection = connection;
        this._input = new WebPointerInput(surfaceElement, connection, this.port, this._window, player);
    }

    public get isAttached(): boolean {
        return this._connection.surface !== null;
    }

    /**
     * The window whose globals this host uses.
     */
    public get window(): Window & typeof globalThis {
        return this._window;
    }

    /**
     * Attaches to `surface`. Does nothing for a destroyed API object.
     */
    public attach(surface: AlphaTabSurface): void {
        if (this._connection.surface === surface || surface.isDestroyed) {
            return;
        }
        this.detach();

        const feeder = new WebVisibilityFeeder(this._window, surface.renderSurface, this.images);
        this._feeder = feeder;
        this.painter.placeholderLaidOut = (element, index) => feeder.observe(element, index);
        this.painter.placeholderRemoved = element => feeder.unobserve(element);
        this._input.attach();
        this.root.start();
        this.port.start();

        const renderScale = this._window.devicePixelRatio;
        this._watchRenderScale(renderScale);
        this._connection.connect(surface, renderScale);
    }

    /**
     * Detaches from the surface: its images are released, the layout and the elements stay.
     */
    public detach(): void {
        this._connection.disconnect();
    }

    /**
     * Applies the size of the finished layout to `.at-surface` and `.at-cursors`. The API object finishes the layout
     * after the app's `renderFinished` handlers ran, as the DOM timing has it.
     */
    private _layoutFinished(): void {
        const surface = this._connection.surface!;
        this.painter.layoutFinished(this._fitsWidth());
        const model = surface.renderSurface;
        this.cursors.setSize(model.totalWidth * model.coordinateScale, model.totalHeight * model.coordinateScale);
    }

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
        const renderScale = this._window.devicePixelRatio;
        this._watchRenderScale(renderScale);
        this._connection.rescale(renderScale);
    };

    /**
     * Stops showing the surface once the connection ended; the elements stay.
     */
    private _stop(): void {
        this._unwatchRenderScale();
        this._input.detach();
        this.port.stop();
        this.root.stop();
        this.cursors.detach();
        this.painter.detach();
        this.painter.placeholderLaidOut = () => {};
        this.painter.placeholderRemoved = () => {};
        this._feeder?.disconnect();
        this._feeder = null;
    }
}

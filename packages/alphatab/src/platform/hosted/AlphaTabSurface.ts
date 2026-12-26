import { EventEmitter, EventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { CursorModel } from '@coderline/alphatab/platform/hosted/CursorModel';
import type { IHostRoot } from '@coderline/alphatab/platform/hosted/IHostRoot';
import type { IScrollPort } from '@coderline/alphatab/platform/hosted/IScrollPort';
import { RenderSurfaceChange, RenderSurfaceModel } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import type { SurfaceConnection } from '@coderline/alphatab/platform/hosted/SurfaceConnection';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * A pointer event of the attached host at a score position in alphaTab units.
 * @internal
 */
export class SurfacePointerEventArgs {
    private _defaultPrevented: boolean = false;

    /**
     * The x position relative to the score, in alphaTab units.
     */
    public readonly x: number;

    /**
     * The y position relative to the score, in alphaTab units.
     */
    public readonly y: number;

    /**
     * The platform event the host received, if any.
     */
    public readonly nativeEvent: unknown;

    /**
     * Whether a release can be a click: the gesture was neither cancelled nor started by holding.
     */
    public readonly canClick: boolean;

    public constructor(x: number, y: number, nativeEvent: unknown, canClick: boolean) {
        this.x = x;
        this.y = y;
        this.nativeEvent = nativeEvent;
        this.canClick = canClick;
    }

    /**
     * Whether a handler took the gesture.
     */
    public get defaultPrevented(): boolean {
        return this._defaultPrevented;
    }

    public preventDefault(): void {
        this._defaultPrevented = true;
    }
}

/**
 * The part of an API object a host displays: the models to draw, the attachment of the host and its input.
 * @remarks
 * An API object outlives its hosts. Hosts attach through their {@link SurfaceConnection}, which identifies them. One
 * host is attached at a time and the last one wins: attaching another host releases the images of the previous one
 * through its adapter and tells its connection. While no host is attached the last root size is kept, the surface is
 * not visible and render results are discarded.
 *
 * Port units are converted with `coordinateScale` (port units per alphaTab unit). All members are used on the UI
 * thread.
 * @internal
 */
export class AlphaTabSurface {
    private _connection: SurfaceConnection | null = null;
    private _root: IHostRoot | null = null;
    private _port: IScrollPort | null = null;
    private _renderScale: number = 1;
    private _coordinateScale: number = 1;
    private _rootWidth: number = 0;
    private _rootHeight: number = 0;
    private _viewportWidth: number = 0;
    private _viewportHeight: number = 0;
    private _visibleWaits: (() => void)[] = [];
    private _pendingRequests: string[] = [];
    private _isFlushScheduled: boolean = false;
    private _isDestroyed: boolean = false;
    private _useViewportVisibility: boolean = true;

    public readonly renderSurface: RenderSurfaceModel;
    public readonly cursors: CursorModel;

    /**
     * Fired when the root size in alphaTab units changed.
     */
    public readonly rootResized: EventEmitter = new EventEmitter();

    /**
     * Fired when the viewport size in alphaTab units changed.
     */
    public readonly viewportResized: EventEmitter = new EventEmitter();

    /**
     * Fired when an attach changed {@link renderScale}. The shown images are stale from then on and are not
     * requested again by the surface.
     */
    public readonly renderScaleChanged: EventEmitter = new EventEmitter();

    public readonly pointerPressed: EventEmitterOfT<SurfacePointerEventArgs> =
        new EventEmitterOfT<SurfacePointerEventArgs>();
    public readonly pointerMoved: EventEmitterOfT<SurfacePointerEventArgs> =
        new EventEmitterOfT<SurfacePointerEventArgs>();
    public readonly pointerReleased: EventEmitterOfT<SurfacePointerEventArgs> =
        new EventEmitterOfT<SurfacePointerEventArgs>();

    /**
     * Renders the partial with the given result id (`renderer.renderResult`).
     */
    public requestRenderResult: (resultId: string) => void = (_resultId: string) => {};

    /**
     * Schedules the flush of the render requests collected in one turn; `null` forwards each request at once.
     */
    public requestScheduler: ((flush: () => void) => void) | null = null;

    /** The hold time in milliseconds on platforms without a touch-and-hold time of their own. */
    public static readonly defaultTouchHoldTime: number = 500;

    /** The distance a finger or pen may move and still count as resting, on platforms without one of their own. */
    public static readonly touchSlop: number = 10;

    /**
     * The time in milliseconds a finger or pen rests before dragging selects: `player.touchHoldTimeInMilliseconds`, or
     * the given time of the platform. Hosts read it when the finger or pen touches.
     */
    public touchHoldTime: (platformTime: number) => number = (platformTime: number) => platformTime;

    /**
     * @param clock The monotonic time in milliseconds.
     * @param discardRenderResult Disposes a raw render result which is not converted into an image.
     */
    public constructor(clock: () => number, discardRenderResult: (result: RenderFinishedEventArgs) => void) {
        this.renderSurface = new RenderSurfaceModel(discardRenderResult);
        this.cursors = new CursorModel(clock);
        this.renderSurface.requestRender = resultId => this._queueRequest(resultId);
        this.renderSurface.retentionBudget = () => {
            const connection = this._connection;
            return connection === null ? 0 : connection.retentionBudget();
        };
        this.renderSurface.addChangeListener((change, index) => {
            if (change === RenderSurfaceChange.Added) {
                const area = this._renderArea();
                if (area !== null) {
                    this._feedVisibility(index, area);
                }
            }
        });
    }

    public get isAttached(): boolean {
        return this._connection !== null;
    }

    /**
     * Whether the API object was destroyed; nothing attaches any more.
     */
    public get isDestroyed(): boolean {
        return this._isDestroyed;
    }

    /**
     * Whether a host is attached and its root is visible.
     */
    public get isVisible(): boolean {
        const root = this._root;
        return root !== null && root.isVisible;
    }

    /**
     * The width of the root in alphaTab units; the last known value while no host is attached.
     */
    public get rootWidth(): number {
        return this._rootWidth;
    }

    /**
     * The height of the root in alphaTab units; the last known value while no host is attached.
     */
    public get rootHeight(): number {
        return this._rootHeight;
    }

    /**
     * The raster density the attached host draws images at.
     */
    public get renderScale(): number {
        return this._renderScale;
    }

    /**
     * Port units per alphaTab unit of the attached host.
     */
    public get coordinateScale(): number {
        return this._coordinateScale;
    }

    public get scrollLeft(): number {
        const port = this._port;
        return port === null ? 0 : port.scrollX / this._coordinateScale;
    }

    public get scrollTop(): number {
        const port = this._port;
        return port === null ? 0 : port.scrollY / this._coordinateScale;
    }

    public get viewportWidth(): number {
        const port = this._port;
        return port === null ? 0 : port.viewportWidth / this._coordinateScale;
    }

    public get viewportHeight(): number {
        const port = this._port;
        return port === null ? 0 : port.viewportHeight / this._coordinateScale;
    }

    public get contentLeft(): number {
        const port = this._port;
        return port === null ? 0 : port.contentLeft / this._coordinateScale;
    }

    public get contentTop(): number {
        const port = this._port;
        return port === null ? 0 : port.contentTop / this._coordinateScale;
    }

    /**
     * Attaches the host of `connection` (use {@link SurfaceConnection.connect}) with the coordinate scale of its port
     * and its viewport visibility setting. Attaching the attached connection again applies new scales without
     * releasing images, unless its image adapter changed.
     * @param renderScale The raster density the host draws images at.
     * @returns false if the API object is destroyed; nothing is attached then.
     */
    public attach(connection: SurfaceConnection, renderScale: number): boolean {
        if (this._isDestroyed) {
            return false;
        }
        if (this._connection !== null && this._connection !== connection) {
            this._detachCurrent(true);
        }
        this._connection = connection;
        this._root = connection.root;
        this._port = connection.port;
        this._useViewportVisibility = connection.useViewportVisibility;
        this.renderSurface.setImageAdapter(connection.images);

        const coordinateScale = connection.port.coordinateScale;
        this._coordinateScale = coordinateScale;
        this.renderSurface.setCoordinateScale(coordinateScale);
        this.cursors.setCoordinateScale(coordinateScale);
        if (renderScale !== this._renderScale) {
            this._renderScale = renderScale;
            this.renderSurface.setRenderScale(renderScale);
            this.renderScaleChanged.trigger();
        }
        this.viewportChanged();
        return true;
    }

    /**
     * Detaches the host of `connection`: stops its scrolling and releases its images; the layout is kept. Does
     * nothing when another host took the surface in the meantime.
     */
    public detach(connection: SurfaceConnection): void {
        if (this._connection !== null && this._connection === connection) {
            this._detachCurrent(false);
        }
    }

    /**
     * Tells the surface that the size or visibility of the root changed (see {@link SurfaceConnection.rootChanged}).
     */
    public rootChanged(): void {
        const root = this._root;
        if (root === null) {
            return;
        }
        const width = root.width / this._coordinateScale;
        const height = root.height / this._coordinateScale;
        if (width !== this._rootWidth || height !== this._rootHeight) {
            this._rootWidth = width;
            this._rootHeight = height;
            this.rootResized.trigger();
        }
        if (root.isVisible && this._visibleWaits.length > 0) {
            const waits = this._visibleWaits;
            this._visibleWaits = [];
            for (const w of waits) {
                w();
            }
        }
    }

    /**
     * Tells the surface that the root, the viewport size or the scroll offsets of the attached host changed (see
     * {@link SurfaceConnection.viewportChanged}). A 0×0 viewport changes no visibility.
     */
    public viewportChanged(): void {
        this.rootChanged();
        const width = this.viewportWidth;
        const height = this.viewportHeight;
        if (width !== this._viewportWidth || height !== this._viewportHeight) {
            this._viewportWidth = width;
            this._viewportHeight = height;
            this.viewportResized.trigger();
        }
        const area = this._renderArea();
        if (area === null) {
            return;
        }
        for (let i = 0; i < this.renderSurface.count; i++) {
            this._feedVisibility(i, area);
        }
    }

    /**
     * Calls `action` now if the surface is visible, otherwise once when it becomes visible. The same action is
     * pending at most once.
     * @returns A function cancelling the wait.
     */
    public whenVisible(action: () => void): () => void {
        const cancel = () => {
            this._visibleWaits = this._visibleWaits.filter(w => w !== action);
        };
        if (this.isVisible) {
            action();
            return cancel;
        }
        for (const pending of this._visibleWaits) {
            if (pending === action) {
                return cancel;
            }
        }
        this._visibleWaits.push(action);
        return cancel;
    }

    /**
     * A pointer went down at the given score position (port units). Hosts use {@link SurfaceConnection.pointerDown},
     * which tracks the gesture.
     * @returns Whether a handler took the gesture, so the host prevents its default.
     */
    public pointerDown(x: number, y: number, nativeEvent: unknown = null): boolean {
        const args = this._pointerArgs(x, y, nativeEvent, false);
        this.pointerPressed.trigger(args);
        return args.defaultPrevented;
    }

    /**
     * The pointer of the current gesture moved to the given score position (port units).
     */
    public pointerMove(x: number, y: number, nativeEvent: unknown = null): void {
        this.pointerMoved.trigger(this._pointerArgs(x, y, nativeEvent, false));
    }

    /**
     * The pointer of the current gesture went up at the given score position (port units).
     * @param canClick See {@link SurfacePointerEventArgs.canClick}.
     * @returns Whether a handler took the gesture, so the host prevents its default.
     */
    public pointerUp(x: number, y: number, nativeEvent: unknown = null, canClick: boolean = true): boolean {
        const args = this._pointerArgs(x, y, nativeEvent, canClick);
        this.pointerReleased.trigger(args);
        return args.defaultPrevented;
    }

    /**
     * Scrolls the port horizontally to `offset` (alphaTab units) over `speed` milliseconds; 0 or less scrolls
     * immediately.
     */
    public scrollToX(offset: number, speed: number): void {
        const port = this._port;
        if (port !== null) {
            port.scrollToX(offset * this._coordinateScale, AlphaTabSurface._scrollDuration(speed));
        }
    }

    /**
     * Scrolls the port vertically to `offset` (alphaTab units), see {@link scrollToX}.
     */
    public scrollToY(offset: number, speed: number): void {
        const port = this._port;
        if (port !== null) {
            port.scrollToY(offset * this._coordinateScale, AlphaTabSurface._scrollDuration(speed));
        }
    }

    public stopScrolling(): void {
        const port = this._port;
        if (port !== null) {
            port.stopScrolling();
        }
    }

    /**
     * Detaches the host, telling its connection, and clears the models; later results are discarded.
     */
    public destroy(): void {
        if (this._connection !== null) {
            this._detachCurrent(true);
        }
        this.renderSurface.destroy();
        this._visibleWaits = [];
        this._pendingRequests = [];
        this._isDestroyed = true;
    }

    private _detachCurrent(notify: boolean): void {
        const connection = this._connection!;
        connection.port.stopScrolling();
        this.renderSurface.setImageAdapter(null);
        this._connection = null;
        this._port = null;
        this._root = null;
        if (notify) {
            connection.surfaceLost();
        }
    }

    /**
     * The area whose placeholders are visible, in alphaTab units, or `null` without a laid out viewport.
     */
    private _renderArea(): Bounds | null {
        const port = this._port;
        if (!this._useViewportVisibility || port === null || port.viewportWidth <= 0 || port.viewportHeight <= 0) {
            return null;
        }
        const s = this._coordinateScale;
        const width = port.viewportWidth / s;
        const height = port.viewportHeight / s;
        const left = (port.scrollX - port.contentLeft) / s;
        const top = (port.scrollY - port.contentTop) / s;
        return new Bounds(left - width, top - height, width * 3, height * 3);
    }

    private _feedVisibility(index: number, area: Bounds): void {
        const model = this.renderSurface;
        model.setVisibleAt(index, model.intersects(index, area.x, area.y, area.x + area.w, area.y + area.h));
    }

    private _pointerArgs(x: number, y: number, nativeEvent: unknown, canClick: boolean): SurfacePointerEventArgs {
        return new SurfacePointerEventArgs(x / this._coordinateScale, y / this._coordinateScale, nativeEvent, canClick);
    }

    private _queueRequest(resultId: string): void {
        const scheduler = this.requestScheduler;
        if (scheduler === null) {
            this.requestRenderResult(resultId);
            return;
        }
        this._pendingRequests.push(resultId);
        if (!this._isFlushScheduled) {
            this._isFlushScheduled = true;
            scheduler(() => this._flushRequests());
        }
    }

    private _flushRequests(): void {
        this._isFlushScheduled = false;
        const ids = this._pendingRequests;
        this._pendingRequests = [];
        for (const id of ids) {
            if (this.renderSurface.isRenderRequested(id)) {
                this.requestRenderResult(id);
            }
        }
    }

    private static _scrollDuration(speed: number): number {
        return Math.max(speed, 0);
    }
}

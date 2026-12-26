import type { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import type { CursorModelChange } from '@coderline/alphatab/platform/hosted/CursorModel';
import type { IHostRoot } from '@coderline/alphatab/platform/hosted/IHostRoot';
import type { IRenderImageAdapter } from '@coderline/alphatab/platform/hosted/IRenderImageAdapter';
import type { IScrollPort } from '@coderline/alphatab/platform/hosted/IScrollPort';
import type {
    IRenderSurfaceHighlightListener,
    RenderSurfaceChange
} from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';

/**
 * The viewport of a port as the layout box of a host without its own root.
 * @internal
 */
class ViewportHostRoot implements IHostRoot {
    private readonly _port: IScrollPort;

    public constructor(port: IScrollPort) {
        this._port = port;
    }

    public get width(): number {
        return this._port.viewportWidth;
    }

    public get height(): number {
        return this._port.viewportHeight;
    }

    public get isVisible(): boolean {
        return this._port.viewportWidth > 0;
    }
}

/**
 * The attachment of one host to the surface of an API object, and the only part of it the host talks to: it
 * attaches the root, the port and the images of the host, forwards the changes of the models, the size changes and
 * the pointer input while attached, and tells the host once it no longer shows the surface.
 * @remarks
 * The surface identifies its host by this object, so two hosts sharing a port (e.g. two composables showing one
 * state) still take the surface from each other. A connection shows one surface at a time; connecting another
 * surface disconnects the shown one first.
 *
 * Positions are port units; the port converts them with its {@link IScrollPort.coordinateScale}. A pointer gesture
 * starts with {@link pointerDown} and ends with {@link pointerUp}, {@link pointerCancel} or a disconnect; moves and
 * releases outside of a gesture are ignored.
 *
 * All members are used on the UI thread.
 * @internal
 */
export class SurfaceConnection implements IRenderSurfaceHighlightListener {
    private _surface: AlphaTabSurface | null = null;
    private _unsubscribeContent: (() => void) | null = null;
    private _unsubscribeCursors: (() => void) | null = null;
    private _unsubscribeHighlights: (() => void) | null = null;
    private _isPointerDown: boolean = false;
    private _isHold: boolean = false;
    private _lastPointerX: number = 0;
    private _lastPointerY: number = 0;

    /**
     * The layout box of the host: the root passed on construction, or the viewport of the port.
     */
    public readonly root: IHostRoot;
    public readonly port: IScrollPort;
    public readonly images: IRenderImageAdapter;

    /**
     * Whether the surface derives the visibility of the placeholders from the port: the viewport plus one viewport on
     * each edge. Hosts reporting visibility themselves through `renderSurface.setVisibleAt` turn it off. Read on
     * {@link connect}.
     */
    public useViewportVisibility: boolean = true;

    /**
     * The area (device pixels²) of images kept for placeholders that are not visible; 0 releases them at once.
     */
    public retentionBudget: () => number = () => 0;

    /**
     * Called after every successful {@link connect}, also one applying new scales: the host draws the models in
     * full. Changes the attach caused before are not reported to {@link contentChanged}.
     */
    public connected: () => void = () => {};

    /**
     * Called with every change of the rendered partials while connected.
     */
    public contentChanged: (change: RenderSurfaceChange, index: number) => void = (
        _change: RenderSurfaceChange,
        _index: number
    ) => {};

    /**
     * Called with every change of the cursors while connected.
     */
    public cursorsChanged: (change: CursorModelChange) => void = (_change: CursorModelChange) => {};

    /**
     * Called while connected to highlight the elements of `groupId` in the image shown by the placeholder at `index`.
     */
    public highlighted: (index: number, groupId: string) => void = (_index: number, _groupId: string) => {};

    /**
     * Called while connected when all highlights are removed.
     */
    public highlightsCleared: () => void = () => {};

    /**
     * Called once the host no longer shows the surface: after {@link disconnect}, when another host took the
     * surface, or when the API object was destroyed. The release of the images was reported to
     * {@link contentChanged} before.
     */
    public disconnected: () => void = () => {};

    /**
     * @param root The layout box of the host; `null` lays out for the viewport of `port`.
     */
    public constructor(port: IScrollPort, images: IRenderImageAdapter, root: IHostRoot | null = null) {
        this.port = port;
        this.images = images;
        this.root = root ?? new ViewportHostRoot(port);
    }

    /**
     * The surface the host shows, `null` while disconnected.
     */
    public get surface(): AlphaTabSurface | null {
        return this._surface;
    }

    /**
     * Whether a pointer gesture started by {@link pointerDown} has not ended.
     */
    public get isPointerDown(): boolean {
        return this._isPointerDown;
    }

    /**
     * Shows `surface` with images drawn at `renderScale` (see {@link AlphaTabSurface.attach}); connecting the shown
     * surface again applies a new scale.
     * @returns false if the API object of `surface` is destroyed; nothing is connected then.
     */
    public connect(surface: AlphaTabSurface, renderScale: number): boolean {
        if (this._surface !== null && this._surface !== surface) {
            this.disconnect();
        }
        if (!surface.attach(this, renderScale)) {
            return false;
        }
        if (this._surface === null) {
            // after attaching: the release of the images of the previous host is no change of this host
            this._surface = surface;
            this._unsubscribeContent = surface.renderSurface.addChangeListener((change, index) =>
                this.contentChanged(change, index)
            );
            this._unsubscribeCursors = surface.cursors.addChangeListener(change => this.cursorsChanged(change));
            this._unsubscribeHighlights = surface.renderSurface.addHighlightListener(this);
        }
        this.connected();
        return true;
    }

    /**
     * Applies a new render scale and the current coordinate scale of the port to the shown surface, e.g. after a DPI
     * change; does nothing while disconnected.
     */
    public rescale(renderScale: number): void {
        const surface = this._surface;
        if (surface !== null) {
            this.connect(surface, renderScale);
        }
    }

    /**
     * Detaches the host; the API object keeps its layout and its score. Does nothing while disconnected.
     */
    public disconnect(): void {
        const surface = this._surface;
        if (surface === null) {
            return;
        }
        surface.detach(this);
        this._release();
        this.disconnected();
    }

    /**
     * Tells the shown surface that the root, the viewport size or the scroll offsets changed.
     */
    public viewportChanged(): void {
        this._surface?.viewportChanged();
    }

    /**
     * Tells the shown surface that the size or visibility of the root changed.
     */
    public rootChanged(): void {
        this._surface?.rootChanged();
    }

    /**
     * A pointer went down at the given score position and starts a gesture.
     * @param isHold Whether the finger or pen rested there to start a selection. Such a gesture is no click, also when
     * it ends without a movement.
     * @returns Whether a handler took the gesture, so the host prevents its default.
     */
    public pointerDown(x: number, y: number, nativeEvent: unknown = null, isHold: boolean = false): boolean {
        const surface = this._surface;
        if (surface === null) {
            return false;
        }
        this._isPointerDown = true;
        this._isHold = isHold;
        this._lastPointerX = x;
        this._lastPointerY = y;
        return surface.pointerDown(x, y, nativeEvent);
    }

    /**
     * The pointer of the current gesture moved to the given score position.
     */
    public pointerMove(x: number, y: number, nativeEvent: unknown = null): void {
        const surface = this._surface;
        if (surface === null || !this._isPointerDown) {
            return;
        }
        this._lastPointerX = x;
        this._lastPointerY = y;
        surface.pointerMove(x, y, nativeEvent);
    }

    /**
     * The pointer of the current gesture went up at the given score position, which ends the gesture.
     * @returns Whether a handler took the gesture, so the host prevents its default.
     */
    public pointerUp(x: number, y: number, nativeEvent: unknown = null): boolean {
        return this._endGesture(x, y, nativeEvent, !this._isHold);
    }

    /**
     * Ends the current gesture where the pointer was last seen, e.g. when the framework cancelled it or the pointer
     * capture was lost. It is no click.
     */
    public pointerCancel(nativeEvent: unknown = null): void {
        this._endGesture(this._lastPointerX, this._lastPointerY, nativeEvent, false);
    }

    private _endGesture(x: number, y: number, nativeEvent: unknown, canClick: boolean): boolean {
        const surface = this._surface;
        if (surface === null || !this._isPointerDown) {
            return false;
        }
        this._isPointerDown = false;
        return surface.pointerUp(x, y, nativeEvent, canClick);
    }

    /**
     * Called by the render surface while connected, see {@link highlighted}.
     */
    public highlight(index: number, groupId: string): void {
        this.highlighted(index, groupId);
    }

    /**
     * Called by the render surface while connected, see {@link highlightsCleared}.
     */
    public clearHighlights(): void {
        this.highlightsCleared();
    }

    /**
     * Called by the surface when another host took it or its API object was destroyed.
     */
    public surfaceLost(): void {
        if (this._surface === null) {
            return;
        }
        this._release();
        this.disconnected();
    }

    private _release(): void {
        this._surface = null;
        this._isPointerDown = false;
        const content = this._unsubscribeContent;
        const cursors = this._unsubscribeCursors;
        const highlights = this._unsubscribeHighlights;
        this._unsubscribeContent = null;
        this._unsubscribeCursors = null;
        this._unsubscribeHighlights = null;
        if (content !== null) {
            content();
        }
        if (cursors !== null) {
            cursors();
        }
        if (highlights !== null) {
            highlights();
        }
    }
}

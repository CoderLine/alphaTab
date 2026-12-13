import type { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import type { CursorModelChange } from '@coderline/alphatab/platform/hosted/CursorModel';
import type { IHostRoot } from '@coderline/alphatab/platform/hosted/IHostRoot';
import type { IRenderImageAdapter } from '@coderline/alphatab/platform/hosted/IRenderImageAdapter';
import type { IScrollPort } from '@coderline/alphatab/platform/hosted/IScrollPort';
import type { RenderSurfaceChange } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';

/**
 * The attachment of one host to the surface of an API object: attaches the root, the port and the images of the
 * host, forwards the model changes while attached and tells the host once it no longer shows the surface.
 * @remarks
 * The surface identifies its host by this object, so two hosts sharing a port (e.g. two composables showing one
 * state) still take the surface from each other. A connection shows one surface at a time; connecting another
 * surface disconnects the shown one first.
 *
 * All members are used on the UI thread.
 * @internal
 */
export class SurfaceConnection {
    private _surface: AlphaTabSurface | null = null;
    private _unsubscribeContent: (() => void) | null = null;
    private _unsubscribeCursors: (() => void) | null = null;

    public readonly root: IHostRoot;
    public readonly port: IScrollPort;
    public readonly images: IRenderImageAdapter;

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
     * Called once the host no longer shows the surface: after {@link disconnect}, when another host took the
     * surface, or when the API object was destroyed.
     */
    public disconnected: () => void = () => {};

    public constructor(root: IHostRoot, port: IScrollPort, images: IRenderImageAdapter) {
        this.root = root;
        this.port = port;
        this.images = images;
    }

    /**
     * The surface the host shows, `null` while disconnected.
     */
    public get surface(): AlphaTabSurface | null {
        return this._surface;
    }

    /**
     * Shows `surface` at the given scales (see {@link AlphaTabSurface.attach}); connecting the shown surface again
     * applies new scales.
     * @returns false if the API object of `surface` is destroyed; nothing is connected then.
     */
    public connect(surface: AlphaTabSurface, renderScale: number, coordinateScale: number): boolean {
        if (this._surface !== null && this._surface !== surface) {
            this.disconnect();
        }
        if (!surface.attach(this, renderScale, coordinateScale)) {
            return false;
        }
        if (this._surface === null) {
            // after attaching: the release of the images of the previous host is no change of this host
            this._surface = surface;
            this._unsubscribeContent = surface.renderSurface.addChangeListener((change, index) =>
                this.contentChanged(change, index)
            );
            this._unsubscribeCursors = surface.cursors.addChangeListener(change => this.cursorsChanged(change));
        }
        this.connected();
        return true;
    }

    /**
     * Applies new scales to the shown surface, e.g. after a DPI change; does nothing while disconnected.
     */
    public rescale(renderScale: number, coordinateScale: number): void {
        const surface = this._surface;
        if (surface !== null) {
            this.connect(surface, renderScale, coordinateScale);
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
        this._release();
        surface.detach(this);
        this.disconnected();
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
        const content = this._unsubscribeContent;
        const cursors = this._unsubscribeCursors;
        this._unsubscribeContent = null;
        this._unsubscribeCursors = null;
        if (content !== null) {
            content();
        }
        if (cursors !== null) {
            cursors();
        }
    }
}

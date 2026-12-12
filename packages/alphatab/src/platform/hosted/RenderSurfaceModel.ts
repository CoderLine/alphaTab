import type { IRenderImageAdapter } from '@coderline/alphatab/platform/hosted/IRenderImageAdapter';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * The display state of a placeholder.
 * @internal
 */
export enum RenderPlaceholderState {
    /**
     * Laid out; no image of the current layout is shown or requested. A stale image may still be shown.
     */
    LayoutDone = 0,
    /**
     * The image of the current layout is requested. A stale image may still be shown.
     */
    RenderRequested = 1,
    /**
     * The image of the current layout and render scale is shown.
     */
    RenderDone = 2,
    /**
     * An image is kept for restoring but not shown.
     */
    Retained = 3
}

/**
 * The kind of a change reported to the listeners of {@link RenderSurfaceModel.addChangeListener}.
 * @internal
 */
export enum RenderSurfaceChange {
    /**
     * The placeholder at the index was laid out: new, or reused with new bounds by a later layout.
     */
    Added = 0,
    /**
     * The placeholder shows a new image.
     */
    Filled = 1,
    /**
     * The image of the placeholder is kept but no longer shown.
     */
    Retained = 2,
    /**
     * A kept image is shown again.
     */
    Restored = 3,
    /**
     * The image of the placeholder was released.
     */
    Released = 4,
    /**
     * The projected bounds of the placeholder changed with the coordinate scale.
     */
    Rescaled = 5,
    /**
     * The placeholder was removed together with its image; the index is no longer valid.
     */
    Cleared = 6,
    /**
     * The content size changed; the index is -1.
     */
    ContentSize = 7,
    /**
     * A layout finished: every placeholder of it was added and the total size is set; the index is -1.
     */
    LayoutFinished = 8
}

/**
 * Receives the playback highlights of the rendered images.
 * @internal
 */
export interface IRenderSurfaceHighlightListener {
    /**
     * Highlights the elements of `groupId` in the image shown by the placeholder at `index`.
     */
    highlight(index: number, groupId: string): void;

    /**
     * Removes all highlights.
     */
    clearHighlights(): void;
}

/**
 * @internal
 */
export class RenderPlaceholder {
    public readonly index: number;
    public resultId: string = '';
    public x: number = 0;
    public y: number = 0;
    public width: number = 0;
    public height: number = 0;
    public isVisible: boolean = false;
    public isRequested: boolean = false;
    public image: unknown = null;
    public imageResultId: string = '';
    public imageRenderScale: number = 0;
    public isRetained: boolean = false;
    public retainedArea: number = 0;

    public constructor(index: number) {
        this.index = index;
    }
}

/**
 * The rendered partials of an API object, as hosts display them.
 * @remarks
 * Placeholders are kept per layout index: a later layout reuses them, and a shown image stays until its
 * replacement arrives. Bounds and sizes are stored in alphaTab units and read in port units (`coordinateScale`).
 * A placeholder is rendered while it is visible (see {@link setVisible}). With lazy loading off every result is
 * shown and nothing is released for visibility.
 *
 * All members are used on the UI thread. A render request can be answered synchronously, so listeners may receive
 * changes nested in the notification of another change.
 * @internal
 */
export class RenderSurfaceModel {
    private static readonly _minRetained: number = 2;

    private _placeholders: RenderPlaceholder[] = [];
    private _layoutCount: number = 0;
    private _resultIdToIndex: Map<string, number> = new Map<string, number>();
    private _masterBarToIndex: Map<number, number> = new Map<number, number>();
    private _retained: number[] = [];
    private _retainedArea: number = 0;
    private _listeners: ((change: RenderSurfaceChange, index: number) => void)[] = [];
    private _highlightListeners: IRenderSurfaceHighlightListener[] = [];
    private _highlightGroupIds: string[] = [];
    private _highlightMasterBarIndexes: number[] = [];
    private _images: IRenderImageAdapter | null = null;
    private readonly _discardRenderResult: (result: RenderFinishedEventArgs) => void;
    private _sessionId: number = 0;
    private _coordinateScale: number = 1;
    private _renderScale: number = 1;
    private _isRescalePending: boolean = false;
    private _totalWidth: number = 0;
    private _totalHeight: number = 0;
    private _overflowX: number = 0;
    private _overflowY: number = 0;
    private _isDestroyed: boolean = false;
    private _isUndrawable: boolean = false;
    private _engine: string = '';

    /**
     * Asks for the image of the placeholder with the given result id.
     */
    public requestRender: (resultId: string) => void = (_resultId: string) => {};

    /**
     * Called when the image adapter cannot draw a result, e.g. SVG markup on a host drawing raster images, at most
     * once per render engine (see {@link setEngine}). From then on nothing is requested until the engine changes.
     */
    public cannotDraw: () => void = () => {};

    /**
     * Whether placeholders are rendered only while visible (`core.enableLazyLoading`).
     */
    public lazyLoading: boolean = true;

    /**
     * Whether images depend on the render scale (raster engines). When false, scale stamps are ignored.
     */
    public isRenderScaleSensitive: boolean = true;

    /**
     * @param discardRenderResult Disposes a raw render result which is not converted into an image.
     */
    public constructor(discardRenderResult: (result: RenderFinishedEventArgs) => void) {
        this._discardRenderResult = discardRenderResult;
    }

    public get count(): number {
        return this._placeholders.length;
    }

    public get sessionId(): number {
        return this._sessionId;
    }

    /**
     * Port units per alphaTab unit.
     */
    public get coordinateScale(): number {
        return this._coordinateScale;
    }

    /**
     * The raster density images must have to be current.
     */
    public get renderScale(): number {
        return this._renderScale;
    }

    /**
     * The total width of the score in alphaTab units.
     */
    public get totalWidth(): number {
        return this._totalWidth;
    }

    /**
     * The total height of the score in alphaTab units.
     */
    public get totalHeight(): number {
        return this._totalHeight;
    }

    /**
     * The scrollable width in port units: the score plus the overflow some scroll modes need.
     */
    public get contentWidth(): number {
        return Math.ceil((this._totalWidth + this._overflowX) * this._coordinateScale);
    }

    /**
     * The scrollable height in port units, see {@link contentWidth}.
     */
    public get contentHeight(): number {
        return Math.ceil((this._totalHeight + this._overflowY) * this._coordinateScale);
    }

    /**
     * The horizontal overflow beyond the score some scroll modes need, in alphaTab units.
     */
    public get overflowX(): number {
        return this._overflowX;
    }

    /**
     * The vertical overflow beyond the score some scroll modes need, in alphaTab units.
     */
    public get overflowY(): number {
        return this._overflowY;
    }

    public resultIdAt(index: number): string {
        return this._placeholders[index].resultId;
    }

    /**
     * The bounds of the placeholder in port units.
     */
    public boundsAt(index: number): Bounds {
        const p = this._placeholders[index];
        const s = this._coordinateScale;
        return new Bounds(p.x * s, p.y * s, p.width * s, p.height * s);
    }

    /**
     * Whether the placeholder intersects the given area (alphaTab units).
     */
    public intersects(index: number, left: number, top: number, right: number, bottom: number): boolean {
        const p = this._placeholders[index];
        return p.x < right && left < p.x + p.width && p.y < bottom && top < p.y + p.height;
    }

    public stateAt(index: number): RenderPlaceholderState {
        const p = this._placeholders[index];
        if (p.image !== null && p.isRetained) {
            return RenderPlaceholderState.Retained;
        }
        if (this._isCurrent(p)) {
            return RenderPlaceholderState.RenderDone;
        }
        return p.isRequested ? RenderPlaceholderState.RenderRequested : RenderPlaceholderState.LayoutDone;
    }

    /**
     * The image to draw for the placeholder, clipped to its bounds, or `null`. It may be stale.
     */
    public imageAt(index: number): unknown {
        const p = this._placeholders[index];
        return p.isRetained ? null : p.image;
    }

    /**
     * Whether the image of the placeholder belongs to an older layout or render scale.
     */
    public isImageStale(index: number): boolean {
        const p = this._placeholders[index];
        return p.image !== null && !this._isCurrent(p);
    }

    public isVisibleAt(index: number): boolean {
        return this._placeholders[index].isVisible;
    }

    /**
     * Whether a render of the given result id is requested and not yet answered.
     */
    public isRenderRequested(resultId: string): boolean {
        if (!this._resultIdToIndex.has(resultId)) {
            return false;
        }
        return this._placeholders[this._resultIdToIndex.get(resultId)!].isRequested;
    }

    /**
     * The result ids of the placeholders in state {@link RenderPlaceholderState.RenderDone}, in layout order.
     */
    public get renderedResultIds(): string[] {
        const ids: string[] = [];
        for (let i = 0; i < this._placeholders.length; i++) {
            if (this.stateAt(i) === RenderPlaceholderState.RenderDone) {
                ids.push(this._placeholders[i].resultId);
            }
        }
        return ids;
    }

    /**
     * @returns A function removing the listener again.
     */
    public addChangeListener(listener: (change: RenderSurfaceChange, index: number) => void): () => void {
        this._listeners.push(listener);
        return () => {
            this._listeners = this._listeners.filter(l => l !== listener);
        };
    }

    /**
     * @returns A function removing the listener again.
     */
    public addHighlightListener(listener: IRenderSurfaceHighlightListener): () => void {
        this._highlightListeners.push(listener);
        return () => {
            this._highlightListeners = this._highlightListeners.filter(l => l !== listener);
        };
    }

    /**
     * Sets the adapter of the attached host, or `null` when none is attached. Every image is released through the
     * previous adapter and every placeholder becomes invisible until the new host reports its visibility.
     */
    public setImageAdapter(images: IRenderImageAdapter | null): void {
        if (images === this._images) {
            return;
        }
        for (let i = 0; i < this._placeholders.length; i++) {
            const p = this._placeholders[i];
            p.isVisible = false;
            if (p.image !== null) {
                this._dropImage(i, p);
            }
        }
        this._images = images;
    }

    public setCoordinateScale(scale: number): void {
        if (scale === this._coordinateScale) {
            return;
        }
        this._coordinateScale = scale;
        for (let i = 0; i < this._placeholders.length; i++) {
            this._notify(RenderSurfaceChange.Rescaled, i);
        }
        this._notify(RenderSurfaceChange.ContentSize, -1);
    }

    /**
     * Sets the raster density of current images. Shown images become stale and stay until their replacements
     * arrive. Images whose only outdated part is the render scale are requested again by the next
     * {@link requestVisible}, not by visibility changes or discarded results before it.
     */
    public setRenderScale(scale: number): void {
        if (scale === this._renderScale) {
            return;
        }
        this._renderScale = scale;
        this._isRescalePending = true;
    }

    /**
     * Requests the image of every visible placeholder whose image is missing or stale and not yet requested.
     */
    public requestVisible(): void {
        this._isRescalePending = false;
        for (let i = 0; i < this._placeholders.length; i++) {
            this._ensureCurrent(i, this._placeholders[i]);
        }
    }

    /**
     * Sets the render engine whose results the next layouts bring (`core.engine`). Another engine than before
     * re-arms {@link cannotDraw}.
     */
    public setEngine(engine: string): void {
        if (engine !== this._engine) {
            this._engine = engine;
            this._isUndrawable = false;
        }
    }

    /**
     * Starts a layout (`preRender`). Results of other sessions are discarded from now on; the placeholders of the
     * previous layout are reused by index.
     */
    public beginLayout(sessionId: number): void {
        this._sessionId = sessionId;
        this._layoutCount = 0;
        this._resultIdToIndex.clear();
        this._masterBarToIndex.clear();
    }

    /**
     * Adds the next placeholder of the layout (`partialLayoutFinished`).
     */
    public add(result: RenderFinishedEventArgs, sessionId: number): void {
        if (this._isDestroyed || sessionId !== this._sessionId) {
            return;
        }
        const index = this._layoutCount;
        this._layoutCount++;
        let p: RenderPlaceholder;
        if (index < this._placeholders.length) {
            p = this._placeholders[index];
        } else {
            p = new RenderPlaceholder(index);
            this._placeholders.push(p);
        }
        p.resultId = result.id;
        p.x = result.x;
        p.y = result.y;
        p.width = result.width;
        p.height = result.height;
        p.isRequested = false;
        this._resultIdToIndex.set(result.id, index);
        for (let bar = result.firstMasterBarIndex; bar <= result.lastMasterBarIndex; bar++) {
            if (bar >= 0) {
                this._masterBarToIndex.set(bar, index);
            }
        }
        if (!result.reuseViewport && p.image !== null) {
            this._dropImage(index, p);
        }
        this._notify(RenderSurfaceChange.Added, index);
        this._setTotalSize(result.totalWidth, result.totalHeight);
    }

    /**
     * Takes the rendered image of a placeholder (`partialRenderFinished`). Results of other sessions, unknown
     * placeholders or an outdated render scale are discarded; an outdated scale is requested again while visible
     * (see {@link setRenderScale}).
     * A result for a placeholder that is no longer visible is retained while the retention budget allows it. A result
     * with content the adapter cannot draw is reported through {@link cannotDraw}.
     */
    public fill(result: RenderFinishedEventArgs, sessionId: number, renderScale: number): void {
        if (this._isDestroyed || sessionId !== this._sessionId || !this._resultIdToIndex.has(result.id)) {
            this._discardRenderResult(result);
            return;
        }
        const index = this._resultIdToIndex.get(result.id)!;
        const p = this._placeholders[index];
        p.isRequested = false;
        if (this.isRenderScaleSensitive && renderScale !== this._renderScale) {
            this._discardRenderResult(result);
            this._ensureCurrent(index, p);
            return;
        }
        const images = this._images;
        const isHidden = this.lazyLoading && !p.isVisible;
        if (images === null || (isHidden && images.retentionBudget <= 0)) {
            this._discardRenderResult(result);
            return;
        }

        const hasContent = result.renderResult !== null && result.width > 0 && result.height > 0;
        const image = images.create(result);
        const previous = p.image;
        if (previous !== null) {
            this._unretain(p);
            images.release(previous);
        }
        p.image = image;
        p.imageResultId = result.id;
        p.imageRenderScale = renderScale;
        if (image === null) {
            if (previous !== null) {
                this._notify(RenderSurfaceChange.Released, index);
            }
            if (hasContent && !this._isUndrawable) {
                this._isUndrawable = true;
                this.cannotDraw();
            }
            return;
        }
        if (isHidden) {
            this._retain(index, p);
        } else {
            this._unretain(p);
            this._notify(RenderSurfaceChange.Filled, index);
            this._reapplyHighlights(index);
        }
    }

    /**
     * Ends the layout (`renderFinished`): removes the placeholders the layout did not reuse and applies the final
     * size.
     */
    public endLayout(sessionId: number, totalWidth: number, totalHeight: number): void {
        if (this._isDestroyed || sessionId !== this._sessionId) {
            return;
        }
        this._removeFrom(this._layoutCount);
        this._setTotalSize(totalWidth, totalHeight);
        this._notify(RenderSurfaceChange.LayoutFinished, -1);
    }

    /**
     * Sets the overflow some scroll modes need beyond the score (alphaTab units); 0 resets both axes.
     */
    public setOverflow(overflow: number, isVertical: boolean): void {
        if (overflow === 0) {
            this._overflowX = 0;
            this._overflowY = 0;
        } else if (isVertical) {
            this._overflowY = overflow;
        } else {
            this._overflowX = overflow;
        }
        this._notify(RenderSurfaceChange.ContentSize, -1);
    }

    /**
     * The visibility of a placeholder as reported by the host. A visible placeholder is shown and requested when its
     * image is missing or stale; an invisible one moves its image to retention.
     */
    public setVisible(resultId: string, visible: boolean): void {
        if (!this._resultIdToIndex.has(resultId)) {
            return;
        }
        const index = this._resultIdToIndex.get(resultId)!;
        const p = this._placeholders[index];
        p.isVisible = visible;
        if (visible) {
            this._ensureCurrent(index, p);
        } else if (this.lazyLoading && p.image !== null && !p.isRetained) {
            this._retain(index, p);
        }
    }

    /**
     * Removes all placeholders and releases their images.
     */
    public clear(): void {
        this._removeFrom(0);
        this._layoutCount = 0;
        this._resultIdToIndex.clear();
        this._masterBarToIndex.clear();
    }

    /**
     * Clears the model; later results are discarded.
     */
    public destroy(): void {
        this.clear();
        this._images = null;
        this._isDestroyed = true;
    }

    public highlight(groupId: string, masterBarIndex: number): void {
        this._highlightGroupIds.push(groupId);
        this._highlightMasterBarIndexes.push(masterBarIndex);
        if (!this._masterBarToIndex.has(masterBarIndex)) {
            return;
        }
        const index = this._masterBarToIndex.get(masterBarIndex)!;
        const p = this._placeholders[index];
        if (p.image !== null && !p.isRetained) {
            for (const l of this._highlightListeners.slice()) {
                l.highlight(index, groupId);
            }
        }
    }

    public removeHighlights(): void {
        if (this._highlightGroupIds.length === 0) {
            return;
        }
        this._highlightGroupIds = [];
        this._highlightMasterBarIndexes = [];
        for (const l of this._highlightListeners.slice()) {
            l.clearHighlights();
        }
    }

    private _isCurrent(p: RenderPlaceholder): boolean {
        return (
            p.image !== null &&
            p.imageResultId === p.resultId &&
            (!this.isRenderScaleSensitive || p.imageRenderScale === this._renderScale)
        );
    }

    private _ensureCurrent(index: number, p: RenderPlaceholder): void {
        if (!this.lazyLoading || !p.isVisible || this._images === null) {
            return;
        }
        if (p.image !== null && p.isRetained) {
            this._unretain(p);
            this._notify(RenderSurfaceChange.Restored, index);
            this._reapplyHighlights(index);
        }
        const isRescaleDeferred = this._isRescalePending && p.image !== null && p.imageResultId === p.resultId;
        if (!this._isCurrent(p) && !p.isRequested && !isRescaleDeferred && !this._isUndrawable) {
            p.isRequested = true;
            this.requestRender(p.resultId);
        }
    }

    private _retain(index: number, p: RenderPlaceholder): void {
        const images = this._images;
        if (images === null || images.retentionBudget <= 0) {
            this._dropImage(index, p);
            return;
        }
        this._unretain(p);
        const deviceScale = this._renderScale;
        p.isRetained = true;
        p.retainedArea = p.width * p.height * deviceScale * deviceScale;
        this._retained.push(index);
        this._retainedArea += p.retainedArea;
        this._notify(RenderSurfaceChange.Retained, index);

        while (this._retainedArea > images.retentionBudget && this._retained.length > RenderSurfaceModel._minRetained) {
            const oldest = this._retained[0];
            this._dropImage(oldest, this._placeholders[oldest]);
        }
    }

    private _unretain(p: RenderPlaceholder): void {
        if (!p.isRetained) {
            return;
        }
        p.isRetained = false;
        this._retainedArea -= p.retainedArea;
        p.retainedArea = 0;
        const position = this._retained.indexOf(p.index);
        if (position >= 0) {
            this._retained.splice(position, 1);
        }
    }

    private _dropImage(index: number, p: RenderPlaceholder): void {
        const image = p.image;
        this._unretain(p);
        p.image = null;
        p.imageResultId = '';
        const images = this._images;
        if (image !== null && images !== null) {
            images.release(image);
        }
        this._notify(RenderSurfaceChange.Released, index);
    }

    private _removeFrom(count: number): void {
        const images = this._images;
        for (let i = this._placeholders.length - 1; i >= count; i--) {
            const p = this._placeholders[i];
            const image = p.image;
            this._unretain(p);
            this._placeholders.pop();
            if (image !== null && images !== null) {
                images.release(image);
            }
            this._notify(RenderSurfaceChange.Cleared, i);
        }
    }

    private _setTotalSize(width: number, height: number): void {
        if (width !== this._totalWidth || height !== this._totalHeight) {
            this._totalWidth = width;
            this._totalHeight = height;
            this._notify(RenderSurfaceChange.ContentSize, -1);
        }
    }

    private _reapplyHighlights(index: number): void {
        const bars = this._highlightMasterBarIndexes;
        const groups = this._highlightGroupIds;
        for (let i = 0; i < bars.length; i++) {
            if (this._masterBarToIndex.has(bars[i]) && this._masterBarToIndex.get(bars[i])! === index) {
                for (const l of this._highlightListeners.slice()) {
                    l.highlight(index, groups[i]);
                }
            }
        }
    }

    private _notify(change: RenderSurfaceChange, index: number): void {
        for (const l of this._listeners.slice()) {
            l(change, index);
        }
    }
}

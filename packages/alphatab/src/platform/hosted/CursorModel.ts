import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * The mutation reported to the listeners of {@link CursorModel.addChangeListener}: one per mutator call, also when
 * the call leaves the values as they were.
 * @internal
 */
export enum CursorModelChange {
    /**
     * The cursors were shown or hidden; showing resets the cursors and the selection.
     */
    Visibility = 0,
    /**
     * The coordinate scale changed; every projected value changed with it.
     */
    CoordinateScale = 1,
    /**
     * The bar cursor was placed.
     */
    BarCursorPlaced = 2,
    /**
     * The beat cursor was placed; a running transition ended.
     */
    BeatCursorPlaced = 3,
    /**
     * A beat cursor transition started.
     */
    BeatCursorTransition = 4,
    /**
     * The beat cursor transition was stopped where the cursor is.
     */
    BeatCursorStopped = 5,
    /**
     * The selection was cleared.
     */
    SelectionCleared = 6,
    /**
     * A block was added at the end of the selection.
     */
    SelectionAdded = 7
}

/**
 * The playback cursors and the playback range selection of an API object, as hosts draw them.
 * @remarks
 * Values are stored in alphaTab units and read in port units (`coordinateScale`). The beat cursor moves linearly
 * from {@link beatCursorStartX} to {@link beatCursorTargetX} over {@link beatCursorTransitionDuration} milliseconds,
 * starting at {@link beatCursorTransitionStart} on the clock of {@link currentTime}. Native painters draw the beat
 * cursor as {@link paintedBeatCursorInto} gives it.
 *
 * All members are used on the UI thread; listeners are notified synchronously after every mutator call.
 * @internal
 */
export class CursorModel {
    private static readonly _paintedBeatCursorWidthFactor: number = 3;

    private readonly _clock: () => number;
    private _listeners: ((change: CursorModelChange) => void)[] = [];
    private _coordinateScale: number = 1;

    private _isVisible: boolean = false;
    private _hasBarCursor: boolean = false;
    private _bar: Bounds = new Bounds();
    private _hasBeatCursor: boolean = false;
    private _beat: Bounds = new Bounds();
    private _beatStartX: number = 0;
    private _beatTargetX: number = 0;
    private _transitionStart: number = 0;
    private _transitionDuration: number = 0;
    private _selection: Bounds[] = [];

    /**
     * @param clock The monotonic time in milliseconds.
     */
    public constructor(clock: () => number) {
        this._clock = clock;
    }

    /**
     * The current time on the clock of {@link beatCursorTransitionStart}, in milliseconds.
     */
    public get currentTime(): number {
        return this._clock();
    }

    /**
     * Port units per alphaTab unit.
     */
    public get coordinateScale(): number {
        return this._coordinateScale;
    }

    /**
     * Whether the API object shows cursors.
     */
    public get isVisible(): boolean {
        return this._isVisible;
    }

    /**
     * The bounds of the bar cursor (port units), or `null` before its first placement.
     */
    public get barCursor(): Bounds | null {
        return this._hasBarCursor ? this._project(this._bar) : null;
    }

    /**
     * Writes the bounds of the bar cursor (port units) into `target`.
     * @returns Whether the bar cursor was placed since the cursors were shown; `target` is unchanged otherwise.
     */
    public barCursorInto(target: Bounds): boolean {
        if (!this._hasBarCursor) {
            return false;
        }
        this._projectInto(this._bar, target);
        return true;
    }

    /**
     * Whether the beat cursor was placed since the cursors were shown.
     */
    public get hasBeatCursor(): boolean {
        return this._hasBeatCursor;
    }

    /**
     * The bounds the beat cursor was placed with (port units); `x` is the target of the last transition if one
     * started since.
     */
    public get beatCursor(): Bounds | null {
        return this._hasBeatCursor ? this._project(this._beat) : null;
    }

    /**
     * Writes the bounds of the beat cursor (port units, see {@link beatCursor}) into `target`.
     * @returns Whether the beat cursor was placed since the cursors were shown; `target` is unchanged otherwise.
     */
    public beatCursorInto(target: Bounds): boolean {
        if (!this._hasBeatCursor) {
            return false;
        }
        this._projectInto(this._beat, target);
        return true;
    }

    /**
     * Writes the rect (port units) native hosts draw for the beat cursor at `timeMs` into `target`: three times the
     * placed width, centred on {@link beatCursorX}.
     * @returns Whether the beat cursor was placed since the cursors were shown; `target` is unchanged otherwise.
     */
    public paintedBeatCursorInto(target: Bounds, timeMs: number): boolean {
        if (!this._hasBeatCursor) {
            return false;
        }
        const s = this._coordinateScale;
        const width = this._beat.w * CursorModel._paintedBeatCursorWidthFactor * s;
        target.x = this._beatXAt(timeMs) * s - width / 2;
        target.y = this._beat.y * s;
        target.w = width;
        target.h = this._beat.h * s;
        return true;
    }

    /**
     * The x position (port units) where the current beat cursor transition starts.
     */
    public get beatCursorStartX(): number {
        return this._beatStartX * this._coordinateScale;
    }

    /**
     * The x position (port units) where the current beat cursor transition ends.
     */
    public get beatCursorTargetX(): number {
        return this._beatTargetX * this._coordinateScale;
    }

    /**
     * The start time of the current beat cursor transition, see {@link currentTime}.
     */
    public get beatCursorTransitionStart(): number {
        return this._transitionStart;
    }

    /**
     * The duration of the current beat cursor transition in milliseconds; 0 without animation.
     */
    public get beatCursorTransitionDuration(): number {
        return this._transitionDuration;
    }

    /**
     * The number of highlighted blocks of the playback range selection.
     */
    public get selectionCount(): number {
        return this._selection.length;
    }

    /**
     * Writes the selection block at `index` (port units) into `target`.
     * @returns `target`.
     */
    public selectionInto(index: number, target: Bounds): Bounds {
        this._projectInto(this._selection[index], target);
        return target;
    }

    /**
     * The x position (port units) of the beat cursor at `timeMs`.
     */
    public beatCursorX(timeMs: number): number {
        return this._beatXAt(timeMs) * this._coordinateScale;
    }

    /**
     * Whether the beat cursor still moves at `timeMs`.
     */
    public isBeatCursorAnimating(timeMs: number): boolean {
        return this._transitionDuration > 0 && timeMs - this._transitionStart < this._transitionDuration;
    }

    /**
     * @returns A function removing the listener again.
     */
    public addChangeListener(listener: (change: CursorModelChange) => void): () => void {
        this._listeners.push(listener);
        return () => {
            this._listeners = this._listeners.filter(l => l !== listener);
        };
    }

    public setCoordinateScale(scale: number): void {
        if (scale !== this._coordinateScale) {
            this._coordinateScale = scale;
            this._notify(CursorModelChange.CoordinateScale);
        }
    }

    public show(): void {
        this._isVisible = true;
        this._hasBarCursor = false;
        this._hasBeatCursor = false;
        this._transitionDuration = 0;
        this._selection = [];
        this._notify(CursorModelChange.Visibility);
    }

    public hide(): void {
        this._isVisible = false;
        this._hasBarCursor = false;
        this._hasBeatCursor = false;
        this._selection = [];
        this._notify(CursorModelChange.Visibility);
    }

    /**
     * Places the bar cursor (alphaTab units); NaN keeps the previous value.
     */
    public setBarCursorBounds(x: number, y: number, w: number, h: number): void {
        CursorModel._assign(this._bar, x, y, w, h);
        this._hasBarCursor = true;
        this._notify(CursorModelChange.BarCursorPlaced);
    }

    /**
     * Places the beat cursor (alphaTab units) and stops its transition; NaN keeps the previous value.
     */
    public setBeatCursorBounds(x: number, y: number, w: number, h: number): void {
        CursorModel._assign(this._beat, x, y, w, h);
        this._beatStartX = this._beat.x;
        this._beatTargetX = this._beat.x;
        this._transitionDuration = 0;
        this._hasBeatCursor = true;
        this._notify(CursorModelChange.BeatCursorPlaced);
    }

    /**
     * Moves the beat cursor from its current position to `x` (alphaTab units) in `durationMs`.
     */
    public transitionToX(durationMs: number, x: number): void {
        const now = this._clock();
        this._beatStartX = this._beatXAt(now);
        this._beatTargetX = x;
        this._beat.x = x;
        this._transitionStart = now;
        this._transitionDuration = Number.isNaN(durationMs) || durationMs <= 0 ? 0 : durationMs;
        this._notify(CursorModelChange.BeatCursorTransition);
    }

    /**
     * Stops the beat cursor at its current position.
     */
    public stopAnimation(): void {
        if (this._transitionDuration > 0) {
            const x = this._beatXAt(this._clock());
            this._beatStartX = x;
            this._beatTargetX = x;
            this._transitionDuration = 0;
        }
        this._notify(CursorModelChange.BeatCursorStopped);
    }

    public clearSelection(): void {
        this._selection = [];
        this._notify(CursorModelChange.SelectionCleared);
    }

    /**
     * Adds a block (alphaTab units) to the playback range selection. The values are copied.
     */
    public addSelection(rect: Bounds): void {
        this._selection.push(new Bounds(rect.x, rect.y, rect.w, rect.h));
        this._notify(CursorModelChange.SelectionAdded);
    }

    private _beatXAt(timeMs: number): number {
        const duration = this._transitionDuration;
        if (duration <= 0) {
            return this._beatTargetX;
        }
        const progress = Math.min(Math.max((timeMs - this._transitionStart) / duration, 0), 1);
        return this._beatStartX + (this._beatTargetX - this._beatStartX) * progress;
    }

    private _project(b: Bounds): Bounds {
        const target = new Bounds();
        this._projectInto(b, target);
        return target;
    }

    private _projectInto(b: Bounds, target: Bounds): void {
        const s = this._coordinateScale;
        target.x = b.x * s;
        target.y = b.y * s;
        target.w = b.w * s;
        target.h = b.h * s;
    }

    private static _assign(target: Bounds, x: number, y: number, w: number, h: number): void {
        if (!Number.isNaN(x)) {
            target.x = x;
        }
        if (!Number.isNaN(y)) {
            target.y = y;
        }
        if (!Number.isNaN(w)) {
            target.w = w;
        }
        if (!Number.isNaN(h)) {
            target.h = h;
        }
    }

    private _notify(change: CursorModelChange): void {
        for (const l of this._listeners.slice()) {
            l(change);
        }
    }
}

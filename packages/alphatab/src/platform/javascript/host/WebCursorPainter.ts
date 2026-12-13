import { type CursorModel, CursorModelChange } from '@coderline/alphatab/platform/hosted/CursorModel';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * A cursor element sized through a scale transform. The element is 100× its nominal size and scaled down, so the
 * transform keeps working under browser zoom levels.
 * @target web
 * @internal
 */
class ScaledCursorElement {
    private static readonly _scale: number = 100;

    public readonly element: HTMLElement;
    private readonly _lastBounds: Bounds = new Bounds();
    public centerAtPosition: boolean = false;

    public constructor(document: Document) {
        this.element = document.createElement('div');
        this.element.style.position = 'absolute';
        this.setSize(1, 1);
        this.setBounds(0, 0, 1, 1);
    }

    public setSize(width: number, height: number): void {
        this.element.style.width = `${width * ScaledCursorElement._scale}px`;
        this.element.style.height = `${height * ScaledCursorElement._scale}px`;
    }

    /**
     * Places the element; NaN keeps the previous value.
     */
    public setBounds(x: number, y: number, w: number, h: number): void {
        const last = this._lastBounds;
        if (Number.isNaN(x)) {
            x = last.x;
        }
        if (Number.isNaN(y)) {
            y = last.y;
        }
        if (Number.isNaN(w)) {
            w = last.w;
        } else {
            w = w / ScaledCursorElement._scale;
        }
        if (Number.isNaN(h)) {
            h = last.h;
        } else {
            h = h / ScaledCursorElement._scale;
        }
        let transform = `translate(${x}px, ${y}px) scale(${w}, ${h})`;
        if (this.centerAtPosition) {
            transform += ' translateX(-50%)';
        }
        this.element.style.transform = transform;
        this.element.style.transformOrigin = 'top left';
        last.x = x;
        last.y = y;
        last.w = w;
        last.h = h;
    }

    public transitionToX(duration: number, x: number): void {
        this.element.style.transition = `transform ${duration}ms linear`;
        this.setBounds(x, Number.NaN, Number.NaN, Number.NaN);
    }

    public stopAnimation(): void {
        this.element.style.transition = 'none';
    }
}

/**
 * Paints a {@link CursorModel} into the `.at-cursors` element of the alphaTab root: the bar cursor, the beat
 * cursor and the playback range selection.
 * @remarks
 * The elements exist while the model is visible; showing the cursors creates new ones. Every model change is
 * written synchronously with the style writes of the matching container call, so a jump of the beat cursor and the
 * transition started on the next frame stay two separate style changes.
 * @target web
 * @internal
 */
export class WebCursorPainter {
    private readonly _root: HTMLElement;
    private _model: CursorModel | null = null;
    private _unsubscribe: (() => void) | null = null;

    private _cursorWrapper: HTMLElement | null = null;
    private _selectionWrapper: HTMLElement | null = null;
    private _barCursor: ScaledCursorElement | null = null;
    private _beatCursor: ScaledCursorElement | null = null;
    private readonly _block: Bounds = new Bounds();

    public constructor(root: HTMLElement) {
        this._root = root;
    }

    /**
     * The `.at-cursors` element, or `null` while the cursors are hidden.
     */
    public get cursorWrapper(): HTMLElement | null {
        return this._cursorWrapper;
    }

    /**
     * The `.at-selection` element, or `null` while the cursors are hidden.
     */
    public get selectionWrapper(): HTMLElement | null {
        return this._selectionWrapper;
    }

    /**
     * The `.at-cursor-bar` element, or `null` while the cursors are hidden.
     */
    public get barCursor(): HTMLElement | null {
        return this._barCursor?.element ?? null;
    }

    /**
     * The `.at-cursor-beat` element, or `null` while the cursors are hidden.
     */
    public get beatCursor(): HTMLElement | null {
        return this._beatCursor?.element ?? null;
    }

    /**
     * Starts painting `model`, beginning with its current state.
     */
    public attach(model: CursorModel): void {
        this.detach();
        this._model = model;
        this._unsubscribe = model.addChangeListener(change => this._onChange(change));
        this._paintAll();
    }

    /**
     * Stops painting; the elements stay as they are.
     */
    public detach(): void {
        this._unsubscribe?.();
        this._unsubscribe = null;
        this._model = null;
    }

    /**
     * Applies the size of the finished layout to the cursor wrapper (port units).
     */
    public setSize(width: number, height: number): void {
        const wrapper = this._cursorWrapper;
        if (wrapper !== null) {
            wrapper.style.width = `${width}px`;
            wrapper.style.height = `${height}px`;
        }
    }

    private _onChange(change: CursorModelChange): void {
        const model = this._model!;
        if (change === CursorModelChange.Visibility || change === CursorModelChange.CoordinateScale) {
            this._paintAll();
            return;
        }
        if (this._cursorWrapper === null) {
            return;
        }
        switch (change) {
            case CursorModelChange.BarCursorPlaced:
                this._placeBar(model);
                break;
            case CursorModelChange.BeatCursorPlaced:
                this._placeBeat(model);
                break;
            case CursorModelChange.BeatCursorTransition:
                this._beatCursor!.transitionToX(model.beatCursorTransitionDuration, model.beatCursorTargetX);
                break;
            case CursorModelChange.BeatCursorStopped:
                this._beatCursor!.stopAnimation();
                break;
            case CursorModelChange.SelectionCleared:
                this._selectionWrapper!.textContent = '';
                break;
            case CursorModelChange.SelectionAdded:
                this._addSelectionBlock(model.selectionInto(model.selectionCount - 1, this._block));
                break;
        }
    }

    /**
     * Shows or removes the elements for the visibility of the model and writes its whole state.
     */
    private _paintAll(): void {
        const model = this._model!;
        if (!model.isVisible) {
            this._removeElements();
            return;
        }
        if (this._cursorWrapper === null) {
            this._createElements();
        }
        this._placeBar(model);
        this._placeBeat(model);
        this._selectionWrapper!.textContent = '';
        for (let i = 0; i < model.selectionCount; i++) {
            this._addSelectionBlock(model.selectionInto(i, this._block));
        }
    }

    private _createElements(): void {
        const root = this._root;
        const document = root.ownerDocument;
        const cursorWrapper = document.createElement('div');
        cursorWrapper.classList.add('at-cursors');
        const selectionWrapper = document.createElement('div');
        selectionWrapper.classList.add('at-selection');

        const barCursor = new ScaledCursorElement(document);
        const beatCursor = new ScaledCursorElement(document);
        barCursor.element.classList.add('at-cursor-bar');
        beatCursor.element.classList.add('at-cursor-beat');

        root.style.position = 'relative';
        root.style.textAlign = 'left';

        cursorWrapper.style.position = 'absolute';
        cursorWrapper.style.zIndex = '1000';
        cursorWrapper.style.display = 'inline';
        cursorWrapper.style.pointerEvents = 'none';

        selectionWrapper.style.position = 'absolute';

        const bar = barCursor.element.style;
        bar.position = 'absolute';
        bar.left = '0';
        bar.top = '0';
        bar.willChange = 'transform';
        barCursor.setSize(1, 1);
        barCursor.setBounds(0, 0, 1, 1);

        const beat = beatCursor.element.style;
        beat.position = 'absolute';
        beat.transition = 'all 0s linear';
        beat.left = '0';
        beat.top = '0';
        beat.willChange = 'transform';
        beatCursor.setSize(3, 1);
        beatCursor.centerAtPosition = true;
        beatCursor.setBounds(0, 0, 1, 1);

        root.insertBefore(cursorWrapper, root.firstChild);
        cursorWrapper.appendChild(selectionWrapper);
        cursorWrapper.appendChild(barCursor.element);
        cursorWrapper.appendChild(beatCursor.element);

        this._cursorWrapper = cursorWrapper;
        this._selectionWrapper = selectionWrapper;
        this._barCursor = barCursor;
        this._beatCursor = beatCursor;
    }

    private _removeElements(): void {
        const wrapper = this._cursorWrapper;
        if (wrapper === null) {
            return;
        }
        wrapper.remove();
        this._cursorWrapper = null;
        this._selectionWrapper = null;
        this._barCursor = null;
        this._beatCursor = null;
    }

    private _placeBar(model: CursorModel): void {
        const bounds = model.barCursor;
        if (bounds !== null) {
            this._barCursor!.setBounds(bounds.x, bounds.y, bounds.w, bounds.h);
        }
    }

    private _placeBeat(model: CursorModel): void {
        const bounds = model.beatCursor;
        if (bounds !== null) {
            this._beatCursor!.setBounds(bounds.x, bounds.y, bounds.w, bounds.h);
        }
    }

    private _addSelectionBlock(b: Bounds): void {
        const wrapper = this._selectionWrapper!;
        const block = new ScaledCursorElement(wrapper.ownerDocument);
        block.setBounds(b.x, b.y, b.w, b.h);
        wrapper.appendChild(block.element);
    }
}

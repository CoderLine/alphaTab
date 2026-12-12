import {
    type IRenderSurfaceHighlightListener,
    RenderSurfaceChange,
    type RenderSurfaceModel
} from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';

/**
 * Paints a {@link RenderSurfaceModel} into the `.at-surface` element: one absolutely positioned placeholder `div`
 * per layout index, showing the nodes of the image the model holds for it.
 * @remarks
 * The size of the surface element is written only by {@link layoutFinished}, so it changes once per layout as the
 * placeholders are complete. The overflow padding of the scroll modes follows the model at once.
 * @target web
 * @internal
 */
export class WebSurfacePainter implements IRenderSurfaceHighlightListener {
    private readonly _element: HTMLElement;
    private _model: RenderSurfaceModel | null = null;
    private _unsubscribe: (() => void)[] = [];
    private _placeholders: HTMLElement[] = [];
    private _highlighted: Element[] = [];
    private _overflowX: number = 0;
    private _overflowY: number = 0;

    /**
     * Called with each placeholder element after it was laid out.
     */
    public placeholderLaidOut: (element: HTMLElement, index: number) => void = () => {};

    /**
     * Called with each placeholder element before it is removed.
     */
    public placeholderRemoved: (element: HTMLElement) => void = () => {};

    public constructor(element: HTMLElement) {
        this._element = element;
    }

    public get element(): HTMLElement {
        return this._element;
    }

    public placeholderAt(index: number): HTMLElement {
        return this._placeholders[index];
    }

    /**
     * Starts painting `model`, beginning with the placeholders it already holds.
     */
    public attach(model: RenderSurfaceModel): void {
        this.detach();
        this._model = model;
        this._unsubscribe.push(model.addChangeListener((change, index) => this._onChange(change, index)));
        this._unsubscribe.push(model.addHighlightListener(this));
        for (let i = 0; i < model.count; i++) {
            this._layOut(i);
            this._show(i);
        }
        this._paintOverflow();
    }

    /**
     * Stops painting; the elements stay as they are.
     */
    public detach(): void {
        for (const u of this._unsubscribe) {
            u();
        }
        this._unsubscribe = [];
        this._model = null;
    }

    /**
     * Applies the size of the finished layout to the surface element.
     */
    public layoutFinished(): void {
        const model = this._model;
        if (model === null) {
            return;
        }
        const style = this._element.style;
        style.width = `${model.totalWidth * model.coordinateScale}px`;
        style.height = `${model.totalHeight * model.coordinateScale}px`;
    }

    public highlight(index: number, groupId: string): void {
        const elements = this._placeholders[index].getElementsByClassName(groupId);
        for (let i = 0; i < elements.length; i++) {
            const e = elements.item(i)!;
            e.classList.add('at-highlight');
            this._highlighted.push(e);
        }
    }

    public clearHighlights(): void {
        for (const e of this._highlighted) {
            e.classList.remove('at-highlight');
        }
        this._highlighted = [];
    }

    private _onChange(change: RenderSurfaceChange, index: number): void {
        switch (change) {
            case RenderSurfaceChange.Added:
                this._layOut(index);
                break;
            case RenderSurfaceChange.Filled:
            case RenderSurfaceChange.Restored:
                this._show(index);
                break;
            case RenderSurfaceChange.Retained:
            case RenderSurfaceChange.Released:
                this._placeholders[index].replaceChildren();
                break;
            case RenderSurfaceChange.Rescaled:
                this._position(index);
                break;
            case RenderSurfaceChange.Cleared:
                this._remove(index);
                break;
            case RenderSurfaceChange.ContentSize:
                this._paintOverflow();
                break;
        }
    }

    private _layOut(index: number): void {
        let placeholder: HTMLElement;
        if (index < this._placeholders.length) {
            placeholder = this._placeholders[index];
        } else {
            placeholder = this._element.ownerDocument.createElement('div');
            this._element.appendChild(placeholder);
            this._placeholders.push(placeholder);
        }
        placeholder.style.zIndex = '1';
        placeholder.style.position = 'absolute';
        this._position(index);
        placeholder.style.display = 'inline-block';
        this.placeholderLaidOut(placeholder, index);
    }

    private _position(index: number): void {
        const bounds = this._model!.boundsAt(index);
        const style = this._placeholders[index].style;
        style.left = `${bounds.x}px`;
        style.top = `${bounds.y}px`;
        style.width = `${bounds.w}px`;
        style.height = `${bounds.h}px`;
    }

    private _show(index: number): void {
        const image = this._model!.imageAt(index);
        if (image !== null) {
            this._placeholders[index].replaceChildren(...(image as Node[]));
        }
    }

    private _remove(index: number): void {
        // the model clears from the last index downwards
        const placeholder = this._placeholders[index];
        this._placeholders.splice(index, 1);
        this.placeholderRemoved(placeholder);
        placeholder.remove();
    }

    /**
     * The model exposes the overflow only inside the content size (rounded up to whole port units), so the padding
     * is derived as the whole units beyond the score.
     */
    private _paintOverflow(): void {
        const model = this._model!;
        const scale = model.coordinateScale;
        const overflowX = Math.floor(model.contentWidth / scale - model.totalWidth);
        const overflowY = Math.floor(model.contentHeight / scale - model.totalHeight);
        if (overflowX === this._overflowX && overflowY === this._overflowY) {
            return;
        }
        const style = this._element.style;
        if (overflowX <= 0 && overflowY <= 0) {
            style.boxSizing = '';
            style.paddingRight = '';
            style.paddingBottom = '';
        } else if (overflowY !== this._overflowY) {
            style.boxSizing = 'content-box';
            style.paddingBottom = `${overflowY}px`;
        } else {
            style.boxSizing = 'content-box';
            style.paddingRight = `${overflowX}px`;
        }
        this._overflowX = overflowX;
        this._overflowY = overflowY;
    }
}

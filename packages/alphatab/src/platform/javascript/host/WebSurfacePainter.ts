import { RenderSurfaceChange, type RenderSurfaceModel } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * Paints a {@link RenderSurfaceModel} into the `.at-surface` element: one absolutely positioned placeholder `div`
 * per layout index, showing the nodes of the image the model holds for it. The host passes the changes and
 * highlights of the model it receives from its connection.
 * @remarks
 * The size of the surface element is written only by {@link layoutFinished}, so it changes once per layout as the
 * placeholders are complete. The overflow padding of the scroll modes follows the model at once, per axis.
 * @target web
 * @internal
 */
export class WebSurfacePainter {
    private readonly _element: HTMLElement;
    private _model: RenderSurfaceModel | null = null;
    private _placeholders: HTMLElement[] = [];
    private _highlighted: Element[] = [];
    private _overflowX: number = 0;
    private _overflowY: number = 0;
    private readonly _bounds: Bounds = new Bounds();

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
     * Starts painting `model` with the placeholders it holds; painting the same model again repaints them.
     */
    public attach(model: RenderSurfaceModel): void {
        this._model = model;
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
        this._model = null;
    }

    /**
     * Applies the size of the finished layout to the surface element.
     * @param fitsWidth Whether the layout was made for the width of the container. The surface then lets the
     * container become narrower than the score.
     */
    public layoutFinished(fitsWidth: boolean): void {
        const model = this._model;
        if (model === null) {
            return;
        }
        const style = this._element.style;
        const width = `${model.totalWidth * model.coordinateScale}px`;
        // A plain width is also a minimum for the flex, grid and table layouts around the container. A width with a
        // percentage does not count there; the empty grid column of the ::before element of the shared styles, which
        // inherits it, does, with the full width but no minimum.
        style.width = fitsWidth ? `calc(${width} + 0%)` : width;
        style.gridTemplateColumns = fitsWidth ? `minmax(0, ${width})` : '';
        style.height = `${model.totalHeight * model.coordinateScale}px`;
    }

    public highlight(index: number, groupId: string): void {
        for (const e of this.elementsOf(index, groupId)) {
            e.classList.add('at-highlight');
            this._highlighted.push(e);
        }
    }

    /**
     * The elements of `groupId` in the image shown by the placeholder at `index`.
     */
    public elementsOf(index: number, groupId: string): NodeListOf<Element> {
        return this._placeholders[index].querySelectorAll(`.${groupId}`);
    }

    public clearHighlights(): void {
        for (const e of this._highlighted) {
            e.classList.remove('at-highlight');
        }
        this._highlighted = [];
    }

    /**
     * Paints a change of the attached model.
     */
    public changed(change: RenderSurfaceChange, index: number): void {
        if (this._model === null) {
            return;
        }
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
        const bounds = this._model!.boundsInto(index, this._bounds);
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

    private _paintOverflow(): void {
        const model = this._model!;
        const scale = model.coordinateScale;
        const overflowX = model.overflowX * scale;
        const overflowY = model.overflowY * scale;
        const style = this._element.style;
        if (overflowX === 0 && overflowY === 0) {
            if (this._overflowX !== 0 || this._overflowY !== 0) {
                style.boxSizing = '';
                style.paddingRight = '';
                style.paddingBottom = '';
            }
        } else {
            if (overflowY !== this._overflowY) {
                style.boxSizing = 'content-box';
                style.paddingBottom = `${overflowY}px`;
            }
            if (overflowX !== this._overflowX) {
                style.boxSizing = 'content-box';
                style.paddingRight = `${overflowX}px`;
            }
        }
        this._overflowX = overflowX;
        this._overflowY = overflowY;
    }
}

import type { SurfaceConnection } from '@coderline/alphatab/platform/hosted/SurfaceConnection';

/**
 * Forwards the left-button mouse gestures on the `.at-surface` element to a {@link SurfaceConnection}, at positions
 * relative to the surface element (CSS pixels) and with the `MouseEvent` as native event.
 * @remarks
 * A left press on the element starts a gesture; while it lasts, move and release events are taken from the whole
 * document (capture phase), so a release outside the element still ends it. A move without the left button pressed
 * ends the gesture where the release could not be observed (e.g. outside the browser window). Press and release
 * events are `preventDefault`ed when the surface reports that a handler took them.
 * @target web
 * @internal
 */
export class WebPointerInput {
    private readonly _element: HTMLElement;
    private readonly _connection: SurfaceConnection;
    private _isAttached: boolean = false;
    private _pressDocument: Document | null = null;

    public constructor(element: HTMLElement, connection: SurfaceConnection) {
        this._element = element;
        this._connection = connection;
    }

    public attach(): void {
        if (this._isAttached) {
            return;
        }
        this._isAttached = true;
        this._element.addEventListener('mousedown', this._onMouseDown, true);
    }

    public detach(): void {
        if (!this._isAttached) {
            return;
        }
        this._isAttached = false;
        this._endPress();
        this._element.removeEventListener('mousedown', this._onMouseDown, true);
    }

    private readonly _onMouseDown = (e: MouseEvent) => {
        if (e.button !== 0) {
            return;
        }
        this._beginPress();
        if (this._connection.pointerDown(this._x(e), this._y(e), e)) {
            e.preventDefault();
        }
    };

    private readonly _onPressMouseMove = (e: MouseEvent) => {
        if ((e.buttons & 1) === 0) {
            this._release(e);
            return;
        }
        this._connection.pointerMove(this._x(e), this._y(e), e);
    };

    private readonly _onPressMouseUp = (e: MouseEvent) => {
        this._release(e);
    };

    private _release(e: MouseEvent): void {
        this._endPress();
        if (this._connection.pointerUp(this._x(e), this._y(e), e)) {
            e.preventDefault();
        }
    }

    private _beginPress(): void {
        if (this._pressDocument) {
            return;
        }
        const doc = this._element.ownerDocument;
        this._pressDocument = doc;
        doc.addEventListener('mousemove', this._onPressMouseMove, true);
        doc.addEventListener('mouseup', this._onPressMouseUp, true);
    }

    private _endPress(): void {
        const doc = this._pressDocument;
        if (!doc) {
            return;
        }
        this._pressDocument = null;
        doc.removeEventListener('mousemove', this._onPressMouseMove, true);
        doc.removeEventListener('mouseup', this._onPressMouseUp, true);
    }

    private _x(e: MouseEvent): number {
        const element = this._element;
        return e.pageX - (element.getBoundingClientRect().left + element.ownerDocument.defaultView!.pageXOffset);
    }

    private _y(e: MouseEvent): number {
        const element = this._element;
        return e.pageY - (element.getBoundingClientRect().top + element.ownerDocument.defaultView!.pageYOffset);
    }
}

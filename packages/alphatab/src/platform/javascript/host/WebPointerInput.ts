import { PlayerMode, type PlayerSettings } from '@coderline/alphatab/PlayerSettings';
import type { SurfaceConnection } from '@coderline/alphatab/platform/hosted/SurfaceConnection';
import type { WebScrollPort } from '@coderline/alphatab/platform/javascript/host/WebScrollPort';

/**
 * Forwards the left-button mouse gestures on the `.at-surface` element, and the range selection with a finger or pen,
 * to a {@link SurfaceConnection}, at positions relative to the surface element (CSS pixels) and with the `MouseEvent`
 * or `PointerEvent` as native event.
 * @remarks
 * A left press on the element starts a gesture; while it lasts, move and release events are taken from the whole
 * document (capture phase), so a release outside the element still ends it. A move without the left button pressed
 * ends the gesture where the release could not be observed (e.g. outside the browser window). Press and release
 * events are `preventDefault`ed when the surface reports that a handler took them.
 *
 * Taps arrive as the mouse events the browser sends after them. A finger or pen that rests for the hold time and then
 * moves starts a gesture at the point it touched; until then nothing is sent and the browser scrolls or zooms as
 * usual. While the gesture lasts, the scroll element follows a pointer near its edges.
 * @target web
 * @internal
 */
export class WebPointerInput {
    /** The hold time in milliseconds without `player.touchHoldTimeInMilliseconds`. */
    private static readonly _defaultHoldTime: number = 500;
    /** The distance (CSS pixels) a finger may move and still count as resting. */
    private static readonly _slop: number = 10;
    /** The width (CSS pixels) of the band along the edges of the viewport in which a selection scrolls. */
    private static readonly _edgeBand: number = 48;
    /** The fastest scrolling of a selection, in CSS pixels per millisecond. */
    private static readonly _edgeSpeed: number = 1.1;

    private readonly _element: HTMLElement;
    private readonly _connection: SurfaceConnection;
    private readonly _port: WebScrollPort;
    private readonly _window: Window & typeof globalThis;
    private readonly _player: () => PlayerSettings;
    private _isAttached: boolean = false;
    private _pressDocument: Document | null = null;

    /** The press of the finger or pen that may select, `null` while there is none. */
    private _touch: PointerEvent | null = null;
    private _touchTarget: EventTarget | null = null;
    private _touchX: number = 0;
    private _touchY: number = 0;
    /** The last movement of the finger or pen that selects, `null` until it does. */
    private _drag: PointerEvent | null = null;
    /** Whether the last finger or pen rested for the hold time. Stays after its release, which `touchend` follows. */
    private _isHeld: boolean = false;
    private _holdTimer: number = 0;
    private _edgeFrame: number = 0;
    private _edgeTime: number = 0;

    /**
     * @param port The scroll viewport a selection with a finger or pen scrolls.
     * @param player The current player settings.
     */
    public constructor(
        element: HTMLElement,
        connection: SurfaceConnection,
        port: WebScrollPort,
        window: Window & typeof globalThis,
        player: () => PlayerSettings
    ) {
        this._element = element;
        this._connection = connection;
        this._port = port;
        this._window = window;
        this._player = player;
    }

    public attach(): void {
        if (this._isAttached) {
            return;
        }
        this._isAttached = true;
        this._updateSelectable();
        this._element.addEventListener('mousedown', this._onMouseDown, true);
        this._element.addEventListener('pointerdown', this._onPointerDown, true);
        // Safari ignores listeners added during a touch, and only these events can stop the browser from scrolling
        this._element.addEventListener('touchmove', this._onTouch, { passive: false });
        this._element.addEventListener('touchend', this._onTouch, { passive: false });
    }

    public detach(): void {
        if (!this._isAttached) {
            return;
        }
        this._isAttached = false;
        this._endPress();
        this._endTouch();
        this._element.removeEventListener('mousedown', this._onMouseDown, true);
        this._element.removeEventListener('pointerdown', this._onPointerDown, true);
        this._element.removeEventListener('touchmove', this._onTouch);
        this._element.removeEventListener('touchend', this._onTouch);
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

    private get _isSelectionEnabled(): boolean {
        const player = this._player();
        return player.enablePlaybackRangeSelection && player.enableCursor && player.playerMode !== PlayerMode.Disabled;
    }

    /**
     * Turns the text selection and the iOS callout of a long press off while range selection is on.
     */
    private _updateSelectable(): void {
        const value = this._isSelectionEnabled ? 'none' : '';
        const style = this._element.style;
        // Safari knows only the prefixed name, which is an alias in the other browsers
        style.setProperty('-webkit-user-select', value);
        style.setProperty('-webkit-touch-callout', value);
    }

    private readonly _onPointerDown = (e: PointerEvent) => {
        if (e.pointerType === 'mouse') {
            return;
        }
        if (this._touch) {
            // a second finger before the selection started: the browser zooms
            if (!this._drag) {
                this._endTouch();
                this._isHeld = false;
            }
            return;
        }
        this._isHeld = false;
        this._updateSelectable();
        if (!e.isPrimary || e.button !== 0 || !this._canSelect(e)) {
            return;
        }
        this._touch = e;
        this._touchX = this._x(e);
        this._touchY = this._y(e);
        this._holdTimer = this._window.setTimeout(
            this._onHold,
            this._player().touchHoldTimeInMilliseconds ?? WebPointerInput._defaultHoldTime
        );
        // touch events stay with the touched element, also when lazy loading removes it from the surface
        this._touchTarget = e.target;
        this._touchTarget!.addEventListener('touchmove', this._onTouch, { capture: true, passive: false });
        const doc = this._element.ownerDocument;
        doc.addEventListener('pointermove', this._onPointerMove, true);
        doc.addEventListener('pointerup', this._onPointerUp, true);
        doc.addEventListener('pointercancel', this._onPointerUp, true);
        // not in the capture phase: apps open their own menu first
        doc.addEventListener('contextmenu', this._onContextMenu);
    };

    /**
     * Whether the press `e` may select: the app did not handle it and no mouse event of it started a gesture.
     */
    private _canSelect(e: PointerEvent): boolean {
        return !e.defaultPrevented && this._isSelectionEnabled && !this._connection.isPointerDown;
    }

    private readonly _onHold = () => {
        // handlers of the app run after the ones of the surface
        if (this._canSelect(this._touch!)) {
            this._isHeld = true;
        } else {
            this._endTouch();
        }
    };

    private readonly _onTouch = (e: Event) => {
        if (this._isHeld) {
            e.preventDefault();
        }
    };

    private readonly _onContextMenu = (e: Event) => {
        e.preventDefault();
    };

    private readonly _onPointerMove = (e: PointerEvent) => {
        const touch = this._touch!;
        if (e.pointerId !== touch.pointerId) {
            return;
        }
        const isStarting = !this._drag;
        if (isStarting) {
            if (Math.hypot(e.clientX - touch.clientX, e.clientY - touch.clientY) <= WebPointerInput._slop) {
                return;
            }
            if (!this._isHeld) {
                this._endTouch();
                return;
            }
        }
        this._drag = e;
        if (isStarting) {
            this._edgeTime = 0;
            this._edgeFrame = this._window.requestAnimationFrame(this._onEdgeFrame);
            this._element.setPointerCapture(e.pointerId);
            this._connection.pointerDown(this._touchX, this._touchY, touch);
        }
        this._connection.pointerMove(this._x(e), this._y(e), e);
    };

    private readonly _onPointerUp = (e: PointerEvent) => {
        if (e.pointerId !== this._touch!.pointerId) {
            return;
        }
        const isSelecting = this._drag !== null;
        this._endTouch();
        if (!isSelecting) {
            return;
        }
        if (e.type === 'pointercancel') {
            this._connection.pointerCancel(e);
        } else {
            this._connection.pointerUp(this._x(e), this._y(e), e);
        }
    };

    private _endTouch(): void {
        if (!this._touch) {
            return;
        }
        this._touch = null;
        this._drag = null;
        this._window.clearTimeout(this._holdTimer);
        this._window.cancelAnimationFrame(this._edgeFrame);
        this._touchTarget!.removeEventListener('touchmove', this._onTouch, true);
        this._touchTarget = null;
        const doc = this._element.ownerDocument;
        doc.removeEventListener('pointermove', this._onPointerMove, true);
        doc.removeEventListener('pointerup', this._onPointerUp, true);
        doc.removeEventListener('pointercancel', this._onPointerUp, true);
        doc.removeEventListener('contextmenu', this._onContextMenu);
    }

    private readonly _onEdgeFrame = (time: number) => {
        this._edgeFrame = this._window.requestAnimationFrame(this._onEdgeFrame);
        const elapsed = this._edgeTime > 0 ? Math.min(time - this._edgeTime, 50) : 0;
        this._edgeTime = time;

        const touch = this._touch!;
        const drag = this._drag!;
        const element = this._port.element;
        const isPage = element === this._element.ownerDocument.scrollingElement;
        const view = element.getBoundingClientRect();
        const left = isPage ? 0 : view.left;
        const top = isPage ? 0 : view.top;
        const right = Math.min(left + element.clientWidth, this._window.innerWidth);
        const bottom = Math.min(top + element.clientHeight, this._window.innerHeight);
        const before = element.scrollLeft + element.scrollTop;
        element.scrollBy({
            left: elapsed * WebPointerInput._edgeSpeedAt(drag.clientX, touch.clientX, Math.max(left, 0), right),
            top: elapsed * WebPointerInput._edgeSpeedAt(drag.clientY, touch.clientY, Math.max(top, 0), bottom),
            behavior: 'instant'
        });
        if (element.scrollLeft + element.scrollTop !== before) {
            this._connection.pointerMove(this._x(drag), this._y(drag), drag);
        }
    };

    /**
     * The scroll speed on one axis for a pointer at `position` which touched at `touched`, in a viewport from `start`
     * to `end`. A touch inside of an edge band scrolls only once the pointer comes closer to that edge.
     */
    private static _edgeSpeedAt(position: number, touched: number, start: number, end: number): number {
        const band = WebPointerInput._edgeBand;
        const toStart = Math.min(band, touched - start) - (position - start);
        const toEnd = Math.min(band, end - touched) - (end - position);
        const depth = (Math.min(band, Math.max(0, toEnd)) - Math.min(band, Math.max(0, toStart))) / band;
        return WebPointerInput._edgeSpeed * depth * Math.abs(depth);
    }

    private _x(e: MouseEvent): number {
        return e.clientX - this._element.getBoundingClientRect().left;
    }

    private _y(e: MouseEvent): number {
        return e.clientY - this._element.getBoundingClientRect().top;
    }
}

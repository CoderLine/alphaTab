import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import type { AlphaTabSurface, SurfacePointerEventArgs } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import type { CursorModel } from '@coderline/alphatab/platform/hosted/CursorModel';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IMouseEventArgs } from '@coderline/alphatab/platform/IMouseEventArgs';
import type { PlatformBindingBase } from '@coderline/alphatab/platform/shim/PlatformBinding';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * A container of the legacy view members without an element of its own: it reads and writes the surface of the
 * engine. Members without a meaning for it do nothing.
 * @internal
 */
export class SurfaceContainer implements IContainer {
    protected readonly binding: PlatformBindingBase;

    public resize: IEventEmitter = new EventEmitter();
    public mouseDown: IEventEmitterOfT<IMouseEventArgs> = new EventEmitterOfT<IMouseEventArgs>();
    public mouseMove: IEventEmitterOfT<IMouseEventArgs> = new EventEmitterOfT<IMouseEventArgs>();
    public mouseUp: IEventEmitterOfT<IMouseEventArgs> = new EventEmitterOfT<IMouseEventArgs>();

    public constructor(binding: PlatformBindingBase) {
        this.binding = binding;
    }

    protected get surface(): AlphaTabSurface {
        return this.binding.engine.surface;
    }

    public get width(): number {
        return 0;
    }

    public set width(_value: number) {}

    public get height(): number {
        return 0;
    }

    public set height(_value: number) {}

    public get isVisible(): boolean {
        return this.surface.isVisible;
    }

    public get scrollLeft(): number {
        return 0;
    }

    public set scrollLeft(_value: number) {}

    public get scrollTop(): number {
        return 0;
    }

    public set scrollTop(_value: number) {}

    public appendChild(_child: IContainer): void {}

    public stopAnimation(): void {}

    public setBounds(_x: number, _y: number, _w: number, _h: number): void {}

    public transitionToX(_duration: number, _x: number): void {}

    public clear(): void {}

    /**
     * Raises the mouse events of this container for the pointer events of the surface while they have listeners.
     */
    protected forwardPointerEvents(): void {
        const surface = this.surface;
        this.mouseDown = new SurfaceMouseEmitter(this.binding, surface.pointerPressed);
        this.mouseMove = new SurfaceMouseEmitter(this.binding, surface.pointerMoved);
        this.mouseUp = new SurfaceMouseEmitter(this.binding, surface.pointerReleased);
    }
}

/**
 * The root container (`api.container`): the root of the attached host.
 * @internal
 */
export class SurfaceRootContainer extends SurfaceContainer {
    public constructor(binding: PlatformBindingBase) {
        super(binding);
        this.resize = this.surface.rootResized;
        this.forwardPointerEvents();
    }

    public override get width(): number {
        return this.surface.rootWidth;
    }

    public override set width(_value: number) {}

    public override get height(): number {
        return this.surface.rootHeight;
    }

    public override set height(_value: number) {}
}

/**
 * The canvas container (`api.canvasElement`): the rendered score.
 * @internal
 */
export class SurfaceCanvasContainer extends SurfaceContainer {
    public constructor(binding: PlatformBindingBase) {
        super(binding);
        this.forwardPointerEvents();
    }

    public override get width(): number {
        return this.surface.renderSurface.totalWidth;
    }

    public override set width(_value: number) {}

    public override get height(): number {
        return this.surface.renderSurface.totalHeight;
    }

    public override set height(_value: number) {}
}

/**
 * The scroll container (`uiFacade.getScrollContainer()`): the viewport of the attached host.
 * @internal
 */
export class SurfaceScrollContainer extends SurfaceContainer {
    public constructor(binding: PlatformBindingBase) {
        super(binding);
        this.resize = this.surface.viewportResized;
    }

    public override get width(): number {
        return this.surface.viewportWidth;
    }

    public override set width(_value: number) {}

    public override get height(): number {
        return this.surface.viewportHeight;
    }

    public override set height(_value: number) {}

    public override get scrollLeft(): number {
        return this.surface.scrollLeft;
    }

    public override set scrollLeft(value: number) {
        this.surface.scrollToX(value, 0);
    }

    public override get scrollTop(): number {
        return this.surface.scrollTop;
    }

    public override set scrollTop(value: number) {
        this.surface.scrollToY(value, 0);
    }
}

/**
 * The part of the cursor model a {@link CursorModelContainer} writes.
 * @internal
 */
export enum CursorModelContainerKind {
    CursorWrapper = 0,
    BarCursor = 1,
    BeatCursor = 2,
    SelectionWrapper = 3
}

/**
 * A cursor container of {@link Cursors} for custom cursor handlers, writing the cursor model of the engine.
 * @internal
 */
export class CursorModelContainer extends SurfaceContainer {
    private readonly _kind: CursorModelContainerKind;

    public constructor(binding: PlatformBindingBase, kind: CursorModelContainerKind) {
        super(binding);
        this._kind = kind;
    }

    private get _cursors(): CursorModel {
        return this.surface.cursors;
    }

    public override get width(): number {
        const bounds = this._bounds();
        return bounds === null ? 0 : bounds.w;
    }

    public override set width(_value: number) {}

    public override get height(): number {
        const bounds = this._bounds();
        return bounds === null ? 0 : bounds.h;
    }

    public override set height(_value: number) {}

    public override setBounds(x: number, y: number, w: number, h: number): void {
        switch (this._kind) {
            case CursorModelContainerKind.BarCursor:
                this._cursors.setBarCursorBounds(x, y, w, h);
                break;
            case CursorModelContainerKind.BeatCursor:
                this._cursors.setBeatCursorBounds(x, y, w, h);
                break;
        }
    }

    public override transitionToX(duration: number, x: number): void {
        if (this._kind === CursorModelContainerKind.BeatCursor) {
            this._cursors.transitionToX(duration, x);
        }
    }

    public override stopAnimation(): void {
        if (this._kind === CursorModelContainerKind.BeatCursor) {
            this._cursors.stopAnimation();
        }
    }

    public override clear(): void {
        if (this._kind === CursorModelContainerKind.SelectionWrapper) {
            this._cursors.clearSelection();
        }
    }

    /**
     * The bounds in alphaTab units, or `null` if the part has none.
     */
    private _bounds(): Bounds | null {
        const surface = this.surface;
        const scale = surface.coordinateScale;
        let bounds: Bounds | null = null;
        switch (this._kind) {
            case CursorModelContainerKind.CursorWrapper:
            case CursorModelContainerKind.SelectionWrapper:
                return new Bounds(0, 0, surface.renderSurface.totalWidth, surface.renderSurface.totalHeight);
            case CursorModelContainerKind.BarCursor:
                bounds = this._cursors.barCursor;
                break;
            case CursorModelContainerKind.BeatCursor:
                bounds = this._cursors.beatCursor;
                break;
        }
        return bounds === null
            ? null
            : new Bounds(bounds.x / scale, bounds.y / scale, bounds.w / scale, bounds.h / scale);
    }
}

/**
 * The mouse event of a container for a pointer event of the surface.
 * @internal
 */
export class SurfaceMouseEventArgs implements IMouseEventArgs {
    private readonly _binding: PlatformBindingBase;

    /**
     * The pointer event of the surface.
     */
    public readonly pointer: SurfacePointerEventArgs;

    public constructor(binding: PlatformBindingBase, pointer: SurfacePointerEventArgs) {
        this._binding = binding;
        this.pointer = pointer;
    }

    /**
     * Hosts forward the left button only.
     */
    public get isLeftMouseButton(): boolean {
        return true;
    }

    public getX(relativeTo: IContainer): number {
        const x = this.pointer.x;
        if (this._binding.isRootContainer(relativeTo)) {
            const surface = this._binding.engine.surface;
            return x + surface.contentLeft - surface.scrollLeft;
        }
        return x;
    }

    public getY(relativeTo: IContainer): number {
        const y = this.pointer.y;
        if (this._binding.isRootContainer(relativeTo)) {
            const surface = this._binding.engine.surface;
            return y + surface.contentTop - surface.scrollTop;
        }
        return y;
    }

    public preventDefault(): void {
        this.pointer.preventDefault();
    }
}

/**
 * A mouse event of a container raised for a pointer event of the surface. It listens to the surface only while it
 * has listeners itself, so the mouse events cost nothing until someone subscribes.
 * @internal
 */
export class SurfaceMouseEmitter implements IEventEmitterOfT<IMouseEventArgs> {
    private readonly _binding: PlatformBindingBase;
    private readonly _source: IEventEmitterOfT<SurfacePointerEventArgs>;
    private _listeners: ((e: IMouseEventArgs) => void)[] = [];
    private _unsubscribe: (() => void) | null = null;

    public constructor(binding: PlatformBindingBase, source: IEventEmitterOfT<SurfacePointerEventArgs>) {
        this._binding = binding;
        this._source = source;
    }

    public on(value: (e: IMouseEventArgs) => void): () => void {
        this._listeners.push(value);
        if (this._unsubscribe === null) {
            this._unsubscribe = this._source.on(e => this._trigger(e));
        }
        return () => {
            this.off(value);
        };
    }

    public off(value: (e: IMouseEventArgs) => void): void {
        this._listeners = this._listeners.filter(l => l !== value);
        const unsubscribe = this._unsubscribe;
        if (this._listeners.length === 0 && unsubscribe !== null) {
            this._unsubscribe = null;
            unsubscribe();
        }
    }

    /**
     * Raises the event for code triggering it on the container directly.
     */
    public trigger(e: IMouseEventArgs): void {
        for (const l of this._listeners.slice()) {
            l(e);
        }
    }

    private _trigger(pointer: SurfacePointerEventArgs): void {
        this.trigger(this._binding.createMouseEventArgs(pointer));
    }
}

/**
 * `uiFacade.rootContainerBecameVisible`: a listener is called at once while the surface is visible, otherwise once
 * when it becomes visible.
 * @internal
 */
export class SurfaceVisibleEmitter implements IEventEmitter {
    private readonly _binding: PlatformBindingBase;
    private _waits: SurfaceVisibleWait[] = [];

    public constructor(binding: PlatformBindingBase) {
        this._binding = binding;
    }

    public on(value: () => void): () => void {
        const wait = new SurfaceVisibleWait(value);
        this._waits.push(wait);
        wait.cancel = this._binding.engine.surface.whenVisible(() => {
            this._waits = this._waits.filter(w => w !== wait);
            value();
        });
        return () => {
            this.off(value);
        };
    }

    public off(value: () => void): void {
        const remaining: SurfaceVisibleWait[] = [];
        for (const w of this._waits) {
            if (w.listener === value) {
                w.cancel();
            } else {
                remaining.push(w);
            }
        }
        this._waits = remaining;
    }
}

/**
 * @internal
 */
class SurfaceVisibleWait {
    public readonly listener: () => void;
    public cancel: () => void = () => {};

    public constructor(listener: () => void) {
        this.listener = listener;
    }
}

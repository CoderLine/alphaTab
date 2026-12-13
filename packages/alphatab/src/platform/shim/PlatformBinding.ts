import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import type { IEventEmitter } from '@coderline/alphatab/EventEmitter';
import { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { AlphaTabSurface, SurfacePointerEventArgs } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IMouseEventArgs } from '@coderline/alphatab/platform/IMouseEventArgs';
import type { IPlatformFacade } from '@coderline/alphatab/platform/IPlatformFacade';
import type { IUiFacade } from '@coderline/alphatab/platform/IUiFacade';
import {
    CursorModelContainer,
    CursorModelContainerKind,
    SurfaceCanvasContainer,
    SurfaceMouseEventArgs,
    SurfaceRootContainer,
    SurfaceVisibleEmitter
} from '@coderline/alphatab/platform/shim/SurfaceContainers';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * The part of {@link PlatformBinding} which does not depend on the settings type: the legacy view members over the
 * surface of the API object.
 * @remarks
 * The containers are created on first use. Platforms with elements of their own (the web) override the `create*`
 * methods and the scroll members to return and handle their elements.
 * @internal
 */
export abstract class PlatformBindingBase {
    private _surface: AlphaTabSurface | null = null;
    private _rootContainer: IContainer | null = null;
    private _canvasContainer: IContainer | null = null;
    private _scrollContainer: IContainer | null = null;
    private _cursors: Cursors | null = null;
    private _rootContainerBecameVisible: IEventEmitter | null = null;

    /**
     * The surface of the API object; bound once by the API object while it is constructed.
     */
    public get surface(): AlphaTabSurface {
        const surface = this._surface;
        if (surface === null) {
            throw new AlphaTabError(AlphaTabErrorType.General, 'The UI facade is not bound to an alphaTab API object.');
        }
        return surface;
    }

    public bindSurface(surface: AlphaTabSurface): void {
        if (this._surface !== null) {
            throw new AlphaTabError(
                AlphaTabErrorType.General,
                'The UI facade is bound to another alphaTab API object.'
            );
        }
        this._surface = surface;
    }

    /**
     * The root container, `api.container`.
     */
    public get rootContainer(): IContainer {
        let container = this._rootContainer;
        if (container === null) {
            container = this.createRootContainer();
            this._rootContainer = container;
        }
        return container;
    }

    /**
     * Whether `container` is the root container. Does not create it.
     */
    public isRootContainer(container: IContainer): boolean {
        return this._rootContainer !== null && this._rootContainer === container;
    }

    /**
     * The container of the rendered score, `api.canvasElement`.
     */
    public get canvasContainer(): IContainer {
        let container = this._canvasContainer;
        if (container === null) {
            container = this.createCanvasContainer();
            this._canvasContainer = container;
        }
        return container;
    }

    /**
     * The cursor containers passed to a custom cursor handler.
     */
    public get cursors(): Cursors {
        let cursors = this._cursors;
        if (cursors === null) {
            cursors = this.createCursors();
            this._cursors = cursors;
        }
        return cursors;
    }

    public get rootContainerBecameVisible(): IEventEmitter {
        let emitter = this._rootContainerBecameVisible;
        if (emitter === null) {
            emitter = new SurfaceVisibleEmitter(this);
            this._rootContainerBecameVisible = emitter;
        }
        return emitter;
    }

    /**
     * The scroll container; without a scroll element of its own (all platforms but the web) it is the root
     * container.
     */
    public getScrollContainer(): IContainer {
        let container = this._scrollContainer;
        if (container === null) {
            container = this.createScrollContainer();
            this._scrollContainer = container;
        }
        return container;
    }

    /**
     * The bounds of `container`: at the origin without a scroll element, otherwise at the offset of the score in
     * the scroll content (alphaTab units). The size is the size of the container.
     */
    public getOffset(scrollElement: IContainer | null, container: IContainer): Bounds {
        if (scrollElement === null) {
            return new Bounds(0, 0, container.width, container.height);
        }
        const surface = this.surface;
        return new Bounds(surface.contentLeft, surface.contentTop, container.width, container.height);
    }

    /**
     * Scrolls the attached host; its viewport is the only scroll area, whatever container is passed.
     */
    public scrollToY(_scrollElement: IContainer, offset: number, speed: number): void {
        this.surface.scrollToY(offset, speed);
    }

    /**
     * Scrolls the attached host; its viewport is the only scroll area, whatever container is passed.
     */
    public scrollToX(_scrollElement: IContainer, offset: number, speed: number): void {
        this.surface.scrollToX(offset, speed);
    }

    /**
     * Stops the scrolling of the attached host, whatever container is passed.
     */
    public stopScrolling(_scrollElement: IContainer): void {
        this.surface.stopScrolling();
    }

    /**
     * The mouse event the containers raise for a pointer event of the surface.
     */
    public createMouseEventArgs(pointer: SurfacePointerEventArgs): IMouseEventArgs {
        return new SurfaceMouseEventArgs(this, pointer);
    }

    protected createRootContainer(): IContainer {
        return new SurfaceRootContainer(this);
    }

    protected createCanvasContainer(): IContainer {
        return new SurfaceCanvasContainer(this);
    }

    protected createScrollContainer(): IContainer {
        return this.rootContainer;
    }

    protected createCursors(): Cursors {
        return new Cursors(
            new CursorModelContainer(this, CursorModelContainerKind.CursorWrapper),
            new CursorModelContainer(this, CursorModelContainerKind.BarCursor),
            new CursorModelContainer(this, CursorModelContainerKind.BeatCursor),
            new CursorModelContainer(this, CursorModelContainerKind.SelectionWrapper)
        );
    }
}

/**
 * The UI facade the shipped API objects are created with: the platform services plus the conversion of the
 * settings the API object receives. It implements the deprecated members of {@link IUiFacade} over the platform
 * and the surface.
 * @internal
 */
export class PlatformBinding<TSettings> extends PlatformBindingBase implements IUiFacade<TSettings> {
    private readonly _convertSettings: (settings: TSettings) => Settings;

    public readonly platform: IPlatformFacade<TSettings>;

    /**
     * @param convertSettings Creates the settings of the API object from the settings it receives; it has no side
     * effects.
     */
    public constructor(platform: IPlatformFacade<TSettings>, convertSettings: (settings: TSettings) => Settings) {
        super();
        this.platform = platform;
        this._convertSettings = convertSettings;
    }

    public convertSettings(settings: TSettings): Settings {
        return this._convertSettings(settings);
    }

    public beginInvoke(action: () => void): void {
        this.platform.beginInvoke(action);
    }

    public throttle(action: () => void, delay: number): () => void {
        return this.platform.throttle(action, delay);
    }

    public get resizeThrottle(): number {
        return this.platform.resizeThrottle;
    }

    public get areWorkersSupported(): boolean {
        return this.platform.areWorkersSupported;
    }

    public get canRender(): boolean {
        return this.platform.canRender;
    }

    public get canRenderChanged(): IEventEmitter {
        return this.platform.canRenderChanged;
    }
}

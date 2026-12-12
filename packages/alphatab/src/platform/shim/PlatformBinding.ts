import type { AlphaTabEngine } from '@coderline/alphatab/AlphaTabEngine';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import type { IEventEmitter } from '@coderline/alphatab/EventEmitter';
import { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { SurfacePointerEventArgs } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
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
    SurfaceScrollContainer,
    SurfaceVisibleEmitter
} from '@coderline/alphatab/platform/shim/SurfaceContainers';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * The part of {@link PlatformBinding} which does not depend on the settings type: the platform services, the engine
 * and the legacy view members over its surface.
 * @remarks
 * The containers are created on first use. Platforms with elements of their own (the web) override the `create*`
 * methods and the scroll members to return and handle their elements.
 * @internal
 */
export abstract class PlatformBindingBase {
    private _engine: AlphaTabEngine | null = null;
    private _rootContainer: IContainer | null = null;
    private _canvasContainer: IContainer | null = null;
    private _scrollContainer: IContainer | null = null;
    private _cursors: Cursors | null = null;
    private _rootContainerBecameVisible: IEventEmitter | null = null;

    public readonly platform: IPlatformFacade;

    public constructor(platform: IPlatformFacade) {
        this.platform = platform;
    }

    /**
     * The engine of the API object; bound once by the API object before the engine starts.
     */
    public get engine(): AlphaTabEngine {
        const engine = this._engine;
        if (engine === null) {
            throw new AlphaTabError(AlphaTabErrorType.General, 'The UI facade is not bound to an alphaTab API object.');
        }
        return engine;
    }

    public bind(engine: AlphaTabEngine): void {
        if (this._engine !== null) {
            throw new AlphaTabError(
                AlphaTabErrorType.General,
                'The UI facade is bound to another alphaTab API object.'
            );
        }
        this._engine = engine;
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

    public getScrollContainer(): IContainer {
        let container = this._scrollContainer;
        if (container === null) {
            container = this.createScrollContainer();
            this._scrollContainer = container;
        }
        return container;
    }

    /**
     * The offset of the score in the scroll content for the root and canvas container, and the viewport size for
     * the scroll container (alphaTab units). Other containers have no offset.
     */
    public getOffset(_scrollElement: IContainer | null, container: IContainer): Bounds {
        const surface = this.engine.surface;
        if (container === this._scrollContainer) {
            return new Bounds(0, 0, surface.viewportWidth, surface.viewportHeight);
        }
        if (container === this._rootContainer) {
            return new Bounds(surface.contentLeft, surface.contentTop, surface.rootWidth, surface.rootHeight);
        }
        if (container === this._canvasContainer) {
            return new Bounds(
                surface.contentLeft,
                surface.contentTop,
                surface.renderSurface.totalWidth,
                surface.renderSurface.totalHeight
            );
        }
        return new Bounds();
    }

    /**
     * Scrolls the attached host for the scroll container; other containers are ignored.
     */
    public scrollToY(scrollElement: IContainer, offset: number, speed: number): void {
        if (scrollElement === this._scrollContainer) {
            this.engine.surface.scrollToY(offset, speed);
        }
    }

    /**
     * Scrolls the attached host for the scroll container; other containers are ignored.
     */
    public scrollToX(scrollElement: IContainer, offset: number, speed: number): void {
        if (scrollElement === this._scrollContainer) {
            this.engine.surface.scrollToX(offset, speed);
        }
    }

    /**
     * Stops the scrolling of the attached host for the scroll container; other containers are ignored.
     */
    public stopScrolling(scrollElement: IContainer): void {
        if (scrollElement === this._scrollContainer) {
            this.engine.surface.stopScrolling();
        }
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
        return new SurfaceScrollContainer(this);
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
 * settings the API object receives. It implements the deprecated members of {@link IUiFacade} over the engine.
 * @internal
 */
export class PlatformBinding<TSettings> extends PlatformBindingBase implements IUiFacade<TSettings> {
    private readonly _convertSettings: (settings: TSettings) => Settings;

    /**
     * @param convertSettings Creates the settings of the engine from the settings the API object receives; it has no
     * side effects.
     */
    public constructor(platform: IPlatformFacade, convertSettings: (settings: TSettings) => Settings) {
        super(platform);
        this._convertSettings = convertSettings;
    }

    public convertSettings(settings: TSettings): Settings {
        return this._convertSettings(settings);
    }
}

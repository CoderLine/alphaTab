import { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import type { IHostRoot } from '@coderline/alphatab/platform/hosted/IHostRoot';
import type { IRenderImageAdapter } from '@coderline/alphatab/platform/hosted/IRenderImageAdapter';
import type { IScrollPort } from '@coderline/alphatab/platform/hosted/IScrollPort';
import {
    type IRenderSurfaceHighlightListener,
    RenderSurfaceChange,
    type RenderSurfaceModel
} from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import { SurfaceConnection } from '@coderline/alphatab/platform/hosted/SurfaceConnection';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';

/**
 * A clock the test advances by hand.
 * @internal
 */
export class FakeClock {
    public now: number = 0;
}

/**
 * An image adapter recording its calls. Its images are the render results with an "image-" prefix, or the render
 * results themselves with `keepsResults`. Hosts using it pass {@link retentionBudget} to their connection.
 * @internal
 */
export class FakeImageAdapter implements IRenderImageAdapter {
    private readonly _name: string;
    private readonly _log: string[];
    private readonly _keepsResults: boolean;
    public created: string[] = [];
    public released: string[] = [];
    public retentionBudget: number = 0;
    public canDraw: boolean = true;

    public constructor(name: string, log: string[], keepsResults: boolean = false) {
        this._name = name;
        this._log = log;
        this._keepsResults = keepsResults;
    }

    public create(result: RenderFinishedEventArgs): unknown | null {
        const raw = `${result.renderResult}`;
        if (!this.canDraw) {
            return null;
        }
        this.created.push(raw);
        return this._keepsResults ? result : `image-${raw}`;
    }

    public release(image: unknown): void {
        const name = this._keepsResults ? `${(image as RenderFinishedEventArgs).renderResult}` : (image as string);
        this.released.push(name);
        this._log.push(`${this._name}.release:${name}`);
    }
}

/**
 * The host of the tests without UI: one object is root and scroll port, attached through its own
 * {@link SurfaceConnection}. It scrolls instantly and records the scroll calls; it is visible until
 * {@link changeVisibility} hides it. With {@link reportsVisibility} it reports every placeholder visible, so every
 * partial of a layout is rendered.
 * @internal
 */
export class TestHost implements IHostRoot, IScrollPort {
    private readonly _name: string;
    private readonly _log: string[];
    private _isDetaching: boolean = false;

    public readonly connection: SurfaceConnection;
    public readonly images: FakeImageAdapter;
    public viewportWidth: number;
    public viewportHeight: number;
    public isVisible: boolean = true;
    public scrollX: number = 0;
    public scrollY: number = 0;
    public contentLeft: number = 0;
    public contentTop: number = 0;
    public stops: number = 0;
    public scrollAxes: string[] = [];
    public scrollOffsets: number[] = [];
    public scrollDurations: number[] = [];
    /** The raster density the host attaches with. */
    public renderScale: number = 1;
    /** Port units per alphaTab unit, read when the host attaches. */
    public coordinateScale: number = 1;
    /** Whether the host reports the visibility of the placeholders itself: all visible. Read on attach. */
    public reportsVisibility: boolean = false;
    /** The number of times another host took the surface or the API object was destroyed. */
    public detachedCount: number = 0;

    /**
     * @param keepsResults Whether the images are the render results, see {@link FakeImageAdapter}.
     */
    public constructor(name: string, log: string[], width: number, height: number, keepsResults: boolean = false) {
        this._name = name;
        this._log = log;
        this.viewportWidth = width;
        this.viewportHeight = height;
        this.images = new FakeImageAdapter(name, log, keepsResults);
        const connection = new SurfaceConnection(this, this.images, this);
        connection.retentionBudget = () => this.images.retentionBudget;
        connection.contentChanged = (change, index) => {
            if (this.reportsVisibility && change === RenderSurfaceChange.Added) {
                connection.surface!.renderSurface.setVisibleAt(index, true);
            }
        };
        connection.disconnected = () => {
            if (!this._isDetaching) {
                this.detachedCount++;
                this._log.push(`${this._name}.detached`);
            }
        };
        this.connection = connection;
    }

    public get surface(): AlphaTabSurface {
        return this.connection.surface!;
    }

    public get width(): number {
        return this.viewportWidth;
    }

    /**
     * Resizes the root and the viewport and tells the attached surface.
     */
    public set width(value: number) {
        if (value !== this.viewportWidth) {
            this.viewportWidth = value;
            this.connection.viewportChanged();
        }
    }

    public get height(): number {
        return this.viewportHeight;
    }

    public set height(value: number) {
        if (value !== this.viewportHeight) {
            this.viewportHeight = value;
            this.connection.viewportChanged();
        }
    }

    /**
     * Attaches with {@link renderScale} and {@link coordinateScale}.
     */
    public attach(surface: AlphaTabSurface): boolean {
        if (this.reportsVisibility) {
            this.connection.useViewportVisibility = false;
        }
        return this.connection.connect(surface, this.renderScale);
    }

    /**
     * Attaches again with another raster density, like a host moved to a display of other scaling.
     */
    public changeRenderScale(scale: number): void {
        this.renderScale = scale;
        this.connection.rescale(scale);
    }

    public detach(): void {
        this._isDetaching = true;
        try {
            this.connection.disconnect();
        } finally {
            this._isDetaching = false;
        }
    }

    /**
     * Changes the visibility of the root.
     */
    public changeVisibility(visible: boolean): void {
        this.isVisible = visible;
        this.connection.rootChanged();
    }

    public pointerDown(x: number, y: number): boolean {
        return this.connection.pointerDown(x, y);
    }

    public pointerMove(x: number, y: number): void {
        this.connection.pointerMove(x, y);
    }

    public pointerUp(x: number, y: number): boolean {
        return this.connection.pointerUp(x, y);
    }

    public scrollToX(offset: number, durationMs: number): void {
        this.scrollAxes.push('x');
        this.scrollOffsets.push(offset);
        this.scrollDurations.push(durationMs);
        this.scrollX = offset;
    }

    public scrollToY(offset: number, durationMs: number): void {
        this.scrollAxes.push('y');
        this.scrollOffsets.push(offset);
        this.scrollDurations.push(durationMs);
        this.scrollY = offset;
    }

    public stopScrolling(): void {
        this.stops++;
        this._log.push(`${this._name}.stop`);
    }
}

/**
 * The result ids of the placeholders showing the image of the current layout and render scale, in layout order.
 * @internal
 */
export function renderedResultIds(model: RenderSurfaceModel): string[] {
    const ids: string[] = [];
    for (let i = 0; i < model.count; i++) {
        if (model.imageAt(i) !== null && !model.isImageStale(i)) {
            ids.push(model.resultIdAt(i));
        }
    }
    return ids;
}

/**
 * Records highlight notifications as `h:<index>:<group>` and `clear`.
 * @internal
 */
export class RecordingHighlightListener implements IRenderSurfaceHighlightListener {
    public log: string[] = [];

    public highlight(index: number, groupId: string): void {
        this.log.push(`h:${index}:${groupId}`);
    }

    public clearHighlights(): void {
        this.log.push('clear');
    }
}

/**
 * A surface with recording fakes: render requests, discarded results, change deltas and a shared call log.
 * @internal
 */
export class SurfaceFixture {
    public readonly log: string[] = [];
    public readonly clock: FakeClock = new FakeClock();
    public readonly requested: string[] = [];
    public readonly discarded: string[] = [];
    public readonly changes: string[] = [];
    /** The indexes of the placeholders whose image is kept but not shown, from the change deltas. */
    public readonly retained: Set<number> = new Set<number>();
    public readonly surface: AlphaTabSurface;
    public readonly host: TestHost;
    /** The render session of the layout the fixture adds to. */
    public session: number = 0;

    public constructor(width: number, height: number) {
        this.surface = new AlphaTabSurface(
            () => this.clock.now,
            r => {
                this.discarded.push(r.id);
            }
        );
        this.surface.requestRenderResult = id => {
            this.requested.push(id);
            this.log.push(`request:${id}`);
        };
        this.surface.renderSurface.addChangeListener((change, index) => {
            this.changes.push(`${SurfaceFixture.changeName(change)}:${index}`);
            if (change === RenderSurfaceChange.Retained) {
                this.retained.add(index);
            } else if (change !== RenderSurfaceChange.Added && change !== RenderSurfaceChange.Rescaled) {
                this.retained.delete(index);
            }
        });
        this.host = new TestHost('A', this.log, width, height);
    }

    public get images(): FakeImageAdapter {
        return this.host.images;
    }

    /**
     * The number of times another host took the surface or the API object was destroyed.
     */
    public get detachedCount(): number {
        return this.host.detachedCount;
    }

    public get model(): RenderSurfaceModel {
        return this.surface.renderSurface;
    }

    public static changeName(change: RenderSurfaceChange): string {
        switch (change) {
            case RenderSurfaceChange.Added:
                return 'added';
            case RenderSurfaceChange.Filled:
                return 'filled';
            case RenderSurfaceChange.Retained:
                return 'retained';
            case RenderSurfaceChange.Restored:
                return 'restored';
            case RenderSurfaceChange.Released:
                return 'released';
            case RenderSurfaceChange.Rescaled:
                return 'rescaled';
            case RenderSurfaceChange.Cleared:
                return 'cleared';
            case RenderSurfaceChange.LayoutFinished:
                return 'layout';
            default:
                return 'size';
        }
    }

    /**
     * Attaches the fixture host with the same render and coordinate scale.
     */
    public attach(scale: number): void {
        this.host.renderScale = scale;
        this.host.coordinateScale = scale;
        if (!this.host.attach(this.surface)) {
            this.log.push('A.refused');
        }
    }

    /**
     * The result ids of the placeholders showing a current image, see {@link renderedResultIds}.
     */
    public renderedIds(): string {
        return renderedResultIds(this.surface.renderSurface).join(',');
    }

    /**
     * Reports the visibility of the placeholder with the given result id like a host.
     */
    public setVisible(id: string, visible: boolean): void {
        const model = this.surface.renderSurface;
        for (let i = 0; i < model.count; i++) {
            if (model.resultIdAt(i) === id) {
                model.setVisibleAt(i, visible);
                return;
            }
        }
    }

    /**
     * Starts a layout of the given render session.
     */
    public beginLayout(session: number): void {
        this.session = session;
        this.surface.renderSurface.beginLayout(session);
    }

    /**
     * Adds a partial of 100x50 units at the given position to the current layout.
     */
    public add(id: string, x: number, y: number): void {
        this.surface.renderSurface.add(SurfaceFixture.partial(id, x, y), this.session);
    }

    /**
     * Delivers the rendered image of `id` at the render scale of the surface.
     */
    public fill(id: string): void {
        this.surface.renderSurface.fill(SurfaceFixture.rendered(id), this.session, this.surface.renderScale);
    }

    /**
     * a: 0..100, b: 100..200, c: 400..500 port units at scale 2.
     */
    public addColumn(): void {
        this.add('a', 0, 0);
        this.add('b', 0, 50);
        this.add('c', 0, 200);
    }

    public scrollTo(x: number, y: number): void {
        this.host.scrollX = x;
        this.host.scrollY = y;
        this.surface.viewportChanged();
    }

    public static partial(id: string, x: number, y: number): RenderFinishedEventArgs {
        const result = new RenderFinishedEventArgs();
        result.id = id;
        result.x = x;
        result.y = y;
        result.width = 100;
        result.height = 50;
        result.totalWidth = 200;
        result.totalHeight = 500;
        return result;
    }

    public static rendered(id: string): RenderFinishedEventArgs {
        const result = SurfaceFixture.partial(id, 0, 0);
        result.renderResult = id;
        return result;
    }
}

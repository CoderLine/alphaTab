import { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import type { IHostRoot } from '@coderline/alphatab/platform/hosted/IHostRoot';
import type { IRenderImageAdapter } from '@coderline/alphatab/platform/hosted/IRenderImageAdapter';
import type { IScrollPort } from '@coderline/alphatab/platform/hosted/IScrollPort';
import {
    type IRenderSurfaceHighlightListener,
    RenderSurfaceChange
} from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';

/**
 * A clock the test advances by hand.
 * @internal
 */
export class FakeClock {
    public now: number = 0;
}

/**
 * An image adapter recording its calls; images are the render results with an "image-" prefix.
 * @internal
 */
export class FakeImageAdapter implements IRenderImageAdapter {
    private readonly _name: string;
    private readonly _log: string[];
    public created: string[] = [];
    public released: string[] = [];
    public retentionBudget: number = 0;
    public canDraw: boolean = true;

    public constructor(name: string, log: string[]) {
        this._name = name;
        this._log = log;
    }

    public create(result: RenderFinishedEventArgs): unknown | null {
        const raw = result.renderResult as string;
        this.created.push(raw);
        return this.canDraw ? `image-${raw}` : null;
    }

    public release(image: unknown): void {
        const name = image as string;
        this.released.push(name);
        this._log.push(`${this._name}.release:${name}`);
    }
}

/**
 * A native-style host: one object is root and scroll port, visible while its viewport has a width.
 * @internal
 */
export class FakeHost implements IHostRoot, IScrollPort {
    private readonly _name: string;
    private readonly _log: string[];
    public viewportWidth: number;
    public viewportHeight: number;
    public scrollX: number = 0;
    public scrollY: number = 0;
    public contentLeft: number = 0;
    public contentTop: number = 0;
    public stops: number = 0;
    public scrollAxes: string[] = [];
    public scrollOffsets: number[] = [];
    public scrollDurations: number[] = [];

    public constructor(name: string, log: string[], width: number, height: number) {
        this._name = name;
        this._log = log;
        this.viewportWidth = width;
        this.viewportHeight = height;
    }

    public get width(): number {
        return this.viewportWidth;
    }

    public get height(): number {
        return this.viewportHeight;
    }

    public get isVisible(): boolean {
        return this.viewportWidth > 0;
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
    public readonly surface: AlphaTabSurface;
    public readonly images: FakeImageAdapter;
    public readonly host: FakeHost;
    public detachedCount: number = 0;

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
        });
        this.images = new FakeImageAdapter('A', this.log);
        this.host = new FakeHost('A', this.log, width, height);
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
        this.surface.attach(this.host, this.host, this.images, scale, scale, () => {
            this.detachedCount++;
            this.log.push('A.detached');
        });
    }

    /**
     * Adds a partial of 100x50 units at the given position to the current layout.
     */
    public add(id: string, x: number, y: number): void {
        this.surface.renderSurface.add(SurfaceFixture.partial(id, x, y), this.surface.renderSurface.sessionId);
    }

    /**
     * Delivers the rendered image of `id` at the render scale of the surface.
     */
    public fill(id: string): void {
        this.surface.renderSurface.fill(
            SurfaceFixture.rendered(id),
            this.surface.renderSurface.sessionId,
            this.surface.renderScale
        );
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

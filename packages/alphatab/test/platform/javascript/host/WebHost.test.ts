/**
 * Pins the DOM the web host paints from the hosted models, as the browser UI of alphaTab 1.9 wrote it, and the
 * behaviour of its observers, scroll port and mouse input.
 *
 * @target web
 */
import { PlayerSettings, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import { AlphaTabSurface, type SurfacePointerEventArgs } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { RenderPlaceholderState } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import { WebHost } from '@coderline/alphatab/platform/javascript/host/WebHost';
import { WebScrollPort } from '@coderline/alphatab/platform/javascript/host/WebScrollPort';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import { describe, expect, it } from 'vitest';
import { describeDom, type FakeElement, FakeWindow } from './FakeDom';

const partialWidth = 1000;
const partialHeight = 250;

function partials(count: number): RenderFinishedEventArgs[] {
    const results: RenderFinishedEventArgs[] = [];
    for (let i = 0; i < count; i++) {
        const r = new RenderFinishedEventArgs();
        r.id = `p${i}`;
        r.x = 0;
        r.y = i * partialHeight;
        r.width = partialWidth;
        r.height = partialHeight;
        r.totalWidth = partialWidth;
        r.totalHeight = (i + 1) * partialHeight;
        r.firstMasterBarIndex = i;
        r.lastMasterBarIndex = i;
        results.push(r);
    }
    return results;
}

function rendered(layout: RenderFinishedEventArgs): RenderFinishedEventArgs {
    const r = new RenderFinishedEventArgs();
    r.id = layout.id;
    r.renderResult = `<svg id="${layout.id}"><g class="b${layout.id}"></g><g class="b${layout.id}-other"></g></svg>`;
    return r;
}

class HostFixture {
    public readonly window: FakeWindow;
    public readonly root: FakeElement;
    public readonly player: PlayerSettings = new PlayerSettings();
    public readonly clock = { now: 1000 };
    public readonly requested: string[] = [];
    public readonly surface: AlphaTabSurface;
    public readonly host: WebHost;
    public detachedCount: number = 0;
    private _session: number = 0;

    public constructor(window: FakeWindow = new FakeWindow()) {
        this.window = window;
        this.root = window.document.createElement('div');
        this.root.offsetWidth = 1000;
        this.root.offsetHeight = 600;
        window.document.body.appendChild(this.root);
        this.player.nativeBrowserSmoothScroll = false;
        this.surface = new AlphaTabSurface(
            () => this.clock.now,
            () => {}
        );
        this.surface.requestRenderResult = id => this.requested.push(id);
        this.host = new WebHost(this.rootElement, 'at', () => this.player);
        this.host.onDetached = () => this.detachedCount++;
        this.host.attach(this.surface);
    }

    public get rootElement(): HTMLElement {
        return this.root as unknown as HTMLElement;
    }

    public get surfaceElement(): FakeElement {
        return this.host.surfaceElement as unknown as FakeElement;
    }

    public placeholder(index: number): FakeElement {
        return this.host.painter.placeholderAt(index) as unknown as FakeElement;
    }

    public layout(results: RenderFinishedEventArgs[], finish: boolean = true): void {
        const model = this.surface.renderSurface;
        this._session++;
        model.beginLayout(this._session);
        for (const r of results) {
            model.add(r, this._session);
        }
        if (finish) {
            this.finishLayout(results);
        }
    }

    public finishLayout(results: RenderFinishedEventArgs[]): void {
        const last = results[results.length - 1];
        this.surface.renderSurface.endLayout(this._session, last.totalWidth, last.totalHeight);
    }

    public visibility(index: number, isIntersecting: boolean, rootWidth: number = 1000, rootHeight: number = 500) {
        const p = this.placeholder(index);
        this.window.intersectionObserverOf(p).report(p, isIntersecting, rootWidth, rootHeight);
    }

    public fill(layout: RenderFinishedEventArgs): void {
        this.surface.renderSurface.fill(rendered(layout), this._session, this.surface.renderScale);
    }
}

/**
 * The DOM of the alphaTab element with the given placeholders, as alphaTab 1.9 wrote it.
 */
function surfaceDom(height: number, placeholders: string[]): string {
    return `div
  div.at-surface.at [fontSize:0;overflow:hidden;lineHeight:0;position:relative;width:1000px;height:${height}px]
${placeholders.join('')}`;
}

function placeholderDom(index: number, top: number, height: number, filled: boolean, highlighted: boolean = false) {
    let dom = `    div [zIndex:1;position:absolute;left:0px;top:${top}px;width:1000px;height:${height}px;display:inline-block]\n`;
    if (filled) {
        const id = `p${index}`;
        dom += `      svg <svg id="${id}"><g class="b${id}"></g><g class="b${id}-other"></g></svg>
        g.b${id}${highlighted ? '.at-highlight' : ''}
        g.b${id}-other
`;
    }
    return dom;
}

describe('WebSurfacePainter', () => {
    it('paints-the-dom-of-alphatab-1-9', () => {
        const f = new HostFixture();
        const results = partials(3);

        f.layout(results);
        expect(describeDom(f.root)).toBe(
            surfaceDom(750, [
                placeholderDom(0, 0, 250, false),
                placeholderDom(1, 250, 250, false),
                placeholderDom(2, 500, 250, false)
            ])
        );

        for (let i = 0; i < 3; i++) {
            f.visibility(i, true);
        }
        expect(f.requested).toEqual(['p0', 'p1', 'p2']);
        for (const r of results) {
            f.fill(r);
        }
        const filled = surfaceDom(750, [
            placeholderDom(0, 0, 250, true),
            placeholderDom(1, 250, 250, true),
            placeholderDom(2, 500, 250, true)
        ]);
        expect(describeDom(f.root)).toBe(filled);

        f.surface.renderSurface.highlight('bp1', 1);
        expect(describeDom(f.root)).toBe(
            surfaceDom(750, [
                placeholderDom(0, 0, 250, true),
                placeholderDom(1, 250, 250, true, true),
                placeholderDom(2, 500, 250, true)
            ])
        );

        f.surface.renderSurface.removeHighlights();
        expect(describeDom(f.root)).toBe(filled);

        // a shorter re-layout reuses the placeholders by index and removes the rest
        const relayout = partials(2);
        relayout[1].height = 300;
        f.layout(relayout);
        expect(describeDom(f.root)).toBe(
            surfaceDom(500, [placeholderDom(0, 0, 250, true), placeholderDom(1, 250, 300, true)])
        );
    });

    it('reuses-placeholders-by-index', () => {
        const f = new HostFixture();
        f.layout(partials(3));
        const before = [f.placeholder(0), f.placeholder(1), f.placeholder(2)];
        f.visibility(0, true);
        f.fill(partials(1)[0]);

        const next = partials(4).map(r => {
            r.id = `n${r.id}`;
            return r;
        });
        f.layout(next, false);
        expect(f.placeholder(0)).toBe(before[0]);
        expect(f.placeholder(1)).toBe(before[1]);
        expect(f.placeholder(2)).toBe(before[2]);
        expect(f.surfaceElement.children.length).toBe(4);
        // the stale image stays until its replacement arrives
        expect(f.placeholder(0).children.length).toBe(1);
        // every layout observes the placeholder again for the new result id
        const observer = f.window.intersectionObserverOf(f.placeholder(0));
        expect(observer.options!.threshold).toEqual([0, 0.01, 1]);
        expect(observer.options!.rootMargin).toBeUndefined();
        f.requested.splice(0);
        f.visibility(0, true);
        expect(f.requested).toEqual(['np0']);
    });

    it('sizes-the-surface-and-cursors-on-layout-finished-only', () => {
        const f = new HostFixture();
        f.surface.cursors.show();
        const results = partials(3);
        f.layout(results, false);
        const cursors = f.host.cursors.cursorWrapper as unknown as FakeElement;
        expect(f.surfaceElement.style.width).toBe('');
        expect(f.surfaceElement.style.height).toBe('');
        expect(cursors.style.width).toBe('');

        f.finishLayout(results);
        expect(f.surfaceElement.style.width).toBe('1000px');
        expect(f.surfaceElement.style.height).toBe('750px');
        expect(cursors.style.width).toBe('1000px');
        expect(cursors.style.height).toBe('750px');
    });

    it('paints-the-scroll-mode-overflow-at-once', () => {
        const f = new HostFixture();
        f.layout(partials(2));
        const style = f.surfaceElement.style;
        f.surface.renderSurface.setOverflow(620, true);
        expect(style.boxSizing).toBe('content-box');
        expect(style.paddingBottom).toBe('620px');
        f.surface.renderSurface.setOverflow(0, true);
        expect(style.boxSizing).toBe('');
        expect(style.paddingBottom).toBe('');
        expect(style.paddingRight).toBe('');
        f.surface.renderSurface.setOverflow(300, false);
        expect(style.paddingRight).toBe('300px');
        expect(style.paddingBottom).toBe('');
        // both axes are kept as alphaTab 1.9 kept them, with fractional values
        f.surface.renderSurface.setOverflow(120.5, true);
        expect(style.paddingRight).toBe('300px');
        expect(style.paddingBottom).toBe('120.5px');
    });

    it('reapplies-highlights-on-restore', () => {
        const f = new HostFixture();
        const results = partials(8);
        f.layout(results);
        for (let i = 0; i < 8; i++) {
            f.visibility(i, true);
            f.fill(results[i]);
            if (i > 0) {
                f.visibility(i - 1, false);
            }
        }
        const model = f.surface.renderSurface;
        expect(model.stateAt(6)).toBe(RenderPlaceholderState.Retained);
        expect(f.placeholder(6).children.length).toBe(0);

        // highlighted while retained: applied when the kept nodes are shown again
        model.highlight('bp6', 6);
        f.requested.splice(0);
        f.visibility(6, true);
        expect(f.requested.length).toBe(0);
        const highlighted = f.placeholder(6).getElementsByClassName('bp6');
        expect(highlighted.item(0).classes).toContain('at-highlight');
        expect(f.placeholder(6).getElementsByClassName('bp6-other').item(0).classes).not.toContain('at-highlight');

        model.removeHighlights();
        expect(highlighted.item(0).classes).not.toContain('at-highlight');
    });
});

describe('WebVisibilityFeeder', () => {
    it('derives-the-retention-budget-from-the-root-bounds', () => {
        const window = new FakeWindow();
        window.devicePixelRatio = 2;
        const f = new HostFixture(window);
        // before any intersection: 2 Full HD viewports
        expect(f.host.images.retentionBudget).toBe(2 * 1920 * 1080 * 4);
        f.layout(partials(1));
        f.visibility(0, true, 800, 400);
        expect(f.host.images.retentionBudget).toBe(2 * 800 * 400 * 4);
        // an observer without root bounds keeps the last viewport
        f.visibility(0, true, 0, 0);
        expect(f.host.images.retentionBudget).toBe(2 * 800 * 400 * 4);
    });

    it('keeps-two-viewports-of-detached-partials-and-at-least-two', () => {
        const f = new HostFixture();
        const results = partials(8);
        f.layout(results);
        for (let i = 0; i < 8; i++) {
            f.visibility(i, true);
            f.fill(results[i]);
            if (i > 0) {
                f.visibility(i - 1, false);
            }
        }
        // 2 viewports of 1000x500 hold 4 partials of 1000x250
        const model = f.surface.renderSurface;
        const retained: number[] = [];
        for (let i = 0; i < 8; i++) {
            if (model.stateAt(i) === RenderPlaceholderState.Retained) {
                retained.push(i);
            }
        }
        expect(retained).toEqual([3, 4, 5, 6]);

        // a tiny viewport still keeps 2
        f.visibility(7, false, 10, 10);
        let kept = 0;
        for (let i = 0; i < 8; i++) {
            if (model.stateAt(i) === RenderPlaceholderState.Retained) {
                kept++;
            }
        }
        expect(kept).toBe(2);
    });

    it('does-not-observe-without-lazy-loading', () => {
        const f = new HostFixture();
        f.surface.renderSurface.lazyLoading = false;
        f.layout(partials(1));
        expect(() => f.window.intersectionObserverOf(f.placeholder(0))).toThrow();
    });
});

describe('WebHostRetention', () => {
    function scrollThrough(f: HostFixture, count: number): RenderFinishedEventArgs[] {
        const results = partials(count);
        f.layout(results);
        for (let i = 0; i < count; i++) {
            f.visibility(i, true);
            f.fill(results[i]);
            if (i > 0) {
                f.visibility(i - 1, false);
            }
        }
        return results;
    }

    function isHighlighted(p: FakeElement, groupId: string): boolean {
        const elements = p.getElementsByClassName(groupId);
        return elements.length > 0 && elements.item(0).classes.includes('at-highlight');
    }

    it('restores-recent-partials-and-requests-released-ones-again', () => {
        const f = new HostFixture();
        const results = scrollThrough(f, 8);
        expect(f.requested.length).toBe(8);

        // scroll back by one: restored from the kept DOM without a render request
        f.visibility(6, true);
        expect(f.requested.length).toBe(8);
        expect(f.placeholder(6).children.length).toBe(1);

        // a released partial is requested again and filled when the result arrives
        expect(f.placeholder(1).children.length).toBe(0);
        f.visibility(1, true);
        expect(f.requested).toEqual([...results.map(r => r.id), results[1].id]);
        f.fill(results[1]);
        expect(f.placeholder(1).children.length).toBe(1);
    });

    it('keeps-results-arriving-for-off-screen-partials', () => {
        const f = new HostFixture();
        const results = partials(1);
        f.layout(results);
        f.visibility(0, true);
        expect(f.requested.length).toBe(1);
        f.visibility(0, false);
        f.fill(results[0]);
        expect(f.placeholder(0).children.length).toBe(0);
        expect(f.surface.renderSurface.stateAt(0)).toBe(RenderPlaceholderState.Retained);

        f.visibility(0, true);
        expect(f.requested.length).toBe(1);
        expect(f.placeholder(0).children.length).toBe(1);
    });

    it('reapplies-highlights-to-repainted-partials', () => {
        const f = new HostFixture();
        const results = scrollThrough(f, 8);
        const model = f.surface.renderSurface;
        model.highlight('bp1', 1);

        // partial 1 was released: its result is requested again and arrives with fresh elements
        f.visibility(1, true);
        expect(f.requested[f.requested.length - 1]).toBe(results[1].id);
        f.fill(results[1]);
        expect(isHighlighted(f.placeholder(1), 'bp1')).toBe(true);
        expect(isHighlighted(f.placeholder(1), 'bp1-other')).toBe(false);

        // re-applied elements are cleared like the others
        model.removeHighlights();
        expect(isHighlighted(f.placeholder(1), 'bp1')).toBe(false);
    });

    it('does-not-reapply-removed-highlights', () => {
        const f = new HostFixture();
        const results = scrollThrough(f, 8);
        const model = f.surface.renderSurface;
        model.highlight('bp1', 1);
        model.removeHighlights();

        f.visibility(1, true);
        f.fill(results[1]);
        expect(isHighlighted(f.placeholder(1), 'bp1')).toBe(false);
    });

    it('highlights-results-arriving-while-a-highlight-is-active', () => {
        const f = new HostFixture();
        const results = partials(2);
        f.layout(results);
        f.surface.renderSurface.highlight('bp1', 1);

        f.visibility(0, true);
        f.visibility(1, true);
        f.fill(results[0]);
        f.fill(results[1]);
        expect(isHighlighted(f.placeholder(1), 'bp1')).toBe(true);
        expect(isHighlighted(f.placeholder(0), 'bp0')).toBe(false);
    });
});

describe('WebCursorPainter', () => {
    /**
     * The style writes of alphaTab 1.9 creating the bar and the beat cursor.
     */
    const createdBar: string[] = [
        'position=absolute',
        'width=100px',
        'height=100px',
        'transform=translate(0px, 0px) scale(0.01, 0.01)',
        'transformOrigin=top left',
        'position=absolute',
        'left=0',
        'top=0',
        'willChange=transform',
        'width=100px',
        'height=100px',
        'transform=translate(0px, 0px) scale(0.01, 0.01)',
        'transformOrigin=top left'
    ];
    const createdBeat: string[] = [
        'position=absolute',
        'width=100px',
        'height=100px',
        'transform=translate(0px, 0px) scale(0.01, 0.01)',
        'transformOrigin=top left',
        'position=absolute',
        'transition=all 0s linear',
        'left=0',
        'top=0',
        'willChange=transform',
        'width=300px',
        'height=100px',
        'transform=translate(0px, 0px) scale(0.01, 0.01) translateX(-50%)',
        'transformOrigin=top left'
    ];

    function create() {
        const f = new HostFixture();
        f.surface.cursors.show();
        return { f, model: f.surface.cursors, painted: f.host.cursors };
    }

    function logOf(e: HTMLElement | null): string[] {
        return (e as unknown as FakeElement).styleLog;
    }

    function cursorsDom(selection: string): string {
        return `div [position:relative;textAlign:left]
  div.at-cursors [position:absolute;zIndex:1000;display:inline;pointerEvents:none]
    div.at-selection [position:absolute]
${selection}    div.at-cursor-bar [position:absolute;width:100px;height:100px;transform:translate(0px, 0px) scale(0.01, 0.01);transformOrigin:top left;left:0;top:0;willChange:transform]
    div.at-cursor-beat [position:absolute;width:300px;height:100px;transform:translate(0px, 0px) scale(0.01, 0.01) translateX(-50%);transformOrigin:top left;transition:all 0s linear;left:0;top:0;willChange:transform]
  div.at-surface.at [fontSize:0;overflow:hidden;lineHeight:0;position:relative]
`;
    }

    it('creates-the-cursor-elements-of-alphatab-1-9', () => {
        const { f, painted } = create();
        expect(describeDom(f.root)).toBe(cursorsDom(''));
        expect(logOf(painted.barCursor)).toEqual(createdBar);
        expect(logOf(painted.beatCursor)).toEqual(createdBeat);
        expect(f.root.styleLog).toEqual(['position=relative', 'textAlign=left']);
        expect(f.root.children[0]).toBe(painted.cursorWrapper);
    });

    it('writes-the-jump-and-the-transition-as-two-style-changes', () => {
        const { f, model, painted } = create();
        const beat = logOf(painted.beatCursor);
        const created = beat.length;

        // jump: placeBeatCursor
        f.clock.now += 16;
        model.transitionToX(0, 50);
        model.setBeatCursorBounds(50, 10, 1, 80);
        expect(beat.slice(created)).toEqual([
            'transition=transform 0ms linear',
            'transform=translate(50px, 0px) scale(0.01, 0.01) translateX(-50%)',
            'transformOrigin=top left',
            'transform=translate(50px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left'
        ]);
        const jumped = beat.length;

        // next frame: transitionBeatCursor
        f.clock.now += 16;
        model.transitionToX(400, 120);
        expect(beat.slice(jumped)).toEqual([
            'transition=transform 400ms linear',
            'transform=translate(120px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left'
        ]);

        // stopped while transitioning, then a jump at a line wrap
        f.clock.now += 100;
        model.stopAnimation();
        expect(beat[beat.length - 1]).toBe('transition=none');

        f.clock.now += 50;
        model.transitionToX(0, 10);
        model.setBeatCursorBounds(10, 200, 1, 80);
        f.clock.now += 16;
        model.transitionToX(300, 90);

        expect(beat.slice(created)).toEqual([
            'transition=transform 0ms linear',
            'transform=translate(50px, 0px) scale(0.01, 0.01) translateX(-50%)',
            'transformOrigin=top left',
            'transform=translate(50px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left',
            'transition=transform 400ms linear',
            'transform=translate(120px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left',
            'transition=none',
            'transition=transform 0ms linear',
            'transform=translate(10px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left',
            'transform=translate(10px, 200px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left',
            'transition=transform 300ms linear',
            'transform=translate(90px, 200px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left'
        ]);
    });

    it('writes-every-container-call-like-alphatab-1-9', () => {
        const { f, model, painted } = create();
        const beat = logOf(painted.beatCursor);
        const created = beat.length;

        // a stop without a running transition, and the same placement twice
        model.stopAnimation();
        model.setBeatCursorBounds(30, 10, 1, 80);
        model.setBeatCursorBounds(30, 10, 1, 80);
        expect(beat.slice(created)).toEqual([
            'transition=none',
            'transform=translate(30px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left',
            'transform=translate(30px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left'
        ]);

        // a placement keeping x after a transition keeps the target of the transition
        const placed = beat.length;
        f.clock.now += 16;
        model.transitionToX(200, 70);
        model.setBeatCursorBounds(Number.NaN, 90, Number.NaN, Number.NaN);
        expect(beat.slice(placed)).toEqual([
            'transition=transform 200ms linear',
            'transform=translate(70px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left',
            'transform=translate(70px, 90px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left'
        ]);
    });

    it('places-the-bar-cursor-and-keeps-nan-values', () => {
        const { model, painted } = create();
        model.setBarCursorBounds(40, 10, 200, 80);
        model.setBarCursorBounds(Number.NaN, 300, Number.NaN, Number.NaN);
        expect(logOf(painted.barCursor)).toEqual([
            ...createdBar,
            'transform=translate(40px, 10px) scale(2, 0.8)',
            'transformOrigin=top left',
            'transform=translate(40px, 300px) scale(2, 0.8)',
            'transformOrigin=top left'
        ]);
        expect((painted.barCursor as unknown as FakeElement).style.transform).toBe(
            'translate(40px, 300px) scale(2, 0.8)'
        );

        model.setBeatCursorBounds(30, 10, 1, 80);
        model.setBeatCursorBounds(Number.NaN, 90, Number.NaN, Number.NaN);
        expect(logOf(painted.beatCursor)).toEqual([
            ...createdBeat,
            'transform=translate(30px, 10px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left',
            'transform=translate(30px, 90px) scale(0.01, 0.8) translateX(-50%)',
            'transformOrigin=top left'
        ]);
    });

    it('paints-the-selection-like-alphatab-1-9', () => {
        const { f, model } = create();
        const blocks = [new Bounds(20, 10, 300, 80), new Bounds(0, 100, 500, 80)];
        const paint = (list: Bounds[]) => {
            model.clearSelection();
            for (const b of list) {
                model.addSelection(b);
            }
        };
        const block1 =
            '      div [position:absolute;width:100px;height:100px;transform:translate(20px, 10px) scale(3, 0.8);transformOrigin:top left]\n';
        const block2 =
            '      div [position:absolute;width:100px;height:100px;transform:translate(0px, 100px) scale(5, 0.8);transformOrigin:top left]\n';

        paint(blocks);
        expect(describeDom(f.root)).toBe(cursorsDom(block1 + block2));

        paint([blocks[1]]);
        expect(describeDom(f.root)).toBe(cursorsDom(block2));

        paint([]);
        expect(describeDom(f.root)).toBe(cursorsDom(''));
    });

    it('removes-the-elements-while-hidden-and-creates-new-ones-on-show', () => {
        const f = new HostFixture();
        const model = f.surface.cursors;
        expect(f.host.cursors.cursorWrapper).toBeNull();
        model.show();
        const first = f.host.cursors.cursorWrapper;
        expect(first).not.toBeNull();
        model.hide();
        expect(f.host.cursors.cursorWrapper).toBeNull();
        expect(f.root.children.includes(first as unknown as FakeElement)).toBe(false);
        model.show();
        expect(f.host.cursors.cursorWrapper).not.toBe(first);
        expect(f.root.children[0]).toBe(f.host.cursors.cursorWrapper);
    });
});

describe('WebScrollPort', () => {
    it('resolves-html-body-to-the-scrolling-element', () => {
        const window = new FakeWindow();
        const doc = window.document as unknown as Document;
        expect(WebScrollPort.resolveScrollElement(doc, 'html,body')).toBe(window.document.scrollingElement);
        const custom = window.document.createElement('div');
        window.document.selectors.set('#scroller', custom);
        expect(WebScrollPort.resolveScrollElement(doc, '#scroller')).toBe(custom);
        expect(WebScrollPort.resolveScrollElement(doc, custom as unknown as HTMLElement)).toBe(custom);
    });

    it('caches-the-content-offset-until-a-resize-or-scroll', () => {
        const f = new HostFixture();
        const scroller = f.window.document.createElement('div');
        scroller.rect = { left: 10, top: 50, width: 400, height: 300 };
        scroller.scrollTop = 100;
        f.window.document.selectors.set('#scroller', scroller);
        f.player.scrollElement = '#scroller';
        const port = new WebScrollPort(
            f.rootElement,
            f.host.window,
            () => f.player,
            () => {}
        );
        port.start();
        f.root.rect = { left: 30, top: 80, width: 1000, height: 600 };
        f.window.pageYOffset = 20;

        expect(port.contentTop).toBe(80 + 20 + 100 - (50 + 20));
        expect(port.contentLeft).toBe(30 - 10);
        expect(port.viewportWidth).toBe(400);
        expect(port.viewportHeight).toBe(300);

        f.root.rect = { left: 30, top: 0, width: 1000, height: 600 };
        expect(port.contentTop).toBe(130);

        f.window.document.listeners.fire('scroll', {});
        expect(port.contentTop).toBe(0 + 20 + 100 - 70);

        f.root.rect = { left: 30, top: 10, width: 1000, height: 600 };
        f.window.resizeObserverOf(scroller).callback();
        expect(port.contentTop).toBe(60);
        port.stop();
    });

    it('tweens-on-animation-frames-and-cancels', () => {
        const f = new HostFixture();
        const port = f.host.port;
        const element = port.element as unknown as FakeElement;
        expect(element).toBe(f.window.document.scrollingElement);

        port.scrollToY(500, 100);
        f.window.runFrame(1000);
        expect(element.scrollTop).toBe(0);
        f.window.runFrame(1050);
        expect(element.scrollTop).toBe(250);

        // a new scroll replaces the running tween
        port.scrollToX(300, 100);
        f.window.runFrame(1060);
        f.window.runFrame(1110);
        expect(element.scrollTop).toBe(250);
        expect(element.scrollLeft).toBe(150);

        port.stopScrolling();
        f.window.runFrame(1200);
        expect(element.scrollLeft).toBe(150);
        expect(f.window.frames.length).toBe(0);

        // the surface scrolls at once below 10 ms
        f.surface.scrollToY(42.5, 5);
        expect(element.scrollTop).toBe(42.5);
    });

    it('uses-native-smooth-scrolling-outside-smooth-scroll-mode', () => {
        const f = new HostFixture();
        const element = f.host.port.element as unknown as FakeElement;
        f.player.nativeBrowserSmoothScroll = true;
        f.player.scrollMode = ScrollMode.Continuous;
        f.surface.scrollToY(400, 300);
        expect(element.scrollToCalls).toEqual([{ top: 400, behavior: 'smooth' }]);
        expect(f.window.frames.length).toBe(0);

        f.player.scrollMode = ScrollMode.Smooth;
        f.surface.scrollToX(400, 300);
        expect(element.scrollToCalls.length).toBe(1);
        expect(f.window.frames.length).toBe(1);
    });

    it('stops-the-tween-when-detached', () => {
        const f = new HostFixture();
        const element = f.host.port.element as unknown as FakeElement;
        f.surface.scrollToY(500, 100);
        f.window.runFrame(1000);
        f.host.detach();
        f.window.runFrame(1050);
        expect(element.scrollTop).toBe(0);
    });
});

describe('WebPointerInput', () => {
    function pointerLog(f: HostFixture) {
        const log: string[] = [];
        const events: unknown[] = [];
        const record = (kind: string) => (e: SurfacePointerEventArgs) => {
            log.push(`${kind}:${e.x},${e.y}`);
            events.push(e.nativeEvent);
        };
        f.surface.pointerPressed.on(record('down'));
        f.surface.pointerMoved.on(record('move'));
        f.surface.pointerReleased.on(record('up'));
        return { log, events };
    }

    it('maps-positions-to-the-surface-and-passes-the-event', () => {
        const f = new HostFixture();
        f.surfaceElement.rect = { left: 20, top: 30, width: 1000, height: 750 };
        f.window.pageXOffset = 5;
        f.window.pageYOffset = 100;
        const { log, events } = pointerLog(f);
        const doc = f.window.document;

        const down = doc.fireMouse(f.surfaceElement, 'mousedown', { button: 0, buttons: 1, pageX: 125, pageY: 230 });
        const move = doc.fireMouse(f.surfaceElement, 'mousemove', { button: 0, buttons: 1, pageX: 135, pageY: 240 });
        // the release outside the element still ends the gesture
        const up = doc.fireMouse(null, 'mouseup', { button: 0, buttons: 0, pageX: 2000, pageY: 240 });
        doc.fireMouse(f.surfaceElement, 'mousemove', { button: 0, buttons: 0, pageX: 1, pageY: 1 });

        expect(log).toEqual(['down:100,100', 'move:110,110', 'up:1975,110']);
        expect(events).toEqual([down, move, up]);
        expect(down.defaultPrevented).toBe(false);
        expect(doc.listeners.count('mousemove')).toBe(0);
    });

    it('prevents-the-default-when-a-handler-takes-the-press', () => {
        const f = new HostFixture();
        f.surface.pointerPressed.on(e => e.preventDefault());
        f.surface.pointerReleased.on(e => e.preventDefault());
        const doc = f.window.document;
        const down = doc.fireMouse(f.surfaceElement, 'mousedown', { button: 0, buttons: 1 });
        const move = doc.fireMouse(null, 'mousemove', { buttons: 1 });
        const up = doc.fireMouse(null, 'mouseup', { button: 0 });
        expect(down.defaultPrevented).toBe(true);
        expect(move.defaultPrevented).toBe(false);
        expect(up.defaultPrevented).toBe(true);
    });

    it('ignores-other-buttons-and-ends-a-lost-release', () => {
        const f = new HostFixture();
        const { log } = pointerLog(f);
        const doc = f.window.document;
        doc.fireMouse(f.surfaceElement, 'mousedown', { button: 2, buttons: 2 });
        doc.fireMouse(f.surfaceElement, 'mousemove', { buttons: 2 });
        expect(log).toEqual([]);

        doc.fireMouse(f.surfaceElement, 'mousedown', { button: 0, buttons: 1 });
        // released outside the window: the next move without the button ends the gesture
        doc.fireMouse(null, 'mousemove', { buttons: 0, pageX: 7 });
        doc.fireMouse(null, 'mousemove', { buttons: 0, pageX: 8 });
        expect(log).toEqual(['down:0,0', 'up:7,0']);
    });
});

describe('WebHost', () => {
    it('takes-every-global-from-the-element-window', () => {
        const window = new FakeWindow();
        window.devicePixelRatio = 1.5;
        const f = new HostFixture(window);
        f.layout(partials(1));
        f.surface.scrollToY(100, 100);

        // nothing in this test defines the globals: any use of them would throw
        expect('document' in globalThis).toBe(false);
        expect(window.resizeObservers.length).toBe(2);
        expect(window.intersectionObservers.length).toBe(2);
        expect(window.frames.length).toBe(1);
        expect(window.mediaQueries.map(q => q.media)).toEqual(['(resolution: 1.5dppx)']);
        expect(f.surface.renderScale).toBe(1.5);
        expect(f.surface.coordinateScale).toBe(1);
        expect(f.surface.useViewportVisibility).toBe(false);
    });

    it('attaches-again-when-the-device-pixel-ratio-changes', () => {
        const f = new HostFixture();
        const results = partials(1);
        f.layout(results);
        f.visibility(0, true);
        f.fill(results[0]);
        f.requested.splice(0);

        f.window.devicePixelRatio = 2;
        f.window.mediaQueries[0].fire();
        expect(f.surface.renderScale).toBe(2);
        expect(f.window.mediaQueries[1].media).toBe('(resolution: 2dppx)');
        expect(f.window.mediaQueries[0].listeners.length).toBe(0);
        // the stale image stays shown until the API object requests the raster image again
        expect(f.requested).toEqual([]);
        f.surface.renderSurface.requestVisible();
        expect(f.requested).toEqual(['p0']);
        expect(f.placeholder(0).children.length).toBe(1);
        expect(f.detachedCount).toBe(0);
    });

    it('reports-root-changes-and-visibility-to-the-surface', () => {
        const f = new HostFixture();
        let resized = 0;
        f.surface.rootResized.on(() => resized++);
        expect(f.surface.rootWidth).toBe(1000);

        f.root.offsetWidth = 0;
        f.root.offsetHeight = 0;
        f.window.resizeObserverOf(f.root).callback();
        expect(f.surface.isVisible).toBe(false);
        let shown = 0;
        f.surface.whenVisible(() => shown++);

        // shown again: visible once it intersects the viewport, not when its size is back
        f.root.offsetWidth = 800;
        f.root.offsetHeight = 600;
        f.window.resizeObserverOf(f.root).callback();
        expect(f.surface.rootWidth).toBe(800);
        expect(f.surface.isVisible).toBe(false);
        expect(shown).toBe(0);
        const observer = f.window.intersectionObserverOf(f.root);
        observer.report(f.root, true);
        expect(shown).toBe(1);
        expect(f.surface.isVisible).toBe(true);
        expect(resized).toBe(2);

        // a second hide and show waits for the intersection again
        f.root.offsetWidth = 0;
        f.root.offsetHeight = 0;
        f.window.resizeObserverOf(f.root).callback();
        f.surface.whenVisible(() => shown++);
        f.root.offsetWidth = 800;
        f.root.offsetHeight = 600;
        f.window.resizeObserverOf(f.root).callback();
        expect(shown).toBe(1);
        observer.report(f.root, true);
        expect(shown).toBe(2);
    });

    it('starts-visible-when-the-element-has-a-layout-box', () => {
        const f = new HostFixture();
        // outside of the viewport but laid out: visible without an intersection
        expect(f.surface.isVisible).toBe(true);
        let shown = 0;
        f.surface.whenVisible(() => shown++);
        expect(shown).toBe(1);
        f.window.intersectionObserverOf(f.root).report(f.root, false);
        expect(f.surface.isVisible).toBe(true);
    });

    it('stops-when-another-host-takes-the-surface', () => {
        const f = new HostFixture();
        f.layout(partials(1));
        f.visibility(0, true);
        f.fill(partials(1)[0]);
        const other = new FakeWindow();
        const otherRoot = other.document.createElement('div');
        otherRoot.offsetWidth = 500;
        const second = new WebHost(otherRoot as unknown as HTMLElement, 'at', () => f.player);
        second.attach(f.surface);

        expect(f.detachedCount).toBe(1);
        expect(f.host.isAttached).toBe(false);
        expect(f.placeholder(0).children.length).toBe(0);
        expect(f.window.intersectionObservers.every(o => o.targets.length === 0)).toBe(true);

        // the first host paints nothing anymore, the second one paints the layout
        f.layout(partials(2));
        expect(f.surfaceElement.children.length).toBe(1);
        expect((second.surfaceElement as unknown as FakeElement).children.length).toBe(2);
        expect(f.surface.rootWidth).toBe(500);
    });

    it('releases-images-on-detach-and-keeps-the-layout', () => {
        const f = new HostFixture();
        const results = partials(2);
        f.layout(results);
        f.visibility(0, true);
        f.fill(results[0]);
        f.host.detach();
        expect(f.detachedCount).toBe(0);
        expect(f.surface.isAttached).toBe(false);
        expect(f.surface.useViewportVisibility).toBe(true);
        expect(f.placeholder(0).children.length).toBe(0);
        expect(f.surfaceElement.children.length).toBe(2);
        expect(f.surface.renderSurface.count).toBe(2);
    });
});

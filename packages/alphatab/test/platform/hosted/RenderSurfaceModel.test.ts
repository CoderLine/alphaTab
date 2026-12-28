import { RenderSurfaceChange } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import { RecordingHighlightListener, SurfaceFixture } from 'test/platform/hosted/HostedFakes';
import { describe, expect, it } from 'vitest';

describe('RenderSurfaceModelTests', () => {
    it('without-viewport-nothing-is-requested', () => {
        const f = new SurfaceFixture(0, 0);
        f.attach(2);
        f.addColumn();
        expect(f.requested.join(',')).toBe('');
        expect(f.surface.renderSurface.contentWidth).toBe(400);
        expect(f.surface.renderSurface.contentHeight).toBe(1000);
    });

    it('viewport-requests-visible-partials-once', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.scrollTo(0, 10);
        expect(f.requested.join(',')).toBe('a,b');
    });

    it('partials-added-inside-the-viewport-are-requested', () => {
        const f = new SurfaceFixture(400, 150);
        f.attach(2);
        f.addColumn();
        expect(f.requested.join(',')).toBe('a,b');
    });

    it('scrolling-away-releases-and-scrolling-back-requests-again', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.fill('b');
        expect(f.renderedIds()).toBe('a,b');

        f.scrollTo(0, 380);
        expect(f.images.released.join(',')).toBe('image-a,image-b');
        expect(f.renderedIds()).toBe('');
        expect(f.requested.join(',')).toBe('a,b,c');

        f.scrollTo(0, 0);
        expect(f.requested.join(',')).toBe('a,b,c,a,b');
    });

    it('partials-within-one-viewport-around-the-viewport-are-requested', () => {
        const f = new SurfaceFixture(400, 100);
        f.addColumn();
        f.host.scrollY = 220;
        // between b and c, neither visible
        f.attach(2);
        expect(f.requested.join(',')).toBe('b,c');

        // right of all partials, level with a and b
        f.host.viewportWidth = 100;
        f.scrollTo(250, 0);
        expect(f.requested.join(',')).toBe('b,c,a');
    });

    it('images-are-kept-until-they-leave-the-render-area', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.fill('b');

        // b is scrolled out of view but stays within one viewport height
        f.host.viewportHeight = 100;
        f.scrollTo(0, 210);
        expect(f.images.released.join(',')).toBe('image-a');
        expect(f.renderedIds()).toBe('b');
        expect(f.requested.join(',')).toBe('a,b,c');

        // c is rendered before it scrolls into view
        f.fill('c');
        expect(f.renderedIds()).toBe('b,c');
    });

    it('results-arriving-outside-the-render-area-are-discarded-without-conversion', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.scrollTo(0, 380);
        f.fill('a');
        expect(f.discarded.join(',')).toBe('a');
        expect(f.images.created.join(',')).toBe('');
        expect(f.renderedIds()).toBe('');
    });

    it('results-of-an-older-render-are-never-converted', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.surface.renderSurface.clear();
        f.fill('a');
        expect(f.discarded.join(',')).toBe('a');
        expect(f.images.created.join(',')).toBe('');
    });

    it('converted-results-are-drawn-at-their-bounds-in-layout-order', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.fill('b');
        f.fill('a');
        const model = f.surface.renderSurface;
        expect(model.imageAt(0)).toBe('image-a');
        expect(model.imageAt(1)).toBe('image-b');
        expect(model.imageAt(2)).toBeNull();
        const a = model.boundsInto(0, new Bounds());
        expect(a.x).toBe(0);
        expect(a.y).toBe(0);
        expect(a.w).toBe(200);
        expect(a.h).toBe(100);
        expect(model.boundsInto(1, new Bounds()).y).toBe(100);
    });

    it('detaching-releases-everything-until-the-next-attach', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.host.detach();
        expect(f.images.released.join(',')).toBe('image-a');

        // a request still in flight when the host detached
        f.fill('b');
        expect(f.images.created.join(',')).toBe('a');
        expect(f.discarded.join(',')).toBe('b');

        f.requested.splice(0, f.requested.length);
        f.attach(2);
        expect(f.requested.join(',')).toBe('a,b');
    });

    it('overflow-extends-the-content', () => {
        const f = new SurfaceFixture(0, 0);
        f.attach(2);
        f.addColumn();
        const model = f.surface.renderSurface;
        model.setOverflow(50, true);
        expect(model.contentHeight).toBe(1100);
        model.setOverflow(30, false);
        expect(model.contentWidth).toBe(460);
        model.setOverflow(0, true);
        expect(model.contentWidth).toBe(400);
        expect(model.contentHeight).toBe(1000);
    });

    it('the-size-only-grows-while-a-layout-runs', () => {
        const f = new SurfaceFixture(0, 0);
        const model = f.surface.renderSurface;
        const sizes: string[] = [];
        model.addChangeListener(change => {
            if (change === RenderSurfaceChange.ContentSize) {
                sizes.push(`${model.contentWidth}x${model.contentHeight}`);
            }
        });
        const layOut = (session: number, width: number, heights: number[], finalHeight: number) => {
            sizes.splice(0, sizes.length);
            model.beginLayout(session);
            for (const height of heights) {
                const partial = SurfaceFixture.partial(`${session}-${height}`, 0, height - 50);
                partial.totalWidth = width;
                partial.totalHeight = height;
                model.add(partial, session);
            }
            model.endLayout(session, width, finalHeight);
        };

        layOut(1, 200, [50, 100, 150], 160);
        expect(sizes.join(',')).toBe('200x50,200x100,200x150,200x160');

        // the same score again
        layOut(2, 200, [50, 100, 150], 160);
        expect(sizes.join(',')).toBe('');

        // narrower and higher
        layOut(3, 100, [50, 100, 150, 200], 210);
        expect(sizes.join(',')).toBe('200x200,100x210');

        // wider and shorter
        layOut(4, 300, [50, 100], 110);
        expect(sizes.join(',')).toBe('300x210,300x110');
    });

    it('clear-drops-placeholders-and-reports-each-index', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.changes.splice(0, f.changes.length);
        f.surface.renderSurface.clear();
        expect(f.surface.renderSurface.count).toBe(0);
        expect(f.images.released.join(',')).toBe('image-a');
        expect(f.changes.join(',')).toBe('cleared:2,cleared:1,cleared:0');
    });

    it('zero-viewport-releases-nothing', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.host.viewportWidth = 0;
        f.host.viewportHeight = 0;
        f.surface.viewportChanged();
        expect(f.images.released.join(',')).toBe('');
        expect(f.renderedIds()).toBe('a');
    });

    it('retention-releases-the-least-recently-hidden-beyond-the-budget', () => {
        const f = new SurfaceFixture(400, 150);
        // one partial is 200x100 device pixels at scale 2
        f.images.retentionBudget = 45000;
        f.host.connection.useViewportVisibility = false;
        f.attach(2);
        const model = f.surface.renderSurface;
        const ids = ['p0', 'p1', 'p2', 'p3'];
        for (let i = 0; i < ids.length; i++) {
            f.add(ids[i], 0, i * 50);
            f.setVisible(ids[i], true);
            f.fill(ids[i]);
        }
        f.changes.splice(0, f.changes.length);

        f.setVisible('p0', false);
        f.setVisible('p1', false);
        expect(f.images.released.join(',')).toBe('');
        f.setVisible('p2', false);
        expect(f.images.released.join(',')).toBe('image-p0');
        expect(f.changes.join(',')).toBe('retained:0,retained:1,retained:2,released:0');
        expect(model.imageAt(0)).toBeNull();
        expect(f.retained.has(0)).toBe(false);
        expect(model.isRenderRequested('p0')).toBe(false);
        expect(f.retained.has(1)).toBe(true);
        expect(model.imageAt(1)).toBeNull();

        // a retained image is shown again without a render
        f.requested.splice(0, f.requested.length);
        f.setVisible('p1', true);
        expect(f.retained.has(1)).toBe(false);
        expect(model.isImageStale(1)).toBe(false);
        expect(model.imageAt(1)).toBe('image-p1');
        expect(f.requested.join(',')).toBe('');

        // p1 is no longer retained: hiding p3 keeps p2 and p3 within the budget
        f.setVisible('p3', false);
        expect(f.images.released.join(',')).toBe('image-p0');

        // a released image is rendered again
        f.setVisible('p0', true);
        expect(f.requested.join(',')).toBe('p0');
    });

    it('retention-keeps-the-two-most-recent-images-regardless-of-the-budget', () => {
        const f = new SurfaceFixture(400, 150);
        f.images.retentionBudget = 1;
        f.host.connection.useViewportVisibility = false;
        f.attach(2);
        const ids = ['p0', 'p1', 'p2'];
        for (let i = 0; i < ids.length; i++) {
            f.add(ids[i], 0, i * 50);
            f.setVisible(ids[i], true);
            f.fill(ids[i]);
        }
        f.setVisible('p0', false);
        f.setVisible('p1', false);
        expect(f.images.released.join(',')).toBe('');
        f.setVisible('p2', false);
        expect(f.images.released.join(',')).toBe('image-p0');
    });

    it('late-result-for-a-hidden-placeholder-is-retained-while-budget-remains', () => {
        const f = new SurfaceFixture(400, 150);
        f.images.retentionBudget = 100000;
        f.host.connection.useViewportVisibility = false;
        f.attach(2);
        const model = f.surface.renderSurface;
        f.add('a', 0, 0);
        f.setVisible('a', true);
        expect(f.requested.join(',')).toBe('a');
        f.setVisible('a', false);
        f.changes.splice(0, f.changes.length);

        f.fill('a');
        expect(f.discarded.join(',')).toBe('');
        expect(f.images.created.join(',')).toBe('a');
        expect(f.retained.has(0)).toBe(true);
        expect(model.imageAt(0)).toBeNull();
        expect(f.changes.join(',')).toBe('retained:0');

        f.setVisible('a', true);
        expect(model.imageAt(0)).toBe('image-a');
        expect(f.requested.join(',')).toBe('a');
    });

    it('reuse-keeps-the-stale-image-until-its-replacement-arrives', () => {
        const f = new SurfaceFixture(400, 150);
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.fill('b');
        const model = f.surface.renderSurface;

        f.beginLayout(1);
        f.add('a2', 0, 0);
        expect(model.imageAt(0)).toBe('image-a');
        expect(model.isImageStale(0)).toBe(true);
        expect(model.isRenderRequested('a2')).toBe(true);
        expect(f.requested.join(',')).toBe('a,b,a2');
        expect(f.images.released.join(',')).toBe('');

        f.fill('a2');
        expect(model.imageAt(0)).toBe('image-a2');
        expect(model.isImageStale(0)).toBe(false);
        expect(f.images.released.join(',')).toBe('image-a');

        f.changes.splice(0, f.changes.length);
        model.endLayout(1, 200, 50);
        expect(model.count).toBe(1);
        expect(f.images.released.join(',')).toBe('image-a,image-b');
        expect(f.changes.join(',')).toBe('cleared:2,cleared:1,size:-1,layout:-1');
    });

    it('layout-without-viewport-reuse-drops-the-stale-image-at-once', () => {
        const f = new SurfaceFixture(400, 150);
        f.add('a', 0, 0);
        f.attach(2);
        f.fill('a');
        const model = f.surface.renderSurface;
        f.beginLayout(1);
        const next = SurfaceFixture.partial('a2', 0, 0);
        next.reuseViewport = false;
        model.add(next, 1);
        expect(f.images.released.join(',')).toBe('image-a');
        expect(model.imageAt(0)).toBeNull();
    });

    it('an-undrawable-result-is-reported-once-per-engine-and-stops-the-requests', () => {
        const f = new SurfaceFixture(400, 150);
        const model = f.surface.renderSurface;
        let reports = 0;
        model.cannotDraw = () => {
            reports++;
        };
        f.images.canDraw = false;
        model.setEngine('svg');
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.fill('b');
        expect(reports).toBe(1);
        expect(model.imageAt(0)).toBeNull();
        expect(model.isRenderRequested('a')).toBe(false);

        f.scrollTo(0, 380);
        f.scrollTo(0, 0);
        expect(f.requested.join(',')).toBe('a,b');

        model.setEngine('svg');
        f.beginLayout(1);
        f.add('a', 0, 0);
        expect(f.requested.join(',')).toBe('a,b');

        model.setEngine('gdi');
        f.beginLayout(2);
        f.add('a', 0, 0);
        expect(f.requested.join(',')).toBe('a,b,a');
        f.fill('a');
        expect(reports).toBe(2);
    });

    it('lazy-loading-off-accepts-every-result-and-releases-nothing', () => {
        const f = new SurfaceFixture(400, 150);
        const model = f.surface.renderSurface;
        model.lazyLoading = () => false;
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.fill('c');
        f.scrollTo(0, 380);
        f.fill('b');
        expect(f.requested.join(',')).toBe('');
        expect(f.discarded.join(',')).toBe('');
        expect(f.images.released.join(',')).toBe('');
        expect(f.renderedIds()).toBe('a,b,c');
    });

    it('lazy-loading-switched-off-still-shows-retained-images', () => {
        const f = new SurfaceFixture(400, 150);
        const model = f.surface.renderSurface;
        f.images.retentionBudget = 100000;
        f.addColumn();
        f.attach(2);
        f.fill('a');
        expect(f.requested.join(',')).toBe('a,b');
        f.scrollTo(0, 380);
        expect(model.imageAt(0)).toBe(null);

        model.lazyLoading = () => false;
        f.scrollTo(0, 0);
        expect(model.imageAt(0)).not.toBe(null);
        expect(f.requested.join(',')).toBe('a,b,c');
        f.scrollTo(0, 380);
        expect(model.imageAt(0)).not.toBe(null);
    });

    it('results-of-an-outdated-session-are-discarded', () => {
        const f = new SurfaceFixture(400, 150);
        f.attach(2);
        const model = f.surface.renderSurface;
        f.beginLayout(1);
        model.add(SurfaceFixture.partial('a', 0, 0), 1);
        f.beginLayout(2);

        // layout and render results of session 1 arriving after session 2 started
        model.add(SurfaceFixture.partial('b', 0, 50), 1);
        model.fill(SurfaceFixture.rendered('a'), 1, 2);
        model.endLayout(1, 200, 100);
        expect(model.count).toBe(1);
        expect(f.discarded.join(',')).toBe('a');

        model.add(SurfaceFixture.partial('c', 0, 0), 2);
        model.fill(SurfaceFixture.rendered('c'), 2, 2);
        model.endLayout(2, 200, 50);
        expect(model.count).toBe(1);
        expect(model.resultIdAt(0)).toBe('c');
        expect(f.renderedIds()).toBe('c');
    });

    it('results-of-an-outdated-render-scale-are-discarded-and-requested-again', () => {
        const f = new SurfaceFixture(400, 150);
        f.add('a', 0, 0);
        f.add('b', 0, 50);
        f.attach(2);
        f.fill('a');
        expect(f.requested.join(',')).toBe('a,b');

        let scaleChanges = 0;
        f.surface.renderScaleChanged.on(() => {
            scaleChanges++;
        });
        f.host.connection.connect(f.surface, 3);
        expect(scaleChanges).toBe(1);

        // the shown image stays until its replacement arrives; b is still requested
        const model = f.surface.renderSurface;
        expect(f.requested.join(',')).toBe('a,b');
        expect(model.imageAt(0)).toBe('image-a');
        expect(model.isImageStale(0)).toBe(true);
        expect(f.images.released.join(',')).toBe('');

        // a visibility change does not request the rescaled image, a placeholder without image is requested
        f.scrollTo(0, 0);
        model.fill(SurfaceFixture.rendered('b'), f.session, 2);
        expect(f.discarded.join(',')).toBe('b');
        expect(f.requested.join(',')).toBe('a,b,b');

        model.requestVisible();
        expect(f.requested.join(',')).toBe('a,b,b,a');

        model.fill(SurfaceFixture.rendered('a'), f.session, 3);
        model.fill(SurfaceFixture.rendered('b'), f.session, 3);
        expect(f.renderedIds()).toBe('a,b');
        expect(f.images.released.join(',')).toBe('image-a');
    });

    it('a-new-layout-ends-a-deferred-rescale', () => {
        const f = new SurfaceFixture(400, 150);
        f.add('a', 0, 0);
        f.attach(2);
        f.fill('a');
        f.host.connection.connect(f.surface, 3);
        f.requested.splice(0, f.requested.length);

        // the relayout reuses the result id of the rescaled image
        f.beginLayout(1);
        f.add('a', 0, 0);
        expect(f.requested.join(',')).toBe('a');
    });

    it('render-scale-is-ignored-when-images-do-not-depend-on-it', () => {
        const f = new SurfaceFixture(400, 150);
        const model = f.surface.renderSurface;
        model.isRenderScaleSensitive = false;
        f.add('a', 0, 0);
        f.attach(2);
        f.fill('a');
        f.host.connection.connect(f.surface, 3);
        expect(f.requested.join(',')).toBe('a');
        expect(model.isImageStale(0)).toBe(false);
        model.fill(SurfaceFixture.rendered('a'), f.session, 1);
        expect(f.discarded.join(',')).toBe('');
    });

    it('a-synchronous-fill-inside-a-request-is-applied', () => {
        const f = new SurfaceFixture(400, 150);
        const model = f.surface.renderSurface;
        f.surface.requestRenderResult = id => {
            f.requested.push(id);
            f.fill(id);
        };
        f.addColumn();
        f.attach(2);
        expect(f.renderedIds()).toBe('a,b');

        f.scrollTo(0, 380);
        expect(f.renderedIds()).toBe('c');

        // a fill re-laying out the score while the visibility is fed
        f.surface.requestRenderResult = id => {
            f.requested.push(id);
            f.fill(id);
            if (model.count === 3) {
                f.beginLayout(1);
                model.add(SurfaceFixture.partial('x', 0, 0), 1);
                model.endLayout(1, 200, 50);
            }
        };
        f.scrollTo(0, 0);
        expect(model.count).toBe(1);
        expect(model.resultIdAt(0)).toBe('x');
        expect(f.renderedIds()).toBe('x');
    });

    it('requests-of-one-turn-are-flushed-together', () => {
        const f = new SurfaceFixture(400, 150);
        const flushes: (() => void)[] = [];
        f.surface.requestScheduler = flush => {
            flushes.push(flush);
        };
        f.addColumn();
        f.attach(2);
        expect(f.requested.join(',')).toBe('');
        expect(flushes.length).toBe(1);
        flushes[0]();
        expect(f.requested.join(',')).toBe('a,b');

        // requests replaced by a later layout before the flush are dropped
        f.scrollTo(0, 380);
        expect(flushes.length).toBe(2);
        f.surface.renderSurface.beginLayout(1);
        flushes[1]();
        expect(f.requested.join(',')).toBe('a,b');
    });

    it('highlights-are-applied-to-shown-images-and-reapplied-on-fill-and-restore', () => {
        const f = new SurfaceFixture(400, 150);
        f.images.retentionBudget = 100000;
        f.host.connection.useViewportVisibility = false;
        const highlights = new RecordingHighlightListener();
        const model = f.surface.renderSurface;
        const remove = model.addHighlightListener(highlights);
        f.attach(2);
        const a = SurfaceFixture.partial('a', 0, 0);
        a.firstMasterBarIndex = 0;
        a.lastMasterBarIndex = 1;
        model.add(a, 0);
        const b = SurfaceFixture.partial('b', 0, 50);
        b.firstMasterBarIndex = 2;
        b.lastMasterBarIndex = 3;
        model.add(b, 0);
        f.setVisible('a', true);
        f.setVisible('b', true);
        f.fill('a');

        model.highlight('g1', 1);
        model.highlight('g2', 2);
        expect(highlights.log.join(',')).toBe('h:0:g1');

        f.fill('b');
        expect(highlights.log.join(',')).toBe('h:0:g1,h:1:g2');

        f.setVisible('b', false);
        f.setVisible('b', true);
        expect(highlights.log.join(',')).toBe('h:0:g1,h:1:g2,h:1:g2');

        model.removeHighlights();
        model.removeHighlights();
        f.fill('a');
        expect(highlights.log.join(',')).toBe('h:0:g1,h:1:g2,h:1:g2,clear');

        remove();
        model.highlight('g3', 0);
        expect(highlights.log.length).toBe(4);
    });

    it('change-listeners-are-removable', () => {
        const f = new SurfaceFixture(400, 150);
        let changes = 0;
        const remove = f.surface.renderSurface.addChangeListener(() => {
            changes++;
        });
        f.add('a', 0, 0);
        remove();
        f.add('b', 0, 50);
        expect(changes).toBe(2);
    });
});

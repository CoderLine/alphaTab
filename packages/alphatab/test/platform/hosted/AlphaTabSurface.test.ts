import type { SurfacePointerEventArgs } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { SurfaceConnection } from '@coderline/alphatab/platform/hosted/SurfaceConnection';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import { FakeImageAdapter, SurfaceFixture, TestHost } from 'test/platform/hosted/HostedFakes';
import { describe, expect, it } from 'vitest';

describe('AlphaTabSurfaceTests', () => {
    it('detach-releases-images-and-keeps-the-layout-for-a-later-attach', () => {
        const f = new SurfaceFixture(400, 1200);
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.fill('b');
        f.fill('c');
        const surface = f.surface;

        f.host.detach();
        expect(surface.isAttached).toBe(false);
        expect(surface.isVisible).toBe(false);
        expect(f.renderedIds()).toBe('');
        expect(f.images.released.join(',')).toBe('image-a,image-b,image-c');
        expect(f.host.stops).toBe(1);
        expect(surface.renderSurface.count).toBe(3);
        // the host initiated the detach itself
        expect(f.detachedCount).toBe(0);

        f.requested.splice(0, f.requested.length);
        const next = new TestHost('B', f.log, 400, 1200);
        next.coordinateScale = 2;
        next.connection.connect(surface, 2);
        expect(f.requested.join(',')).toBe('a,b,c');
    });

    it('cached-root-size-while-detached', () => {
        const f = new SurfaceFixture(800, 600);
        const surface = f.surface;
        f.attach(2);
        expect(surface.rootWidth).toBe(400);
        expect(surface.rootHeight).toBe(300);
        expect(surface.isVisible).toBe(true);

        f.host.detach();
        f.host.viewportWidth = 100;
        surface.rootChanged();
        surface.viewportChanged();
        expect(surface.rootWidth).toBe(400);
        expect(surface.rootHeight).toBe(300);
        expect(surface.isVisible).toBe(false);
        expect(surface.viewportWidth).toBe(0);

        // results are laid out at the cached size and discarded
        f.add('a', 0, 0);
        f.fill('a');
        expect(f.discarded.join(',')).toBe('a');
        expect(f.requested.join(',')).toBe('');
    });

    it('detach-of-a-host-that-lost-the-engine-is-a-no-op', () => {
        const f = new SurfaceFixture(800, 600);
        f.addColumn();
        f.attach(2);
        const second = new TestHost('B', f.log, 800, 600);
        second.coordinateScale = 2;
        second.connection.connect(f.surface, 2);
        expect(f.host.stops).toBe(1);
        f.fill('a');

        f.host.detach();
        f.surface.detach(f.host.connection);
        expect(f.surface.isAttached).toBe(true);
        expect(f.surface.isVisible).toBe(true);
        expect(f.renderedIds()).toBe('a');
        expect(second.stops).toBe(0);
        expect(second.images.released.join(',')).toBe('');
    });

    it('the-last-host-wins-and-the-previous-host-is-told-before-the-next-one-renders', () => {
        const f = new SurfaceFixture(800, 600);
        f.addColumn();
        f.attach(2);
        f.fill('a');
        f.log.splice(0, f.log.length);

        const second = new TestHost('B', f.log, 800, 600);
        second.coordinateScale = 2;
        second.connection.connect(f.surface, 2);
        expect(f.log.join(',')).toBe('A.stop,A.release:image-a,A.detached,request:a');
        expect(f.detachedCount).toBe(1);
        expect(f.host.connection.surface).toBeNull();

        f.fill('a');
        expect(second.images.created.join(',')).toBe('a');
        expect(f.images.created.join(',')).toBe('a');
        expect(f.images.released.join(',')).toBe('image-a');
    });

    it('reattaching-the-same-port-applies-new-scales-without-releasing-images', () => {
        const f = new SurfaceFixture(800, 600);
        f.add('a', 10, 20);
        f.attach(1);
        f.fill('a');
        const cursors = f.surface.cursors;
        cursors.setBarCursorBounds(1, 2, 3, 4);
        cursors.setBeatCursorBounds(10, 0, 1, 20);
        cursors.addSelection(new Bounds(10, 0, 5, 5));
        let resizes = 0;
        f.surface.rootResized.on(() => {
            resizes++;
        });
        f.changes.splice(0, f.changes.length);

        f.attach(2);
        expect(f.surface.isAttached).toBe(true);
        expect(f.host.stops).toBe(0);
        expect(f.detachedCount).toBe(0);
        expect(f.images.released.join(',')).toBe('');
        expect(f.changes.join(',')).toBe('rescaled:0,size:-1');

        const model = f.surface.renderSurface;
        const bounds = model.boundsInto(0, new Bounds());
        expect(bounds.x).toBe(20);
        expect(bounds.y).toBe(40);
        expect(bounds.w).toBe(200);
        expect(bounds.h).toBe(100);
        expect(model.imageAt(0)).toBe('image-a');
        expect(model.isImageStale(0)).toBe(true);
        expect(cursors.barCursor!.w).toBe(6);
        expect(cursors.beatCursorX(0)).toBe(20);
        expect(cursors.selectionInto(0, new Bounds()).x).toBe(20);

        // the score is laid out for 400 alphaTab units now
        expect(resizes).toBe(1);
        expect(f.surface.rootWidth).toBe(400);
    });

    it('a-second-connection-on-the-same-port-takes-the-surface', () => {
        const f = new SurfaceFixture(800, 600);
        f.add('a', 0, 0);
        f.attach(1);
        f.fill('a');
        const second = new SurfaceConnection(f.host, new FakeImageAdapter('B', f.log), f.host);
        let lost = 0;
        second.disconnected = () => {
            lost++;
        };
        expect(second.connect(f.surface, 1)).toBe(true);
        expect(f.images.released.join(',')).toBe('image-a');
        expect(f.detachedCount).toBe(1);
        expect(f.requested.join(',')).toBe('a,a');

        // the first host disconnecting later leaves the second one attached
        f.host.detach();
        expect(f.surface.isAttached).toBe(true);
        expect(second.surface).toBe(f.surface);
        expect(lost).toBe(0);
    });

    it('root-resized-fires-on-size-changes-only', () => {
        const f = new SurfaceFixture(800, 600);
        let resizes = 0;
        f.surface.rootResized.on(() => {
            resizes++;
        });
        f.attach(1);
        expect(resizes).toBe(1);
        f.surface.viewportChanged();
        f.surface.rootChanged();
        expect(resizes).toBe(1);

        f.host.viewportWidth = 500;
        f.surface.rootChanged();
        expect(resizes).toBe(2);
        expect(f.surface.rootWidth).toBe(500);

        // re-attach of another host with the same size
        f.host.detach();
        const next = new TestHost('B', f.log, 500, 600);
        next.connection.connect(f.surface, 1);
        expect(resizes).toBe(2);
    });

    it('became-visible-fires-at-once-when-visible-and-otherwise-once', () => {
        const f = new SurfaceFixture(800, 600);
        let calls = 0;
        const action = () => {
            calls++;
        };
        f.surface.whenVisible(action);
        f.surface.whenVisible(action);
        expect(calls).toBe(0);
        f.attach(1);
        expect(calls).toBe(1);
        f.surface.viewportChanged();
        expect(calls).toBe(1);

        f.surface.whenVisible(action);
        expect(calls).toBe(2);
    });

    it('became-visible-waits-for-a-hidden-root-and-can-be-cancelled', () => {
        const f = new SurfaceFixture(0, 0);
        f.host.isVisible = false;
        f.attach(1);
        let calls = 0;
        let cancelledCalls = 0;
        f.surface.whenVisible(() => {
            calls++;
        });
        const cancel = f.surface.whenVisible(() => {
            cancelledCalls++;
        });
        cancel();
        f.surface.rootChanged();
        expect(calls).toBe(0);

        f.host.viewportWidth = 800;
        f.host.viewportHeight = 600;
        f.host.isVisible = true;
        f.surface.rootChanged();
        f.surface.rootChanged();
        expect(calls).toBe(1);
        expect(cancelledCalls).toBe(0);
    });

    it('scrolling-goes-through-the-port-in-port-units', () => {
        const f = new SurfaceFixture(800, 600);
        const surface = f.surface;
        f.attach(2);
        surface.scrollToY(100, 300);
        surface.scrollToX(10.25, 0);
        surface.scrollToX(15, 5);
        surface.scrollToX(15, -1);
        expect(f.host.scrollAxes.join(',')).toBe('y,x,x,x');
        expect(f.host.scrollOffsets[0]).toBe(200);
        expect(f.host.scrollOffsets[1]).toBe(20.5);
        expect(f.host.scrollOffsets[2]).toBe(30);
        expect(f.host.scrollDurations[0]).toBe(300);
        expect(f.host.scrollDurations[1]).toBe(0);
        // short durations are the port's to judge; only none or a negative one jumps
        expect(f.host.scrollDurations[2]).toBe(5);
        expect(f.host.scrollDurations[3]).toBe(0);
        expect(surface.scrollTop).toBe(100);
        expect(surface.scrollLeft).toBe(15);
        expect(surface.viewportWidth).toBe(400);
        expect(surface.viewportHeight).toBe(300);

        f.host.contentLeft = 8;
        f.host.contentTop = 4;
        expect(surface.contentLeft).toBe(4);
        expect(surface.contentTop).toBe(2);

        surface.stopScrolling();
        expect(f.host.stops).toBe(1);
    });

    it('pointer-input-is-converted-to-alphatab-units', () => {
        const f = new SurfaceFixture(800, 600);
        const surface = f.surface;
        f.attach(2);
        const events: string[] = [];
        const pressed: SurfacePointerEventArgs[] = [];
        surface.pointerPressed.on(e => {
            pressed.push(e);
            events.push('down');
            e.preventDefault();
        });
        surface.pointerMoved.on(e => {
            events.push(`move:${e.x}:${e.y}`);
        });
        surface.pointerReleased.on(e => {
            events.push(`up:${e.x}:${e.y}`);
        });

        const native = 'native';
        expect(surface.pointerDown(20, 40, native)).toBe(true);
        expect(pressed.length).toBe(1);
        expect(pressed[0].x).toBe(10);
        expect(pressed[0].y).toBe(20);
        expect(pressed[0].nativeEvent).toBe(native);
        surface.pointerMove(30, 50);
        surface.pointerUp(40, 60);
        expect(events.join(',')).toBe('down,move:15:25,up:20:30');
    });

    it('pointer-down-without-handling-keeps-the-default', () => {
        const f = new SurfaceFixture(800, 600);
        f.attach(1);
        expect(f.surface.pointerDown(1, 1)).toBe(false);
    });

    it('destroy-detaches-the-host-and-discards-later-results', () => {
        const f = new SurfaceFixture(800, 600);
        f.addColumn();
        f.attach(1);
        f.fill('a');
        f.surface.destroy();
        expect(f.detachedCount).toBe(1);
        expect(f.images.released.join(',')).toBe('image-a');
        expect(f.surface.isAttached).toBe(false);
        expect(f.surface.renderSurface.count).toBe(0);

        f.add('x', 0, 0);
        f.fill('x');
        expect(f.surface.renderSurface.count).toBe(0);
        expect(f.discarded.join(',')).toBe('x');

        f.attach(1);
        expect(f.surface.isAttached).toBe(false);
        expect(f.log[f.log.length - 1]).toBe('A.refused');
        expect(f.host.connection.surface).toBeNull();
    });
});

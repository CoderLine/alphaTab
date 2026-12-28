import { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { CursorModelChange } from '@coderline/alphatab/platform/hosted/CursorModel';
import { SurfaceConnection } from '@coderline/alphatab/platform/hosted/SurfaceConnection';
import { FakeImageAdapter, SurfaceFixture, TestHost } from 'test/platform/hosted/HostedFakes';
import { describe, expect, it } from 'vitest';

describe('SurfaceConnectionTests', () => {
    function record(connection: SurfaceConnection, log: string[]): void {
        connection.connected = () => {
            log.push('connected');
        };
        connection.contentChanged = (change, index) => {
            log.push(`${SurfaceFixture.changeName(change)}:${index}`);
        };
        connection.cursorsChanged = change => {
            log.push(change === CursorModelChange.BarCursorPlaced ? 'bar' : `cursors:${change}`);
        };
        connection.disconnected = () => {
            log.push('disconnected');
        };
    }

    it('forwards-the-changes-with-kind-and-index-while-connected', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        const connection = new SurfaceConnection(f.host, f.images, f.host);
        record(connection, log);
        f.add('a', 0, 0);

        f.host.coordinateScale = 2;
        expect(connection.connect(f.surface, 2)).toBe(true);
        expect(connection.surface).toBe(f.surface);
        // the changes of the attach itself are covered by the full draw
        expect(log.join(',')).toBe('connected');

        f.fill('a');
        f.surface.cursors.setBarCursorBounds(1, 2, 3, 4);
        expect(log.join(',')).toBe('connected,filled:0,bar');

        // new scales: reported per placeholder, then drawn in full again
        log.splice(0, log.length);
        f.host.coordinateScale = 3;
        connection.rescale(3);
        expect(log.join(',')).toBe('rescaled:0,size:-1,cursors:1,connected');

        // the release of the image is reported before the end
        log.splice(0, log.length);
        connection.disconnect();
        expect(log.join(',')).toBe('released:0,disconnected');
        expect(connection.surface).toBeNull();
        expect(f.surface.isAttached).toBe(false);

        f.add('b', 0, 50);
        connection.rescale(2);
        connection.disconnect();
        expect(log.join(',')).toBe('released:0,disconnected');
    });

    it('is-told-once-when-another-host-takes-the-surface', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        const first = new SurfaceConnection(f.host, f.images, f.host);
        record(first, log);
        first.connect(f.surface, 1);

        const second = new TestHost('B', f.log, 400, 150);
        second.attach(f.surface);
        expect(log.join(',')).toBe('connected,disconnected');
        expect(first.surface).toBeNull();

        // the first host leaving later changes nothing
        first.disconnect();
        f.add('a', 0, 0);
        expect(log.join(',')).toBe('connected,disconnected');
        expect(second.connection.surface).toBe(f.surface);
    });

    it('connecting-another-surface-disconnects-the-shown-one-first', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        const connection = new SurfaceConnection(f.host, f.images, f.host);
        record(connection, log);
        connection.connect(f.surface, 1);
        const other = new AlphaTabSurface(
            () => 0,
            () => {}
        );

        connection.connect(other, 1);
        expect(log.join(',')).toBe('connected,disconnected,connected');
        expect(f.surface.isAttached).toBe(false);
        expect(other.isAttached).toBe(true);
    });

    it('a-destroyed-surface-connects-nothing', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        f.surface.destroy();
        const connection = new SurfaceConnection(f.host, new FakeImageAdapter('B', log), f.host);
        record(connection, log);

        expect(f.surface.isDestroyed).toBe(true);
        expect(connection.connect(f.surface, 1)).toBe(false);
        expect(connection.surface).toBeNull();
        expect(f.surface.isAttached).toBe(false);
        expect(log.join(',')).toBe('');
    });

    it('a-host-without-root-lays-out-for-the-viewport', () => {
        const f = new SurfaceFixture(400, 150);
        const connection = new SurfaceConnection(f.host, f.images);
        connection.connect(f.surface, 1);
        expect(f.surface.rootWidth).toBe(400);
        expect(f.surface.rootHeight).toBe(150);
        expect(f.surface.isVisible).toBe(true);

        f.host.viewportWidth = 0;
        connection.rootChanged();
        expect(f.surface.rootWidth).toBe(0);
        expect(f.surface.isVisible).toBe(false);
    });

    it('the-gesture-state-lives-in-the-connection', () => {
        const f = new SurfaceFixture(400, 150);
        const events: string[] = [];
        f.surface.pointerPressed.on(e => {
            events.push(`down:${e.x}:${e.y}`);
        });
        f.surface.pointerMoved.on(e => {
            events.push(`move:${e.x}:${e.y}`);
        });
        f.surface.pointerReleased.on(e => {
            events.push(`up:${e.x}:${e.y}:${e.nativeEvent ?? 'none'}:${e.canClick ? 'click' : 'end'}`);
            e.preventDefault();
        });
        const connection = f.host.connection;
        expect(connection.pointerDown(1, 1)).toBe(false);
        f.attach(2);

        // outside of a gesture moves and releases are ignored
        connection.pointerMove(2, 2);
        expect(connection.pointerUp(2, 2)).toBe(false);
        expect(events.join(',')).toBe('');

        connection.pointerDown(10, 20);
        connection.pointerMove(30, 40);
        expect(connection.isPointerDown).toBe(true);
        connection.pointerCancel('lost');
        expect(connection.isPointerDown).toBe(false);
        connection.pointerMove(50, 60);
        connection.pointerCancel();
        expect(events.join(',')).toBe('down:5:10,move:15:20,up:15:20:lost:end');

        events.splice(0, events.length);
        connection.pointerDown(10, 20);
        expect(connection.pointerUp(12, 22)).toBe(true);
        expect(events.join(',')).toBe('down:5:10,up:6:11:none:click');

        events.splice(0, events.length);
        connection.pointerDown(10, 20, null, true);
        connection.pointerUp(12, 22);
        expect(events.join(',')).toBe('down:5:10,up:6:11:none:end');

        // a disconnect ends the gesture without a release
        events.splice(0, events.length);
        connection.pointerDown(10, 20);
        f.host.detach();
        f.attach(2);
        connection.pointerMove(30, 40);
        expect(connection.pointerUp(30, 40)).toBe(false);
        expect(events.join(',')).toBe('down:5:10');
    });

    it('forwards-the-highlights-while-connected', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        const connection = f.host.connection;
        connection.highlighted = (index, groupId) => {
            log.push(`h:${index}:${groupId}`);
        };
        connection.highlightsCleared = () => {
            log.push('clear');
        };
        const model = f.surface.renderSurface;
        f.attach(1);
        const a = SurfaceFixture.partial('a', 0, 0);
        a.firstMasterBarIndex = 0;
        a.lastMasterBarIndex = 0;
        model.add(a, 0);
        f.fill('a');

        model.highlight('g1', 0);
        model.removeHighlights();
        f.host.detach();
        model.highlight('g2', 0);
        expect(log.join(',')).toBe('h:0:g1,clear');
    });

    it('destroying-the-api-object-disconnects', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        const connection = new SurfaceConnection(f.host, f.images, f.host);
        record(connection, log);
        connection.connect(f.surface, 1);

        f.surface.destroy();
        expect(log.join(',')).toBe('connected,disconnected');
        expect(connection.surface).toBeNull();
    });
});

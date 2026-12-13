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
        const connection = new SurfaceConnection(f.host, f.host, f.images);
        record(connection, log);
        f.add('a', 0, 0);

        expect(connection.connect(f.surface, 2, 2)).toBe(true);
        expect(connection.surface).toBe(f.surface);
        // the changes of the attach itself are covered by the full draw
        expect(log.join(',')).toBe('connected');

        f.fill('a');
        f.surface.cursors.setBarCursorBounds(1, 2, 3, 4);
        expect(log.join(',')).toBe('connected,filled:0,bar');

        // new scales: reported per placeholder, then drawn in full again
        log.splice(0, log.length);
        connection.rescale(3, 3);
        expect(log.join(',')).toBe('rescaled:0,size:-1,cursors:1,connected');

        log.splice(0, log.length);
        connection.disconnect();
        expect(log.join(',')).toBe('disconnected');
        expect(connection.surface).toBeNull();
        expect(f.surface.isAttached).toBe(false);

        f.add('b', 0, 50);
        connection.rescale(2, 2);
        connection.disconnect();
        expect(log.join(',')).toBe('disconnected');
    });

    it('is-told-once-when-another-host-takes-the-surface', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        const first = new SurfaceConnection(f.host, f.host, f.images);
        record(first, log);
        first.connect(f.surface, 1, 1);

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
        const connection = new SurfaceConnection(f.host, f.host, f.images);
        record(connection, log);
        connection.connect(f.surface, 1, 1);
        const other = new AlphaTabSurface(
            () => 0,
            () => {}
        );

        connection.connect(other, 1, 1);
        expect(log.join(',')).toBe('connected,disconnected,connected');
        expect(f.surface.isAttached).toBe(false);
        expect(other.isAttached).toBe(true);
    });

    it('a-destroyed-surface-connects-nothing', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        f.surface.destroy();
        const connection = new SurfaceConnection(f.host, f.host, new FakeImageAdapter('B', log));
        record(connection, log);

        expect(f.surface.isDestroyed).toBe(true);
        expect(connection.connect(f.surface, 1, 1)).toBe(false);
        expect(connection.surface).toBeNull();
        expect(f.surface.isAttached).toBe(false);
        expect(log.join(',')).toBe('');
    });

    it('destroying-the-api-object-disconnects', () => {
        const f = new SurfaceFixture(400, 150);
        const log: string[] = [];
        const connection = new SurfaceConnection(f.host, f.host, f.images);
        record(connection, log);
        connection.connect(f.surface, 1, 1);

        f.surface.destroy();
        expect(log.join(',')).toBe('connected,disconnected');
        expect(connection.surface).toBeNull();
    });
});

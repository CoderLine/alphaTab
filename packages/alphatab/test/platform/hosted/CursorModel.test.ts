import { CursorModel } from '@coderline/alphatab/platform/hosted/CursorModel';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import { FakeClock } from 'test/platform/hosted/HostedFakes';
import { describe, expect, it } from 'vitest';

describe('CursorModelTests', () => {
    function create(clock: FakeClock): CursorModel {
        const model = new CursorModel(() => clock.now);
        model.setCoordinateScale(2);
        return model;
    }

    it('placement-sets-bounds-without-animation', () => {
        const clock = new FakeClock();
        const model = create(clock);
        model.show();
        model.setBeatCursorBounds(10, 5, 1, 20);
        expect(model.hasBeatCursor).toBe(true);
        expect(model.beatCursorX(100)).toBe(20);
        const beat = model.beatCursor!;
        expect(beat.y).toBe(10);
        expect(beat.y + beat.h).toBe(50);
        // the visual width belongs to the painter
        expect(beat.w).toBe(2);
        expect(model.isBeatCursorAnimating(clock.now)).toBe(false);
    });

    it('painted-beat-cursor-is-three-times-as-wide-and-centred-on-the-moving-x', () => {
        const clock = new FakeClock();
        const model = create(clock);
        const painted = new Bounds();
        expect(model.paintedBeatCursorInto(painted, 0)).toBe(false);

        model.show();
        model.setBeatCursorBounds(10, 5, 1, 20);
        clock.now = 1000;
        model.transitionToX(100, 60);
        expect(model.paintedBeatCursorInto(painted, 1050)).toBe(true);
        expect(painted.x).toBe(67);
        expect(painted.y).toBe(10);
        expect(painted.w).toBe(6);
        expect(painted.h).toBe(40);

        model.hide();
        expect(model.paintedBeatCursorInto(painted, 1050)).toBe(false);
    });

    it('transition-interpolates-linearly-from-the-current-position', () => {
        const clock = new FakeClock();
        const model = create(clock);
        model.setBeatCursorBounds(10, 0, 1, 20);
        clock.now = 1000;
        model.transitionToX(100, 60);
        expect(model.beatCursorStartX).toBe(20);
        expect(model.beatCursorTargetX).toBe(120);
        expect(model.beatCursorTransitionStart).toBe(1000);
        expect(model.beatCursorTransitionDuration).toBe(100);
        expect(model.beatCursorX(1050)).toBe(70);
        expect(model.isBeatCursorAnimating(1050)).toBe(true);
        expect(model.beatCursorX(1200)).toBe(120);
        expect(model.isBeatCursorAnimating(1100)).toBe(false);

        // a new transition starts where the cursor is
        clock.now = 1050;
        model.transitionToX(0, 30);
        expect(model.beatCursorStartX).toBe(70);
        expect(model.beatCursorX(1051)).toBe(60);
    });

    it('stop-keeps-the-current-position', () => {
        const clock = new FakeClock();
        const model = create(clock);
        model.setBeatCursorBounds(0, 0, 1, 20);
        model.transitionToX(100, 50);
        clock.now = 40;
        model.stopAnimation();
        expect(model.beatCursorX(500)).toBe(40);
        expect(model.isBeatCursorAnimating(41)).toBe(false);
    });

    it('selection-and-bar-cursor-are-in-port-units', () => {
        const clock = new FakeClock();
        const model = create(clock);
        model.show();
        model.setBarCursorBounds(1, 2, 3, 4);
        const block = new Bounds(10, 0, 5, 5);
        model.addSelection(block);
        // the selection keeps the values it was given
        block.x = 99;
        model.addSelection(new Bounds(0, 10, 5, 5));
        const bar = model.barCursor!;
        expect(bar.x).toBe(2);
        expect(bar.y).toBe(4);
        expect(bar.w).toBe(6);
        expect(bar.h).toBe(8);
        expect(model.selectionCount).toBe(2);
        const target = new Bounds();
        expect(model.selectionInto(0, target)).toBe(target);
        expect(target.x).toBe(20);
        expect(model.barCursorInto(target)).toBe(true);
        expect(target.w).toBe(6);
        model.clearSelection();
        expect(model.selectionCount).toBe(0);

        model.hide();
        expect(model.isVisible).toBe(false);
        expect(model.barCursorInto(target)).toBe(false);
        expect(model.beatCursorInto(target)).toBe(false);
        expect(model.barCursor).toBeNull();
        expect(model.beatCursor).toBeNull();
    });

    it('nan-keeps-the-previous-value', () => {
        const clock = new FakeClock();
        const model = create(clock);
        model.setBarCursorBounds(1, 2, 3, 4);
        model.setBarCursorBounds(Number.NaN, 7, Number.NaN, Number.NaN);
        const bar = model.barCursor!;
        expect(bar.x).toBe(2);
        expect(bar.y).toBe(14);
        expect(bar.w).toBe(6);
        expect(bar.h).toBe(8);

        model.setBeatCursorBounds(5, 1, 1, 10);
        model.setBeatCursorBounds(Number.NaN, 3, Number.NaN, Number.NaN);
        expect(model.beatCursorX(0)).toBe(10);
        expect(model.beatCursor!.y).toBe(6);
        expect(model.beatCursor!.h).toBe(20);
    });

    it('nan-or-negative-durations-place-without-animation', () => {
        const clock = new FakeClock();
        const model = create(clock);
        model.setBeatCursorBounds(0, 0, 1, 20);
        model.transitionToX(Number.NaN, 50);
        expect(model.beatCursorTransitionDuration).toBe(0);
        expect(model.beatCursorX(0)).toBe(100);
        model.transitionToX(-5, 10);
        expect(model.beatCursorTransitionDuration).toBe(0);
        expect(model.beatCursorX(0)).toBe(20);
    });

    it('placement-stops-a-running-transition', () => {
        const clock = new FakeClock();
        const model = create(clock);
        model.setBeatCursorBounds(0, 0, 1, 20);
        model.transitionToX(100, 50);
        model.setBeatCursorBounds(30, 0, 1, 20);
        expect(model.isBeatCursorAnimating(10)).toBe(false);
        expect(model.beatCursorStartX).toBe(60);
        expect(model.beatCursorX(10)).toBe(60);
    });

    it('a-new-coordinate-scale-reprojects-everything', () => {
        const clock = new FakeClock();
        const model = create(clock);
        model.setBarCursorBounds(1, 2, 3, 4);
        model.setBeatCursorBounds(10, 0, 1, 20);
        model.transitionToX(100, 60);
        model.addSelection(new Bounds(10, 0, 5, 5));
        let changes = 0;
        model.addChangeListener(() => {
            changes++;
        });

        model.setCoordinateScale(3);
        expect(changes).toBe(1);
        expect(model.barCursor!.x).toBe(3);
        expect(model.beatCursorStartX).toBe(30);
        expect(model.beatCursorTargetX).toBe(180);
        expect(model.beatCursorX(50)).toBe(105);
        expect(model.selectionInto(0, new Bounds()).w).toBe(15);

        model.setCoordinateScale(3);
        expect(changes).toBe(1);
    });

    it('current-time-reads-the-clock', () => {
        const clock = new FakeClock();
        const model = create(clock);
        clock.now = 123.5;
        expect(model.currentTime).toBe(123.5);
    });

    it('listeners-are-notified-and-removable', () => {
        const clock = new FakeClock();
        const model = create(clock);
        let changes = 0;
        const remove = model.addChangeListener(() => {
            changes++;
        });
        model.setBarCursorBounds(0, 0, 1, 1);
        remove();
        model.setBarCursorBounds(0, 0, 1, 1);
        expect(changes).toBe(1);
    });
});

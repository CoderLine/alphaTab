import { MidiTickLookupFindBeatResultCursorMode } from '@coderline/alphatab/midi/MidiTickLookup';
import type { CursorModel } from '@coderline/alphatab/platform/hosted/CursorModel';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import type { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * Places the playback cursors of an API object in its {@link CursorModel} as the playback progresses.
 * @internal
 */
export interface ICursorPlacement {
    /**
     * Called when the placement becomes active while the cursors are shown, or when the cursors are shown.
     */
    onAttach(cursors: CursorModel): void;

    /**
     * Called when the placement stops being active while the cursors are shown, or when the cursors are hidden.
     */
    onDetach(cursors: CursorModel): void;

    /**
     * Places the bar cursor for the active beat instantly.
     */
    placeBarCursor(cursors: CursorModel, beatBounds: BeatBounds): void;

    /**
     * Places the beat cursor for the active beat instantly at `startBeatX`.
     */
    placeBeatCursor(cursors: CursorModel, beatBounds: BeatBounds, startBeatX: number): void;

    /**
     * Moves the beat cursor from `startBeatX` towards `nextBeatX` over `duration` milliseconds.
     */
    transitionBeatCursor(
        cursors: CursorModel,
        beatBounds: BeatBounds,
        startBeatX: number,
        nextBeatX: number,
        duration: number,
        cursorMode: MidiTickLookupFindBeatResultCursorMode
    ): void;
}

/**
 * The cursor geometry of the built-in placements and cursor handlers.
 * @internal
 */
export class CursorGeometry {
    /**
     * The bounds of the bar cursor for the active beat.
     */
    public static barCursorBounds(beatBounds: BeatBounds): Bounds {
        return beatBounds.barBounds.masterBarBounds.visualBounds;
    }

    /**
     * The x position the beat cursor ends a transition at. A transition to the next beat overshoots to twice the
     * distance in twice the time ({@link transitionDuration}), so a cursor reaching the next beat slightly early
     * keeps moving instead of stopping.
     */
    public static transitionTargetX(
        startBeatX: number,
        nextBeatX: number,
        cursorMode: MidiTickLookupFindBeatResultCursorMode
    ): number {
        return startBeatX + (nextBeatX - startBeatX) * CursorGeometry._transitionFactor(cursorMode);
    }

    /**
     * The duration of a beat cursor transition, see {@link transitionTargetX}.
     */
    public static transitionDuration(duration: number, cursorMode: MidiTickLookupFindBeatResultCursorMode): number {
        return duration * CursorGeometry._transitionFactor(cursorMode);
    }

    private static _transitionFactor(cursorMode: MidiTickLookupFindBeatResultCursorMode): number {
        return cursorMode === MidiTickLookupFindBeatResultCursorMode.ToNextBext ? 2 : 1;
    }
}

/**
 * The parts the built-in placements share.
 * @internal
 */
abstract class BuiltInCursorPlacement implements ICursorPlacement {
    public onAttach(_cursors: CursorModel): void {}

    public onDetach(_cursors: CursorModel): void {}

    public placeBarCursor(cursors: CursorModel, beatBounds: BeatBounds): void {
        const barBounds = CursorGeometry.barCursorBounds(beatBounds);
        cursors.setBarCursorBounds(barBounds.x, barBounds.y, barBounds.w, barBounds.h);
    }

    public abstract placeBeatCursor(cursors: CursorModel, beatBounds: BeatBounds, startBeatX: number): void;

    public abstract transitionBeatCursor(
        cursors: CursorModel,
        beatBounds: BeatBounds,
        startBeatX: number,
        nextBeatX: number,
        duration: number,
        cursorMode: MidiTickLookupFindBeatResultCursorMode
    ): void;

    /**
     * Places the beat cursor at `x` on the bar of the active beat and stops its transition.
     */
    protected placeBeatCursorAt(cursors: CursorModel, beatBounds: BeatBounds, x: number): void {
        const barBounds = CursorGeometry.barCursorBounds(beatBounds);
        cursors.transitionToX(0, x);
        cursors.setBeatCursorBounds(x, barBounds.y, 1, barBounds.h);
    }
}

/**
 * Animates the beat cursor to the next beat or the end of the beat bounds depending on the cursor mode
 * (`player.enableAnimatedBeatCursor`).
 * @internal
 */
export class ToNextBeatAnimatingCursorPlacement extends BuiltInCursorPlacement {
    public override placeBeatCursor(cursors: CursorModel, beatBounds: BeatBounds, startBeatX: number): void {
        this.placeBeatCursorAt(cursors, beatBounds, startBeatX);
    }

    public override transitionBeatCursor(
        cursors: CursorModel,
        _beatBounds: BeatBounds,
        startBeatX: number,
        nextBeatX: number,
        duration: number,
        cursorMode: MidiTickLookupFindBeatResultCursorMode
    ): void {
        cursors.transitionToX(
            CursorGeometry.transitionDuration(duration, cursorMode),
            CursorGeometry.transitionTargetX(startBeatX, nextBeatX, cursorMode)
        );
    }
}

/**
 * Places the bar and beat cursor without animation.
 * @internal
 */
export class NonAnimatingCursorPlacement extends BuiltInCursorPlacement {
    public override placeBeatCursor(cursors: CursorModel, beatBounds: BeatBounds, _startBeatX: number): void {
        this.placeBeatCursorAt(cursors, beatBounds, beatBounds.onNotesX);
    }

    public override transitionBeatCursor(
        cursors: CursorModel,
        beatBounds: BeatBounds,
        startBeatX: number,
        _nextBeatX: number,
        _duration: number,
        _cursorMode: MidiTickLookupFindBeatResultCursorMode
    ): void {
        this.placeBeatCursor(cursors, beatBounds, startBeatX);
    }
}

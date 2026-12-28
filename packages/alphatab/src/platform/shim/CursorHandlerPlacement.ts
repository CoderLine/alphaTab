import type { ICursorHandler } from '@coderline/alphatab/CursorHandler';
import type { MidiTickLookupFindBeatResultCursorMode } from '@coderline/alphatab/midi/MidiTickLookup';
import type { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { CursorModel } from '@coderline/alphatab/platform/hosted/CursorModel';
import type { ICursorPlacement } from '@coderline/alphatab/platform/hosted/CursorPlacement';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';

/**
 * Places the cursors with the custom cursor handler of an API object (`api.customCursorHandler`), which receives
 * the cursor containers of the API object.
 * @internal
 */
export class CursorHandlerPlacement implements ICursorPlacement {
    private readonly _cursors: Cursors;

    public readonly handler: ICursorHandler;

    public constructor(handler: ICursorHandler, cursors: Cursors) {
        this.handler = handler;
        this._cursors = cursors;
    }

    public onAttach(_cursors: CursorModel): void {
        this.handler.onAttach(this._cursors);
    }

    public onDetach(_cursors: CursorModel): void {
        this.handler.onDetach(this._cursors);
    }

    public placeBarCursor(_cursors: CursorModel, beatBounds: BeatBounds): void {
        this.handler.placeBarCursor(this._cursors.barCursor, beatBounds);
    }

    public placeBeatCursor(_cursors: CursorModel, beatBounds: BeatBounds, startBeatX: number): void {
        this.handler.placeBeatCursor(this._cursors.beatCursor, beatBounds, startBeatX);
    }

    public transitionBeatCursor(
        _cursors: CursorModel,
        beatBounds: BeatBounds,
        startBeatX: number,
        nextBeatX: number,
        duration: number,
        cursorMode: MidiTickLookupFindBeatResultCursorMode
    ): void {
        this.handler.transitionBeatCursor(
            this._cursors.beatCursor,
            beatBounds,
            startBeatX,
            nextBeatX,
            duration,
            cursorMode
        );
    }
}

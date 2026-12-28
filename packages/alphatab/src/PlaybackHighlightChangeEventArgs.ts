import type { Beat } from '@coderline/alphatab/model/Beat';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import type { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * Holds information about the highlights shown for the playback range.
 * @public
 * @record
 */
export interface PlaybackHighlightChangeEventArgs {
    /**
     * The beat where the selection starts. undefined if there is no selection.
     */
    startBeat?: Beat;

    /**
     * The bounds of the start beat to determine its location and size.
     */
    startBeatBounds?: BeatBounds;

    /**
     * The beat where the selection ends. undefined if there is no selection.
     */
    endBeat?: Beat;

    /**
     * The bounds of the end beat to determine its location and size.
     */
    endBeatBounds?: BeatBounds;

    /**
     * A list of the individual rectangular areas where highlight blocks are placed.
     * If a selection spans multiple lines this array will hold all items.
     */
    highlightBlocks?: Bounds[];
}

import type { SkylineShape } from '@coderline/alphatab/rendering/skyline/SkylineShape';

/**
 * A glyph connecting notes (bends, slides, whammy) laid out once the beats of its staff are positioned.
 * @internal
 */
export interface ITieGlyph {
    /**
     * Whether the glyph is relevant for checking on bar renderer overflows.
     * If set, its bounds will be requested and the overflow is applied.
     */
    readonly checkForOverflow: boolean;
    /**
     * The room the glyph needs between the notes of its beat and the next beat, clearances included: the widest of the
     * beat's ties is required once as the minimum of that distance (`BarLayoutingInfo.addBeatSpring`). Only valid
     * once the glyph is laid out.
     */
    readonly postBeatRoom: number;
    /**
     * Adds the drawn extent to the shape, staff-local x and renderer-local y like the bounding box.
     * Only valid once the beats are positioned.
     */
    collectSkylineShape(shape: SkylineShape): void;
    getBoundingBoxTop(): number;
    getBoundingBoxBottom(): number;
    getBoundingBoxLeft(): number;
    getBoundingBoxRight(): number;
}

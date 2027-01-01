import type { Beat } from '@coderline/alphatab/model/Beat';
import type { EffectBand } from '@coderline/alphatab/rendering/EffectBand';
import { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import type { BarLayoutingInfo } from '@coderline/alphatab/rendering/staves/BarLayoutingInfo';

/**
 * Effect-Glyphs implementing this public interface get notified
 * as they are expanded over multiple beats.
 * @internal
 */
export class EffectGlyph extends Glyph {
    /**
     * Gets or sets the beat where the glyph belongs to.
     */
    public beat: Beat | null = null;

    /**
     * Gets or sets the next glyph of the same type in case
     * the effect glyph is expanded when using {@link EffectBarGlyphSizing.groupedOnBeat}.
     */
    public nextGlyph: EffectGlyph | null = null;

    /**
     * Gets or sets the previous glyph of the same type in case
     * the effect glyph is expanded when using {@link EffectBarGlyphSizing.groupedOnBeat}.
     */
    public previousGlyph: EffectGlyph | null = null;

    /**
     * Back-reference to the owning {@link EffectBand}, set when the band
     * creates the glyph.
     */
    public band: EffectBand | null = null;

    /**
     * Registers the room the glyph needs between the beats, see {@link OverlayRodPolicy.Glyph}.
     * @param bandKey The row of the glyph, see {@link BarLayoutingInfo.addOverlayRod}.
     */
    public registerOverlayRods(_info: BarLayoutingInfo, _bandKey: number): void {}

    public constructor(x: number = 0, y: number = 0) {
        super(x, y);
    }

    /**
     * The left edge of the range this glyph must keep clear of other content in the vertical placement.
     * Defaults to the bounding box; glyphs can reach further than they occupy themselves.
     */
    public getPlacementClearanceLeft(): number {
        return this.getBoundingBoxLeft();
    }

    /**
     * The right edge of the range this glyph must keep clear of other content in the vertical placement.
     * @see getPlacementClearanceLeft
     */
    public getPlacementClearanceRight(): number {
        return this.getBoundingBoxRight();
    }
}

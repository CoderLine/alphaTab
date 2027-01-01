/**
 * Describes how a glyph's width is split into left/right extents
 * when contributing an overlay rod for bar spacing.
 * @internal
 */
export enum OverlayRodPolicy {
    /**
     * The glyph's width is split half-half around the beat anchor.
     */
    Centered = 0,
    /**
     * The glyph extends to the right of the beat anchor (left-aligned text).
     */
    Left = 1,
    /**
     * The glyph extends to the left of the beat anchor (right-aligned text).
     */
    Right = 2,
    /**
     * The glyph's bounding box gives the extents left and right of the beat anchor, the glyph's x.
     * Glyphs with a `NaN` box contribute no rod.
     */
    BoundingBox = 3,
    /**
     * The glyph spans several times of the bar and registers its rods itself ({@link EffectGlyph.registerOverlayRods}).
     */
    Glyph = 4
}

package alphaTab.platform.android

/**
 * The scrollable viewport of a host displaying an engine, implemented by the host.
 *
 * All values are device pixels. The scrollable area starts [contentLeft] and [contentTop] before the
 * score, so the content position (see [ContentRect]) shown at the top left corner of the viewport
 * is (`scrollX - contentLeft`, `scrollY - contentTop`). The engine calls the members on the main
 * thread only.
 * @since 1.10.0
 */
public interface ScrollPort {
    /** The width of the visible area without the space before and after the score; the score is laid out for it. */
    public val viewportWidth: Int

    /** The height of the visible area without the space above and below the score. */
    public val viewportHeight: Int

    /** The horizontal scroll offset. */
    public val scrollX: Int

    /** The vertical scroll offset. */
    public val scrollY: Int

    /** The horizontal distance between the start of the scrollable area and the score, e.g. a content padding. */
    public val contentLeft: Int
        get() = 0

    /** The vertical distance between the start of the scrollable area and the score, e.g. a content padding. */
    public val contentTop: Int
        get() = 0

    /**
     * Scrolls horizontally to [offset], animated over [durationMillis] or immediately for 0.
     * A host reports the new offsets through [AlphaTabSurface.viewportChanged] while it scrolls.
     */
    public fun scrollToX(offset: Int, durationMillis: Int)

    /** Scrolls vertically to [offset], see [scrollToX]. */
    public fun scrollToY(offset: Int, durationMillis: Int)

    /** Stops scroll animations started by [scrollToX] and [scrollToY]. */
    public fun stopScrolling()
}

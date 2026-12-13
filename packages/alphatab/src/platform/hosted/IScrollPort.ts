/**
 * The scrolling viewport of a host. Values are port units: the layout units of the framework (CSS pixels, DIPs or
 * device pixels).
 * @remarks
 * The scrollable area starts {@link contentLeft} and {@link contentTop} before the score, so the score
 * position shown at the top left corner of the viewport is (`scrollX - contentLeft`, `scrollY - contentTop`).
 * @internal
 */
export interface IScrollPort {
    /**
     * Port units per alphaTab unit: 1 for frameworks laying out in CSS pixels or DIPs, the density for frameworks
     * laying out in device pixels. Read when the connection connects or rescales.
     */
    readonly coordinateScale: number;
    readonly viewportWidth: number;
    readonly viewportHeight: number;
    readonly scrollX: number;
    readonly scrollY: number;
    readonly contentLeft: number;
    readonly contentTop: number;

    /**
     * Scrolls horizontally to `offset`, animated over `durationMs` or immediately for 0. The host rounds the offset.
     */
    scrollToX(offset: number, durationMs: number): void;

    /**
     * Scrolls vertically to `offset`, see {@link scrollToX}.
     */
    scrollToY(offset: number, durationMs: number): void;

    stopScrolling(): void;
}

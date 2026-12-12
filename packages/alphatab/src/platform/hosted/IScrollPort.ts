/**
 * The scrolling viewport of a host. Values are port units.
 * @remarks
 * The scrollable area starts {@link contentLeft} and {@link contentTop} before the score, so the score
 * position shown at the top left corner of the viewport is (`scrollX - contentLeft`, `scrollY - contentTop`).
 * @internal
 */
export interface IScrollPort {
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

import type { AlphaTabEngine } from '@coderline/alphatab/AlphaTabEngine';
import type { MidiTickLookupFindBeatResultCursorMode } from '@coderline/alphatab/midi/MidiTickLookup';
import { ScrollMode } from '@coderline/alphatab/PlayerSettings';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import type { MasterBarBounds } from '@coderline/alphatab/rendering/utils/MasterBarBounds';

/**
 * Classes implementing this interface can handle the scroll logic
 * as the playback in alphaTab progresses.
 *
 *
 * @public
 */
export interface IScrollHandler extends Disposable {
    /**
     * Requests a instant scrolling to the specified beat.
     * @param currentBeatBounds The bounds and information about the current beat.
     */
    forceScrollTo(currentBeatBounds: BeatBounds): void;

    /**
     * Updates whenever the currently beat cursor is updating its start and end location
     * from which it starts and animates to.
     * @remarks
     * This method is tightly coupled to how alphaTab internally handles the beat cursor display.
     * alphaTab looks up the current and next beat to which the beat cursor needs to transition
     * in a specific amount of time.
     *
     * In some occations the cursor will transition to the end of the bar instead of the next beat.
     *
     * @param startBeat the information about the beat where the cursor is starting its animation.
     * @param endBeat the information about the beat where the cursor is ending its animation.
     * @param cursorMode how the cursor is transitioning (e.g. to end of bar or to the location of the next beat)
     * @param actualBeatCursorStartX the exact start position of the beat cursor animation.
     * Depending on the exact time of the player, this position might be relatively adjusted.
     * @param actualBeatCursorEndX the exact end position of the beat cursor animation.
     * Depending on the exact time of the player and cursor mode,
     * this might be beyond the expected bounds.
     * To ensure a smooth cursor experience (no jumping/flicking back and forth), alphaTab
     * optimizes the used end position and animation durations.
     * @param actualBeatCursorTransitionDuration The duration of the beat cursor transition in milliseconds.
     * Similar to the start and end positions, this duration is adjusted accordingly to ensure
     * that the beat cursor remains smoothly at the expected position for the currently played time.
     *
     */
    onBeatCursorUpdating(
        startBeat: BeatBounds,
        endBeat: BeatBounds | undefined,
        cursorMode: MidiTickLookupFindBeatResultCursorMode,
        actualBeatCursorStartX: number,
        actualBeatCursorEndX: number,
        actualBeatCursorTransitionDuration: number
    ): void;
}

/**
 * Some basic scroll handler checking for changed offsets and scroll if changed.
 * @internal
 */
export abstract class BasicScrollHandler implements IScrollHandler {
    protected engine: AlphaTabEngine;
    protected lastScroll = -1;

    public constructor(engine: AlphaTabEngine) {
        this.engine = engine;
    }

    [Symbol.dispose]() {
        // do nothing
    }

    public forceScrollTo(currentBeatBounds: BeatBounds): void {
        this._scrollToBeat(currentBeatBounds, true);
        this.lastScroll = -1; // force new scroll on next update
    }

    private _scrollToBeat(currentBeatBounds: BeatBounds, force: boolean) {
        const newLastScroll = this.calculateLastScroll(currentBeatBounds);
        // no change, and no instant/force scroll
        if (newLastScroll === this.lastScroll && !force) {
            return;
        }
        this.lastScroll = newLastScroll;

        this.doScroll(currentBeatBounds);
    }

    protected abstract calculateLastScroll(currentBeatBounds: BeatBounds): number;
    protected abstract doScroll(currentBeatBounds: BeatBounds): void;

    public onBeatCursorUpdating(
        startBeat: BeatBounds,
        _endBeat: BeatBounds | undefined,
        _cursorMode: MidiTickLookupFindBeatResultCursorMode,
        _actualBeatCursorStartX: number,
        _actualBeatCursorEndX: number,
        _actualBeatCursorTransitionDuration: number
    ): void {
        this._scrollToBeat(startBeat, false);
    }
}

/**
 * This is the default scroll handler for vertical layouts using {@link ScrollMode.Continuous}.
 * Whenever the system changes, we scroll to the new system position vertically.
 * @internal
 */
export class VerticalContinuousScrollHandler extends BasicScrollHandler {
    protected override calculateLastScroll(currentBeatBounds: BeatBounds): number {
        return currentBeatBounds.barBounds.masterBarBounds.realBounds.y;
    }

    protected override doScroll(currentBeatBounds: BeatBounds): void {
        const surface = this.engine.surface;
        const settings = this.engine.settings;

        const y = currentBeatBounds.barBounds.masterBarBounds.realBounds.y + settings.player.scrollOffsetY;
        surface.scrollToY(surface.contentTop + y, settings.player.scrollSpeed);
    }
}

/**
 * This is the default scroll handler for vertical layouts using {@link ScrollMode.OffScreen}.
 * Whenever the system changes, we check if the new system bounds are out-of-screen and if yes, we scroll.
 * @internal
 */
export class VerticalOffScreenScrollHandler extends BasicScrollHandler {
    protected override calculateLastScroll(currentBeatBounds: BeatBounds): number {
        // check for system change
        return currentBeatBounds.barBounds.masterBarBounds.realBounds.y;
    }

    protected override doScroll(currentBeatBounds: BeatBounds): void {
        const surface = this.engine.surface;
        const settings = this.engine.settings;

        const elementBottom: number = surface.scrollTop + surface.viewportHeight;
        const barBoundings = currentBeatBounds.barBounds.masterBarBounds;
        if (
            barBoundings.visualBounds.y + barBoundings.visualBounds.h >= elementBottom ||
            barBoundings.visualBounds.y < surface.scrollTop
        ) {
            const scrollTop: number = barBoundings.realBounds.y + settings.player.scrollOffsetY;
            surface.scrollToY(scrollTop, settings.player.scrollSpeed);
        }
    }
}

/**
 * This is the default scroll handler for vertical layouts using {@link ScrollMode.Smooth}.
 * vertical smooth scrolling aims to place the on-time position
 * at scrollOffsetY **at the time when a system starts**
 * this means when a system starts, it is at scrollOffsetY,
 * then gradually scrolls down the system height reaching the bottom
 * when the system completes.
 * @internal
 */
export class VerticalSmoothScrollHandler implements IScrollHandler {
    private _engine: AlphaTabEngine;
    private _lastScroll = -1;
    private _viewportResizeUnregister: () => void;

    public constructor(engine: AlphaTabEngine) {
        this._engine = engine;
        // we need a resize listener for the overflow calculation
        this._viewportResizeUnregister = engine.surface.viewportResized.on(() => {
            const overflowNeeded = engine.settings.player.scrollOffsetY;
            const viewPortSize = engine.surface.viewportHeight;

            // the content needs to shift out of screen (and back into screen with the offset)
            // that's why we need the whole height as additional overflow
            const overflowNeededAbsolute = viewPortSize + overflowNeeded;

            engine.surface.renderSurface.setOverflow(overflowNeededAbsolute, true);
        });
    }

    [Symbol.dispose]() {
        this._engine.surface.renderSurface.setOverflow(0, true);
        this._viewportResizeUnregister();
    }

    public forceScrollTo(currentBeatBounds: BeatBounds): void {
        const settings = this._engine.settings;

        const systemTop: number =
            currentBeatBounds.barBounds.masterBarBounds.realBounds.y + settings.player.scrollOffsetY;

        this._engine.surface.scrollToY(systemTop, 0);
        this._lastScroll = -1;
    }

    public onBeatCursorUpdating(
        startBeat: BeatBounds,
        _endBeat: BeatBounds | undefined,
        _cursorMode: MidiTickLookupFindBeatResultCursorMode,
        _actualBeatCursorStartX: number,
        _actualBeatCursorEndX: number,
        actualBeatCursorTransitionDuration: number
    ): void {
        const surface = this._engine.surface;
        const settings = this._engine.settings;

        const barBoundings = startBeat.barBounds.masterBarBounds;
        const systemTop: number = barBoundings.realBounds.y + settings.player.scrollOffsetY;
        if (systemTop === this._lastScroll && actualBeatCursorTransitionDuration > 0) {
            return;
        }

        // jump to start of new system
        surface.scrollToY(systemTop, 0);

        // instant scroll
        if (actualBeatCursorTransitionDuration === 0) {
            this._lastScroll = -1;
            return;
        }

        // dynamic scrolling
        this._lastScroll = systemTop;
        // scroll to bottom over time
        const systemBottom = systemTop + barBoundings.realBounds.h;

        // NOTE: this calculation is a bit more expensive, but we only do it once per system
        // so we should be good:
        // * the more bars we have, the longer the system will play, hence the duration can take a bit longer
        // * if we have less bars, we calculate more often, but the calculation will be faster because we sum up less bars.
        const systemDuration = this._calculateSystemDuration(barBoundings);
        surface.scrollToY(systemBottom, systemDuration);
    }

    private _calculateSystemDuration(barBoundings: MasterBarBounds) {
        const systemBars = barBoundings.staffSystemBounds!.bars;
        const tickCache = this._engine.tickCache!;

        let duration = 0;

        const masterBars = this._engine.score!.masterBars;
        for (const bar of systemBars) {
            const mbInfo = tickCache.getMasterBar(masterBars[bar.index]);
            duration += mbInfo.endTime - mbInfo.startTime;
        }

        return duration;
    }
}

/**
 * This is the default scroll handler for horizontal layouts using {@link ScrollMode.Continuous}.
 * Whenever the master bar changes, we scroll to the position horizontally.
 * @internal
 */
export class HorizontalContinuousScrollHandler extends BasicScrollHandler {
    protected override calculateLastScroll(currentBeatBounds: BeatBounds): number {
        return currentBeatBounds.barBounds.masterBarBounds.visualBounds.x;
    }

    protected override doScroll(currentBeatBounds: BeatBounds): void {
        const settings = this.engine.settings;

        const barBoundings = currentBeatBounds.barBounds.masterBarBounds;
        const scrollLeftContinuous: number = barBoundings.realBounds.x + settings.player.scrollOffsetX;
        this.engine.surface.scrollToX(scrollLeftContinuous, settings.player.scrollSpeed);
    }
}

/**
 * This is the default scroll handler for horizontal layouts using {@link ScrollMode.OffScreen}.
 * Whenever the system changes, we check if the new system bounds are out-of-screen and if yes, we scroll.
 * @internal
 */
export class HorizontalOffScreenScrollHandler extends BasicScrollHandler {
    protected override calculateLastScroll(currentBeatBounds: BeatBounds): number {
        return currentBeatBounds.barBounds.masterBarBounds.visualBounds.x;
    }

    protected override doScroll(currentBeatBounds: BeatBounds): void {
        const surface = this.engine.surface;
        const settings = this.engine.settings;

        const elementRight: number = surface.scrollLeft + surface.viewportWidth;
        const barBoundings = currentBeatBounds.barBounds.masterBarBounds;
        if (
            barBoundings.visualBounds.x + barBoundings.visualBounds.w >= elementRight ||
            barBoundings.visualBounds.x < surface.scrollLeft
        ) {
            const scrollLeftOffScreen: number = barBoundings.realBounds.x + settings.player.scrollOffsetX;
            surface.scrollToX(scrollLeftOffScreen, settings.player.scrollSpeed);
        }
    }
}

/**
 * This is the default scroll handler for horizontal layouts using {@link ScrollMode.Smooth}.
 * horiontal smooth scrolling aims to place the on-time position
 * at scrollOffsetX from a beat-to-beat perspective.
 * This achieves an steady cursor at the same position with rather the music sheet scrolling past it.
 * Due to some animation inconsistencies (e.g. CSS animation vs scrolling) there might be a slight
 * flickering of the cursor.
 *
 * To get a fully steady cursor the beat cursor can simply be visually hidden and a cursor can be placed at
 * `scrollOffsetX` by the integrator.
 * @internal
 */
export class HorizontalSmoothScrollHandler implements IScrollHandler {
    private _engine: AlphaTabEngine;
    private _lastScroll = -1;
    private _viewportResizeUnregister: () => void;

    public constructor(engine: AlphaTabEngine) {
        this._engine = engine;
        // we need a resize listener for the overflow calculation
        this._viewportResizeUnregister = engine.surface.viewportResized.on(() => {
            const overflowNeeded = engine.settings.player.scrollOffsetX;
            const viewPortSize = engine.surface.viewportWidth;

            // the content needs to shift out of screen (and back into screen with the offset)
            // that's why we need the whole width as additional overflow
            const overflowNeededAbsolute = viewPortSize + overflowNeeded;

            engine.surface.renderSurface.setOverflow(overflowNeededAbsolute, false);
        });
    }

    [Symbol.dispose]() {
        this._viewportResizeUnregister();
        this._engine.surface.renderSurface.setOverflow(0, false);
    }

    public forceScrollTo(currentBeatBounds: BeatBounds): void {
        const settings = this._engine.settings;

        const beatX: number = currentBeatBounds.onNotesX + settings.player.scrollOffsetX;

        this._engine.surface.scrollToX(beatX, 0);
        this._lastScroll = -1;
    }

    public onBeatCursorUpdating(
        _startBeat: BeatBounds,
        _endBeat: BeatBounds | undefined,
        _cursorMode: MidiTickLookupFindBeatResultCursorMode,
        actualBeatCursorStartX: number,
        actualBeatCursorEndX: number,
        actualBeatCursorTransitionDuration: number
    ): void {
        if (actualBeatCursorEndX === this._lastScroll && actualBeatCursorTransitionDuration > 0) {
            return;
        }

        // jump to start of new system
        const surface = this._engine.surface;
        const settings = this._engine.settings;
        surface.scrollToX(actualBeatCursorStartX + settings.player.scrollOffsetX, 0);

        // instant scroll
        if (actualBeatCursorTransitionDuration === 0) {
            this._lastScroll = -1;
            return;
        }

        this._lastScroll = actualBeatCursorEndX;
        const scrollX = actualBeatCursorEndX + settings.player.scrollOffsetX;
        surface.scrollToX(scrollX, actualBeatCursorTransitionDuration);
    }
}

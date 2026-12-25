import type { Beat } from '@coderline/alphatab/model/Beat';
import type { ScoreRestGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreRestGlyph';

/**
 * @internal
 */
export class ReservedLayoutArea {
    /** Keeps the rounding of the positions from turning a touch into an overlap. */
    private static readonly _touchTolerance: number = 0.01;

    public beat: Beat;
    public topY: number = -1000;
    public bottomY: number = -1000;
    /**
     * The reserved slots in insertion order as interleaved pairs: `[top0, bottom0, top1, bottom1, ...]`.
     */
    public slots: number[] = [];
    /** Per slot, the end time of its beat. */
    private _slotEnds: number[] = [];
    /** Per slot, the side of its stem: negative is up, positive down, 0 for slots which only count at their time. */
    private _slotSides: number[] = [];
    /** The rests drawn at the time of this area. */
    public rests: ScoreRestGlyph[] | null = null;

    public constructor(beat: Beat) {
        this.beat = beat;
    }

    /**
     * A copy of {@link slots} sorted by the top of the slots, keeping the insertion order of equal tops.
     */
    public getSlotsSortedByTop(): number[] {
        const slots = this.slots;
        const sorted = new Array<number>(slots.length);
        for (let i = 0; i < slots.length; i += 2) {
            const topY = slots[i];
            const bottomY = slots[i + 1];
            let j = i;
            while (j > 0 && sorted[j - 2] > topY) {
                sorted[j] = sorted[j - 2];
                sorted[j + 1] = sorted[j - 1];
                j -= 2;
            }
            sorted[j] = topY;
            sorted[j + 1] = bottomY;
        }
        return sorted;
    }

    /** The first offset from `startOffset` on, in multiples of `step`, at which the range is free of the slots. */
    public moveClear(rest: Beat, topY: number, bottomY: number, startOffset: number, step: number): number {
        let offset = startOffset;
        while (this.isInTheWay(rest, topY + offset, bottomY + offset, step)) {
            offset += step;
        }
        return offset;
    }

    /**
     * Whether the range of a rest moving in the direction of `step` reaches into a slot. Of the notes and rests still
     * held from an earlier time, those with their stem on the other side count, and the rest has to be past them.
     */
    public isInTheWay(rest: Beat, topY: number, bottomY: number, step: number): boolean {
        const isHeld = this.beat.displayStart !== rest.displayStart && !rest.isFullBarRest;
        // tuplets can have fractional ticks
        const time = rest.displayStart + 1;
        if (isHeld && this.beat.displayStart > time) {
            return false;
        }
        const top = isHeld && step < 0 ? Number.NEGATIVE_INFINITY : topY + ReservedLayoutArea._touchTolerance;
        const bottom = isHeld && step > 0 ? Number.POSITIVE_INFINITY : bottomY - ReservedLayoutArea._touchTolerance;
        const slots = this.slots;
        for (let i = 0; i < slots.length; i += 2) {
            const counts = !isHeld || (this._slotEnds[i / 2] > time && this._slotSides[i / 2] * step < 0);
            if (counts && top < slots[i + 1] && bottom > slots[i]) {
                return true;
            }
        }
        return false;
    }

    public addSlot(topY: number, bottomY: number, endTime: number, side: number) {
        this._slotEnds.push(endTime);
        this._slotSides.push(side);
        if (this.slots.length === 0) {
            this.slots = [topY, bottomY];
        } else {
            this.slots.push(topY);
            this.slots.push(bottomY);
        }
        if (this.topY === -1000) {
            this.topY = topY;
            this.bottomY = bottomY;
        } else {
            const min = Math.min(topY, bottomY);
            const max = Math.max(topY, bottomY);
            if (min < this.topY) {
                this.topY = min;
            }
            if (max > this.bottomY) {
                this.bottomY = max;
            }
        }
    }
}

/**
 * @internal
 */
export class BarCollisionHelper {
    public reservedLayoutAreasByDisplayTime: Map<number, ReservedLayoutArea> | null = null;

    public getBeatMinMaxY(): number[] {
        let minY = -1000;
        let maxY = -1000;
        const reservedAreas = this.reservedLayoutAreasByDisplayTime;
        if (reservedAreas) {
            for (const v of reservedAreas.values()) {
                if (minY === -1000) {
                    minY = v.topY;
                    maxY = v.bottomY;
                } else {
                    if (minY > v.topY) {
                        minY = v.topY;
                    }
                    if (maxY < v.bottomY) {
                        maxY = v.bottomY;
                    }
                }
            }
        }

        if (minY === -1000) {
            return [0, 0];
        }
        return [minY, maxY];
    }

    public reserveBeatSlot(beat: Beat, topY: number, bottomY: number, side: number = 0): void {
        if (topY === bottomY) {
            return;
        }
        this._areaOf(beat).addSlot(topY, bottomY, beat.displayEnd, side);
    }

    private _areaOf(beat: Beat): ReservedLayoutArea {
        let reservedAreas = this.reservedLayoutAreasByDisplayTime;
        if (!reservedAreas) {
            reservedAreas = new Map<number, ReservedLayoutArea>();
            this.reservedLayoutAreasByDisplayTime = reservedAreas;
        }
        if (!reservedAreas.has(beat.displayStart)) {
            reservedAreas.set(beat.displayStart, new ReservedLayoutArea(beat));
        }
        return reservedAreas.get(beat.displayStart)!;
    }

    /**
     * Registers a rest that is about to be drawn.
     * @returns `false` if another voice already draws a rest of the same duration and size at the same position.
     */
    public registerRest(rest: ScoreRestGlyph): boolean {
        const beat = rest.beat!;
        const area = this._areaOf(beat);
        if (area.rests === null) {
            area.rests = [rest];
            return true;
        }
        for (const other of area.rests!) {
            if (
                other.beat!.displayDuration === beat.displayDuration &&
                other.glyphScale === rest.glyphScale &&
                other.y === rest.y
            ) {
                return false;
            }
        }
        area.rests!.push(rest);
        return true;
    }

    /**
     * The smallest multiple of `step` by which the rest has to move to be free of what is at its time and past what is
     * still held on the other side. A bar rest is centered in its bar and has to be free of the slots of the whole bar.
     */
    public getFreeOffset(rest: Beat, topY: number, bottomY: number, step: number): number {
        let offset = 0;
        let previousOffset: number;
        do {
            previousOffset = offset;
            for (const area of this.reservedLayoutAreasByDisplayTime!.values()) {
                offset = area.moveClear(rest, topY, bottomY, offset, step);
            }
            // a move can reach into the slots of an earlier time
        } while (offset !== previousOffset);
        // a distance of 0.35 spaces to what starts with the rest, if one more space is enough for it
        const own = this._areaOf(rest);
        const closer = offset - 0.35 * step;
        const next = offset + step;
        return !rest.isFullBarRest &&
            own.isInTheWay(rest, topY + closer, bottomY + closer, step) &&
            !own.isInTheWay(rest, topY + next, bottomY + next, step)
            ? next
            : offset;
    }
}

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
    public moveClear(topY: number, bottomY: number, startOffset: number, step: number): number {
        let offset = startOffset;
        while (this._overlapsSlot(topY + offset, bottomY + offset)) {
            offset += step;
        }
        return offset;
    }

    /** Whether the range reaches into a reserved slot. A range that only touches a slot does not. */
    private _overlapsSlot(topY: number, bottomY: number): boolean {
        const top = topY + ReservedLayoutArea._touchTolerance;
        const bottom = bottomY - ReservedLayoutArea._touchTolerance;
        const slots = this.slots;
        for (let i = 0; i < slots.length; i += 2) {
            if (top < slots[i + 1] && bottom > slots[i]) {
                return true;
            }
        }
        return false;
    }

    public addSlot(topY: number, bottomY: number) {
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
    /** The beams from one note to the next: groups of start time, end time, top and bottom. */
    public beams: number[] = [];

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

    public reserveBeatSlot(beat: Beat, topY: number, bottomY: number): void {
        if (topY === bottomY) {
            return;
        }
        this._areaOf(beat).addSlot(topY, bottomY);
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
     * The smallest multiple of `step` by which the rest has to move so that its range is free of the slots reserved
     * at its time. A bar rest is centered in its bar and has to be free of the slots of the whole bar. Other beats
     * never share their horizontal space with beats at other times, only with their beams.
     */
    public getFreeOffset(rest: Beat, topY: number, bottomY: number, step: number): number {
        if (!rest.isFullBarRest) {
            const area = this._areaOf(rest);
            const free = area.moveClear(topY, bottomY, 0, step);
            // 0.35 spaces from what starts with the rest and out of beams over it, if three more spaces are enough
            const surrounding = new ReservedLayoutArea(rest);
            surrounding.slots = area.slots.slice();
            const beams = this.beams;
            for (let i = 0; i < beams.length; i += 4) {
                // tuplets can have fractional ticks
                if (beams[i] < rest.displayStart && beams[i + 1] > rest.displayStart + 1) {
                    surrounding.addSlot(beams[i + 2], beams[i + 3]);
                }
            }
            const distance = 0.35 * Math.abs(step);
            const distant = surrounding.moveClear(topY - distance, bottomY + distance, free, step);
            return Math.abs(distant - free) > 3.5 * Math.abs(step) ? free : distant;
        }
        let offset = 0;
        let previousOffset: number;
        do {
            previousOffset = offset;
            for (const area of this.reservedLayoutAreasByDisplayTime!.values()) {
                offset = area.moveClear(topY, bottomY, offset, step);
            }
            // a move can reach into the slots of an earlier time
        } while (offset !== previousOffset);
        return offset;
    }
}

import { Skyline } from '@coderline/alphatab/rendering/skyline/Skyline';
import { SkylineScratch } from '@coderline/alphatab/rendering/skyline/SkylineScratch';
import { describe, expect, it } from 'vitest';

/**
 * @record
 * @internal
 */
interface SkylineSegmentExpect {
    s: number;
    e: number;
    h: number;
}

/**
 * @internal
 */
class SkylineFixtures {
    public static newSkyline(xMin: number, xMax: number): Skyline {
        const scratch: SkylineScratch = new SkylineScratch();
        return new Skyline(xMin, xMax, scratch);
    }
}

describe('Skyline — construction', () => {
    it('starts with two segments: baseline at xMin + sentinel at xMax', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        expect(sky.xMin).toBe(0);
        expect(sky.xMax).toBe(100);
        expect(sky.segmentCount).toBe(1);
        expect(sky.maxHeight()).toBe(0);
    });

    it('empty placeAbove on a fresh skyline returns pad (zero clearance for pad=0)', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        expect(sky.placeAbove(10, 20, 1, 0)).toBe(0);
        expect(sky.placeAbove(10, 20, 1, 0.5)).toBe(0.5);
    });
});

describe('Skyline — insert + placeAbove', () => {
    it('a single insert raises the skyline in its range', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        expect(sky.placeAbove(15, 25, 1, 0)).toBe(5);
        expect(sky.placeAbove(40, 60, 1, 0)).toBe(0);
    });

    it('placeAbove adds pad clearance on top of max-in-range', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        expect(sky.placeAbove(15, 25, 1, 0.5)).toBe(5.5);
    });

    it('placeAbove pad does NOT widen the x-axis query range', () => {
        // The `pad` parameter governs vertical clearance only — the
        // horizontal collision range is the band's actual x extent.
        // A neighbouring inserted rect outside that range stays
        // invisible regardless of pad size, because the rhythmic
        // spacing solver does not reserve a horizontal pad gap.
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        expect(sky.placeAbove(35, 40, 1, 0)).toBe(0);
        expect(sky.placeAbove(35, 40, 1, 10)).toBe(10);
    });

    it('multiple non-overlapping inserts coexist', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        sky.insert(50, 70, 3, 0);
        expect(sky.placeAbove(15, 25, 1, 0)).toBe(5);
        expect(sky.placeAbove(55, 65, 1, 0)).toBe(3);
        expect(sky.placeAbove(35, 45, 1, 0)).toBe(0);
    });

    it('overlapping inserts take the per-x max', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 40, 5, 0);
        sky.insert(30, 60, 8, 0);
        expect(sky.placeAbove(15, 25, 1, 0)).toBe(5);
        expect(sky.placeAbove(35, 38, 1, 0)).toBe(8);
        expect(sky.placeAbove(45, 55, 1, 0)).toBe(8);
        expect(sky.placeAbove(80, 90, 1, 0)).toBe(0);
    });

    it('insert below current height is a no-op (per-x max semantics)', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        sky.insert(10, 30, 2, 0);
        expect(sky.placeAbove(15, 25, 1, 0)).toBe(5);
    });

    it('non-positive newHeight is a no-op', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 0, 0);
        sky.insert(10, 30, -5, 0);
        expect(sky.maxHeight()).toBe(0);
    });

    it('insert outside the skyline range is clamped to [xMin, xMax]', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(-50, 200, 7, 0);
        expect(sky.placeAbove(0, 100, 1, 0)).toBe(7);
    });
});

describe('Skyline — placeBelow', () => {
    it('placeBelow runs the same algorithm as placeAbove', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 4, 0);
        expect(sky.placeBelow(15, 25, 1, 0)).toBe(4);
        expect(sky.placeBelow(15, 25, 1, 0.5)).toBe(4.5);
    });
});

describe('Skyline — adjacency merge', () => {
    it('two contiguous same-height inserts collapse into one segment', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        sky.insert(30, 50, 5, 0);
        expect(sky.segmentCount).toBe(3);
        expect(sky.placeAbove(40, 45, 1, 0)).toBe(5);
    });

    it('three overlapping inserts at same height collapse', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        sky.insert(20, 40, 5, 0);
        sky.insert(35, 50, 5, 0);
        expect(sky.segmentCount).toBe(3);
        expect(sky.placeAbove(15, 45, 1, 0)).toBe(5);
    });
});

describe('Skyline — segment splitting at insert boundaries', () => {
    it('insert splits existing segments at xStart and xEnd', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(0, 100, 3, 0);
        expect(sky.segmentCount).toBe(1);
        sky.insert(20, 40, 7, 0);
        expect(sky.segmentCount).toBe(3);
        expect(sky.placeAbove(10, 15, 1, 0)).toBe(3);
        expect(sky.placeAbove(25, 35, 1, 0)).toBe(7);
        expect(sky.placeAbove(50, 60, 1, 0)).toBe(3);
    });
});

describe('Skyline — maxHeight', () => {
    it('returns the largest segment height', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        sky.insert(50, 70, 12, 0);
        sky.insert(80, 90, 3, 0);
        expect(sky.maxHeight()).toBe(12);
    });

    it('returns 0 for an empty skyline', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        expect(sky.maxHeight()).toBe(0);
    });
});

describe('Skyline — union', () => {
    it('raises self to per-x max of self and other', () => {
        const a: Skyline = SkylineFixtures.newSkyline(0, 100);
        const b: Skyline = SkylineFixtures.newSkyline(0, 100);
        a.insert(10, 40, 5, 0);
        b.insert(30, 60, 8, 0);
        a.union(b);
        expect(a.placeAbove(15, 25, 1, 0)).toBe(5);
        expect(a.placeAbove(35, 38, 1, 0)).toBe(8);
        expect(a.placeAbove(45, 55, 1, 0)).toBe(8);
        expect(a.placeAbove(65, 75, 1, 0)).toBe(0);
    });

    it('union of an empty skyline is a no-op', () => {
        const a: Skyline = SkylineFixtures.newSkyline(0, 100);
        a.insert(10, 30, 5, 0);
        const empty: Skyline = SkylineFixtures.newSkyline(0, 100);
        a.union(empty);
        expect(a.placeAbove(15, 25, 1, 0)).toBe(5);
        expect(a.maxHeight()).toBe(5);
    });
});

describe('Skyline — unionShifted', () => {
    it('shifts other by dx and takes per-x max with self', () => {
        const a: Skyline = SkylineFixtures.newSkyline(0, 100);
        const b: Skyline = SkylineFixtures.newSkyline(0, 50);
        a.insert(10, 40, 5, 0);
        b.insert(0, 20, 8, 0);
        // dx = 30: b's [0,20)@8 lands on a as [30,50)@8.
        a.unionShifted(b, 30);
        expect(a.placeAbove(15, 25, 1, 0)).toBe(5);
        expect(a.placeAbove(30, 40, 1, 0)).toBe(8); // overlap of a's [10,40)@5 and shifted b's [30,50)@8 → 8
        expect(a.placeAbove(40, 50, 1, 0)).toBe(8);
        expect(a.placeAbove(60, 80, 1, 0)).toBe(0);
    });

    it('clamps shifted segments to [xMin, xMax]', () => {
        const a: Skyline = SkylineFixtures.newSkyline(0, 100);
        const b: Skyline = SkylineFixtures.newSkyline(0, 100);
        b.insert(10, 30, 6, 0);
        // dx = -20 → b's [10,30)@6 maps to a's [-10, 10)@6; clamp to [0, 10).
        a.unionShifted(b, -20);
        expect(a.placeAbove(0, 10, 1, 0)).toBe(6);
        expect(a.placeAbove(10, 20, 1, 0)).toBe(0);
    });

    it('drops shifted segments that fall fully outside the target range', () => {
        const a: Skyline = SkylineFixtures.newSkyline(0, 100);
        const b: Skyline = SkylineFixtures.newSkyline(0, 50);
        b.insert(0, 50, 9, 0);
        // dx = 200 → entire shifted other lies past xMax=100; no-op.
        a.unionShifted(b, 200);
        expect(a.maxHeight()).toBe(0);
        expect(a.segmentCount).toBe(1);
    });

    it('empty other is a no-op', () => {
        const a: Skyline = SkylineFixtures.newSkyline(0, 100);
        a.insert(10, 30, 5, 0);
        const empty: Skyline = SkylineFixtures.newSkyline(0, 100);
        a.unionShifted(empty, 7);
        expect(a.placeAbove(15, 25, 1, 0)).toBe(5);
        expect(a.maxHeight()).toBe(5);
    });

    it('repeated unions accumulate correctly (per-x max)', () => {
        const a: Skyline = SkylineFixtures.newSkyline(0, 100);
        const b: Skyline = SkylineFixtures.newSkyline(0, 20);
        b.insert(0, 20, 4, 0);
        a.unionShifted(b, 0); // contributes [0,20)@4
        a.unionShifted(b, 30); // contributes [30,50)@4
        a.unionShifted(b, 60); // contributes [60,80)@4
        expect(a.placeAbove(0, 20, 1, 0)).toBe(4);
        expect(a.placeAbove(20, 30, 1, 0)).toBe(0);
        expect(a.placeAbove(30, 50, 1, 0)).toBe(4);
        expect(a.placeAbove(50, 60, 1, 0)).toBe(0);
        expect(a.placeAbove(60, 80, 1, 0)).toBe(4);
    });

    it('produces canonical segments (no adjacent same-height entries)', () => {
        const a: Skyline = SkylineFixtures.newSkyline(0, 100);
        const b: Skyline = SkylineFixtures.newSkyline(0, 50);
        a.insert(10, 30, 5, 0);
        b.insert(0, 20, 5, 0);
        // b shifted by 30 -> [30,50)@5. Adjacent to a's [10,30)@5 → must coalesce
        // into a single [10,50)@5 segment.
        a.unionShifted(b, 30);
        // segmentCount counts non-sentinel pieces. A canonical layout for this
        // result is: [{0,0},{10,5},{50,0},{100,0sentinel}] => 3 visible pieces
        // (the [50,100)@0 tail is one segment before sentinel).
        expect(a.segmentCount).toBe(3);
        expect(a.placeAbove(15, 25, 1, 0)).toBe(5);
        expect(a.placeAbove(30, 50, 1, 0)).toBe(5);
        expect(a.placeAbove(50, 60, 1, 0)).toBe(0);
    });

    it('index-based segment accessors mirror forEachSegment', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        sky.insert(50, 70, 8, 0);

        const fromCb: SkylineSegmentExpect[] = [];
        sky.forEachSegment((xStart: number, xEnd: number, height: number) => {
            fromCb.push({ s: xStart, e: xEnd, h: height });
        });
        const fromIdx: SkylineSegmentExpect[] = [];
        for (let i = 0; i < sky.segmentCount; i = i + 1) {
            fromIdx.push({ s: sky.segmentXStart(i), e: sky.segmentXEnd(i), h: sky.segmentHeight(i) });
        }
        // Per-element scalar comparison (named-record arrays lack structural
        // equality in the C# transpilation target — see SYNTAX.md notes on
        // @record class identity).
        expect(fromIdx.length).toBe(fromCb.length);
        for (let i = 0; i < fromIdx.length; i = i + 1) {
            expect(fromIdx[i].s).toBe(fromCb[i].s);
            expect(fromIdx[i].e).toBe(fromCb[i].e);
            expect(fromIdx[i].h).toBe(fromCb[i].h);
        }
    });
});

describe('Skyline — reset', () => {
    it('rebuilds the baseline and accepts new inserts', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        sky.insert(50, 70, 8, 0);
        sky.reset();
        expect(sky.maxHeight()).toBe(0);
        expect(sky.segmentCount).toBe(1);
        sky.insert(20, 80, 6, 0);
        expect(sky.placeAbove(40, 60, 1, 0)).toBe(6);
    });

    it('reset is idempotent', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
        sky.insert(10, 30, 5, 0);
        sky.reset();
        sky.reset();
        expect(sky.maxHeight()).toBe(0);
        expect(sky.segmentCount).toBe(1);
    });
});

describe('Skyline — storage', () => {
    it('grows beyond its initial capacity', () => {
        const sky: Skyline = SkylineFixtures.newSkyline(0, 1000);
        for (let i = 0; i < 50; i++) {
            sky.insert(i * 10 + 2, i * 10 + 7, i + 1, 0);
        }
        expect(sky.segmentCount).toBe(101);
        for (let i = 0; i < 50; i++) {
            expect(sky.placeAbove(i * 10 + 3, i * 10 + 6, 1, 0)).toBe(i + 1);
            expect(sky.placeAbove(i * 10 + 7, i * 10 + 12, 1, 0)).toBe(0);
        }
    });

    it('skylines sharing a scratch keep independent segments across merges', () => {
        const scratch: SkylineScratch = new SkylineScratch();
        const a: Skyline = new Skyline(0, 1000, scratch);
        const b: Skyline = new Skyline(0, 1000, scratch);
        const src: Skyline = new Skyline(0, 1000, scratch);
        for (let i = 0; i < 20; i++) {
            src.insert(i * 10, i * 10 + 5, i + 1, 0);
        }
        a.unionShifted(src, 0);
        b.unionShifted3(src, 300, src, 600, src, 900);
        a.unionShifted(src, 500);

        for (let i = 0; i < 20; i++) {
            expect(a.placeAbove(i * 10 + 1, i * 10 + 4, 1, 0)).toBe(i + 1);
            expect(a.placeAbove(i * 10 + 501, i * 10 + 504, 1, 0)).toBe(i + 1);
            expect(b.placeAbove(i * 10 + 301, i * 10 + 304, 1, 0)).toBe(i + 1);
            expect(b.placeAbove(i * 10 + 601, i * 10 + 604, 1, 0)).toBe(i + 1);
        }
        expect(a.placeAbove(200, 500, 1, 0)).toBe(0);
        expect(b.placeAbove(0, 300, 1, 0)).toBe(0);
        expect(b.placeAbove(900, 905, 1, 0)).toBe(1);
        expect(b.placeAbove(910, 1000, 1, 0)).toBe(10);
        expect(src.segmentCount).toBe(40);
    });
});

/**
 * Deterministic integer source for the randomized skyline checks.
 * @internal
 */
class SkylineFuzzSource {
    private _state: number;

    public constructor(seed: number) {
        this._state = seed;
    }

    /** An integer in `[min, max]`. */
    public next(min: number, max: number): number {
        this._state = (this._state * 48271) % 2147483647;
        return min + Math.floor((this._state / 2147483647) * (max - min + 1));
    }
}

/**
 * Per-unit-cell model of a skyline over `[0, width)` with integer breakpoints.
 * @internal
 */
class DenseSkyline {
    public readonly cells: number[] = [];

    public constructor(width: number) {
        for (let x = 0; x < width; x = x + 1) {
            this.cells.push(Skyline.none);
        }
    }

    public insert(xStart: number, xEnd: number, height: number): void {
        if (height > 0) {
            this.insertProfile(xStart, xEnd, height);
        }
    }

    public insertProfile(xStart: number, xEnd: number, height: number): void {
        for (let x = xStart; x < xEnd; x = x + 1) {
            if (x >= 0 && x < this.cells.length && height > this.cells[x]) {
                this.cells[x] = height;
            }
        }
    }

    /** Raises every cell `x` to the cell `x - dx` of `other`. */
    public unionShifted(other: DenseSkyline, dx: number): void {
        for (let x = 0; x < this.cells.length; x = x + 1) {
            const o = x - dx;
            if (o >= 0 && o < other.cells.length && other.cells[o] > this.cells[x]) {
                this.cells[x] = other.cells[o];
            }
        }
    }

    /** Whether `sky` holds exactly the canonical segments of this model. */
    public matches(sky: Skyline): boolean {
        let segment = 0;
        for (let x = 0; x < this.cells.length; x = x + 1) {
            if (x > 0 && this.cells[x] === this.cells[x - 1]) {
                continue;
            }
            if (segment >= sky.segmentCount || sky.segmentXStart(segment) !== x) {
                return false;
            }
            if (sky.segmentHeight(segment) !== this.cells[x]) {
                return false;
            }
            segment = segment + 1;
        }
        return segment === sky.segmentCount && sky.segmentXEnd(segment - 1) === this.cells.length;
    }
}

/**
 * @internal
 */
class SkylineCompare {
    public static sameSegments(a: Skyline, b: Skyline): boolean {
        if (a.segmentCount !== b.segmentCount) {
            return false;
        }
        for (let i = 0; i < a.segmentCount; i = i + 1) {
            if (
                a.segmentXStart(i) !== b.segmentXStart(i) ||
                a.segmentXEnd(i) !== b.segmentXEnd(i) ||
                a.segmentHeight(i) !== b.segmentHeight(i)
            ) {
                return false;
            }
        }
        return true;
    }

    /** Raises `sky` and `dense` by the same random boxes, some reaching outside `[0, 100)`. */
    public static randomInserts(random: SkylineFuzzSource, sky: Skyline, dense: DenseSkyline, count: number): void {
        for (let k = 0; k < count; k = k + 1) {
            const xStart = random.next(-10, 105);
            const xEnd = xStart + random.next(0, 30);
            const height = random.next(-1, 8);
            sky.insert(xStart, xEnd, height, 0);
            dense.insert(xStart, xEnd, height);
        }
    }

}

describe('Skyline — randomized raises', () => {
    it('inserts match a per-cell model', () => {
        const random = new SkylineFuzzSource(12345);
        for (let round = 0; round < 400; round = round + 1) {
            const sky: Skyline = SkylineFixtures.newSkyline(0, 100);
            const dense = new DenseSkyline(100);
            const inserts = random.next(1, 60);
            for (let k = 0; k < inserts; k = k + 1) {
                SkylineCompare.randomInserts(random, sky, dense, 1);
                expect(dense.matches(sky)).toBe(true);
            }
        }
    });
});

describe('SkylineScratch class', () => {
    it('keeps a buffer that is large enough', () => {
        const buffer: number[] = [1, 2, 3, 4];
        expect(SkylineScratch.ensureCapacity(buffer, 4, 4)).toBe(buffer);
    });

    it('grows a buffer by doubling and preserves the used prefix', () => {
        const buffer: number[] = [1, 2, 3, 4];
        const grown: number[] = SkylineScratch.ensureCapacity(buffer, 3, 9);
        expect(grown.length).toBe(16);
        expect(grown[0]).toBe(1);
        expect(grown[1]).toBe(2);
        expect(grown[2]).toBe(3);
    });
});

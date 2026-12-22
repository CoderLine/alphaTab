import { BowPiece } from '@coderline/alphatab/rendering/bows/Bow';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import { describe, expect, it } from 'vitest';

describe('BowShapeTests', () => {
    function cubic(o: number[], offset: number, t: number, coordinate: number): number {
        const s = 1 - t;
        return (
            s * s * s * o[offset + coordinate] +
            3 * s * s * t * o[offset + 2 + coordinate] +
            3 * s * t * t * o[offset + 4 + coordinate] +
            t * t * t * o[offset + 6 + coordinate]
        );
    }

    function ends(x0: number, y0: number, x3: number, y3: number): number[] {
        const c = new Array<number>(8).fill(0);
        c[0] = x0;
        c[1] = y0;
        c[6] = x3;
        c[7] = y3;
        return c;
    }

    it('tie-apex-saturates', () => {
        const lengths = [1, 2, 4, 8, 16, 32, 64];
        const apexes = [0.24, 0.44, 0.68, 0.88, 1.0, 1.06, 1.09];
        for (let i = 0; i < lengths.length; i++) {
            const centre = ends(0, 0, lengths[i], 0);
            expect(BowShape.bow(centre, true, 1.5, 1 / 3)).toBeCloseTo(lengths[i], 9);
            expect(Math.abs(-cubic(centre, 0, 0.5, 1) - apexes[i])).toBeLessThanOrEqual(0.01);
            BowShape.bow(centre, false, 1.5, 1 / 3);
            expect(Math.abs(cubic(centre, 0, 0.5, 1) - apexes[i])).toBeLessThanOrEqual(0.01);
        }
    });

    it('steep-bow-is-symmetric-about-its-chord', () => {
        const centre = ends(0, 0, 4, -3);
        BowShape.bow(centre, true, 1.5, 1 / 3);
        // both handles lie at the same height above the chord
        const h1 = (centre[2] * 3 + centre[3] * 4) / 5;
        const h2 = (centre[4] * 3 + centre[5] * 4) / 5;
        expect(h1).toBeCloseTo(h2, 9);
        expect(h1).toBeLessThan(0);
    });

    it('short-ties-get-thinner', () => {
        const mid = 0.22;
        expect(BowShape.tieMidThickness(1, mid, 1)).toBeCloseTo(0.15, 9);
        expect(BowShape.tieMidThickness(1.5, mid, 1)).toBeCloseTo(0.15, 9);
        expect(BowShape.tieMidThickness(2.75, mid, 1)).toBeCloseTo(0.185, 9);
        expect(BowShape.tieMidThickness(4, mid, 1)).toBeCloseTo(mid, 9);
        expect(BowShape.tieMidThickness(10, mid, 1)).toBeCloseTo(mid, 9);
        // in pixels the same fractions of a staff space
        expect(BowShape.tieMidThickness(2.75 * 8, mid * 8, 8)).toBeCloseTo(0.185 * 8, 9);
    });

    it('outline-is-endpoint-and-midpoint-thick', () => {
        const centre = ends(0, 0, 6, 0);
        const outline = new Array<number>(16).fill(0);
        const e = 0.1;
        const m = 0.22;
        for (const up of [true, false]) {
            BowShape.bow(centre, up, 1.5, 1 / 3);
            BowShape.outline(centre, e, m, up, outline);
            for (const t of [0, 1]) {
                const dx = cubic(outline, 0, t, 0) - cubic(outline, 8, t, 0);
                const dy = cubic(outline, 0, t, 1) - cubic(outline, 8, t, 1);
                expect(Math.sqrt(dx * dx + dy * dy)).toBeCloseTo(e, 9);
            }
            const gap = cubic(outline, 0, 0.5, 1) - cubic(outline, 8, 0.5, 1);
            expect(Math.abs(gap)).toBeCloseTo(m, 9);
            // the outer edge lies on the bow side
            expect(up ? gap < 0 : gap > 0).toBe(true);
        }
    });

    it('turned-end-keeps-its-tip-width', () => {
        const outline = new Array<number>(16).fill(0);
        // the start leaves steeply, the end at a flat angle
        const centre = [0, 0, 0.2, -2, 5, -1, 6, 0];
        BowShape.outline(centre, 0.1, 0.22, true, outline);
        for (const t of [0, 1]) {
            const dx = cubic(outline, 0, t, 0) - cubic(outline, 8, t, 0);
            const dy = cubic(outline, 0, t, 1) - cubic(outline, 8, t, 1);
            expect(Math.sqrt(dx * dx + dy * dy)).toBeCloseTo(0.1, 9);
        }
    });

    it('bounds-cover-the-ink-within-half-a-pixel', () => {
        const piece = new BowPiece();
        // a flat tie, a steep bow, and a short thick tie whose inner edge dips between its ends: x3, y3, m
        const cases = [8, 0, 0.22, 4, -3, 0.22, 0.8, 0, 0.6];
        for (let k = 0; k < cases.length; k += 3) {
            for (const up of [true, false]) {
                const centre = ends(0, 0, cases[k], cases[k + 1]);
                BowShape.bow(centre, up, 1.5, 1 / 3);
                BowShape.outline(centre, 0.1, cases[k + 2], up, piece.outline);
                BowShape.bounds(piece, up);
                let top = 100;
                let bottom = -100;
                let left = 100;
                let right = -100;
                for (let i = 0; i <= 1000; i++) {
                    const t = i / 1000;
                    top = Math.min(top, cubic(piece.outline, 0, t, 1), cubic(piece.outline, 8, t, 1));
                    bottom = Math.max(bottom, cubic(piece.outline, 0, t, 1), cubic(piece.outline, 8, t, 1));
                    left = Math.min(left, cubic(piece.outline, 0, t, 0), cubic(piece.outline, 8, t, 0));
                    right = Math.max(right, cubic(piece.outline, 0, t, 0), cubic(piece.outline, 8, t, 0));
                }
                expect(piece.top).toBeLessThan(top + 0.5);
                expect(piece.bottom).toBeGreaterThan(bottom - 0.5);
                expect(piece.left).toBeLessThanOrEqual(left + 1e-9);
                expect(piece.right).toBeGreaterThanOrEqual(right - 1e-9);
            }
        }
    });
});

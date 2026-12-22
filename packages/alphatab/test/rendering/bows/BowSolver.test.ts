import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import { BowSolver } from '@coderline/alphatab/rendering/bows/BowSolver';
import { describe, expect, it } from 'vitest';

/**
 * One slur of the solver calibration in staff spaces: its ends, end columns, hanging ends and points.
 * @internal
 */
class SolverCase {
    public readonly name: string;
    public readonly x0: number;
    public readonly y0: number;
    public readonly x3: number;
    public readonly y3: number;
    public readonly up: boolean;
    public readonly startColumn: number;
    public readonly endColumn: number;
    public readonly hangStart: boolean;
    public readonly hangEnd: boolean;
    /** The lifts and shoulders the rules give: start lift, start shoulder, end shoulder, end lift. */
    public readonly expected: number[];
    /** Per point the x and the outward height to clear, clearance included. */
    public readonly points: number[];
    /** Whether the points are the end beat's own accidental. */
    public readonly own: boolean;

    public constructor(
        name: string,
        x0: number,
        y0: number,
        x3: number,
        y3: number,
        up: boolean,
        startColumn: number,
        endColumn: number,
        hangStart: boolean,
        hangEnd: boolean,
        expected: number[],
        points: number[],
        own: boolean = false
    ) {
        this.name = name;
        this.x0 = x0;
        this.y0 = y0;
        this.x3 = x3;
        this.y3 = y3;
        this.up = up;
        this.startColumn = startColumn;
        this.endColumn = endColumn;
        this.hangStart = hangStart;
        this.hangEnd = hangEnd;
        this.expected = expected;
        this.points = points;
        this.own = own;
    }
}

describe('BowSolverTests', () => {
    // the calibration set of the look review: real slurs of the visual tests and synthetic rule cases
    const cases: SolverCase[] = [
        new SolverCase(
            'accidentals-b2',
            41.2648,
            7.8781,
            44.5257,
            4.7357,
            true,
            41.987,
            43.8035,
            false,
            false,
            [0.0, 0.0, 2.94, 0.0],
            [42.6667, -4.1333],
            true
        ),
        new SolverCase(
            'wide-leaps-b1',
            13.5144,
            8.767,
            18.4894,
            5.7658,
            true,
            14.2367,
            17.7672,
            false,
            false,
            [0.0, 0.0, 1.95, 0.0],
            [16.6667, -5.0222],
            true
        ),
        new SolverCase(
            'nested-outer',
            11.3984,
            7.0793,
            31.6084,
            5.919,
            true,
            12.1207,
            30.8862,
            false,
            false,
            [0.0, 0.66, 1.91, 0.01],
            [
                16.2222, -5.4667, 16.3333, -5.4667, 16.5556, -5.3556, 16.6667, -5.3556, 16.7778, -5.3556, 16.8889,
                -5.3556, 17, -5.2444, 17.1111, -5.2444, 17.2222, -5.2444, 17.3333, -5.2444, 17.4444, -5.2444, 17.5556,
                -5.2444, 17.6667, -5.2444, 17.7778, -5.2444, 17.8889, -5.2444, 26, -4.65, 26.1111, -4.5389, 26.2222,
                -4.3778, 26.3333, -4.3778, 26.4444, -4.2667, 26.5556, -4.2667, 26.6667, -4.1556, 26.7778, -4.1556,
                26.8889, -4.1556, 27, -4.1556, 27.1111, -4.1556, 27.2222, -4.0444, 27.3333, -4.0444, 27.4444, -4.0444,
                27.5556, -4.1556, 27.6667, -4.1556, 27.7778, -4.1556, 27.8889, -4.1556, 28, -4.2667, 28.1111, -4.3778,
                28.2222, -4.3778, 28.3333, -4.5389, 28.4444, -4.65, 28.5556, -4.7611, 28.6667, -4.8722
            ]
        ),
        new SolverCase(
            'off-center-peak-b1',
            11.3984,
            5.9568,
            31.6181,
            6.9906,
            true,
            12.1207,
            30.8959,
            false,
            false,
            [0.0, 1.25, 0.31, 0.0],
            [
                13.7778, -5.1556, 13.8889, -4.9333, 14, -4.8222, 14.1111, -4.7111, 14.2222, -4.7111, 14.3333, -4.6,
                14.4444, -4.6, 14.5556, -4.6, 14.6667, -4.6, 14.7778, -4.7111, 14.8889, -4.8222
            ]
        ),
        new SolverCase(
            'long-phrase',
            11.8684,
            7.1764,
            56.7212,
            6.9383,
            true,
            12.5907,
            55.999,
            false,
            false,
            [0.01, 0.61, 1.69, 0.05],
            [
                14.1111, -6.4889, 14.3333, -6.3778, 14.4444, -6.3778, 14.5556, -6.3778, 14.6667, -6.2667, 14.7778,
                -6.2667, 14.8889, -6.2667, 22.6667, -5.6, 22.7778, -5.4889, 22.8889, -5.4889, 23, -5.3778, 23.1111,
                -5.3778, 23.2222, -5.3778, 23.3333, -5.3778, 23.4444, -5.4889, 23.5556, -5.6, 29.3333, -4.7611, 29.4444,
                -4.7611, 29.5556, -4.8222, 29.6667, -4.8222, 29.7778, -4.9333, 29.8889, -4.9333, 30, -4.9333, 30.1111,
                -5.0444, 30.2222, -5.0444, 30.3333, -5.0444, 30.4444, -5.1556, 30.5556, -5.1556, 30.6667, -5.1556,
                30.7778, -5.2667, 30.8889, -5.2667, 31, -5.2667, 47.5556, -5.3778, 47.6667, -5.1556, 47.7778, -5.0444,
                47.8889, -4.9333, 48, -4.9333, 48.1111, -4.8222, 48.2222, -4.8222, 48.3333, -4.8222, 48.4444, -4.8222,
                48.5556, -4.9333, 48.6667, -5.0444, 51, -5.8222, 51.1111, -5.8222, 51.2222, -5.8222, 51.3333, -5.8222
            ]
        ),
        new SolverCase(
            'tuplet-b2',
            34.9678,
            7.1017,
            47.2564,
            5.7484,
            true,
            35.69,
            46.5342,
            false,
            false,
            [0.0, 0.41, 0.48, 0.0],
            [
                41.5556, -4.65, 41.6667, -4.7111, 41.7778, -4.7111, 41.8889, -4.9111, 42, -4.9111, 42.1111, -4.9111,
                44.4444, -4.9111, 44.5556, -4.8, 44.6667, -4.8, 44.7778, -4.8, 44.8889, -4.8, 45, -4.9111, 45.1111,
                -5.0222
            ]
        ),
        new SolverCase(
            'two-systems-p1+B4',
            36.9526,
            6.2961,
            62.2567,
            5.2961,
            true,
            37.6748,
            Number.NaN,
            false,
            true,
            [0.0, 0.05, 0.0, 0.72],
            [55, -3.6, 55.8, -3.6]
        ),
        new SolverCase(
            'three-systems-middle',
            7.8884,
            17.8794,
            62.2567,
            17.8794,
            true,
            Number.NaN,
            Number.NaN,
            true,
            true,
            [0.0, 0.0, 0.0, 0.0],
            [9.2222, -18.0444, 9.3333, -18.0444, 9.4444, -18.0444]
        ),
        new SolverCase(
            'hopo-system2',
            107.6717,
            34.0739,
            140.0344,
            35.3239,
            true,
            108.3939,
            Number.NaN,
            false,
            true,
            [0.0, 0.0, 0.0, 0.0],
            [139.6667, -35.4889, 139.7778, -35.4889, 139.8889, -35.4889]
        ),
        new SolverCase(
            'hopo-system3-S25',
            8.3884,
            59.3239,
            10.8744,
            59.3239,
            true,
            Number.NaN,
            10.1522,
            true,
            false,
            [0.0, 0.0, 0.0, 0.0],
            [9.1111, -59.8722, 9.5556, -59.65, 9.7778, -60.1556]
        ),
        new SolverCase(
            'legend-b127-last',
            2633.8333,
            13.6667,
            2640.0556,
            14.7222,
            true,
            2634.5556,
            2639.3333,
            false,
            false,
            [0.0, 0.0, 0.0, 0.0],
            [2638.6667, -14.7111, 2638.7778, -14.65, 2638.8889, -14.7111]
        ),
        new SolverCase(
            'petaluma-b52',
            9.3333,
            196.1111,
            36.3333,
            196.2222,
            true,
            10.0556,
            35.6111,
            false,
            false,
            [0.0, 0.0, 0.0, 0.0],
            [25.4444, -194.9833, 34.3333, -195.6889, 34.4444, -195.9111]
        ),
        new SolverCase(
            'tie-at-end-note',
            10,
            4.6,
            20.2,
            4.2,
            true,
            10.6,
            19.6,
            false,
            false,
            [0.0, 0.0, 0.0, 0.0],
            [18.6, -3.8919, 18.8, -3.9427, 19, -4.0111]
        ),
        new SolverCase(
            'S20-point-over-start',
            10,
            4,
            18,
            4,
            true,
            10.6,
            17.4,
            false,
            false,
            [0.56, 0.0, 0.0, 0.0],
            [10.3, -3.2, 10.55, -3.2]
        ),
        new SolverCase(
            'S22-middle-point',
            10,
            4,
            20,
            4,
            true,
            10.6,
            19.4,
            false,
            false,
            [0.0, 0.95, 0.95, 0.0],
            [14.6, -2, 15.4, -2]
        ),
        new SolverCase(
            'S23-cap-then-lift',
            10,
            4,
            14,
            4,
            true,
            10.6,
            13.4,
            false,
            false,
            [2.11, 0.75, 0.75, 2.11],
            [11.6, -0.6, 12.4, -0.6]
        ),
        new SolverCase(
            'S22-capped-point-near-the-end',
            10,
            4,
            14,
            4,
            true,
            10.6,
            13.4,
            false,
            false,
            [0.68, 0.75, 0.75, 1.71],
            [12.6, -1.4, 12.9, -1.4]
        ),
        new SolverCase(
            'S21-short-slur-own-accidental',
            10,
            4,
            13.3,
            1,
            true,
            10.6,
            12.7,
            false,
            false,
            [0.0, 0.0, 2.78, 0.0],
            [11.7, -0.2, 12.4, -0.2],
            true
        )
    ];

    /** The default bow of `k` (control height limit 2.5, ratio 0.3), with the inner edge on the bow itself. */
    function defaultBow(k: SolverCase): number[] {
        const c = new Array<number>(8).fill(0);
        c[0] = k.x0;
        c[1] = k.y0;
        c[6] = k.x3;
        c[7] = k.y3;
        BowShape.bow(c, k.up, 2.5, 0.3);
        return c;
    }

    /** Solves `k` with `solver` (ends level when `level`) and returns the centre control points. */
    function solve(solver: BowSolver, k: SolverCase, level: boolean): number[] {
        const c = defaultBow(k);
        const o = new Array<number>(16).fill(0);
        for (let i = 0; i < 8; i++) {
            o[i] = c[i];
            o[8 + i] = c[i];
        }
        solver.begin(o, k.up, k.startColumn, k.endColumn, level, 1);
        for (let i = 0; i < k.points.length; i += 2) {
            solver.addPoint(k.points[i], k.points[i + 1], k.own);
        }
        solver.solve(c);
        return c;
    }

    /** The outward height of the bow `c` curving up when `up` at the x `x`. */
    function heightAt(c: number[], up: boolean, x: number): number {
        const t = BowShape.tAtX(c, 0, x);
        return (up ? -1 : 1) * BowShape.cubic(c[1], c[3], c[5], c[7], t);
    }

    /** The distance of handle `i` (1 or 2) of `c` from its chord. */
    function handleHeight(c: number[], i: number): number {
        const dx = c[6] - c[0];
        const dy = c[7] - c[1];
        return Math.abs(dx * (c[1] - c[2 * i + 1]) - (c[0] - c[2 * i]) * dy) / Math.sqrt(dx * dx + dy * dy);
    }

    function find(name: string): SolverCase {
        for (let i = 0; i < cases.length; i++) {
            if (cases[i].name === name) {
                return cases[i];
            }
        }
        throw new Error(name);
    }

    it('clears-every-point', () => {
        const solver = new BowSolver();
        for (let i = 0; i < cases.length; i++) {
            const k = cases[i];
            const c = solve(solver, k, false);
            for (let j = 0; j < k.points.length; j += 2) {
                expect(heightAt(c, k.up, k.points[j]), k.name).toBeGreaterThan(k.points[j + 1] - 0.01);
            }
        }
    });

    it('keeps-the-default-bow-exactly-without-a-point-in-the-way', () => {
        const solver = new BowSolver();
        const names = ['three-systems-middle', 'hopo-system2', 'hopo-system3-S25', 'legend-b127-last', 'petaluma-b52'];
        for (let i = 0; i < names.length; i++) {
            const k = find(names[i]);
            const c = solve(solver, k, false);
            expect(solver.count, k.name).toBe(0);
            const d = defaultBow(k);
            for (let j = 0; j < 8; j++) {
                expect(c[j], k.name).toBe(d[j]);
            }
        }
    });

    it('is-deterministic', () => {
        const solver = new BowSolver();
        const first: number[] = [];
        for (let i = 0; i < cases.length; i++) {
            const c = solve(solver, cases[i], false);
            for (let j = 0; j < 8; j++) {
                first.push(c[j]);
            }
        }
        const again = new BowSolver();
        for (let i = cases.length - 1; i >= 0; i--) {
            const c = solve(again, cases[i], false);
            for (let j = 0; j < 8; j++) {
                expect(c[j]).toBe(first[i * 8 + j]);
            }
        }
    });

    it('lifts-an-attached-end-at-most-1.5-staff-spaces-beyond-the-other', () => {
        const solver = new BowSolver();
        const k = find('S20-point-over-start');
        solve(solver, k, false);
        expect(solver.u[0]).toBeGreaterThan(0.5);
        expect(solver.u[3]).toBeLessThan(0.01);
        // a point over the start needing more than 4 staff spaces
        const high = new SolverCase('high', 10, 4, 18, 4, true, 10.6, 17.4, false, false, [], [10.3, 0.5]);
        solve(solver, high, false);
        expect(solver.u[0] - solver.u[3]).toBeLessThan(1.5 + 1e-9);
        expect(solver.u[3]).toBeGreaterThan(0);
    });

    it('caps-the-control-height-along-the-chord-normal', () => {
        const solver = new BowSolver();
        for (let i = 0; i < cases.length; i++) {
            const k = cases[i];
            const length = Math.sqrt((k.x3 - k.x0) * (k.x3 - k.x0) + (k.y3 - k.y0) * (k.y3 - k.y0));
            // the shoulder over the end's own accidental stands up to 3.5 staff spaces whatever the length
            const cap = Math.min(length / 2, 4) + 0.01;
            const endCap = k.own ? 3.5 + 0.01 : cap;
            const c = solve(solver, k, false);
            // an end lifted beyond the other tilts the chord, which raises the handle at the higher end by its share
            const tilt = (Math.abs(solver.u[3] - solver.u[0]) * Math.max(c[2] - c[0], c[6] - c[4])) / length;
            expect(handleHeight(c, 1), k.name).toBeLessThan(cap + tilt);
            expect(handleHeight(c, 2), k.name).toBeLessThan(endCap + tilt);
        }
        // the cap reached: both ends lift by the rest
        solve(solver, find('S23-cap-then-lift'), false);
        expect(solver.u[0]).toBeGreaterThan(1.5);
        expect(solver.u[0]).toBe(solver.u[3]);
    });

    it('lifts-level-ends-together', () => {
        const solver = new BowSolver();
        solve(solver, find('S20-point-over-start'), true);
        expect(solver.u[0]).toBeGreaterThan(0.5);
        expect(solver.u[3]).toBe(solver.u[0]);
        const k = find('accidentals-b2');
        const c = solve(solver, k, true);
        expect(solver.u[3]).toBe(solver.u[0]);
        expect(heightAt(c, k.up, k.points[0])).toBeGreaterThan(k.points[1] - 0.01);
    });

    it('raises-the-bow-symmetrically-for-a-middle-point', () => {
        const solver = new BowSolver();
        solve(solver, find('S22-middle-point'), false);
        expect(solver.u[1]).toBeGreaterThan(0.5);
        expect(Math.abs(solver.u[1] - solver.u[2])).toBeLessThan(0.02);
        expect(solver.u[0]).toBe(0);
    });

    it('lifts-the-end-nearer-to-what-the-capped-shoulders-leave', () => {
        const solver = new BowSolver();
        const k = find('S22-capped-point-near-the-end');
        const c = solve(solver, k, false);
        expect(solver.u[3]).toBeGreaterThan(1);
        expect(solver.u[0]).toBeLessThan(solver.u[3] / 2);
        expect(heightAt(c, k.up, k.points[2])).toBeGreaterThan(k.points[3] - 0.01);
        // the mirrored point lifts the start alike
        const mirrored = new SolverCase(
            'mirrored',
            10,
            4,
            14,
            4,
            true,
            10.6,
            13.4,
            false,
            false,
            [],
            [11.1, -1.4, 11.4, -1.4]
        );
        solve(solver, mirrored, false);
        expect(solver.u[0]).toBeGreaterThan(1);
        expect(solver.u[3]).toBeLessThan(solver.u[0] / 2);
    });

    it('lifts-both-ends-alike-for-a-middle-point-beyond-the-cap', () => {
        const solver = new BowSolver();
        solve(solver, find('S23-cap-then-lift'), false);
        expect(solver.u[0]).toBeGreaterThan(1.5);
        expect(Math.abs(solver.u[0] - solver.u[3])).toBeLessThan(0.02);
    });
});

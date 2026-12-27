import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';

/**
 * Moves a slur's bow by the least visible change that clears its obstacle points, keeping the x of its control
 * points. Four outward unknowns: the lift of each end together with its handle, and the raise of each handle alone
 * (a shoulder). An end lifts by what lies over its own column, at most 1.5 staff spaces; the end's shoulder clears
 * the accidentals of the end's own beat, standing up to 3.5 staff spaces off the chord whatever the length, and the
 * end lifts for what they still lack. The shoulders take the rest, split by where the points need it, each standing
 * at most min(L / 2, 4 staff spaces) off the default chord; what is still missing lifts the ends by the same split,
 * each up to 1.5 staff spaces, and then both ends together. Level ends share one lift. Without a point the bow stays.
 * One instance per layout; the points are valid from one {@link begin} to the next.
 * @internal
 */
export class BowSolver {
    /** The outward lift of the start, the shoulders of the start and the end, and the lift of the end. */
    public readonly u: Float64Array = new Float64Array(4);
    /** The number of points added since {@link begin} that the default bow does not clear. */
    public count: number = 0;
    /**
     * Per point four numbers: its parameter on the inner edge, its need, what the bow still lacks there, and its kind:
     * −1 over an end's column, which only that end's lift and the final common lift answer, 1 of the end's own
     * accidentals, 0 otherwise.
     */
    private readonly _points: number[] = [];
    private _outline: number[] | null = null;
    private _sign: number = 1;
    private _startColumn: number = 0;
    private _endColumn: number = 0;
    private _level: boolean = false;
    private _sp: number = 1;
    /** Whether a point of the end's own accidentals is in the way. */
    private _own: boolean = false;

    /**
     * Starts a bow whose default outline is `outline` (inner edge from index 8), curving up when `up`. Points up to
     * the x `startColumn` lie over the attached start, or over what stands before the first notes beside a hanging
     * one, points from `endColumn` on over the attached end, also where both overlap (NaN: no such points). `level`
     * makes both ends lift together; `staffSpace` is the size of a staff space.
     */
    public begin(
        outline: number[],
        up: boolean,
        startColumn: number,
        endColumn: number,
        level: boolean,
        staffSpace: number
    ): void {
        this._outline = outline;
        this._sign = up ? -1 : 1;
        this._startColumn = startColumn;
        this._endColumn = endColumn;
        this._level = level;
        this._sp = staffSpace;
        const u = this.u;
        u[0] = 0;
        u[1] = 0;
        u[2] = 0;
        u[3] = 0;
        this.count = 0;
        this._own = false;
    }

    /**
     * Adds the point at the x `x` that the bow must clear outward up to `v` (−y for a bow curving up, y otherwise);
     * `own` marks a point of the accidentals of the end's own beat.
     * A point the default bow clears is dropped.
     */
    public addPoint(x: number, v: number, own: boolean): void {
        const o = this._outline!;
        // the inner edge lies beyond its chord, so a point inside the chord is cleared
        if (!(v > this._sign * (o[9] + ((x - o[8]) / (o[14] - o[8])) * (o[15] - o[9])))) {
            return;
        }
        const t = BowShape.tAtX(o, 8, x);
        const need = v - this._sign * BowShape.cubic(o[9], o[11], o[13], o[15], t);
        if (!(need > 0)) {
            return;
        }
        const end = x >= this._endColumn ? 3 : x <= this._startColumn ? 0 : -1;
        if (end >= 0) {
            this.u[end] = Math.max(this.u[end], Math.min(need, 1.5 * this._sp));
        }
        const kind = end >= 0 ? -1 : own ? 1 : 0;
        this._own = this._own || kind > 0;
        const p = this._points;
        const i = this.count * 4;
        while (p.length < i + 4) {
            p.push(0);
        }
        p[i] = t;
        p[i + 1] = need;
        p[i + 3] = kind;
        this.count++;
    }

    /**
     * Adds the solution for the points added since {@link begin} to the centre control points `c` of the default bow
     * and returns true; without a point it leaves `c` as it is and returns false.
     */
    public solve(c: number[]): boolean {
        if (this.count === 0) {
            return false;
        }
        const u = this.u;
        if (this._level) {
            u[0] = Math.max(u[0], u[3]);
            u[3] = u[0];
        }
        u[2] = this._scale(0, 0, 0, 1);
        this._cap(c);
        const rho = this._split();
        let scale = this._scale(rho, 0, 0, 0);
        u[1] += scale * rho;
        u[2] += scale * (1 - rho);
        this._cap(c);
        u[3] += Math.min(this._scale(0, 1, 1, 1), this._room(3));
        scale = this._scale(rho, 1, 1, 0);
        u[0] += Math.min(scale * rho, this._room(0));
        u[3] += Math.min(scale * (1 - rho), this._room(3));
        // a rigid lift weighs one half at every point for each end
        const rest = this._scale(0.5, 1, 1, -1) / 2;
        u[0] += rest;
        u[3] += rest;
        const s = this._sign;
        c[1] += s * u[0];
        c[3] += s * (u[0] + u[1]);
        c[5] += s * (u[3] + u[2]);
        c[7] += s * u[3];
        return true;
    }

    /**
     * The split (ρ, 1 − ρ) of the least norm for a point at the centre t of the points, each weighing with the
     * square of the scale it needs under an even split: ρ = 1 − t, each shoulder by its leverage there.
     */
    private _split(): number {
        this._scale(0.5, 0, 0, 0);
        const p = this._points;
        let sum = 0;
        let weighted = 0;
        for (let i = 0; i < this.count * 4; i += 4) {
            const s = 1 - p[i];
            const need = p[i + 3] >= 0 ? Math.max(0, p[i + 2]) / (3 * p[i] * s) : 0;
            sum += need * need;
            weighted += need * need * p[i];
        }
        return sum > 0 ? 1 - weighted / sum : 0.5;
    }

    /** How far the end `k` (0 or 3) may still lift on its own: up to 1.5 staff spaces, level ends not at all. */
    private _room(k: number): number {
        return this._level ? 0 : Math.max(0, 1.5 * this._sp - this.u[k]);
    }

    /**
     * Caps the shoulders less the lift of their end at the height off the default bow's chord `c` along its normal:
     * min(L / 2, 4 staff spaces), for the end's shoulder 3.5 staff spaces where its own accidentals are in the way.
     */
    private _cap(c: number[]): void {
        const u = this.u;
        const span = c[6] - c[0];
        const dy = c[7] - c[1];
        const length = Math.sqrt(span * span + dy * dy);
        const cap = Math.min(length / 2, 4 * this._sp);
        const s = this._sign;
        // the handles' height off the chord, as a vertical distance
        const h1 = s * (c[3] - c[1] - (dy * (c[2] - c[0])) / span);
        const h2 = s * (c[5] - c[1] - (dy * (c[4] - c[0])) / span);
        u[1] = Math.max(0, Math.min(u[1], (cap * length) / span - h1 - u[0]));
        u[2] = Math.max(0, Math.min(u[2], ((this._own ? 3.5 * this._sp : cap) * length) / span - h2 - u[3]));
    }

    /**
     * Stores per point what the bow lacks under the current unknowns and returns the least scale of the variables
     * split as (`rho`, 1 − `rho`) that gives every point of at least the kind `kind` what it lacks; `h0` and `h3` are
     * 1 where the variable lifts its end with its handle, 0 where it raises the handle alone.
     */
    private _scale(rho: number, h0: number, h3: number, kind: number): number {
        const u = this.u;
        const p = this._points;
        let scale = 0;
        for (let i = 0; i < this.count * 4; i += 4) {
            const t = p[i];
            p[i + 2] = p[i + 1] - BowShape.cubic(u[0], u[0] + u[1], u[3] + u[2], u[3], t);
            if (p[i + 2] > 0 && p[i + 3] >= kind) {
                const s = 1 - t;
                const w = (3 * t * s * s + h0 * s * s * s) * rho + (3 * t * t * s + h3 * t * t * t) * (1 - rho);
                scale = Math.max(scale, w > 1e-9 ? p[i + 2] / w : 1e9);
            }
        }
        return scale;
    }
}

import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import { BowPiece } from '@coderline/alphatab/rendering/bows/Bow';

/**
 * Pure bow geometry. Control points are stored as (x, y) pairs in one array; y grows downward, so an upward bow
 * has its outward side at negative y.
 * @internal
 */
export class BowShape {
    /** The control height ties approach as they get longer, in staff spaces. */
    public static readonly tieLimit: number = 1.5;
    /** The control height of a short tie relative to its length. */
    public static readonly tieRatio: number = 1 / 3;
    /** The control height slurs approach as they get longer, in staff spaces. */
    public static readonly slurLimit: number = 2.5;
    /** The control height of a short slur relative to its length. */
    public static readonly slurRatio: number = 0.3;

    /**
     * The control height of a bow over the chord length `length`: grows with `ratio` for short bows and saturates
     * at `limit`. The visible apex of a horizontal bow is three quarters of it.
     */
    public static height(length: number, limit: number, ratio: number): number {
        return ((limit * 2) / Math.PI) * Math.atan((Math.PI * length * ratio) / (2 * limit));
    }

    /** The distance of each handle from its end along the chord; at most a third of the chord. */
    public static inset(length: number, limit: number): number {
        const mf = 1 / 3.1;
        const q = (2 * limit) / mf;
        return Math.min(2 * limit - (q * q * mf) / (length + q), length / 3);
    }

    /**
     * The mid thickness of a tie with the chord length `length`: `mid` from 4 staff spaces on, falling linearly to
     * 0.15 staff spaces at 1.5 staff spaces and below.
     */
    public static tieMidThickness(length: number, mid: number, staffSpace: number): number {
        const thin = 0.15 * staffSpace;
        const t = (length - 1.5 * staffSpace) / (2.5 * staffSpace);
        return thin + (mid - thin) * Math.min(Math.max(t, 0), 1);
    }

    /**
     * Writes the handles of the default bow between the ends already stored in the centre control points `c`
     * (x0, y0 at 0 and 1, x3, y3 at 6 and 7) and returns the chord length: {@link arc} with the control height and
     * inset of that length, the handles' x kept within the ends.
     */
    public static bow(c: number[], up: boolean, limit: number, ratio: number): number {
        const dx = c[6] - c[0];
        const dy = c[7] - c[1];
        const length = Math.sqrt(dx * dx + dy * dy);
        BowShape.arc(c, up, BowShape.height(length, limit, ratio), BowShape.inset(length, limit), length);
        const left = Math.min(c[0], c[6]);
        const right = Math.max(c[0], c[6]);
        c[2] = Math.min(Math.max(c[2], left), right);
        c[4] = Math.min(Math.max(c[4], left), right);
        return length;
    }

    /**
     * Outlines a bow of the control height `h` between the points into `out`, with the end thickness `e` and the
     * mid thickness `m`; for bow-shaped glyphs outside the placement. `c` receives the centre control points.
     */
    public static outlineBow(
        x0: number,
        y0: number,
        x3: number,
        y3: number,
        up: boolean,
        h: number,
        e: number,
        m: number,
        c: number[],
        out: BowPiece
    ): void {
        c[0] = x0;
        c[1] = y0;
        c[6] = x3;
        c[7] = y3;
        const length = Math.sqrt((x3 - x0) * (x3 - x0) + (y3 - y0) * (y3 - y0));
        BowShape.arc(c, up, h, BowShape.inset(length, h), length);
        BowShape.outline(c, e, m, up, out.outline);
        BowShape.bounds(out, up);
    }

    /**
     * Writes the handles of a bow between the ends in `c` with the control height `h` and the inset `d` along the
     * chord of length `length`. The handles lie on the chord normal toward the bow side, so steep bows bulge
     * symmetrically about their chord.
     */
    public static arc(c: number[], up: boolean, h: number, d: number, length: number): void {
        const ux = length > 0 ? (c[6] - c[0]) / length : 1;
        const uy = length > 0 ? (c[7] - c[1]) / length : 0;
        const nx = up ? uy : -uy;
        const ny = up ? -ux : ux;
        c[2] = c[0] + d * ux + h * nx;
        c[3] = c[1] + d * uy + h * ny;
        c[4] = c[6] - d * ux + h * nx;
        c[5] = c[7] - d * uy + h * ny;
    }

    /** The y of the centre curve `c` at its middle (t = ½). */
    public static middleY(c: number[]): number {
        return (c[1] + c[7]) * 0.125 + (c[3] + c[5]) * 0.375;
    }

    /**
     * Writes the closed outline around the centre curve into `out` (16 numbers: the outer cubic, then the inner
     * cubic, both from start to end): `e` thick across the curve at the ends and `m` at the middle, each control point
     * widened along the normal of the curve near it (an end along its leg, a handle along the bisector of its two
     * legs), so the inner edge stays inside the outer one however sharply the control polygon turns.
     */
    public static outline(c: number[], e: number, m: number, up: boolean, out: number[]): void {
        const side = up ? 1 : -1;
        const n0x = BowShape._normal(c, 0, side, true);
        const n0y = BowShape._normal(c, 0, side, false);
        const n1x = BowShape._normal(c, 2, side, true);
        const n1y = BowShape._normal(c, 2, side, false);
        const n3x = BowShape._normal(c, 4, side, true);
        const n3y = BowShape._normal(c, 4, side, false);
        const l1 = BowShape._length(n0x + n1x, n0y + n1y);
        const l2 = BowShape._length(n1x + n3x, n1y + n3y);
        // the normal at the middle, across the tangent there
        const tx = c[4] + c[6] - c[0] - c[2];
        const ty = c[5] + c[7] - c[1] - c[3];
        const lm = BowShape._length(tx, ty);
        const nmx = (side * ty) / lm;
        const nmy = (-side * tx) / lm;
        const he = e / 2;
        // the middle point weighs the ends by 1/8 and the handles by 3/8 each, so it is m thick
        const hc =
            (4 * m - he * (n0x * nmx + n0y * nmy + n3x * nmx + n3y * nmy)) /
            (3 * (((n0x + n1x) * nmx + (n0y + n1y) * nmy) / l1 + ((n1x + n3x) * nmx + (n1y + n3y) * nmy) / l2));
        BowShape._offset(c, 0, he * n0x, he * n0y, out);
        BowShape._offset(c, 2, (hc * (n0x + n1x)) / l1, (hc * (n0y + n1y)) / l1, out);
        BowShape._offset(c, 4, (hc * (n1x + n3x)) / l2, (hc * (n1y + n3y)) / l2, out);
        BowShape._offset(c, 6, he * n3x, he * n3y, out);
    }

    /** A component (`x` or y) of the unit normal toward the bow side of the leg of `c` from point `i` to `i + 2`. */
    private static _normal(c: number[], i: number, side: number, x: boolean): number {
        const dx = c[i + 2] - c[i];
        const dy = c[i + 3] - c[i + 1];
        return (side * (x ? dy : -dx)) / BowShape._length(dx, dy);
    }

    /**
     * Writes control point `i` of `c` moved by (`dx`, `dy`) into `out` at `i` (outer edge), and moved the opposite
     * way at `i + 8` (inner edge).
     */
    private static _offset(c: number[], i: number, dx: number, dy: number, out: number[]): void {
        out[i] = c[i] + dx;
        out[i + 1] = c[i + 1] + dy;
        out[i + 8] = c[i] - dx;
        out[i + 9] = c[i + 1] - dy;
    }

    /**
     * Sets the direction and the horizontal and vertical range of the piece's outline: one that covers the ink, exact
     * on the outer side of the bow.
     */
    public static bounds(piece: BowPiece, up: boolean): void {
        const o = piece.outline;
        let left = o[0];
        let right = o[0];
        let top = o[1];
        let bottom = o[1];
        // a cubic lies within the hull of its control points; on the outer side the handles stand off the curve
        for (let i = 2; i < 16; i += 2) {
            left = Math.min(left, o[i]);
            right = Math.max(right, o[i]);
            top = Math.min(top, o[i + 1]);
            bottom = Math.max(bottom, o[i + 1]);
        }
        // on the outer side the handles stand off the curve: its end points and samples of the outer cubic
        let outer = up ? Math.min(o[1], o[7]) : Math.max(o[1], o[7]);
        for (let k = 1; k < 8; k++) {
            const y = BowShape.cubic(o[1], o[3], o[5], o[7], k / 8);
            outer = up ? Math.min(outer, y) : Math.max(outer, y);
        }
        if (up) {
            top = outer;
        } else {
            bottom = outer;
        }
        piece.left = left;
        piece.right = right;
        piece.top = top;
        piece.bottom = bottom;
        piece.up = up;
    }

    /**
     * The parameter t at which the cubic stored as (x, y) pairs from index `i` of `o` reaches the x `x`; its x must
     * grow from start to end.
     */
    public static tAtX(o: number[], i: number, x: number): number {
        let lo = 0;
        let hi = 1;
        for (let k = 0; k < 16; k++) {
            const mid = (lo + hi) / 2;
            if (BowShape.cubic(o[i], o[i + 2], o[i + 4], o[i + 6], mid) < x) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        return (lo + hi) / 2;
    }

    /** The length of the vector, 1 for a zero vector so that dividing by it is safe. */
    private static _length(x: number, y: number): number {
        const l = Math.sqrt(x * x + y * y);
        return l > 0 ? l : 1;
    }

    /**
     * Writes the bend slur of `renderer` from (`x1`, `y1`) to (`x2`, `y2`) into `piece`: its outline as the control
     * polygon start, peak, peak, end on both edges, its `label` centred at the peak on its side, and its extent. The
     * peak stands off the middle of the ends by the tie height, by half of it where the heads the ends stand inside of
     * are close.
     */
    public static bendSlur(
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        up: boolean,
        label: string,
        renderer: BarRendererBase,
        piece: BowPiece
    ): void {
        const metrics = renderer.smuflMetrics;
        let width = 0;
        let height = 0;
        if (label.length > 0) {
            const canvas = renderer.scoreRenderer.canvas!;
            canvas.font = renderer.resources.elementFonts.get(NotationElement.ScoreBendSlur)!;
            width = renderer.scoreRenderer.textMeasures.measure(canvas, label).width;
            height = canvas.font.size;
        }
        const dx = x2 - x1;
        const dy = y2 - y1;
        const close = dx < (20 / 9 - 0.2) * metrics.oneStaffSpace;
        const offset = ((up ? 1 : -1) * (close ? metrics.tieHeight / 2 : metrics.tieHeight)) / BowShape._length(dx, dy);
        const x = (x2 + x1) / 2 + offset * dy;
        const y = (y2 + y1) / 2 - offset * dx;
        const points = [x1, y1, x, y, x, y, x2, y2];
        for (let i = 0; i < 16; i++) {
            piece.outline[i] = points[i % 8];
        }
        const half = BowPiece.bendStroke / 2;
        piece.label = label;
        piece.labelX = x - width / 2;
        piece.labelY = up ? y - height : y;
        piece.left = Math.min(x1, x2, piece.labelX);
        piece.right = Math.max(x1, x2, piece.labelX + width);
        piece.top = Math.min(Math.min(y1, y, y2) - half, piece.labelY);
        piece.bottom = Math.max(Math.max(y1, y, y2) + half, piece.labelY + height);
        piece.up = up;
        piece.bend = true;
    }

    /** The value at `t` of the cubic Bézier with the control values `p0` to `p3`. */
    public static cubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
        const s = 1 - t;
        return s * s * s * p0 + 3 * s * s * t * p1 + 3 * s * t * t * p2 + t * t * t * p3;
    }
}

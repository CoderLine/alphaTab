import { CurveLineFit } from '@coderline/alphatab/rendering/bows/Bow';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';

/**
 * The vertical fit of ties in a staff: off the staff lines. All moves are closed forms;
 * outward means away from the notes on the tie's side.
 * @internal
 */
export class TieFit {
    /**
     * Fits a tie with the centre control points `c` (after its default bow) and the chord length `length` to the
     * staff lines of `renderer`, if its ends lie within half a staff space of each other. An end within half a line
     * plus 0.15 staff spaces of a line moves off it to exactly that distance. The outer edge of the apex then keeps
     * half its mid thickness `mid` plus half a line plus 0.15 staff spaces (0.10 below 3 staff spaces) from the
     * nearest line; beyond the line, where only apexes avoid the lines, its inner edge keeps half a line plus that
     * clearance instead. It does so by flattening if at most three quarters of the apex height do it, else, below 2
     * staff spaces, by moving the tie into the space beyond that line, else by raising the apex up to three quarters
     * of its height and moving the whole tie by the rest; a score apex less than 0.075 staff spaces beyond its margin
     * still flattens back into the space it passed when flattening does it. Both ends always move together. Where only the apexes of
     * bows avoid the lines ({@link CurveLineFit.Apexes}) the ends stay and the apex rises by whatever
     * flattening leaves. With `raiseOnly` the apex never flattens; it rises by what is missing.
     * Staves whose bows do not avoid their lines keep the bow.
     */
    public static fit(
        c: number[],
        up: boolean,
        length: number,
        mid: number,
        renderer: LineBarRenderer,
        raiseOnly: boolean
    ): void {
        const metrics = renderer.smuflMetrics;
        const sp = metrics.oneStaffSpace;
        const lines = renderer.curveLineFit;
        const ends = lines === CurveLineFit.TieEndsAndApexes;
        if (!(ends || lines === CurveLineFit.Apexes) || Math.abs(c[7] - c[1]) >= sp / 2) {
            return;
        }
        const s = up ? -1 : 1;
        const line = metrics.staffLineThickness / 2;
        const endMargin = line + 0.15 * sp;
        const endLine = renderer.getNearestLineY(c[1], false);
        const d = s * (c[1] - endLine);
        // on the line itself the end moves outward
        const move = ends && Math.abs(d) < endMargin ? (d < 0 ? -endMargin : endMargin) - d : 0;
        TieFit._fitApex(c, s, move, endMargin, length, mid, renderer, ends, raiseOnly);
    }

    /**
     * The apex step of {@link fit}: moves the tie `c`, curving outward along `s` and whose ends move outward by `move`,
     * so that its apex keeps its margin from the nearest line; `endMargin` is the ends' distance from a line; `ends`
     * tells whether the tie ends keep off the lines too; `raiseOnly` as in {@link fit}.
     */
    private static _fitApex(
        c: number[],
        s: number,
        move: number,
        endMargin: number,
        length: number,
        mid: number,
        renderer: LineBarRenderer,
        ends: boolean,
        raiseOnly: boolean
    ): void {
        const sp = renderer.smuflMetrics.oneStaffSpace;
        const apex = s * (BowShape.middleY(c) - c[1]);
        const stroke = c[1] + s * (move + apex + mid / 2);
        const apexLine = renderer.getNearestLineY(stroke, false);
        const delta = s * (stroke - apexLine);
        const margin = mid / 2 + renderer.smuflMetrics.staffLineThickness / 2 + (length < 3 * sp ? 0.1 : 0.15) * sp;
        const cap = raiseOnly ? 0 : 0.75 * apex;
        const flatten = margin + delta;
        // beyond the line: where only apexes avoid the lines, the clearance at the inner edge; a score apex up to
        // 0.075 staff spaces past its margin still flattens back into the space it passed
        const far = ends ? (flatten <= cap ? 0.075 * sp : 0) : mid / 2;
        if (Math.abs(delta - far / 2) >= margin + far / 2) {
            TieFit._move(c, s * move, 0);
            return;
        }
        const missing = margin + far - delta;
        let raise = 0;
        if (flatten <= cap) {
            raise = -flatten;
        } else if (raiseOnly || !ends) {
            raise = missing;
        } else if (length < 2 * sp) {
            move = s * (apexLine - c[1]) + endMargin;
        } else {
            raise = Math.min(missing, cap);
            move += missing - raise;
        }
        TieFit._move(c, s * move, (s * raise) / 0.75);
    }

    /** Moves all four control points by `dy` and the two handles further by `dh`. */
    private static _move(c: number[], dy: number, dh: number): void {
        c[1] += dy;
        c[3] += dy + dh;
        c[5] += dy + dh;
        c[7] += dy;
    }
}

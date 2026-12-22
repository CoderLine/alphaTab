import type { Beat } from '@coderline/alphatab/model/Beat';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { type Bow, type BowPiece, CurveLineFit } from '@coderline/alphatab/rendering/bows/Bow';
import { BowEnds } from '@coderline/alphatab/rendering/bows/BowEnds';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import type { BowSolver } from '@coderline/alphatab/rendering/bows/BowSolver';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * Feeds a solver the points a slur piece must clear, between its ends less the endpoint thickness: on notations
 * whose bars trace their content ({@link LineBarRenderer.tracesContent}) the obstacles their bars recorded on the
 * slur's side between its end beats ({@link BarRendererBase.obstacles}), but those of the voices beyond it, and five
 * points of the outer edge of each piece placed before it on its side. Every point has its clearance along the chord
 * normal. One instance per layout.
 * @internal
 */
export class BowObstacles {
    /** The clearance from what the content holds, in staff spaces. */
    private static readonly _contentClearance: number = 0.3;
    /** The widest overlap in pixels of a box with the read range that counts as rounding. */
    private static readonly _sliver: number = 0.01;
    /** The clearance from a piece placed before, in staff spaces. */
    private static readonly _placedClearance: number = 0.2;

    private readonly _solver: BowSolver;
    private _bow: Bow | null = null;
    private _sign: number = 1;
    /**
     * One staff space of clearance along the chord normal, as a vertical distance; for the points of a placed piece
     * at least one along that piece's outer edge normal.
     */
    private _unit: number = 0;
    private _lo: number = 0;
    private _hi: number = 0;
    /**
     * The staff-local x from which the attached end's beat stands before its notes, and from which that is its
     * accidentals: from the first on, content is ignored but the accidentals, which are the end's own.
     */
    private _endFrom: number = 0;
    private _endOwn: number = 0;
    /** The staff-local x at which the accidentals of the attached end's beat end. */
    private _endOwnTo: number = 0;
    /** The tie pieces the slur meets at its start and end, which it does not clear. */
    private _joinedStart: BowPiece | null = null;
    private _joinedEnd: BowPiece | null = null;

    public constructor(solver: BowSolver) {
        this._solver = solver;
    }

    /**
     * Begins the solver for `piece` of the slur `bow` on `staff` with its default outline and adds its points. The
     * attached end containers are `start` and `end` (`null` where the piece hangs at the staff edge); `thickness` is
     * the endpoint thickness. A slur reads nothing of its start beat, its stem and flag included (nor of the grace group it starts in), and of its end
     * beat only the accidentals, as the end's own; it clears every piece of `placed` on its side but those of the
     * voices beyond it and the tie pieces `joinedStart` and `joinedEnd` it meets at its ends.
     */
    public collect(
        staff: RenderStaff,
        bow: Bow,
        piece: BowPiece,
        start: BeatContainerGlyph | null,
        end: BeatContainerGlyph | null,
        thickness: number,
        placed: BowPiece[],
        joinedStart: BowPiece | null,
        joinedEnd: BowPiece | null
    ): void {
        const o = piece.outline;
        const renderers = staff.barRenderers;
        const first = renderers[0] as LineBarRenderer;
        const sp = first.smuflMetrics.oneStaffSpace;
        const level = first.curveLineFit === CurveLineFit.LevelEnds;
        this._bow = bow;
        this._sign = bow.up ? -1 : 1;
        const dx = o[14] - o[8];
        const dy = o[15] - o[9];
        this._unit = (sp * Math.sqrt(dx * dx + dy * dy)) / dx;
        this._lo = Math.min(o[8], o[14]) + thickness;
        this._hi = Math.max(o[8], o[14]) - thickness;
        const near = start === null ? staff.edgeBeat(bow.endBeat.voice.index, true) : null;
        const startColumn = near !== null && near !== end ? BowEnds.originX(near) : this._column(start, false);
        this._solver.begin(o, bow.up, startColumn, this._column(end, true), level, sp);
        // one notation per staff: where its slurs clear nothing, its bars trace nothing
        if (first.tracesContent) {
            this._content(staff, start, end);
        }
        // a piece ending at a shared note ends within half the endpoint thickness of this one
        const reach = thickness / 2;
        this._joinedStart = joinedStart;
        this._joinedEnd = joinedEnd;
        this._addPlaced(placed, Math.min(o[0], o[8]) - reach, Math.max(o[6], o[14]) + reach, o[8], o[14]);
    }

    /**
     * Adds what lies on the slur's side between its end beats `start` and `end` (`null` where the piece hangs), bar
     * by bar from the bars' {@link BarRendererBase.obstacles}: what the beats and tuplets of every voice not beyond
     * the slur draw.
     */
    private _content(staff: RenderStaff, start: BeatContainerGlyph | null, end: BeatContainerGlyph | null): void {
        const bow = this._bow!;
        const renderers = staff.barRenderers;
        let lo = this._lo;
        let hi = this._hi;
        this._endFrom = Number.MAX_VALUE;
        this._endOwn = Number.MAX_VALUE;
        this._endOwnTo = Number.MAX_VALUE;
        if (start !== null) {
            const origin = BowEnds.originX(start);
            const stem = origin - start.onNotes.x + start.getBeatX(BeatXPosition.Stem, false);
            lo = Math.max(
                lo,
                origin + start.onNotes.width,
                stem + (start.renderer as LineBarRenderer).stemReach(start.beat)
            );
            const main = BowObstacles._graceTarget(staff, bow);
            if (main !== null) {
                lo = Math.max(lo, BowObstacles._preNotesX(main));
            }
        }
        if (end !== null) {
            hi = Math.min(hi, BowEnds.originX(end));
            const pre = end.preNotes;
            this._endFrom = BowObstacles._preNotesX(end);
            this._endOwn = this._endFrom + (pre !== null ? pre.accidentalsX : 0);
            this._endOwnTo = this._endFrom + (pre !== null ? pre.accidentalsEndX : 0);
        }
        const last = end !== null ? end.renderer.index : renderers.length - 1;
        for (let i = start !== null ? start.renderer.index : 0; i <= last; i++) {
            const renderer = renderers[i] as LineBarRenderer;
            const a = Math.max(lo, renderer.x);
            const b = Math.min(hi, renderer.x + renderer.width);
            if (a >= b) {
                continue;
            }
            const o = renderer.obstacles;
            const side = bow.up ? 2 : 3;
            for (let k = 0; k < renderer.obstacleCount; k += 7) {
                const voice = o[k + 4];
                if (!this._beyond(voice)) {
                    const left = renderer.x + o[k];
                    const right = renderer.x + o[k + 1];
                    this._clipped(left, right, a, b, o[k + side]);
                    // a stem stands at its notes: only those within the read range are looked up
                    if (left < b && right > a && o[k + 5] % 2 === 1) {
                        this._stem(renderer, renderer.bar.voices[voice].beats[o[k + 6]], a, b);
                    }
                }
            }
        }
    }

    /**
     * The container of the beat that the grace group of the slur's start beat leads into, where the slur starts at
     * a grace beat and that beat lies on `staff`; `null` otherwise.
     */
    private static _graceTarget(staff: RenderStaff, bow: Bow): BeatContainerGlyph | null {
        const group = bow.startBeat.graceGroup;
        if (bow.startBeat.graceType === GraceType.None || group === null) {
            return null;
        }
        const main = group.beats[group.beats.length - 1].nextBeat;
        const renderer = main !== null ? staff.system.layout.getRendererForBar(staff.staffId, main.voice.bar) : null;
        const found = renderer !== null && renderer.staff === staff ? renderer.getBeatContainer(main!) : undefined;
        return found instanceof BeatContainerGlyph ? found : null;
    }

    /** The staff-local x at which `container` starts what stands before its notes. */
    private static _preNotesX(container: BeatContainerGlyph): number {
        return BowEnds.originX(container) - container.onNotes.x + container.getBeatX(BeatXPosition.PreNotes, false);
    }

    /**
     * Adds the part of a box from `left` to `right` within the read range `a` to `b`, its edge toward the slur at
     * `y` (NaN: none): what stands before the end's beat, and the end note's own accidentals, marked as such.
     */
    private _clipped(left: number, right: number, a: number, b: number, y: number): void {
        const l = Math.max(left, a);
        const r = Math.min(right, b);
        // the boxes of a beat and the read range are summed in different orders: a sliver is a rounding rest
        if (r - l <= BowObstacles._sliver || Number.isNaN(y)) {
            return;
        }
        const clearance = BowObstacles._contentClearance;
        if (l < this._endFrom) {
            this._point(l, y, clearance, false);
            this._point(Math.min(r, this._endFrom), y, clearance, false);
        }
        if (r > this._endOwn && l < this._endOwnTo) {
            this._point(Math.max(l, this._endOwn), y, clearance, true);
            this._point(Math.min(r, this._endOwnTo), y, clearance, true);
        }
    }

    /** Adds the point (`x`, `y`) which the slur clears by `clearance` staff spaces, `own` at the end note's accidentals. */
    private _point(x: number, y: number, clearance: number, own: boolean): void {
        this._solver.addPoint(x, this._sign * y + clearance * this._unit, own);
    }

    /**
     * Adds the tip of the stem of `beat` on `renderer` with its flag, between the staff-local `a` and `b`, where the
     * stem stands on the slur's side.
     */
    private _stem(renderer: LineBarRenderer, beat: Beat, a: number, b: number): void {
        if (renderer.drawsStem(beat) && (renderer.getBeatDirection(beat) === BeamDirection.Up) === this._bow!.up) {
            const c = renderer.getBeatContainer(beat) as BeatContainerGlyph;
            const stem = renderer.x + renderer.beatGlyphsStart + c.x + c.getBeatX(BeatXPosition.Stem, false);
            this._clipped(stem, stem + renderer.stemReach(beat), a, b, c.stemTipY());
        }
    }

    /** Whether the voice `w` lies beyond the slur on its side. */
    private _beyond(w: number): boolean {
        const bow = this._bow!;
        const own = bow.startBeat.voice.index;
        return bow.up ? w < own : w > own;
    }

    /**
     * Adds the points of the outer edge at t = 0, ¼, ½, ¾ and 1 between the x `x0` and `x3` of the pieces of `placed`
     * on the slur's side, but of the voices beyond it, with the slur's inner edge running from the x `lo` to `hi`.
     */
    private _addPlaced(placed: BowPiece[], x0: number, x3: number, lo: number, hi: number): void {
        const up = this._bow!.up;
        for (let i = 0; i < placed.length; i++) {
            const piece = placed[i];
            if (
                piece.up !== up ||
                piece === this._joinedStart ||
                piece === this._joinedEnd ||
                this._beyond(piece.voice) ||
                piece.right < x0 ||
                piece.left > x3
            ) {
                continue;
            }
            const o = piece.outline;
            for (let k = 0; k < 5; k++) {
                const x = BowShape.cubic(o[0], o[2], o[4], o[6], k / 4);
                if (x >= x0 && x <= x3) {
                    // a point beyond the slur's inner edge counts where that edge ends
                    const at = Math.min(Math.max(x, lo), hi);
                    const t = at === x ? k / 4 : BowShape.tAtX(o, 0, at);
                    this._point(at, BowShape.cubic(o[1], o[3], o[5], o[7], t), BowObstacles._placedClearance, false);
                }
            }
        }
    }

    /**
     * The staff-local left (`left`) or right x of the heads of the attached end `container`, NaN when hanging. The
     * column of an end reaches at least to the end itself, so that a box over an end beside its heads lifts that end.
     */
    private _column(container: BeatContainerGlyph | null, left: boolean): number {
        if (container === null) {
            return Number.NaN;
        }
        const x = BowEnds.originX(container) + (left ? 0 : container.onNotes.width);
        return left ? Math.min(x, this._hi) : Math.max(x, this._lo);
    }
}

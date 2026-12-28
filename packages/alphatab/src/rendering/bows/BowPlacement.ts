import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import { type Bow, BowAnchor, BowKind, BowPiece, CurveLineFit, NoteBox } from '@coderline/alphatab/rendering/bows/Bow';
import { BowEnds } from '@coderline/alphatab/rendering/bows/BowEnds';
import { BowObstacles } from '@coderline/alphatab/rendering/bows/BowObstacles';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import { BowSolver } from '@coderline/alphatab/rendering/bows/BowSolver';
import { TieFit } from '@coderline/alphatab/rendering/bows/TieFit';
import type { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import type { Skyline } from '@coderline/alphatab/rendering/skyline/Skyline';
import { SkylineShape } from '@coderline/alphatab/rendering/skyline/SkylineShape';
import type { StaffSystemSkyline } from '@coderline/alphatab/rendering/skyline/StaffSystemSkyline';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';

/**
 * Places the bows of one staff at a time, once its bar skylines are unioned and before its effect bands are
 * placed. One instance per layout; it holds only scratch state of the staff being placed.
 * @internal
 */
export class BowPlacement {
    private readonly _lists: Bow[][][] = [];
    private readonly _centre: number[] = new Array<number>(8).fill(0);
    /** The slurs of the staff being placed, in the order they are met; placed after all ties. */
    private readonly _slurs: Bow[] = [];
    /** The pieces of the staff placed so far. */
    private readonly _placed: BowPiece[] = [];
    /** The boxes of the side of a piece being emitted. */
    private readonly _shape: SkylineShape = new SkylineShape();
    /**
     * The skylines of the staff being placed that bows raise: the up and down side of the system skyline, then of the
     * content-only skyline (`null` on a side no effect band queries).
     */
    private readonly _skies: (Skyline | null)[] = [null, null, null, null];

    /** The shape of the slur placed last. */
    public readonly solver: BowSolver = new BowSolver();

    /** The walk that adds the points a slur must clear to {@link solver}. */
    public readonly obstacles: BowObstacles;

    /** A piece for bow-shaped glyphs that outline at paint time; valid until its next use. */
    public readonly scratch: BowPiece = new BowPiece();

    /** The head box the end rules read a note from; valid until its next use. */
    public readonly noteBox: NoteBox = new NoteBox();

    /** Centre control points for bow-shaped glyphs that outline at paint time; valid until its next use. */
    public readonly scratchCentre: number[] = new Array<number>(8).fill(0);

    public constructor() {
        this.obstacles = new BowObstacles(this.solver);
    }

    /** Adds the bows created on `renderer` to the staff placed by the next {@link place}. */
    public collect(renderer: BarRendererBase): void {
        const groups = renderer.bowGroupsOrNull;
        if (groups !== null) {
            this._lists.push(groups);
        }
    }

    /**
     * Lays out the bows reaching `staff`: first those continuing from the staff at the same index of the previous
     * system, in the order they were placed there, then the collected ones. Emits their extent outside the staff into
     * `sky`, `contentUp` and `contentDown` (where not `null`) and the staff overflow, rebuilds the staff's open and
     * passing lists, and empties the collection. Slurs are placed after all ties, by their drawn span, the shortest
     * first.
     */
    public place(
        staff: RenderStaff,
        sky: StaffSystemSkyline,
        contentUp: Skyline | null,
        contentDown: Skyline | null
    ): void {
        const skies = this._skies;
        skies[0] = sky.upSky;
        skies[1] = sky.downSky;
        skies[2] = contentUp;
        skies[3] = contentDown;
        const open = staff.openBows;
        BowPlacement._empty(open);
        staff.openCurveStartSystem = Number.MAX_SAFE_INTEGER;
        BowPlacement._empty(staff.passingBows);
        const system = staff.system;
        if (system.index > 0) {
            const continuing = system.layout.systems[system.index - 1].allStaves[staff.index].openBows;
            for (let j = 0; j < continuing.length; j++) {
                this._add(staff, continuing[j]);
            }
        }
        const lists = this._lists;
        for (let i = 0; i < lists.length; i++) {
            const groups = lists[i];
            for (let g = 0; g < groups.length; g++) {
                const bows = groups[g];
                for (let j = 0; j < bows.length; j++) {
                    bows[j].startSystem = system.index;
                    this._add(staff, bows[j]);
                }
            }
        }
        BowPlacement._empty(lists);
        this._sortSlurs();
        const slurs = this._slurs;
        for (let i = 0; i < slurs.length; i++) {
            this._place(staff, slurs[i]);
        }
        BowPlacement._empty(slurs);
        // slurs clear the placed pieces themselves, so the skylines take them only once all are placed
        const placed = this._placed;
        for (let i = 0; i < placed.length; i++) {
            this._emit(staff, placed[i]);
        }
        BowPlacement._empty(placed);
    }

    /** Empties `list`, keeping its storage. */
    private static _empty<T>(list: T[]): void {
        while (list.length > 0) {
            list.pop();
        }
    }

    /** Places `bow` on `staff`; a slur is only listed, for placement after the ties. */
    private _add(staff: RenderStaff, bow: Bow): void {
        if (bow.kind === BowKind.Slur) {
            this._slurs.push(bow);
        } else {
            this._place(staff, bow);
        }
    }

    /**
     * The container of the bow's end beat when its bar is measured, otherwise `null`. A container found for the first
     * time is linked to the bow, so that it paints the piece holding the end.
     */
    private static _endContainer(staff: RenderStaff, bow: Bow): BeatContainerGlyph | null {
        const linked = bow.endContainer;
        // a renderer of the staff being placed is the one registered for its bar
        if (
            linked !== null &&
            linked.renderer.staff === staff &&
            staff.barRenderers[linked.renderer.index] === linked.renderer
        ) {
            return linked;
        }
        const start = bow.startContainer;
        const bar = bow.endBeat.voice.bar;
        // a bow within one bar ends at its start's renderer
        const renderer =
            start !== null && start.renderer.bar === bar
                ? start.renderer
                : staff.system.layout.getRendererForBar(staff.staffId, bar);
        if (linked !== null && linked.renderer === renderer) {
            return linked;
        }
        const found = renderer !== null ? renderer.getBeatContainer(bow.endBeat) : undefined;
        const end = found ? (found as BeatContainerGlyph) : null;
        if (end !== null && end !== bow.endContainer) {
            bow.endContainer = end;
            end.addEndedBow(bow);
        }
        return end;
    }

    /**
     * Places the piece of `bow` on `staff` and lists it as placed: an end attaches when its beat lies on `staff`,
     * otherwise it hangs at the staff edge. A slur gets its direction with the piece holding its start (at the end
     * when the start lies before the rendered bars; the other pieces keep it), and its default bow moves to clear
     * what lies in its way.
     *
     * The piece is painted by the start container when it holds the start, by the end container when it holds only
     * the end, by the staff's first renderer otherwise. A bow continuing past the staff's system goes to its open
     * list, and the staff's open curves start no later than its start system.
     */
    private _place(staff: RenderStaff, bow: Bow): void {
        const isSlur = bow.kind === BowKind.Slur;
        const endContainer = BowPlacement._endContainer(staff, bow);
        const start = BowPlacement._on(staff, bow.startContainer);
        const end = BowPlacement._on(staff, endContainer);
        if (isSlur && (start !== null || bow.startContainer === null)) {
            bow.direct((start ?? endContainer!).slurUp(bow, end, staff));
        }
        const c = this._centre;
        const renderer = staff.barRenderers[0] as LineBarRenderer;
        const metrics = renderer.smuflMetrics;
        const sp = metrics.oneStaffSpace;
        const up = bow.up;
        BowEnds.place(bow, start, end, renderer.curveLineFit === CurveLineFit.LevelEnds, c);
        const joinedStart = isSlur ? BowPlacement._joinTie(staff, bow, start, true, c) : null;
        const joinedEnd = isSlur ? BowPlacement._joinTie(staff, bow, end, false, c) : null;
        this._hang(staff, c);
        const piece = bow.piece(staff.system.index - bow.startSystem);
        if (bow.kind === BowKind.BendSlur) {
            BowShape.bendSlur(c[0], c[1], c[6], c[7], up, start !== null ? bow.label : '', renderer, piece);
        } else {
            if (isSlur) {
                const reach =
                    start === null && end === null
                        ? Number.POSITIVE_INFINITY
                        : Math.min(2.5 * sp, Math.tan(Math.PI / 6) * (c[6] - c[0]));
                if (start === null) {
                    c[1] = BowPlacement._hangingY(staff, bow, true, end === null, c[1], reach);
                }
                if (end === null) {
                    c[7] = BowPlacement._hangingY(staff, bow, false, start === null, c[7], reach);
                }
            }
            const limit = (isSlur ? BowShape.slurLimit : BowShape.tieLimit) * sp;
            const length = BowShape.bow(c, up, limit, isSlur ? BowShape.slurRatio : BowShape.tieRatio);
            const e = isSlur ? metrics.slurEndpointThickness : metrics.tieEndpointThickness;
            const m = isSlur
                ? metrics.slurMidpointThickness
                : BowShape.tieMidThickness(length, metrics.tieMidpointThickness, sp);
            if (!isSlur || renderer.curveLineFit === CurveLineFit.Apexes) {
                TieFit.fit(c, up, length, m, renderer, bow.kind === BowKind.Unconnected);
            }
            BowShape.outline(c, e, m, up, piece.outline);
            if (isSlur) {
                this.obstacles.collect(staff, bow, piece, start, end, e, this._placed, joinedStart, joinedEnd);
                if (this.solver.solve(c)) {
                    BowShape.outline(c, e, m, up, piece.outline);
                }
            }
            BowShape.bounds(piece, up);
        }
        if (end !== null) {
            bow.endPiece = start !== null ? null : piece;
        } else {
            staff.openBows.push(bow);
            staff.openCurveStartSystem = Math.min(staff.openCurveStartSystem, bow.startSystem);
            if (start === null) {
                staff.passingBows.push(bow);
            }
        }
        piece.voice = bow.startBeat.voice.index;
        this._placed.push(piece);
    }

    /**
     * Sorts the listed slurs, the shortest in time first and in listing order for equal spans, so that each clears the
     * ties and the shorter slurs placed before it.
     */
    private _sortSlurs(): void {
        const slurs = this._slurs;
        for (let i = 1; i < slurs.length; i++) {
            const bow = slurs[i];
            const span = BowPlacement._span(bow);
            let j = i;
            while (j > 0 && BowPlacement._span(slurs[j - 1]) > span) {
                slurs[j] = slurs[j - 1];
                j--;
            }
            slurs[j] = bow;
        }
    }

    /** The time from the start to the end beat of `bow`. */
    private static _span(bow: Bow): number {
        return bow.endBeat.absoluteDisplayStart - bow.startBeat.absoluteDisplayStart;
    }

    /**
     * Moves the start (`atStart`) or end of the centre control points `c` of the slur `bow` to the end of the tie on
     * its side which arrives at or leaves the slur's note at its attached end `container`, 0.1 staff spaces before it
     * along the slur, where that end sits at the heads. Returns the tie's piece on `staff`, `null` without one.
     */
    private static _joinTie(
        staff: RenderStaff,
        bow: Bow,
        container: BeatContainerGlyph | null,
        atStart: boolean,
        c: number[]
    ): BowPiece | null {
        const note = atStart ? bow.startNote : bow.endNote;
        const heads = (atStart ? bow.start : bow.end).anchor === BowAnchor.Heads;
        const tie = container !== null && note !== null && heads ? container.tieAt(note, atStart) : null;
        const index = tie !== null ? staff.system.index - tie.startSystem : -1;
        if (tie === null || tie.up !== bow.up || index < 0 || (!atStart && index > 0)) {
            return null;
        }
        const piece = tie.piece(index);
        const o = piece.outline;
        // the tie's end at the note: its last point when it arrives, its first when it leaves
        const k = atStart ? 6 : 0;
        const j = atStart ? 0 : 6;
        const gap = 0.1 * staff.barRenderers[0].smuflMetrics.oneStaffSpace;
        c[j] = (o[k] + o[k + 8]) / 2 + (atStart ? gap : -gap);
        c[j + 1] = (o[k + 1] + o[k + 9]) / 2;
        return piece;
    }

    /**
     * The height of the hanging start (`start`) or end of the slur `bow` on `staff`, at most `limit` off the height `y`
     * of its other end: the height the slur would end at, at the beat of its voice next to the break, or half a staff
     * space outside `y` where that beat is the attached one; `y` where the notation keeps hanging ends level. With
     * both ends hanging (`free`) it stands outside the staff.
     */
    private static _hangingY(
        staff: RenderStaff,
        bow: Bow,
        start: boolean,
        free: boolean,
        y: number,
        limit: number
    ): number {
        const attached = start ? bow.endBeat : bow.startBeat;
        const near = staff.edgeBeat(free ? 0 : attached.voice.index, start);
        const height = near !== null ? near.hangingSlurY(bow, start, free) : Number.NaN;
        if (Number.isNaN(height)) {
            return y;
        }
        const outward = (bow.up ? -0.5 : 0.5) * staff.barRenderers[0].smuflMetrics.oneStaffSpace;
        const move = near!.beat === attached ? outward : height - y;
        return y + Math.min(Math.max(move, -limit), limit);
    }

    /**
     * Moves the hanging ends of the centre control points `c` (x NaN) to the edges of `staff`: a start to the first
     * bar's {@link BarRendererBase.bowBreakStartX}, an end to the last bar's {@link BarRendererBase.bowBreakEndX},
     * widened by {@link BarRendererBase.bowBreakGrow}.
     */
    private _hang(staff: RenderStaff, c: number[]): void {
        const renderers = staff.barRenderers;
        if (Number.isNaN(c[0])) {
            c[0] = renderers[0].bowBreakStartX;
        }
        if (Number.isNaN(c[6])) {
            c[6] = renderers[renderers.length - 1].bowBreakEndX;
        }
        const grow = renderers[0].bowBreakGrow(c[0], c[6]);
        c[0] -= grow;
        c[6] += grow;
    }

    /**
     * Emits the extent of `piece` outside the staff into the skylines, as the boxes of the shape converter over the
     * edge that bounds each side, and into the staff overflow at the exact extremes.
     */
    private _emit(staff: RenderStaff, piece: BowPiece): void {
        const height = staff.barRenderers[0].height;
        const shape = this._shape;
        for (let side = 0; side < 2; side++) {
            const up = side === 0;
            const outer = up ? -piece.top : piece.bottom - height;
            if (outer <= 0) {
                continue;
            }
            shape.clear();
            piece.addTo(shape, up);
            for (let k = 0; k < shape.count; k++) {
                const reach = up ? -shape.top(k) : shape.bottom(k) - height;
                for (let i = side; i < 4; i += 2) {
                    this._skies[i]?.insert(shape.xStart(k), shape.xEnd(k), reach, 0);
                }
            }
            if (up) {
                staff.registerOverflowTop(Math.ceil(outer));
            } else {
                staff.registerOverflowBottom(Math.ceil(outer));
            }
        }
    }

    /** `container` when it lies on `staff`, otherwise `null`. */
    private static _on(staff: RenderStaff, container: BeatContainerGlyph | null): BeatContainerGlyph | null {
        return container !== null && container.renderer.staff === staff ? container : null;
    }
}

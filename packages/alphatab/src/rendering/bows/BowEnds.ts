import type { Beat } from '@coderline/alphatab/model/Beat';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import { Bow, BowAnchor, type BowEnd, BowKind } from '@coderline/alphatab/rendering/bows/Bow';
import type { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import type { ScoreBeatContainerGlyph } from '@coderline/alphatab/rendering/ScoreBeatContainerGlyph';
import { AccidentalHelper } from '@coderline/alphatab/rendering/utils/AccidentalHelper';

/**
 * The end rules of bows in every notation: each end stands at the note positions of its beat plus the gap of its
 * rule; the beat containers of a notation supply the positions, the gaps and their own further limits.
 * @internal
 */
export class BowEnds {
    /**
     * Writes the ends of `bow` into the centre control points `c` (x0, y0 at 0 and 1, x3, y3 at 6 and 7), staff-local
     * x and renderer-local y, and into {@link Bow.start} and {@link Bow.end}.
     * `start` and `end` are the containers of the ends attached to the staff being placed, `null` for an end hanging
     * at the staff edge: its x is NaN and its y that of the other end, or of the start note when both hang. With
     * `level`, both ends take the outer of their two heights. A tie shorter than 1.5 staff spaces gives up as much of its
     * distance to the ledger lines as it lacks.
     */
    public static place(
        bow: Bow,
        start: BeatContainerGlyph | null,
        end: BeatContainerGlyph | null,
        level: boolean,
        c: number[]
    ): void {
        const from = start !== null || end === null ? bow.startContainer! : null;
        BowEnds._ends(bow, from, start, end);
        let y0 = from !== null ? bow.start.y : bow.end.y;
        let y3 = end !== null ? bow.end.y : y0 + BowEnds._pitchRise(bow, from);
        if (bow.kind === BowKind.Slur && from !== null && end !== null) {
            y0 = BowEnds._float(bow.start, bow.end, bow.up, from);
            y3 = BowEnds._float(bow.end, bow.start, bow.up, from);
        }
        if (level) {
            y0 = bow.up ? Math.min(y0, y3) : Math.max(y0, y3);
            y3 = y0;
        }
        c[0] = start !== null ? BowEnds.originX(start) + bow.start.x : Number.NaN;
        c[1] = y0;
        c[6] = end !== null ? BowEnds.originX(end) + bow.end.x : Number.NaN;
        c[7] = y3;
        if (bow.kind === BowKind.Tie && start !== null && end !== null) {
            const missing = 1.5 * start.renderer.smuflMetrics.oneStaffSpace - (c[6] - c[0]);
            if (missing > 0) {
                c[0] = Math.max(c[0] - missing / 2, BowEnds.originX(start) + bow.start.nearX);
                c[6] = Math.min(c[6] + missing / 2, BowEnds.originX(end) + bow.end.nearX);
            }
        }
    }

    /**
     * Writes the ends of `bow` into {@link Bow.start} at `from` and into {@link Bow.end} at `end`, each skipped when
     * `null`; `start` and `end` are the attached containers.
     *
     * Slur ends are those of {@link slurAt}. A tie whose notes are outer heads on its side at every attached end
     * ({@link BeatContainerGlyph.isOuterHead}) ends where the containers attach an outer tie, any other tie where
     * they attach an inner one ({@link BeatContainerGlyph.tieEnd}). A tap arc runs at its note's centre from
     * `leftHandTabTieWidth` before the note's left edge to that edge, an unconnected arc at the outer tie's end
     * height over the note from the note's centre `leftHandTabTieWidth` onward.
     */
    private static _ends(
        bow: Bow,
        from: BeatContainerGlyph | null,
        start: BeatContainerGlyph | null,
        end: BeatContainerGlyph | null
    ): void {
        const up = bow.up;
        const a = bow.start;
        const b = bow.end;
        // null where a slur starts at a rest
        const note = bow.startNote;
        switch (bow.kind) {
            case BowKind.Slur:
                if (from !== null) {
                    BowEnds.slurAt(bow, a, from, true);
                }
                if (end !== null) {
                    BowEnds.slurAt(bow, b, end, false);
                }
                break;
            case BowKind.BendSlur:
                // only standard notation shows the pitch of a bend
                (from as ScoreBeatContainerGlyph | null)?.bendSlurStart(note!, up, a);
                (end as ScoreBeatContainerGlyph | null)?.bendSlurEnd(bow.endNote!, up, -1, b);
                break;
            case BowKind.Tie:
                const inner =
                    (start !== null && !start.isOuterHead(note!, up)) ||
                    (end !== null && !end.isOuterHead(bow.endNote!, up));
                from?.tieEnd(note!, up, inner, 1, a);
                end?.tieEnd(bow.endNote!, up, inner, -1, b);
                break;
            default:
                const width = from!.renderer.smuflMetrics.leftHandTabTieWidth;
                if (bow.kind === BowKind.Tap) {
                    const head = from!.renderer.scoreRenderer.layout!.bows.noteBox;
                    from!.noteBox(note!, head);
                    a.x = head.left - width;
                    a.y = head.centreY;
                } else {
                    from!.tieEnd(note!, up, false, 0, a);
                }
                b.x = a.x + width;
                b.y = a.y;
                break;
        }
    }

    /**
     * How far down the end note of the bend slur `bow` lies from its start note on the staff of `from`, so that a
     * hanging end shows the pitch the bend leads to; 0 for any other bow or without `from`.
     */
    private static _pitchRise(bow: Bow, from: BeatContainerGlyph | null): number {
        if (bow.kind !== BowKind.BendSlur || from === null) {
            return 0;
        }
        const steps =
            AccidentalHelper.computeStepsWithoutAccidentals(bow.endBeat.voice.bar, bow.endNote!) -
            AccidentalHelper.computeStepsWithoutAccidentals(bow.startBeat.voice.bar, bow.startNote!);
        return ((from.renderer as LineBarRenderer).lineOffset * steps) / 2;
    }

    /**
     * The height of the slur end `a`, floated toward its notes by at most a staff space of `container` to halfway
     * between its {@link BowEnd.home} and the other end `b`, where `b` sits at its heads.
     */
    private static _float(a: BowEnd, b: BowEnd, up: boolean, container: BeatContainerGlyph): number {
        const s = up ? 1 : -1;
        const move = s * ((a.home + b.y) / 2 - a.y);
        const sp = container.renderer.smuflMetrics.oneStaffSpace;
        return Number.isNaN(move) || b.anchor !== BowAnchor.Heads ? a.y : a.y + s * Math.min(Math.max(move, 0), sp);
    }

    /**
     * The end `end` of the slur `bow` at `container`, written by the container ({@link BeatContainerGlyph.slurEnd});
     * the gap of an end lies between what it stands beyond and the slur's inner edge. Where a slur ends on a beat that
     * starts another, or starts on one that ends another, the end moves 0.1 staff spaces away from the other slur.
     */
    public static slurAt(bow: Bow, end: BowEnd, container: BeatContainerGlyph, start: boolean): BowEnd {
        end.home = Number.NaN;
        container.slurEnd(bow, start, end);
        const metrics = container.renderer.smuflMetrics;
        if (BowEnds._chained(container.beat, start)) {
            end.x += (start ? 0.1 : -0.1) * metrics.oneStaffSpace;
        }
        end.y += (bow.up ? -0.5 : 0.5) * metrics.slurEndpointThickness;
        return end;
    }

    /** Whether a note slur or beat legato ends at `beat` (`start`) or starts there (otherwise). */
    private static _chained(beat: Beat, start: boolean): boolean {
        if (start ? beat.isLegatoDestination : beat.isLegatoOrigin) {
            return true;
        }
        const notes = beat.notes;
        for (let i = 0; i < notes.length; i++) {
            if (start ? notes[i].isSlurDestination : notes[i].isSlurOrigin) {
                return true;
            }
        }
        return false;
    }

    /**
     * Requires each tie created on `renderer` that starts and ends in its bar, at no grace beat, to leave half a
     * staff space between its ends, as a span rod on the bar's layouting info; the ends stand at their
     * {@link BowEnd.nearX}. Called once per bar measure.
     */
    public static addSpanRods(renderer: BarRendererBase): void {
        const groups = renderer.bowGroupsOrNull;
        if (groups === null) {
            return;
        }
        const min = 0.5 * renderer.smuflMetrics.oneStaffSpace;
        for (let i = 0; i < groups.length; i++) {
            const bows = groups[i];
            for (let j = 0; j < bows.length; j++) {
                const bow = bows[j];
                const startBeat = bow.startBeat;
                const endBeat = bow.endBeat;
                if (
                    bow.kind === BowKind.Tie &&
                    startBeat.voice.bar === endBeat.voice.bar &&
                    startBeat.graceType === GraceType.None &&
                    endBeat.graceType === GraceType.None
                ) {
                    const start = bow.startContainer!;
                    const end = renderer.getBeatContainer(endBeat) as BeatContainerGlyph;
                    BowEnds._ends(bow, start, start, end);
                    renderer.layoutingInfo.addSpanRod(
                        startBeat.absoluteDisplayStart,
                        endBeat.absoluteDisplayStart,
                        min + BowEnds._onTimeOffset(start, bow.start.nearX) - BowEnds._onTimeOffset(end, bow.end.nearX)
                    );
                }
            }
        }
    }

    /** The distance of the end offset `x` from the on-time position of `container`. */
    private static _onTimeOffset(container: BeatContainerGlyph, x: number): number {
        return container.onNotes.x + x - container.onTimeX;
    }

    /** The staff-local x of the on-notes origin of `container`. */
    public static originX(container: BeatContainerGlyph): number {
        const renderer = container.renderer;
        return renderer.x + renderer.beatGlyphsStart + container.x + container.onNotes.x;
    }

    /** `edge` when it lies beyond `x` in the direction `toward`, otherwise `x` (also for a NaN edge). */
    public static beyond(x: number, edge: number, toward: number): number {
        return edge * toward > x * toward ? edge : x;
    }
}

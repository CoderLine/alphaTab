import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Note } from '@coderline/alphatab/model/Note';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import type { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { SkylineShape } from '@coderline/alphatab/rendering/skyline/SkylineShape';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * The kinds of bow-shaped connections between notes.
 * @internal
 */
export enum BowKind {
    Tie = 0,
    /** A short arc before a left-hand-tapped note. */
    Tap = 1,
    /** A note slur, a beat legato or an effect slur. */
    Slur = 2,
    /**
     * A short arc after a note whose hammer-on, pull-off or legato slide has no note to connect to; its apex rises
     * off a staff line instead of flattening.
     */
    Unconnected = 3,
    /**
     * A tie from a bent note into its tied note where the bend changes the pitch: two straight lines through the
     * bend's peak, with the bend's style text above it.
     */
    BendSlur = 4
}

/**
 * How the curves of a notation sit against its lines.
 * @internal
 */
export enum CurveLineFit {
    /** The curves ignore the lines. */
    None = 0,
    /** The apexes of ties and slurs keep off the lines; the ends stay where the end rules put them. */
    Apexes = 1,
    /** Tie ends and tie apexes keep off the lines. */
    TieEndsAndApexes = 2,
    /** Both ends of a curve stand at one height, the outer of the two; the lines are ignored. */
    LevelEnds = 3
}

/**
 * Where a slur end attaches at its beat.
 * @internal
 */
export enum BowAnchor {
    /** On the side of the heads, away from the stem. */
    Heads = 0,
    /** At the stem, on the stem side. */
    Stem = 1,
    /** Beside the note at its centre: before a main note for a grace slur, or toward another voice. */
    Beside = 2
}

/**
 * One system's part of a bow: its closed outline and its vertical extremes. Staff-local x, renderer-local y.
 * @internal
 */
export class BowPiece {
    /** Outer cubic (x, y) × 4 from start to end, then the inner cubic in the same order. */
    public readonly outline: number[] = new Array<number>(16).fill(0);
    /** Whether the piece curves up. */
    public up: boolean = false;
    /** The index of the voice of the bow's start beat. */
    public voice: number = 0;
    public left: number = 0;
    public right: number = 0;
    public top: number = 0;
    public bottom: number = 0;
    /** Whether the piece is a {@link BowKind.BendSlur}: its outline holds start, peak, peak and end on both edges. */
    public bend: boolean = false;
    /** The text a bend slur's piece shows at its peak, and the top-left of the text (staff-local x, renderer y). */
    public label: string = '';
    public labelX: number = 0;
    public labelY: number = 0;

    /** The stroke width of a bend slur. */
    public static readonly bendStroke: number = 1;

    /** Paints the outline, a bend slur with its label in the font set on `canvas`. */
    public paint(cx: number, cy: number, canvas: ICanvas): void {
        const o = this.outline;
        canvas.beginPath();
        canvas.moveTo(cx + o[0], cy + o[1]);
        if (this.bend) {
            canvas.lineTo(cx + o[2], cy + o[3]);
            canvas.lineTo(cx + o[6], cy + o[7]);
            canvas.stroke();
            if (this.label.length > 0) {
                canvas.fillText(this.label, cx + this.labelX, cy + this.labelY);
            }
            return;
        }
        canvas.bezierCurveTo(cx + o[2], cy + o[3], cx + o[4], cy + o[5], cx + o[6], cy + o[7]);
        canvas.lineTo(cx + o[14], cy + o[15]);
        canvas.bezierCurveTo(cx + o[12], cy + o[13], cx + o[10], cy + o[11], cx + o[8], cy + o[9]);
        canvas.closePath();
        canvas.fill();
    }

    /** Adds the edge on side `up` to `shape`, of a bend slur both lines through the peak and the label beyond it. */
    public addTo(shape: SkylineShape, up: boolean): void {
        const o = this.outline;
        if (!this.bend) {
            shape.addCubic(o, this.up === up ? 0 : 8);
            return;
        }
        shape.addLine(o[0], o[1], o[2], o[3], BowPiece.bendStroke);
        shape.addLine(o[2], o[3], o[6], o[7], BowPiece.bendStroke);
        if (this.label.length > 0) {
            const y = this.up ? this.top : this.bottom;
            shape.addBox(this.labelX, y, 2 * o[2] - this.labelX, o[3]);
        }
    }
}

/**
 * The end box of one note at its beat container ({@link BeatContainerGlyph.noteBox}): x relative to the on-notes
 * origin, y renderer-local.
 * @internal
 */
export class NoteBox {
    public left: number = 0;
    public centreX: number = 0;
    public right: number = 0;
    /** Where an outer curve end above the note stands: the top of what the note draws, less the notation's gap. */
    public top: number = 0;
    public centreY: number = 0;
    /** Where an outer curve end below the note stands, as {@link top}. */
    public bottom: number = 0;
    /**
     * The head's position in half line spacings below the top staff line, as `LineBarRenderer.getLinePosition` counts;
     * NaN where the notation gives none.
     */
    public line: number = Number.NaN;

    /** Sets the box of a head `height` high around `y`, from `left` to `right`, on `line`. */
    public place(left: number, centreX: number, right: number, y: number, height: number, line: number): void {
        this.left = left;
        this.centreX = centreX;
        this.right = right;
        this.top = y - height / 2;
        this.centreY = y;
        this.bottom = y + height / 2;
        this.line = line;
    }
}

/**
 * The results of the end rule last applied to one end of a bow.
 * @internal
 */
export class BowEnd {
    /** The x relative to the on-notes origin of the end's container. */
    public x: number = 0;
    /** The renderer-local y. */
    public y: number = 0;
    /** The height a slur end beside a stem would have at its heads, which it may float toward; NaN otherwise. */
    public home: number = Number.NaN;
    /** The {@link x} of a tie end nearest its note, where it no longer keeps off the ledger lines. */
    public nearX: number = 0;
    /** Where a slur end attaches. */
    public anchor: BowAnchor = BowAnchor.Heads;
}

/**
 * One tie, slur or arc, created once in the `doLayout` of the beat container holding its start, or of the one holding
 * its end when the start lies before the rendered bars. Each system the bow reaches gets one piece, rewritten by every placement of
 * that system's staff.
 * @internal
 */
export class Bow {
    public readonly kind: BowKind;
    /** The container of the start beat, `null` when the start lies before the rendered bars. */
    public readonly startContainer: BeatContainerGlyph | null;
    /** The container of the end beat, linked when a placement first finds it. */
    public endContainer: BeatContainerGlyph | null = null;
    public readonly startBeat: Beat;
    public readonly startNote: Note | null;
    public readonly endBeat: Beat;
    public readonly endNote: Note | null;
    /** The direction forced by the model, `null` when it is decided automatically. */
    public readonly forced: BeamDirection | null;
    /** Whether the bow curves upward. */
    public up: boolean = false;
    /** The results of the end rule at the start. */
    public readonly start: BowEnd = new BowEnd();
    /** The results of the end rule at the end. */
    public readonly end: BowEnd = new BowEnd();
    /** The text a bend slur shows at the peak of the piece holding its start. */
    public label: string = '';
    /** The index of the system holding the first piece; piece `i` lies on the system `startSystem + i`. */
    public startSystem: number = -1;
    /** The piece holding the end when it does not hold the start, painted by the end container; `null` otherwise. */
    public endPiece: BowPiece | null = null;
    /** One piece per system the bow reaches, created on first use and reused by later placements. */
    public readonly pieces: BowPiece[] = [new BowPiece()];

    public constructor(
        kind: BowKind,
        startContainer: BeatContainerGlyph | null,
        startBeat: Beat,
        startNote: Note | null,
        endBeat: Beat,
        endNote: Note | null,
        forced: BeamDirection | null
    ) {
        this.kind = kind;
        this.startContainer = startContainer;
        this.startBeat = startBeat;
        this.startNote = startNote;
        this.endBeat = endBeat;
        this.endNote = endNote;
        this.forced = forced;
    }

    /** Sets the direction: the forced one, otherwise up when `automatic` is. */
    public direct(automatic: boolean): void {
        const forced = this.forced;
        this.up = forced !== null ? forced === BeamDirection.Up : automatic;
    }

    /** The piece at `index`. */
    public piece(index: number): BowPiece {
        const pieces = this.pieces;
        while (pieces.length <= index) {
            pieces.push(new BowPiece());
        }
        return pieces[index];
    }
}

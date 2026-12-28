import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { Duration } from '@coderline/alphatab/model/Duration';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import type { Note } from '@coderline/alphatab/model/Note';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { type Bow, BowEnd, BowKind, BowPiece } from '@coderline/alphatab/rendering/bows/Bow';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import type { BendNoteHeadGroupGlyph } from '@coderline/alphatab/rendering/glyphs/BendNoteHeadGroupGlyph';
import { GlyphGroup } from '@coderline/alphatab/rendering/glyphs/GlyphGroup';
import type { ITieGlyph } from '@coderline/alphatab/rendering/glyphs/ITieGlyph';
import { NoteHeadGlyph } from '@coderline/alphatab/rendering/glyphs/NoteHeadGlyph';
import type { ScoreBeatGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreBeatGlyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import type { ScoreBeatContainerGlyph } from '@coderline/alphatab/rendering/ScoreBeatContainerGlyph';
import type { SkylineShape } from '@coderline/alphatab/rendering/skyline/SkylineShape';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * @internal
 */
export abstract class ScoreHelperNotesBaseGlyph extends GlyphGroup implements ITieGlyph {
    public readonly checkForOverflow = true;
    public postBeatRoom: number = 0;

    /** Whether {@link measuredTop} and {@link measuredBottom} are valid for the current layout. */
    protected isMeasured: boolean = false;
    private _isMeasuring: boolean = false;
    private _measureShape: SkylineShape | null = null;
    // while reserving the note column: the column and the right end of the slurs
    private _isReservingColumn: boolean = false;
    private _columnLeft: number = 0;
    private _columnRight: number = 0;
    private _columnSlurEndX: number = 0;
    /** The bend slur drawn last. */
    private readonly _slur: BowPiece = new BowPiece();
    private _helperHeadShape: NoteHeadGlyph | null = null;
    private readonly _end: BowEnd = new BowEnd();
    /** The end written by {@link noteEnd} and {@link helperHeadEnd}. */
    protected endX: number = 0;
    protected endY: number = 0;

    /** The helper heads halfway and at the end of the curves, `null` where the curves have none. */
    protected middleHeads: BendNoteHeadGroupGlyph | null = null;
    protected endHeads: BendNoteHeadGroupGlyph | null = null;
    /** The x of the helper heads placed last. */
    private _middleX: number = 0;
    private _endX: number = 0;

    /** The extent recorded since {@link _beginMeasure}; `NaN` if nothing was recorded. */
    protected measuredTop: number = Number.NaN;
    protected measuredBottom: number = Number.NaN;

    /** The notes whose curves this glyph draws, from the highest down. */
    protected notes: Note[] = [];

    /** The container of the beat whose bend or whammy this glyph draws. */
    protected readonly container: ScoreBeatContainerGlyph;

    public constructor(container: ScoreBeatContainerGlyph) {
        super(0, 0);
        this.container = container;
    }

    // The painted extent of the helper notes, slurs and slur texts ({@link ITieGlyph} convention:
    // renderer-local y). Only valid once the beats are positioned.

    public override getBoundingBoxTop(): number {
        this._measure();
        return this.measuredTop;
    }

    public override getBoundingBoxBottom(): number {
        this._measure();
        return this.measuredBottom;
    }

    /** The extent of the helper note heads as laid out, available before the beats are positioned. */
    protected getNoteHeadsBoundingBoxTop(): number {
        return super.getBoundingBoxTop();
    }

    protected getNoteHeadsBoundingBoxBottom(): number {
        return super.getBoundingBoxBottom();
    }

    private _measure(): void {
        if (this.isMeasured) {
            return;
        }
        this.isMeasured = true;
        this._beginMeasure(null);
        this.paintOrMeasure(0, -this.renderer.y, this.renderer.scoreRenderer.canvas!);
        this._endMeasure();
    }

    public collectSkylineShape(shape: SkylineShape): void {
        this._beginMeasure(shape);
        this.paintOrMeasure(0, -this.renderer.y, this.renderer.scoreRenderer.canvas!);
        this._endMeasure();
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        this.paintOrMeasure(cx, cy, canvas);
    }

    /**
     * Paints the glyph through {@link drawBendSlur} and {@link placeHelperNotes},
     * which only record the extent while measuring.
     */
    protected abstract paintOrMeasure(cx: number, cy: number, canvas: ICanvas): void;

    /**
     * Until {@link _endMeasure}, {@link drawBendSlur} and {@link placeHelperNotes} record the extent of
     * what they would paint instead of painting: as bounding box and, if given, as drawn shape.
     */
    private _beginMeasure(shape: SkylineShape | null): void {
        this._isMeasuring = true;
        this._measureShape = shape;
        this.measuredTop = Number.NaN;
        this.measuredBottom = Number.NaN;
    }

    private _endMeasure(): void {
        this._isMeasuring = false;
        this._isReservingColumn = false;
        this._measureShape = null;
    }

    /**
     * Paints the helper note heads with their on-time position at `x`, or records their extent while measuring; they
     * take no part in the note column.
     */
    protected placeHelperNotes(heads: BendNoteHeadGroupGlyph, x: number, cy: number, canvas: ICanvas): void {
        heads.x = x - heads.onTimeX;
        heads.y = cy + this.renderer.y;
        if (!this._isMeasuring) {
            heads.paint(0, 0, canvas);
        } else if (!this._isReservingColumn) {
            const top = heads.getBoundingBoxTop();
            const bottom = heads.getBoundingBoxBottom();
            this._measureBounds(top, bottom);
            this._measureShape?.addBox(heads.getBoundingBoxLeft(), top, heads.getBoundingBoxRight(), bottom);
        }
    }

    /**
     * The least clearance on each side of every helper head group, accidentals included; the end heads keep exactly
     * this clearance to the next beat.
     */
    protected get helperClearance(): number {
        return 0.45 * this.renderer.smuflMetrics.oneStaffSpace;
    }

    private _measureBounds(top: number, bottom: number): void {
        this.measuredTop = ModelUtils.minBoundingBox(this.measuredTop, top);
        this.measuredBottom = ModelUtils.maxBoundingBox(this.measuredBottom, bottom);
    }

    /**
     * Paints a bend slur between its final ends with `slurText` at the peak, or records its extent while measuring.
     * The font of the text must be set on `canvas`.
     */
    protected drawBendSlur(
        canvas: ICanvas,
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        down: boolean,
        slurText: string
    ): void {
        const slur = this._slur;
        BowShape.bendSlur(x1, y1, x2, y2, !down, slurText, this.renderer, slur);
        if (!this._isMeasuring) {
            slur.paint(0, 0, canvas);
            return;
        }
        if (this._isReservingColumn) {
            // the heights of the two lines through the peak where they enter and leave the column
            const o = slur.outline;
            for (let i = 0; i < 8; i += 4) {
                const left = Math.max(o[i], this._columnLeft);
                const right = Math.min(o[i + 2], this._columnRight);
                if (left <= right) {
                    const k = (o[i + 3] - o[i + 1]) / (o[i + 2] - o[i]);
                    const enter = o[i + 1] + k * (left - o[i]);
                    const leave = o[i + 1] + k * (right - o[i]);
                    this._measureBounds(Math.min(enter, leave), Math.max(enter, leave));
                }
            }
            return;
        }
        this._measureBounds(slur.top, slur.bottom);
        if (this._measureShape) {
            slur.addTo(this._measureShape, !down);
        }
    }

    /** Paints or measures the helper heads between the notes and the next beat. */
    protected placeHeads(cx: number, cy: number, canvas: ICanvas): void {
        const beat = this.container.beat;
        this._endX = this.helperEndX(cx, this.renderer as ScoreBarRenderer, beat, this.endHeads);
        if (this.middleHeads) {
            this._middleX = this.middleHeadsX(cx, this._endX);
            this.placeHelperNotes(this.middleHeads, this._middleX, cy, canvas);
        }
        if (this.endHeads) {
            this.placeHelperNotes(this.endHeads, this._endX, cy, canvas);
        }
    }

    /** The x of the {@link middleHeads}, halfway between the notes and the {@link endHeads} at `endX`. */
    protected middleHeadsX(cx: number, endX: number): number {
        const r = this.renderer as ScoreBarRenderer;
        const heads = this.middleHeads!;
        const notesEndX = cx + r.x + r.getBeatX(this.container.beat, BeatXPosition.PostNotes);
        return (notesEndX + endX - this.endHeads!.onTimeX - heads.width) / 2 + heads.onTimeX;
    }

    /**
     * Paints the curve of `note` over the helper head at the bend point `middle` to the one at `end`, each skipped when
     * `null`. The slur of a tied note into its destination is a bow; here it only takes its place in the note column.
     */
    protected paintCurve(
        cx: number,
        cy: number,
        canvas: ICanvas,
        note: Note,
        down: boolean,
        slurText: string,
        middle: BendPoint | null,
        end: BendPoint | null
    ): void {
        this.noteEnd(cx, cy, this.renderer as ScoreBarRenderer, note, down, 1);
        let x = this.endX;
        let y = this.endY;
        if (middle) {
            const middleY = this.middleHeads!.getNoteValueY(ScoreHelperNotesBaseGlyph.bendNoteValue(note, middle));
            this.helperHeadEnd(this._middleX, middleY, down, -1);
            this.drawBendSlur(canvas, x, y, this.endX, this.endY, down, slurText);
            this.helperHeadEnd(this._middleX, middleY, down, 1);
            x = this.endX;
            y = this.endY;
        }
        if (note.isTieOrigin) {
            if (this._isReservingColumn && note.pitchChangesIntoTie) {
                this.drawBendSlur(canvas, x, y, this._columnSlurEndX, y, down, '');
            }
        } else if (end) {
            const endY = this.endHeads!.getNoteValueY(ScoreHelperNotesBaseGlyph.bendNoteValue(note, end));
            this.helperHeadEnd(this._endX, endY, down, -1);
            this.drawBendSlur(canvas, x, y, this.endX, this.endY, down, slurText);
        }
    }

    /** The y of the peak through which {@link drawBendSlur} draws the slur between the ends. */
    protected bendSlurPeakY(x1: number, y1: number, x2: number, y2: number, down: boolean): number {
        BowShape.bendSlur(x1, y1, x2, y2, !down, '', this.renderer, this._slur);
        return this._slur.outline[3];
    }

    /**
     * Paints the slur from the prebend or predive head of `note`, which shows `firstPoint`, into `note`, on the side
     * below the heads when `down`.
     */
    protected drawPreSlur(
        canvas: ICanvas,
        cx: number,
        cy: number,
        note: Note,
        firstPoint: BendPoint,
        down: boolean,
        slurText: string
    ): void {
        const r = this.renderer as ScoreBarRenderer;
        const container = r.getBeatContainer(note.beat) as ScoreBeatContainerGlyph;
        const preX = cx + r.x + r.getBeatX(note.beat, BeatXPosition.PreNotes) + container.prebendNoteHeadOffset;
        const steps = r.accidentalHelper.getNoteStepsForValue(note.displayValue - ((firstPoint.value / 2) | 0), false);
        this.noteEnd(cx, cy, r, note, down, -1);
        const x2 = this.endX;
        const y2 = this.endY;
        this.helperHeadEnd(preX, cy + r.y + r.getScoreY(steps), down, 1);
        this.drawBendSlur(canvas, this.endX, this.endY, x2, y2, down, slurText);
    }

    /**
     * The end at which a bend slur meets the helper or prebend head centred at (`x`, `y`), on the side below it when
     * `down`, written into {@link endX} and {@link endY}; `toward` is +1 when the slur leaves the head to the right,
     * -1 when it arrives from the left. It stands where curves meet the main heads
     * ({@link ScoreBeatContainerGlyph.noteBox}, {@link ScoreBeatContainerGlyph.headEndInset}).
     */
    protected helperHeadEnd(x: number, y: number, down: boolean, toward: number): void {
        const container = this.container;
        const reach = this._helperHead().height / 2 + container.headEndGap;
        this.endX = x + toward * container.headEndInset;
        this.endY = down ? y + reach : y - reach;
    }

    /**
     * How far {@link helperHeadEnd} stands beyond the edge of a helper head on the side below it when `down`, signed
     * by that side; overwrites {@link endX} and {@link endY}.
     */
    protected helperHeadEndGap(down: boolean): number {
        this.helperHeadEnd(0, 0, down, 0);
        const half = this._helperHead().height / 2;
        return this.endY - (down ? half : -half);
    }

    /** A head of the shape of every helper and prebend head: a black head at grace size. */
    private _helperHead(): NoteHeadGlyph {
        let head = this._helperHeadShape;
        if (!head) {
            head = new NoteHeadGlyph(0, 0, Duration.Quarter, EngravingSettings.GraceScale);
            head.renderer = this.renderer;
            head.doLayout();
            this._helperHeadShape = head;
        }
        return head;
    }

    /**
     * Reserves where the slurs cross the column of the note heads of the beat in `container`, so that the rests of the
     * other voices at this time clear them. Called once the beat is laid out, in bars with several voices.
     */
    public reserveNoteColumn(container: ScoreBeatContainerGlyph): void {
        const beatGlyph = container.onNotes as ScoreBeatGlyph;
        const noteHeads = beatGlyph.noteHeads;
        if (!noteHeads) {
            return;
        }
        this._columnLeft = beatGlyph.x + noteHeads.x;
        this._columnRight = this._columnLeft + noteHeads.width;
        // the slurs are steepest with the narrowest beat
        this._columnSlurEndX = Math.max(container.width, this._columnRight);
        const renderer = this.renderer;
        this._beginMeasure(null);
        this._isReservingColumn = true;
        const originX =
            container.getBeatX(BeatXPosition.OnNotes, false) -
            renderer.getBeatX(container.beat, BeatXPosition.OnNotes) -
            renderer.x;
        this.paintOrMeasure(originX, -renderer.y, renderer.scoreRenderer.canvas!);
        this._endMeasure();
        if (!Number.isNaN(this.measuredTop)) {
            renderer.collisionHelper.reserveBeatSlot(container.beat, this.measuredTop, this.measuredBottom);
        }
    }

    public override doLayout(): void {
        if (!this.glyphs) {
            return;
        }

        const clearance = this.helperClearance;
        let room = 0;
        for (const noteHeads of this.glyphs) {
            noteHeads.doLayout();
            room += noteHeads.width + 2 * clearance;
        }
        this.postBeatRoom = room;
    }

    /** The note value of the helper head that shows `point` of the bend or whammy on `note`. */
    protected static bendNoteValue(note: Note, point: BendPoint): number {
        // bend points count quarter tones, note values semitones
        return note.displayValueWithoutBend + ((point.value / 2) | 0);
    }

    /**
     * Whether the curves of the note at `index` of {@link notes} run below the heads: a single note's opposite its
     * stem, that of the main beat for a bend grace, in a chord the lower half's.
     */
    protected curvesDown(index: number): boolean {
        const count = this.notes.length;
        if (count > 1) {
            return index >= ((count / 2) | 0);
        }
        const beat = this.container.beat;
        const stemBeat = beat.graceType === GraceType.BendGrace ? beat.nextBeat! : beat;
        return (this.renderer as ScoreBarRenderer).getBeatDirection(stemBeat) === BeamDirection.Up;
    }

    /** The text at the slurs of the note at `index` of {@link notes}: `grad.` for a gradual bend, otherwise empty. */
    protected abstract slurText(index: number): string;

    /**
     * Gives the ties among `bows` that leave {@link notes}, which the bows place and draw, the direction and the text
     * of the other curves of their note.
     */
    public prepareTies(bows: Bow[]): void {
        for (let i = 0; i < bows.length; i++) {
            const bow = bows[i];
            const index =
                bow.kind === BowKind.Tie || bow.kind === BowKind.BendSlur ? this.notes.indexOf(bow.startNote!) : -1;
            if (index >= 0) {
                bow.direct(!this.curvesDown(index));
                bow.label = this.slurText(index);
            }
        }
    }

    /**
     * The end at which a curve meets `note` drawn by `r`, on the side below it when `down`, written into {@link endX}
     * and {@link endY}; `toward` is +1 when the curve leaves the note to the right, -1 when it arrives from the left.
     * It stands at {@link ScoreBeatContainerGlyph.bendSlurEnd}.
     */
    protected noteEnd(cx: number, cy: number, r: ScoreBarRenderer, note: Note, down: boolean, toward: number): void {
        const beat = note.beat;
        const container = r.getBeatContainer(beat) as ScoreBeatContainerGlyph;
        const originX = cx + r.x + r.getBeatX(beat, BeatXPosition.OnNotes);
        const originY = cy + r.y + r.getNoteY(note, NoteYPosition.Center) - container.y;
        const centre = container.getNoteY(note, NoteYPosition.Center);
        const end = this._end;
        container.bendSlurEnd(note, !down, toward, end);
        this.endX = originX + end.x;
        this.endY = originY - centre + end.y;
    }

    /**
     * The on-time x of the helper heads `heads` after `beat` drawn by `r`: they end the space before the next beat
     * with {@link helperClearance} to spare.
     */
    protected helperEndX(cx: number, r: ScoreBarRenderer, beat: Beat, heads: BendNoteHeadGroupGlyph | null): number {
        if (this._isReservingColumn) {
            return this._columnSlurEndX;
        }
        const next = beat.isLastOfVoice
            ? r.getBeatX(beat, BeatXPosition.EndBeat)
            : r.getBeatX(beat.nextBeat!, BeatXPosition.PreNotes);
        const after = heads ? heads.width - heads.onTimeX : 0;
        return cx + r.x + next - this.helperClearance - after;
    }

    protected getTieDirection(beat: Beat, noteRenderer: ScoreBarRenderer): BeamDirection {
        // invert direction (if stems go up, ties go down to not cross them)
        switch (noteRenderer.getBeatDirection(beat)) {
            case BeamDirection.Up:
                return BeamDirection.Down;
            default:
                return BeamDirection.Up;
        }
    }
}

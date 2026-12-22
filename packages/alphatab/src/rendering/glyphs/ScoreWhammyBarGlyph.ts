import { type Beat, BeatSubElement } from '@coderline/alphatab/model/Beat';
import type { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendStyle } from '@coderline/alphatab/model/BendStyle';
import { type Note, NoteSubElement } from '@coderline/alphatab/model/Note';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { NotationElement, NotationMode } from '@coderline/alphatab/NotationSettings';
import type { ICanvas, TextAlign } from '@coderline/alphatab/platform/ICanvas';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import type { BowEnd } from '@coderline/alphatab/rendering/bows/Bow';
import { BendNoteHeadGroupGlyph } from '@coderline/alphatab/rendering/glyphs/BendNoteHeadGroupGlyph';
import { ScoreHelperNotesBaseGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreHelperNotesBaseGlyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import type { ScoreBeatContainerGlyph } from '@coderline/alphatab/rendering/ScoreBeatContainerGlyph';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 */
export class ScoreWhammyBarGlyph extends ScoreHelperNotesBaseGlyph {
    private _beat: Beat;

    public constructor(container: ScoreBeatContainerGlyph) {
        super(container);
        this._beat = container.beat;
    }

    public get hasBoundingBox(): boolean {
        const endGlyph = this.endHeads;
        if (!endGlyph) {
            return false;
        }
        return !!endGlyph.minStepsNote && !!endGlyph.maxStepsNote;
    }

    /** The top of the helper notes before the beats are positioned. */
    public getEstimatedBoundingBoxTop(): number {
        if (this.endHeads?.minStepsNote) {
            return this.endHeads.minStepsNote.getBoundingBoxTop();
        }
        return this.getNoteHeadsBoundingBoxTop();
    }

    /** The bottom of the helper notes before the beats are positioned. */
    public getEstimatedBoundingBoxBottom(): number {
        if (this.endHeads?.maxStepsNote) {
            return this.endHeads.maxStepsNote.getBoundingBoxBottom();
        }
        return this.getNoteHeadsBoundingBoxBottom();
    }

    public doMultiVoiceLayout() {
        this.endHeads?.doMultiVoiceLayout();
    }

    /**
     * Creates the helper note heads; called once, before the first {@link doLayout}. {@link doLayout}
     * runs again on every finalize pass and only lays out the existing note heads.
     */
    public createHelperNotes(): void {
        const beat = this._beat;
        this.notes = beat.notes.slice();
        this.notes.sort((a, b) => b.displayValue - a.displayValue);
        const points = beat.whammyBarPoints;
        switch (beat.whammyBarType) {
            case WhammyType.Dive:
            case WhammyType.PrediveDive:
                this.endHeads = this._addHelperNotes(points![points!.length - 1], false);
                break;
            case WhammyType.Dip:
                if (this.renderer.settings.notation.notationMode === NotationMode.GuitarPro) {
                    this.middleHeads = this._addHelperNotes(points![1], true);
                    this.endHeads = this._addHelperNotes(points![points!.length - 1], false);
                }
                break;
        }
    }

    private _addHelperNotes(point: BendPoint, includeTieOrigins: boolean): BendNoteHeadGroupGlyph {
        const heads = new BendNoteHeadGroupGlyph(this._beat, false);
        heads.renderer = this.renderer;
        for (const note of this._beat.notes) {
            if (includeTieOrigins || !note.isTieOrigin) {
                heads.addGlyph(ScoreHelperNotesBaseGlyph.bendNoteValue(note, point), point.value % 2 !== 0, undefined);
            }
        }
        heads.doLayout();
        this.addGlyph(heads);
        return heads;
    }

    public override doLayout(): void {
        this.isMeasured = false;
        super.doLayout();
    }

    protected override paintOrMeasure(cx: number, cy: number, canvas: ICanvas): void {
        const beat: Beat = this._beat;
        if (beat.whammyBarType === WhammyType.None || beat.whammyBarType === WhammyType.Custom) {
            return;
        }
        using _beatStyle = ElementStyleHelper.beat(canvas, BeatSubElement.StandardNotationEffects, beat);

        if (this.glyphs) {
            using _helperStyle = ElementStyleHelper.note(canvas, NoteSubElement.StandardNotationEffects, beat.notes[0]);
            this.placeHeads(cx, cy, canvas);
        }

        const textalign: TextAlign = canvas.textAlign;
        canvas.font = this.renderer.resources.elementFonts.get(NotationElement.ScoreBendSlur)!;
        const type = beat.whammyBarType;
        const points = beat.whammyBarPoints!;
        for (let i = 0; i < this.notes.length; i++) {
            const note: Note = this.notes[i];
            using _noteStyle = ElementStyleHelper.note(canvas, NoteSubElement.StandardNotationEffects, note);
            const down = this.curvesDown(i);
            const text = this.slurText(i);
            if (type === WhammyType.Predive || type === WhammyType.PrediveDive) {
                this.drawPreSlur(canvas, cx, cy, note, points[0], down, text);
            }
            if (this.endHeads) {
                const middle = this.middleHeads ? points[1] : null;
                this.paintCurve(cx, cy, canvas, note, down, text, middle, points[points.length - 1]);
            }
        }
        canvas.textAlign = textalign;
    }

    protected override slurText(index: number): string {
        return index === 0 && this._beat.whammyStyle === BendStyle.Gradual ? 'grad.' : '';
    }

    /**
     * Writes where the slur into the tied note of `note`, curving up when `up`, leaves the middle helper head of a dip
     * into `end`: x relative to the on-notes origin, y renderer-local.
     * @returns whether the glyph draws such a head.
     */
    public dipEnd(note: Note, up: boolean, end: BowEnd): boolean {
        const middle = this.middleHeads;
        if (!middle) {
            return false;
        }
        const r = this.renderer as ScoreBarRenderer;
        const cx = -r.x - r.getBeatX(this._beat, BeatXPosition.OnNotes);
        const x = this.middleHeadsX(cx, this.helperEndX(cx, r, this._beat, this.endHeads));
        const value = ScoreHelperNotesBaseGlyph.bendNoteValue(note, this._beat.whammyBarPoints![1]);
        this.helperHeadEnd(x, middle.getNoteValueY(value) - middle.y, !up, 1);
        end.x = this.endX;
        end.y = this.endY;
        return true;
    }
}

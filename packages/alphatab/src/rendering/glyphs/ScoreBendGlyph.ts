import type { Beat } from '@coderline/alphatab/model/Beat';
import type { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendStyle } from '@coderline/alphatab/model/BendStyle';
import { BendType } from '@coderline/alphatab/model/BendType';
import type { Color } from '@coderline/alphatab/model/Color';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { type Note, NoteSubElement } from '@coderline/alphatab/model/Note';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { BendNoteHeadGroupGlyph } from '@coderline/alphatab/rendering/glyphs/BendNoteHeadGroupGlyph';
import { ScoreHelperNotesBaseGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreHelperNotesBaseGlyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import type { ScoreBeatContainerGlyph } from '@coderline/alphatab/rendering/ScoreBeatContainerGlyph';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 */
export class ScoreBendGlyph extends ScoreHelperNotesBaseGlyph {
    private _beat: Beat;
    /** Height of the gradual bend label; the label font is fixed for the lifetime of this glyph. */
    private _gradualLabelHeight = Number.NaN;

    public constructor(container: ScoreBeatContainerGlyph) {
        super(container);
        this._beat = container.beat;
    }

    public override doLayout(): void {
        super.doLayout();
        this.isMeasured = false;
    }

    /**
     * The origin of the held bend chain that `note` ends, when the bend falls back below the pitch the tied notes
     * hold: `note` then draws the release to a helper note. Otherwise `null`.
     */
    public static heldReleaseOrigin(note: Note): Note | null {
        const origin = note.bendOrigin ?? note.tieOrigin?.bendOrigin ?? null;
        if (!origin || note.hasBend || note.isTieOrigin) {
            return null;
        }
        return origin.heldBendPoint !== ScoreBendGlyph._lastPoint(origin) ? origin : null;
    }

    /** The bend `note` draws: its own, or a release for the last note of a held bend chain. */
    private static _typeOf(note: Note): BendType {
        return note.hasBend ? note.bendType : BendType.Release;
    }

    /** Whether bends of `type` lead to a helper head at their last point. */
    private static _hasEndHead(type: BendType): boolean {
        switch (type) {
            case BendType.BendRelease:
            case BendType.Bend:
            case BendType.Release:
            case BendType.PrebendRelease:
            case BendType.PrebendBend:
                return true;
        }
        return false;
    }

    /** The last point of the bend `note` draws: for the last note of a held bend chain that of the chain's origin. */
    private static _lastPoint(note: Note): BendPoint {
        const points = (ScoreBendGlyph.heldReleaseOrigin(note) ?? note).bendPoints!;
        return points[points.length - 1];
    }

    /** The top of the slurs estimated before the beats are positioned. */
    public getEstimatedBoundingBoxTop(): number {
        return this.getNoteHeadsBoundingBoxTop() - this._calculateMaxSlurHeight(BeamDirection.Up);
    }

    /** The bottom of the slurs estimated before the beats are positioned. */
    public getEstimatedBoundingBoxBottom(): number {
        return this.getNoteHeadsBoundingBoxBottom() + this._calculateMaxSlurHeight(BeamDirection.Down);
    }

    public doMultiVoiceLayout(): void {
        this.middleHeads?.doMultiVoiceLayout();
        this.endHeads?.doMultiVoiceLayout();
    }

    /**
     * The height of the slurs on side `expectedDirection` beyond the helper heads, estimated before the beats are
     * positioned: with the helper heads at twice the width of the beat.
     */
    private _calculateMaxSlurHeight(expectedDirection: BeamDirection) {
        const r = this.renderer as ScoreBarRenderer;
        const direction = this.getTieDirection(this._beat, r);
        if (direction !== expectedDirection) {
            return 0;
        }
        const down = direction === BeamDirection.Down;
        const width: number = this.container.width * 2;
        let maxSlurHeight = 0;
        for (const note of this.notes) {
            if (note.isTieOrigin || this._graceTarget(note)) {
                continue;
            }
            let endY: number = 0;
            let endX: number = width;
            switch (ScoreBendGlyph._typeOf(note)) {
                case BendType.Bend:
                case BendType.PrebendBend:
                    endY = this.endHeads!.minStepsNote!.getBoundingBoxTop();
                    break;
                case BendType.BendRelease:
                    endY = this.middleHeads!.minStepsNote!.getBoundingBoxTop();
                    endX = width / 2;
                    break;
                case BendType.Release:
                case BendType.PrebendRelease:
                    endY = this.endHeads!.maxStepsNote!.getBoundingBoxTop();
                    break;
                default:
                    continue;
            }
            const gap = this.helperHeadEndGap(down);
            const startY = r.getNoteY(note, NoteYPosition.Top) + gap;
            let slurHeight = Math.abs(this.bendSlurPeakY(0, startY, endX, endY + gap, down) - endY);
            if (note.bendStyle === BendStyle.Gradual) {
                slurHeight += this._gradualLabel();
            }
            maxSlurHeight = Math.max(maxSlurHeight, slurHeight);
        }
        return maxSlurHeight;
    }

    private _gradualLabel(): number {
        const c = this.renderer.scoreRenderer.canvas!;
        // the font is set on every call so the canvas state does not depend on the cache
        c.font = this.renderer.resources.elementFonts.get(NotationElement.ScoreBendSlur)!;
        if (Number.isNaN(this._gradualLabelHeight)) {
            this._gradualLabelHeight = this.renderer.scoreRenderer.textMeasures.measure(c, 'grad.').height;
        }
        return this._gradualLabelHeight;
    }

    public addBends(note: Note): void {
        this.notes.push(note);
        this.notes.sort((a, b) => b.displayValue - a.displayValue);
        if (note.isTieOrigin || this._graceTarget(note)) {
            return;
        }
        const color = ElementStyleHelper.noteColor(
            this.renderer.resources,
            NoteSubElement.StandardNotationEffects,
            note
        );
        const type = ScoreBendGlyph._typeOf(note);
        if (type === BendType.BendRelease) {
            this.middleHeads = this._addHelperHead(this.middleHeads, note, note.bendPoints![1], color);
        }
        if (ScoreBendGlyph._hasEndHead(type)) {
            this.endHeads = this._addHelperHead(this.endHeads, note, ScoreBendGlyph._lastPoint(note), color);
        }
    }

    private _addHelperHead(
        group: BendNoteHeadGroupGlyph | null,
        note: Note,
        point: BendPoint,
        color: Color | undefined
    ): BendNoteHeadGroupGlyph {
        let heads = group;
        if (!heads) {
            heads = new BendNoteHeadGroupGlyph(note.beat, false);
            heads.renderer = this.renderer;
            this.addGlyph(heads);
        }
        heads.addGlyph(ScoreHelperNotesBaseGlyph.bendNoteValue(note, point), point.value % 2 !== 0, color);
        return heads;
    }

    protected override paintOrMeasure(cx: number, cy: number, canvas: ICanvas): void {
        this.placeHeads(cx, cy, canvas);
        if (this.renderer.settings.notation.isNotationElementVisible(NotationElement.ScoreBendSlur)) {
            this._paintSlurs(cx, cy, canvas);
        }
    }

    protected override slurText(index: number): string {
        return this.notes[index].bendStyle === BendStyle.Gradual ? 'grad.' : '';
    }

    private _paintSlurs(cx: number, cy: number, canvas: ICanvas) {
        const r = this.renderer as ScoreBarRenderer;
        canvas.font = this.renderer.resources.elementFonts.get(NotationElement.ScoreBendSlur)!;
        for (let i = 0; i < this.notes.length; i++) {
            const note: Note = this.notes[i];
            using _ = ElementStyleHelper.note(canvas, NoteSubElement.StandardNotationEffects, note);
            const down = this.curvesDown(i);
            switch (note.bendType) {
                case BendType.Prebend:
                case BendType.PrebendBend:
                case BendType.PrebendRelease:
                    this.drawPreSlur(canvas, cx, cy, note, note.bendPoints![0], down, '');
                    break;
            }
            const text = this.slurText(i);
            const target = note.isTieOrigin ? null : this._graceTarget(note);
            if (target) {
                this.noteEnd(cx, cy, r, note, down, 1);
                const x = this.endX;
                const y = this.endY;
                this.noteEnd(cx, cy, r, target, down, -1);
                this.drawBendSlur(canvas, x, y, this.endX, this.endY, down, text);
                continue;
            }
            const type = ScoreBendGlyph._typeOf(note);
            const moves = !note.isTieOrigin && ScoreBendGlyph._hasEndHead(type);
            const middle = moves && type === BendType.BendRelease ? note.bendPoints![1] : null;
            this.paintCurve(cx, cy, canvas, note, down, text, middle, moves ? ScoreBendGlyph._lastPoint(note) : null);
        }
    }

    /**
     * The note of the main beat into which a bend on a grace note runs: the note on the same string at the bend's
     * target pitch. The slur then ends on that note instead of a helper note head.
     */
    private _graceTarget(note: Note): Note | null {
        const next = note.beat.nextBeat;
        if (note.beat.graceType === GraceType.None || note.bendType !== BendType.Bend || !next) {
            return null;
        }
        const value = ScoreHelperNotesBaseGlyph.bendNoteValue(note, note.bendPoints![note.bendPoints!.length - 1]);
        for (const n of next.notes) {
            if (n.string === note.string && n.displayValue === value && next.voice.bar === note.beat.voice.bar) {
                return n;
            }
        }
        return null;
    }
}

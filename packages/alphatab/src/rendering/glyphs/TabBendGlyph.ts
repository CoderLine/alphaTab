import type { Beat } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendStyle } from '@coderline/alphatab/model/BendStyle';
import { BendType } from '@coderline/alphatab/model/BendType';
import type { Font } from '@coderline/alphatab/model/Font';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Note } from '@coderline/alphatab/model/Note';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { type ICanvas, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import { type BarRendererBase, NoteXPosition, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import type { ITieGlyph } from '@coderline/alphatab/rendering/glyphs/ITieGlyph';
import { NoteVibratoGlyph } from '@coderline/alphatab/rendering/glyphs/NoteVibratoGlyph';
import { TabBendRenderPoint } from '@coderline/alphatab/rendering/glyphs/TabBendRenderPoint';
import type { SkylineShape } from '@coderline/alphatab/rendering/skyline/SkylineShape';
import type { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';

/**
 * @internal
 */
export class TabBendGlyph extends Glyph implements ITieGlyph {
    private _notes: Note[] = [];
    private _renderPoints: Map<Note, TabBendRenderPoint[]> = new Map();
    /** Lowest arrow value per label group (index: the `_labelGroup*` constants), -1 while the group is empty. */
    private _groupMinValues: number[] = [-1, -1, -1, -1, -1, -1];
    private _maxBendValue: number = -1;

    public readonly checkForOverflow = true;
    public postBeatRoom: number = 0;
    private _bendHeight: number = 0;
    /** Set while {@link collectSkylineShape} runs the paint code: drawing is recorded instead of painted. */
    private _shape: SkylineShape | null = null;

    // painted range of a bend, resolved by _resolvePaintRange
    private _paintStartX: number = 0;
    private _paintEndX: number = 0;
    private _paintEndNote: Note | null = null;
    private _paintEndNoteRenderer: BarRendererBase | null = null;

    public constructor() {
        super(0, 0);
    }

    // The reserved bend height ({@link ITieGlyph} convention: renderer-local y).

    public override getBoundingBoxTop(): number {
        return this._notes.length === 0 ? Number.NaN : -this._bendHeight;
    }

    public override getBoundingBoxBottom(): number {
        return this._notes.length === 0 ? Number.NaN : 0;
    }

    public collectSkylineShape(shape: SkylineShape): void {
        this._shape = shape;
        const canvas = this.renderer.scoreRenderer.canvas!;
        // the 'grad.' label is measured with the font set before it (_paintBendLineSlurText)
        canvas.font = this.renderer.resources.tablatureFont;
        this.paint(0, -this.renderer.y, canvas);
        this._shape = null;
    }

    public addBends(note: Note): void {
        this._notes.push(note);
        const renderPoints: TabBendRenderPoint[] = this._createRenderingPoints(note);
        this._renderPoints.set(note, renderPoints);
        this._maxBendValue = Math.max(this._maxBendValue, note.maxBendPoint!.value);
        if (TabBendGlyph._hasPreBend(note)) {
            this._lowerGroupMin(TabBendGlyph._labelGroupPreBend, renderPoints[0].value);
        }
        if (note.bendType === BendType.BendRelease) {
            this._lowerGroupMin(TabBendGlyph._labelGroupMiddle, renderPoints[1].value);
        }
        const endGroup = TabBendGlyph._endGroup(note);
        if (endGroup !== -1) {
            const value = renderPoints[renderPoints.length - 1].value;
            // a release back to the unbent string does not lower the common release height
            if (value > 0 || endGroup !== TabBendGlyph._labelGroupRelease) {
                this._lowerGroupMin(endGroup, value);
            }
        }
    }

    private _lowerGroupMin(group: number, value: number): void {
        const current = this._groupMinValues[group];
        if (current === -1 || value < current) {
            this._groupMinValues[group] = value;
        }
    }

    private static _hasPreBend(note: Note): boolean {
        switch (note.bendType) {
            case BendType.Prebend:
            case BendType.PrebendBend:
            case BendType.PrebendRelease:
                return true;
            default:
                return false;
        }
    }

    /**
     * The label group of the arrow ending on the last render point of the note's bend, -1 if the bend type has none.
     */
    private static _endGroup(note: Note): number {
        switch (note.bendType) {
            case BendType.Bend:
            case BendType.PrebendBend:
                return note.isTieOrigin ? TabBendGlyph._labelGroupBendContinued : TabBendGlyph._labelGroupBend;
            case BendType.Release:
            case BendType.BendRelease:
            case BendType.PrebendRelease:
                return note.isTieOrigin ? TabBendGlyph._labelGroupReleaseContinued : TabBendGlyph._labelGroupRelease;
            default:
                return -1;
        }
    }

    private static _isReleaseGroup(group: number): boolean {
        return group === TabBendGlyph._labelGroupRelease || group === TabBendGlyph._labelGroupReleaseContinued;
    }

    /** Lets the arrows of each label group on this beat point to the group's common (lowest) height. */
    private _applyGroupLineValues(note: Note): void {
        const renderPoints = this._renderPoints.get(note)!;
        const mins = this._groupMinValues;
        if (TabBendGlyph._hasPreBend(note)) {
            renderPoints[0].lineValue = mins[TabBendGlyph._labelGroupPreBend];
        }
        if (note.bendType === BendType.BendRelease) {
            renderPoints[1].lineValue = mins[TabBendGlyph._labelGroupMiddle];
        }
        const endGroup = TabBendGlyph._endGroup(note);
        if (endGroup !== -1 && mins[endGroup] !== -1) {
            renderPoints[renderPoints.length - 1].lineValue = mins[endGroup];
        }
    }

    public override doLayout(): void {
        super.doLayout();

        for (const note of this._notes) {
            this._applyGroupLineValues(note);
        }
        const tabRenderer = this.renderer as TabBarRenderer;
        this._notes.sort((a, b) => {
            if (a.isStringed) {
                return tabRenderer.getDisplayString(a) - tabRenderer.getDisplayString(b);
            }
            return a.realValue - b.realValue;
        });

        const scoreRenderer = this.renderer.scoreRenderer;
        const canvas = scoreRenderer.canvas!;
        const measures = scoreRenderer.textMeasures;
        canvas.font = this.renderer.resources.tablatureFont;
        let gapLabelWidth = 0;
        for (const note of this._notes) {
            let noteLabelWidth = 0;
            for (const point of this._renderPoints.get(note)!) {
                noteLabelWidth = Math.max(noteLabelWidth, this._measureLabel(point));
            }
            gapLabelWidth = Math.max(gapLabelWidth, this._gapLabelWidth(note, noteLabelWidth));
        }
        const graceType = this._notes[0].beat.graceType;
        const isGrace = graceType === GraceType.OnBeat || graceType === GraceType.BeforeBeat;
        this.postBeatRoom = isGrace ? gapLabelWidth + 2 * this.renderer.smuflMetrics.postNoteEffectPadding : 0;
        const layout = scoreRenderer.layout!;
        if (layout.tabBendLabelHeight < 0) {
            layout.tabBendLabelHeight = measures.measure(canvas, 'full').height;
        }
        const labelHeight = layout.tabBendLabelHeight;
        const labelTop = this._arrangeLabels(labelHeight);
        this._calculateAndRegisterOverflow(labelHeight, labelTop);
    }

    /**
     * The width of the widest label of `note` standing between a grace and its main beat, `labelWidth` being that of
     * all its labels: all stand there when the arrow ends on the main beat, only the prebend label when the arrow
     * runs on over tied notes.
     */
    private _gapLabelWidth(note: Note, labelWidth: number): number {
        return !note.isTieOrigin || this._endsBendArrow(note.tieDestination!)
            ? labelWidth
            : this._renderPoints.get(note)![0].labelWidth;
    }

    /** Sets the label of the point and its measured size (with the current canvas font); returns the label width. */
    private _measureLabel(point: TabBendRenderPoint): number {
        const label = TabBendGlyph._valueLabel(point.value);
        point.label = label;
        point.labelWidth = 0;
        if (label.length === 0) {
            return 0;
        }
        const size = this.renderer.scoreRenderer.textMeasures.measure(this.renderer.scoreRenderer.canvas!, label);
        point.labelWidth = size.width;
        point.labelHeight = size.height;
        return size.width;
    }

    private _calculateAndRegisterOverflow(labelHeight: number, labelTop: number) {
        const smufl = this.renderer.smuflMetrics;
        let bendHeight: number = this._maxBendValue * smufl.tabBendPerValueHeight;

        bendHeight += smufl.tabBendStaffPadding;

        // account for space
        bendHeight += labelHeight + smufl.tabBendLabelPadding;

        this._bendHeight = Math.max(bendHeight, smufl.tabBendStaffPadding + labelTop);
        this.renderer.registerOverflowTop(this._bendHeight);
    }

    /**
     * Merges and stacks the value labels of the bends on this beat. Labels are grouped by the height their arrows
     * point to: the pre-bend height, the middle height of bend-releases, and the end heights of bends and releases
     * (separately for bends continued on tied notes). Within a group a label is shown once per value, different
     * values are stacked with the highest value on top. Custom bends and holds are not grouped.
     * @returns the top of the highest stacked label above the bend reference line (0 if nothing is stacked).
     */
    private _arrangeLabels(labelHeight: number): number {
        if (this._notes.length < 2) {
            return 0;
        }
        const labels = this._collectLabels();
        const rowHeight = labelHeight + this.renderer.smuflMetrics.tabBendLabelPadding;
        let labelTop = 0;
        const done: boolean[] = [];
        for (let i = 0; i < labels.length; i++) {
            done.push(false);
        }
        for (let i = 0; i < labels.length; i++) {
            if (done[i]) {
                continue;
            }
            const members: TabBendLabel[] = [labels[i]];
            for (let j = i + 1; j < labels.length; j++) {
                if (!done[j] && labels[j].group === labels[i].group && labels[j].end === labels[i].end) {
                    members.push(labels[j]);
                    done[j] = true;
                }
            }
            labelTop = Math.max(labelTop, TabBendGlyph._stackGroup(members, labelHeight, rowHeight));
        }
        return labelTop;
    }

    /**
     * The grouped labels of the bends on this beat, highest string first (notes are sorted by ascending string): of
     * merged labels the one of the highest string is shown.
     */
    private _collectLabels(): TabBendLabel[] {
        const smufl = this.renderer.smuflMetrics;
        const perValueHeight = smufl.tabBendPerValueHeight;
        const labels: TabBendLabel[] = [];
        for (let i = this._notes.length - 1; i >= 0; i--) {
            const note = this._notes[i];
            const renderPoints = this._renderPoints.get(note)!;
            const endBeat = this._bendEndNote(note).beat;
            // the pre-bend arrow is not drawn on tied notes (_paintBendLines)
            if (TabBendGlyph._hasPreBend(note) && !note.isTieDestination) {
                const preBend = renderPoints[0];
                labels.push(
                    new TabBendLabel(
                        preBend,
                        TabBendGlyph._labelGroupPreBend,
                        null,
                        perValueHeight * preBend.lineValue + smufl.tabBendLabelPadding
                    )
                );
            }
            if (note.bendType === BendType.BendRelease) {
                const middle = renderPoints[1];
                labels.push(
                    new TabBendLabel(
                        middle,
                        TabBendGlyph._labelGroupMiddle,
                        endBeat,
                        perValueHeight * middle.lineValue + smufl.tabBendLabelPadding
                    )
                );
            }
            const endGroup = TabBendGlyph._endGroup(note);
            if (endGroup === -1) {
                continue;
            }
            const end = renderPoints[renderPoints.length - 1];
            const endFrom = renderPoints[renderPoints.length - 2];
            if (end.value === 0 || end.value === endFrom.value) {
                continue;
            }
            let height: number;
            if (TabBendGlyph._isReleaseGroup(endGroup)) {
                // the label sits on the upper third of the release arrow (_paintBendLineValueText)
                const y1 = perValueHeight * endFrom.lineValue;
                const y2 = perValueHeight * end.lineValue;
                height = y1 - Math.abs(y1 - y2) / 3;
            } else {
                height = perValueHeight * end.lineValue + smufl.tabBendLabelPadding;
            }
            labels.push(new TabBendLabel(end, endGroup, endBeat, height));
        }
        return labels;
    }

    /**
     * Shows each value of the group once and stacks the distinct values on the group's highest label, the lowest
     * value in the first row.
     * @returns the top of the highest shifted label (0 if none is shifted).
     */
    private static _stackGroup(members: TabBendLabel[], labelHeight: number, rowHeight: number): number {
        let baseHeight = members[0].height;
        const distinctValues: number[] = [];
        for (const m of members) {
            baseHeight = Math.max(baseHeight, m.height);
            if (distinctValues.indexOf(m.point.value) === -1) {
                distinctValues.push(m.point.value);
            }
        }
        distinctValues.sort((a, b) => a - b);

        let labelTop = 0;
        const shown: number[] = [];
        for (const m of members) {
            const point = m.point;
            const value = point.value;
            point.isLabelMerged = shown.indexOf(value) !== -1;
            if (point.isLabelMerged) {
                point.labelShift = 0;
                continue;
            }
            shown.push(value);
            point.labelShift = baseHeight - m.height + distinctValues.indexOf(value) * rowHeight;
            if (point.labelShift > 0) {
                labelTop = Math.max(labelTop, m.height + point.labelShift + labelHeight);
            }
        }
        return labelTop;
    }

    private static readonly _labelGroupPreBend = 0;
    private static readonly _labelGroupMiddle = 1;
    private static readonly _labelGroupBend = 2;
    private static readonly _labelGroupBendContinued = 3;
    private static readonly _labelGroupRelease = 4;
    private static readonly _labelGroupReleaseContinued = 5;

    /**
     * Whether the bend arrow of a note tied into the given note ends on it: the note bends on its own, carries a
     * vibrato, or bend arrows do not extend over tied notes.
     */
    private _endsBendArrow(note: Note): boolean {
        return note.hasBend || !this._extendsOnTiedNotes || note.vibrato !== VibratoType.None;
    }

    private get _extendsOnTiedNotes(): boolean {
        return this.renderer.settings.notation.extendBendArrowsOnTiedNotes;
    }

    private _rendererOf(note: Note): BarRendererBase | null {
        return this.renderer.scoreRenderer.layout!.getRendererForBar(this.renderer.staff!.staffId, note.beat.voice.bar);
    }

    /** The note on which the bend arrow of the given note ends: along its tie chain, on the staff of this glyph. */
    private _bendEndNote(note: Note): Note {
        let endNote = note;
        while (endNote.isTieOrigin) {
            const nextRenderer = this._rendererOf(endNote.tieDestination!);
            if (!nextRenderer || nextRenderer.staff !== this.renderer.staff) {
                break;
            }
            endNote = endNote.tieDestination!;
            if (this._endsBendArrow(endNote)) {
                break;
            }
        }
        return endNote;
    }

    private _createRenderingPoints(note: Note): TabBendRenderPoint[] {
        const renderingPoints: TabBendRenderPoint[] = [];
        const endValue = note.bendPoints![note.bendPoints!.length - 1].value;
        // Guitar Pro Rendering Note:
        // Last point of bend is always at end of the note even
        // though it might not be 100% correct from timing perspective.
        switch (note.bendType) {
            case BendType.Custom:
                for (const bendPoint of note.bendPoints!) {
                    renderingPoints.push(new TabBendRenderPoint(bendPoint.offset, bendPoint.value));
                }
                break;
            case BendType.BendRelease:
                renderingPoints.push(new TabBendRenderPoint(0, note.bendPoints![0].value));
                renderingPoints.push(
                    new TabBendRenderPoint((BendPoint.MaxPosition / 2) | 0, note.bendPoints![1].value)
                );
                renderingPoints.push(new TabBendRenderPoint(BendPoint.MaxPosition, endValue));
                break;
            case BendType.Bend:
            case BendType.Hold:
            case BendType.Prebend:
            case BendType.PrebendBend:
            case BendType.PrebendRelease:
            case BendType.Release:
                renderingPoints.push(new TabBendRenderPoint(0, note.bendPoints![0].value));
                renderingPoints.push(new TabBendRenderPoint(BendPoint.MaxPosition, endValue));
                break;
        }
        return renderingPoints;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        for (const note of this._notes) {
            const startNoteRenderer = this.renderer as TabBarRenderer;
            this._resolvePaintRange(cx, note);
            const endNote = this._paintEndNote!;
            const endNoteRenderer = this._paintEndNoteRenderer!;
            const startX = this._paintStartX;
            const endX = this._paintEndX;
            const smufl = startNoteRenderer.smuflMetrics;
            const tabBendArrowSize = smufl.glyphWidths.get(MusicFontSymbol.ArrowheadBlackDown)!;
            const topY: number = cy + startNoteRenderer.y - smufl.tabBendStaffPadding;
            const renderPoints = this._renderPoints.get(note)!;

            this._paintBendLines(canvas, startX, topY, endX, startNoteRenderer, note, renderPoints);
            this._paintBendVibrato(
                canvas,
                cx,
                endX + tabBendArrowSize / 2,
                topY - smufl.tabBendPerValueHeight * renderPoints[renderPoints.length - 1].lineValue,
                endNoteRenderer,
                endNote
            );
        }
    }

    /**
     * Resolves where the bend of the given note starts and ends, as painted ({@link _paintStartX},
     * {@link _paintEndX}, {@link _paintEndNote}, {@link _paintEndNoteRenderer}).
     */
    private _resolvePaintRange(cx: number, note: Note): void {
        const startNoteRenderer = this.renderer as TabBarRenderer;
        const endNote = this._bendEndNote(note);
        const isMultiBeatBend = endNote !== note;
        const endBeat = endNote.beat;
        const endNoteRenderer = this._rendererOf(endNote)!;
        const smufl = startNoteRenderer.smuflMetrics;

        let startX = cx + startNoteRenderer.x;
        const renderPoints = this._renderPoints.get(note)!;
        if (renderPoints[0].value > 0 || note.isContinuedBend) {
            startX += startNoteRenderer.getBeatX(note.beat, BeatXPosition.MiddleNotes);
        } else {
            startX += startNoteRenderer.getNoteX(note, NoteXPosition.Right);
        }

        let endX: number = cx + endNoteRenderer.x;
        if (endBeat.isLastOfVoice && !(isMultiBeatBend && (endNote.hasBend || !this._extendsOnTiedNotes))) {
            endX += endNoteRenderer.postBeatGlyphsStart;
            endX -= smufl.postNoteEffectPadding;
        } else if ((isMultiBeatBend && this._endsBendArrow(endNote)) || !endBeat.nextBeat) {
            endX += endNoteRenderer.getBeatX(endBeat, BeatXPosition.MiddleNotes);
        } else if (note.bendType === BendType.Hold) {
            endX += endNoteRenderer.getBeatX(endBeat.nextBeat, BeatXPosition.OnNotes);
        } else {
            endX += endNoteRenderer.getBeatX(endBeat.nextBeat, BeatXPosition.PreNotes);
            endX -= smufl.postNoteEffectPadding;
        }

        // we need some pixels for the arrow. otherwise we might draw into the next
        if (!isMultiBeatBend) {
            endX -= smufl.glyphWidths.get(MusicFontSymbol.ArrowheadBlackDown)! / 2;
        }
        this._paintStartX = startX;
        this._paintEndX = endX;
        this._paintEndNote = endNote;
        this._paintEndNoteRenderer = endNoteRenderer;
    }

    private _paintBendVibrato(
        canvas: ICanvas,
        cx: number,
        vibratoX: number,
        topY: number,
        endNoteRenderer: BarRendererBase,
        endNote: Note
    ) {
        if (endNote.isTieDestination && endNote.vibrato !== VibratoType.None && !endNote.hasBend) {
            const vibratoEndX = cx + endNoteRenderer.x;
            const vibratoStartX = vibratoX - vibratoEndX;
            const vibrato = new NoteVibratoGlyph(vibratoStartX, 0, endNote.vibrato);

            vibrato.beat = endNote.beat;
            vibrato.renderer = endNoteRenderer;
            vibrato.doLayout();
            if (this._shape) {
                this._shape.addBox(
                    vibratoEndX + vibrato.getBoundingBoxLeft(),
                    topY + vibrato.getBoundingBoxTop(),
                    vibratoEndX + vibrato.getBoundingBoxRight(),
                    topY + vibrato.getBoundingBoxBottom()
                );
                return;
            }
            vibrato.paint(vibratoEndX, topY, canvas);
        }
    }

    private _paintBendLines(
        canvas: ICanvas,
        cx: number,
        cy: number,
        endX: number,
        noteRenderer: TabBarRenderer,
        note: Note,
        renderPoints: TabBendRenderPoint[]
    ) {
        const l = canvas.lineWidth;
        const res = this.renderer.resources;
        const bl = canvas.textBaseline;
        canvas.textBaseline = TextBaseline.Alphabetic;
        canvas.lineWidth = res.engravingSettings.arrowShaftThickness;

        // calculate offsets per step
        const width: number = endX - cx;
        const dX: number = width / BendPoint.MaxPosition;
        for (let i = 0, j = renderPoints.length - 1; i < j; i++) {
            const firstPt: TabBendRenderPoint = renderPoints[i];
            let secondPt: TabBendRenderPoint = renderPoints[i + 1];
            // draw pre-bend if previous
            if (i === 0 && firstPt.value !== 0 && !note.isTieDestination) {
                this._paintBend(canvas, cx, cy, dX, noteRenderer, note, new TabBendRenderPoint(0, 0), firstPt);
            }
            if (note.bendType !== BendType.Prebend) {
                if (i === 0) {
                    cx += this.renderer.smuflMetrics.postNoteEffectPadding;
                }
                this._paintBend(canvas, cx, cy, dX, noteRenderer, note, firstPt, secondPt);
            } else if (note.isTieOrigin && note.tieDestination!.hasBend) {
                secondPt = new TabBendRenderPoint(BendPoint.MaxPosition, firstPt.value);
                secondPt.lineValue = firstPt.lineValue;

                this._paintBend(canvas, cx, cy, dX, noteRenderer, note, firstPt, secondPt);
            }
        }

        canvas.lineWidth = l;
        canvas.textBaseline = bl;
    }

    private _paintBendLine(
        canvas: ICanvas,
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        firstPt: TabBendRenderPoint,
        secondPt: TabBendRenderPoint
    ) {
        if (firstPt.value === secondPt.value) {
            if (firstPt.lineValue > 0) {
                this._paintHoldLine(canvas, x1, x2, y1);
            }
        } else if (x2 > x1) {
            // small offset to have line inside arrow head and not showing in tip
            const arrowOffset = secondPt.value > firstPt.value ? 3 : -3;
            if (this._shape) {
                this._shape.addBendCurve(x1, y1, x2, y2 + arrowOffset, canvas.lineWidth);
                return;
            }
            canvas.moveTo(x1, y1);
            canvas.bezierCurveTo((x1 + x2) / 2, y1, x2, y1, x2, y2 + arrowOffset);
            canvas.stroke();
        } else if (this._shape) {
            this._shape.addLine(x1, y1, x2, y2, canvas.lineWidth);
        } else {
            canvas.moveTo(x1, y1);
            canvas.lineTo(x2, y2);
            canvas.stroke();
        }
    }

    /** A dashed horizontal line, drawn from right to left so that it ends exactly at the right end. */
    private _paintHoldLine(canvas: ICanvas, x1: number, x2: number, y: number) {
        if (this._shape) {
            this._shape.addLine(x1, y, x2, y, canvas.lineWidth);
            return;
        }
        let dashX: number = x2;
        const dashSize: number = this.renderer.smuflMetrics.tabBendDashSize;
        const end: number = x1 + dashSize;
        const dashes: number = (dashX - x1) / (dashSize * 2);
        if (dashes < 1) {
            canvas.moveTo(dashX, y);
            canvas.lineTo(x1, y);
        } else {
            while (dashX > end) {
                canvas.moveTo(dashX, y);
                canvas.lineTo(dashX - dashSize, y);
                dashX -= dashSize * 2;
            }
        }
        canvas.stroke();
    }

    private _paintBend(
        canvas: ICanvas,
        cx: number,
        cy: number,
        dX: number,
        noteRenderer: TabBarRenderer,
        note: Note,
        firstPt: TabBendRenderPoint,
        secondPt: TabBendRenderPoint
    ): void {
        const noteNumberAndLinePaddingY = noteRenderer.lineOffset / 2;
        const res = noteRenderer.resources;
        const smufl = res.engravingSettings;

        const x1 = cx + dX * firstPt.offset;
        let y1: number;
        if (firstPt.value === 0) {
            y1 = cy + smufl.tabBendStaffPadding;
            if (secondPt.offset === firstPt.offset) {
                y1 +=
                    noteRenderer.getNoteY(noteRenderer.getDisplayMaxStringNote(note.beat)!, NoteYPosition.Top) -
                    noteNumberAndLinePaddingY;
            } else {
                y1 += noteRenderer.getNoteY(note, NoteYPosition.Center);
            }
        } else {
            y1 = cy - smufl.tabBendPerValueHeight * firstPt.lineValue;
        }

        const x2 = cx + dX * secondPt.offset;
        let y2: number;
        if (secondPt.lineValue === 0) {
            y2 =
                cy +
                smufl.tabBendStaffPadding +
                noteRenderer.getNoteY(noteRenderer.getDisplayMaxStringNote(note.beat)!, NoteYPosition.Center);
        } else {
            y2 = cy - smufl.tabBendPerValueHeight * secondPt.lineValue;
        }

        this._paintBendLine(canvas, x1, y1, x2, y2, firstPt, secondPt);

        const arrowSize = smufl.glyphWidths.get(MusicFontSymbol.ArrowheadBlackDown)!;
        if (firstPt.value !== secondPt.value) {
            const up = secondPt.value > firstPt.value;
            this._paintBendLineArrow(canvas, x2, y2, y1, arrowSize, up);

            this._paintBendLineSlurText(canvas, x1, y1, x2, y2, note, res.graceFont);
            this._paintBendLineValueText(
                canvas,
                y1,
                x2,
                y2 - smufl.tabBendLabelPadding,
                firstPt,
                secondPt,
                res.tablatureFont
            );
        }
    }

    private _paintBendLineSlurText(
        canvas: ICanvas,
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        note: Note,
        font: Font
    ) {
        if (note.bendStyle === BendStyle.Gradual) {
            const slurText = 'grad.';
            const size = this.renderer.scoreRenderer.textMeasures.measure(canvas, slurText);
            canvas.font = font;

            let y: number = 0;
            let x: number = 0;
            if (y1 > y2) {
                const h: number = Math.abs(y1 - y2);
                y = h > size.height ? y1 - h / 2 : y1;
                x = (x1 + x2 - size.width) / 2;
            } else {
                y = y1;
                x = x2 - size.width;
            }
            if (this._shape) {
                // alphabetic baseline (_paintBendLines)
                this._shape.addBox(x, y - size.height, x + size.width, y);
                return;
            }
            canvas.fillText(slurText, x, y);
        }
    }

    private _paintBendLineValueText(
        canvas: ICanvas,
        y1: number,
        x2: number,
        y2: number,
        firstPt: TabBendRenderPoint,
        secondPt: TabBendRenderPoint,
        font: Font
    ) {
        const label = secondPt.label;
        if (label.length > 0) {
            // also for merged labels: the next 'grad.' label is measured with this font (_paintBendLineSlurText)
            canvas.font = font;
            if (secondPt.isLabelMerged) {
                return;
            }
            const up = secondPt.value > firstPt.value;
            const textY = (up ? y2 : y1 + (Math.abs(y2 - y1) * 1) / 3) - secondPt.labelShift;
            const textX = x2 - secondPt.labelWidth / 2;
            if (this._shape) {
                // alphabetic baseline (_paintBendLines)
                this._shape.addBox(textX, textY - secondPt.labelHeight, textX + secondPt.labelWidth, textY);
                return;
            }
            canvas.fillText(label, textX, textY);
        }
    }

    /**
     * The label of an arrow pointing to the given bend value: full steps and quarter steps.
     */
    private static _valueLabel(value: number): string {
        let quarters = value;
        let label = '';
        if (quarters === 4) {
            label = 'full';
            quarters -= 4;
        } else if (quarters >= 4 || quarters <= -4) {
            const steps = (quarters / 4) | 0;
            label += steps;
            quarters -= steps * 4;
        }
        if (quarters > 0) {
            label += TabBendGlyph.getFractionSign(quarters);
        }
        return label;
    }
    private _paintBendLineArrow(canvas: ICanvas, x2: number, y2: number, y1: number, arrowSize: number, up: boolean) {
        // the arrow body lies below the tip of an up arrow and above the tip of a down arrow
        const direction = up ? 1 : -1;
        // keep the tip beyond the start of the line in narrow cases
        if (up ? y2 + arrowSize > y1 : y2 < y1) {
            y2 = y1 - direction * arrowSize;
        }
        const baseY = y2 + direction * arrowSize;
        if (this._shape) {
            this._shape.addBox(x2 - arrowSize * 0.5, Math.min(y2, baseY), x2 + arrowSize * 0.5, Math.max(y2, baseY));
            return;
        }
        canvas.beginPath();
        canvas.moveTo(x2, y2);
        canvas.lineTo(x2 - arrowSize * 0.5, baseY);
        canvas.lineTo(x2 + arrowSize * 0.5, baseY);
        canvas.closePath();
        canvas.fill();
    }

    public static getFractionSign(steps: number): string {
        switch (steps) {
            case 1:
                return '¼';
            case 2:
                return '½';
            case 3:
                return '¾';
            default:
                return `${steps}/ 4`;
        }
    }
}

/**
 * A value label of {@link TabBendGlyph} taking part in label merging and stacking.
 * @internal
 */
class TabBendLabel {
    public readonly point: TabBendRenderPoint;
    /** One of the label groups of {@link TabBendGlyph}. */
    public readonly group: number;
    /** The beat the arrow ends on, null for pre-bends. */
    public readonly end: Beat | null;
    /** The height of the label baseline above the bend reference line before stacking. */
    public readonly height: number;

    public constructor(point: TabBendRenderPoint, group: number, end: Beat | null, height: number) {
        this.point = point;
        this.group = group;
        this.end = end;
        this.height = height;
    }
}

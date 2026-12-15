import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import type { BarSubElement } from '@coderline/alphatab/model/Bar';
import { type Beat, BeatBeamingMode, type BeatSubElement } from '@coderline/alphatab/model/Beat';
import { Duration } from '@coderline/alphatab/model/Duration';
import type { ElementDisplay } from '@coderline/alphatab/model/ElementDisplay';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Note } from '@coderline/alphatab/model/Note';
import { BarNumberDisplay } from '@coderline/alphatab/model/RenderStylesheet';
import type { TupletGroup } from '@coderline/alphatab/model/TupletGroup';
import { VoiceSubElement } from '@coderline/alphatab/model/Voice';
import { NotationElement, NotationMode, TabRhythmMode } from '@coderline/alphatab/NotationSettings';
import { CanvasHelper, type ICanvas, TextAlign, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import { BarRendererBase, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { BarLineGlyph } from '@coderline/alphatab/rendering/glyphs/BarLineGlyph';
import { FlagGlyph } from '@coderline/alphatab/rendering/glyphs/FlagGlyph';
import { RepeatCountGlyph } from '@coderline/alphatab/rendering/glyphs/RepeatCountGlyph';
import { StartSpacingGlyph } from '@coderline/alphatab/rendering/glyphs/StartSpacingGlyph';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { BeamingHelper, type BeamingHelperDrawInfo } from '@coderline/alphatab/rendering/utils/BeamingHelper';
import type { HeaderKey } from '@coderline/alphatab/rendering/staves/HeaderProfile';
import { StaffDisplayResolver } from '@coderline/alphatab/rendering/staves/StaffDisplayResolver';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';
import { ScrambledPath } from '@coderline/alphatab/rendering/utils/ScrambledPath';

/**
 * Vertical envelope of a {@link BeamingHelper}'s beam/flag/tuplet-bracket
 * extent, shared by the scalar overflow pass and the per-x skyline pass.
 *
 * @record
 * @internal
 */
export interface BeamingBounds {
    topY: number;
    bottomY: number;
}

/**
 * This is a base class for any bar renderer which renders music notation on a staff
 * with lines like Standard Notation, Guitar Tablatures and Slash Notation.
 *
 * This base class takes care of the typical bits like drawing lines,
 * allowing note positioning and creating glyphs like repeats, bar numbers etc..
 * @internal
 */
export abstract class LineBarRenderer extends BarRendererBase {
    protected firstLineY: number = 0;
    public tupletSize: number = 0;

    public get lineOffset(): number {
        return this.lineSpacing;
    }

    public get tupletOffset(): number {
        return this.smuflMetrics.oneStaffSpace * 0.5;
    }

    public abstract get lineSpacing(): number;
    public abstract get heightLineCount(): number;
    public abstract get drawnLineCount(): number;

    /**
     * The lines one staff row spans. Staff-sized glyphs (header bar lines, repeat dots, dead-slapped crosses) are
     * laid out in the first row, so they do not depend on the height of renderers with several rows.
     */
    public get staffRowLineCount(): number {
        return this.heightLineCount;
    }

    /**
     * The height a staff row needs for its header glyphs (e.g. the TAB clef) where its lines span less. The lines
     * are centred in it and the bar lines span it.
     */
    public get minStaffRowHeight(): number {
        return 0;
    }

    /**
     * The height of one staff row.
     */
    public get staffRowHeight(): number {
        return Math.max(this.getLineHeight(this.staffRowLineCount - 1), this.minStaffRowHeight);
    }

    /**
     * The number of staff rows stacked in the bar. Bar-level glyphs of a row (time signatures, repeat dots) are
     * written in front of every row.
     */
    public get staffRowCount(): number {
        return 1;
    }

    /**
     * The vertical offset of the staff row with the given index from the first row.
     */
    public getStaffRowOffset(_index: number): number {
        return 0;
    }

    protected get topGlyphOverflow() {
        return 0;
    }

    protected get bottomGlyphOverflow() {
        return 0;
    }

    protected initLineBasedSizes() {
        this.height = Math.max(this.lineOffset * (this.heightLineCount - 1), this.minStaffRowHeight);
    }

    protected override updateSizes(): void {
        this.initLineBasedSizes();
        this.adjustSizes();
        this.updateFirstLineY();

        super.updateSizes();
    }

    protected adjustSizes() {
        // adjusted in subclasses
    }

    protected updateFirstLineY() {
        const fullLineHeight = this.staffRowHeight;
        const actualLineHeight = this.drawnLineCount === 0 ? 0 : (this.drawnLineCount - 1) * this.lineOffset;
        const lineYOffset = this.smuflMetrics.staffLineThickness / 2;

        this.firstLineY = (((fullLineHeight - actualLineHeight) / 2) | 0) - lineYOffset;
    }

    public override doLayout(): void {
        this.initLineBasedSizes();
        this.updateFirstLineY();
        this.tupletSize = this.smuflMetrics.glyphHeights.get(MusicFontSymbol.Tuplet0)!;
        super.doLayout();
    }

    protected override get staffLinesTop(): number {
        return this.firstLineY;
    }

    protected override get staffLineSpacing(): number {
        return this.lineOffset;
    }

    public getLineY(line: number) {
        return this.firstLineY + this.getLineHeight(line);
    }

    public getLineHeight(line: number): number {
        return this.lineOffset * line;
    }

    public override get staffTopClearance(): number {
        return Math.max(0, -this.getLineY(0));
    }

    protected abstract get flagsSubElement(): BeatSubElement;
    protected abstract get beamsSubElement(): BeatSubElement;
    protected abstract get tupletSubElement(): BeatSubElement;

    protected override paintContent(cx: number, cy: number, canvas: ICanvas): void {
        super.paintContent(cx, cy, canvas);
        this.paintBeams(cx, cy, canvas, this.flagsSubElement, this.beamsSubElement);
        this.paintTuplets(cx, cy, canvas, this.tupletSubElement);
    }

    protected override paintBackground(cx: number, cy: number, canvas: ICanvas): void {
        super.paintBackground(cx, cy, canvas);
        // canvas.color = Color.random(100);
        // canvas.fillRect(cx + this.x, cy + this.y, this.width, this.height);

        this.paintSimileMark(cx, cy, canvas);
    }

    public override paintStaffLines(
        cx: number,
        cy: number,
        canvas: ICanvas,
        renderers: BarRendererBase[],
        from: number,
        to: number
    ): void {
        const res = this.resources;
        const element = this.staffLineBarSubElement;
        if (this.drawnLineCount === 0) {
            for (let i = from; i < to; i++) {
                if (renderers[i].attribution) {
                    const previous = canvas.color;
                    canvas.color = ElementStyleHelper.staffLineColor(res, element, renderers[i].bar);
                    this._paintStaffLineRunOf(cx, cy, canvas, renderers, i, i + 1);
                    canvas.color = previous;
                }
            }
            return;
        }

        const previousColor = canvas.color;
        try {
            let runStart = from;
            let runColor = ElementStyleHelper.staffLineColor(res, element, renderers[from].bar);
            for (let i = from + 1; i < to; i++) {
                const color = ElementStyleHelper.staffLineColor(res, element, renderers[i].bar);
                if (color !== runColor && color.raw !== runColor.raw) {
                    canvas.color = runColor;
                    this._paintStaffLineRunOf(cx, cy, canvas, renderers, runStart, i);
                    runStart = i;
                    runColor = color;
                }
            }
            canvas.color = runColor;
            this._paintStaffLineRunOf(cx, cy, canvas, renderers, runStart, to);
        } finally {
            canvas.color = previousColor;
        }
    }

    /**
     * Paints a staff line run. A run containing the renderer which carries the attribution fills its staff
     * lines and the attribution as one path.
     */
    private _paintStaffLineRunOf(
        cx: number,
        cy: number,
        canvas: ICanvas,
        renderers: BarRendererBase[],
        from: number,
        to: number
    ): void {
        let attributed: BarRendererBase | null = null;
        for (let i = from; i < to; i++) {
            if (renderers[i].attribution) {
                attributed = renderers[i];
                break;
            }
        }
        if (attributed === null) {
            this.paintStaffLineRun(cx, cy, canvas, null, renderers, from, to);
            return;
        }
        const lines = new ScrambledPath();
        this.paintStaffLineRun(cx, cy, canvas, lines, renderers, from, to);
        attributed.attribution!.appendTo(lines, cx + attributed.x, cy + attributed.y);
        lines.fill(canvas);
    }

    protected fillStaffLine(
        canvas: ICanvas,
        lines: ScrambledPath | null,
        x: number,
        y: number,
        w: number,
        h: number
    ): void {
        if (lines) {
            lines.rect(x, y, w, h);
        } else {
            canvas.fillRect(x, y, w, h);
        }
    }

    /**
     * Paints the staff lines across `renderers[from..to)` in the current canvas colour, or adds them to `lines`.
     */
    protected paintStaffLineRun(
        cx: number,
        cy: number,
        canvas: ICanvas,
        lines: ScrambledPath | null,
        renderers: BarRendererBase[],
        from: number,
        to: number
    ): void {
        const last = renderers[to - 1];
        const startX = cx + renderers[from].x;
        const width = cx + last.x + last.width - startX;
        if (width <= 0) {
            return;
        }

        // we want the lines to be exactly virtually aligned with the respective Y-position
        // for note heads to align correctly
        const thickness = this.smuflMetrics.staffLineThickness;
        const lineYOffset = thickness / 2;
        for (let i = 0; i < this.drawnLineCount; i++) {
            const lineY = this.getLineY(i) - lineYOffset;
            this.fillStaffLine(canvas, lines, startX, cy + this.y + lineY, width, thickness);
        }
    }

    protected createStartSpacing(): void {
        const padding =
            this.index === 0 ? this.settings.display.firstStaffPaddingLeft : this.settings.display.staffPaddingLeft;
        this.addPreBeatGlyph(new StartSpacingGlyph(0, 0, padding));
    }

    protected paintTuplets(
        cx: number,
        cy: number,
        canvas: ICanvas,
        beatElement: BeatSubElement,
        bracketsAsArcs: boolean = false
    ): void {
        const tupletGroups = this.voiceContainer.tupletGroups;
        if (!tupletGroups) {
            return;
        }
        for (const v of this.voiceContainer.voiceDrawOrder!) {
            if (tupletGroups.has(v)) {
                const voice = tupletGroups.get(v)!;
                for (const tupletGroup of voice) {
                    this._paintTupletHelper(cx, cy, canvas, tupletGroup, beatElement, bracketsAsArcs);
                }
            }
        }
    }

    protected abstract getBeamDirection(_helper: BeamingHelper): BeamDirection;

    public getBeatDirection(beat: Beat): BeamDirection {
        const helper = this.helpers.getBeamingHelperForBeat(beat);
        return helper ? this.getBeamDirection(helper) : BeamDirection.Up;
    }

    protected getTupletBeamDirection(helper: BeamingHelper): BeamDirection {
        return this.getBeamDirection(helper);
    }

    protected calculateBeamYWithDirection(h: BeamingHelper, x: number, direction: BeamDirection): number {
        this.ensureBeamDrawingInfo(h, direction);
        return h.getDrawingInfo(direction).calcY(x);
    }

    private _paintTupletHelper(
        cx: number,
        cy: number,
        canvas: ICanvas,
        h: TupletGroup,
        beatElement: BeatSubElement,
        bracketsAsArcs: boolean
    ): void {
        const res = this.resources;
        const oldAlign: TextAlign = canvas.textAlign;
        const oldBaseLine = canvas.textBaseline;
        ElementStyleHelper.applyVoice(canvas, VoiceSubElement.Glyphs, h.voice, true);
        canvas.textAlign = TextAlign.Center;
        canvas.textBaseline = TextBaseline.Middle;
        let s: MusicFontSymbol[];
        const num: number = h.beats[0].tupletNumerator;
        const den: number = h.beats[0].tupletDenominator;
        // list as in Guitar Pro 7. for certain tuplets only the numerator is shown
        if (num === 2 && den === 3) {
            s = [MusicFontSymbol.Tuplet2];
        } else if (num === 3 && den === 2) {
            s = [MusicFontSymbol.Tuplet3];
        } else if (num === 4 && den === 6) {
            s = [MusicFontSymbol.Tuplet4];
        } else if (num === 5 && den === 4) {
            s = [MusicFontSymbol.Tuplet5];
        } else if (num === 6 && den === 4) {
            s = [MusicFontSymbol.Tuplet6];
        } else if (num === 7 && den === 4) {
            s = [MusicFontSymbol.Tuplet7];
        } else if (num === 9 && den === 8) {
            s = [MusicFontSymbol.Tuplet9];
        } else if (num === 10 && den === 8) {
            s = [MusicFontSymbol.Tuplet1, MusicFontSymbol.Tuplet0];
        } else if (num === 11 && den === 8) {
            s = [MusicFontSymbol.Tuplet1, MusicFontSymbol.Tuplet1];
        } else if (num === 12 && den === 8) {
            s = [MusicFontSymbol.Tuplet1, MusicFontSymbol.Tuplet2];
        } else if (num === 13 && den === 8) {
            s = [MusicFontSymbol.Tuplet1, MusicFontSymbol.Tuplet3];
        } else {
            s = [];
            const zero = MusicFontSymbol.Tuplet0 as number;
            if (num > 10) {
                const tens = Math.floor(num / 10);
                s.push((zero + tens) as MusicFontSymbol);
                s.push((zero + (num - 10 * tens)) as MusicFontSymbol);
            } else {
                s.push((zero + num) as MusicFontSymbol);
            }

            s.push(MusicFontSymbol.TupletColon);

            if (den > 10) {
                const tens = Math.floor(den / 10);
                s.push((zero + tens) as MusicFontSymbol);
                s.push((zero + (den - 10 * tens)) as MusicFontSymbol);
            } else {
                s.push((zero + den) as MusicFontSymbol);
            }
        }

        // check if we need to paint simple footer
        const offset: number = this.tupletOffset;
        const size: number = this.tupletSize;
        const shift = offset + size * 0.5;

        const previousColor = ElementStyleHelper.applyBeat(canvas, beatElement, h.beats[0]);
        try {
            const l = canvas.lineWidth;
            canvas.lineWidth = this.smuflMetrics.tupletBracketThickness;

            if (h.beats.length === 1 || !h.isFull) {
                for (const beat of h.beats) {
                    const beamingHelper = this.helpers.getBeamingHelperForBeat(beat);
                    if (!beamingHelper) {
                        continue;
                    }

                    const direction: BeamDirection = this.getTupletBeamDirection(beamingHelper);

                    const tupletX: number = this.getBeatX(beat, BeatXPosition.Stem);
                    let tupletY: number = this.calculateBeamYWithDirection(beamingHelper, tupletX, direction);

                    if (direction === BeamDirection.Down) {
                        tupletY += shift;
                    } else {
                        tupletY -= shift;
                    }

                    canvas.fillMusicFontSymbols(cx + this.x + tupletX, cy + this.y + tupletY + size * 0.5, 1, s, true);
                }
            } else {
                const firstBeat: Beat = h.beats[0];
                const lastBeat: Beat = h.beats[h.beats.length - 1];

                let firstNonRestBeat: Beat | null = null;
                let lastNonRestBeat: Beat | null = null;
                for (let i = 0; i < h.beats.length; i++) {
                    if (!h.beats[i].isRest) {
                        firstNonRestBeat = h.beats[i];
                        break;
                    }
                }
                for (let i = h.beats.length - 1; i >= 0; i--) {
                    if (!h.beats[i].isRest) {
                        lastNonRestBeat = h.beats[i];
                        break;
                    }
                }

                let isRestOnly = false;
                if (!firstNonRestBeat) {
                    firstNonRestBeat = firstBeat;
                    isRestOnly = true;
                }

                if (!lastNonRestBeat) {
                    lastNonRestBeat = lastBeat;
                }

                //
                // Calculate the overall area of the tuplet bracket
                const startX: number = this.getBeatX(firstBeat, BeatXPosition.OnNotes);
                const endX: number = this.getBeatX(lastBeat, BeatXPosition.PostNotes);

                //
                // calculate the y positions for our bracket
                const firstNonRestBeamingHelper = this.helpers.getBeamingHelperForBeat(firstNonRestBeat)!;
                const lastNonRestBeamingHelper = this.helpers.getBeamingHelperForBeat(lastNonRestBeat)!;
                const direction = this.getTupletBeamDirection(firstNonRestBeamingHelper);
                let startY: number;
                let endY: number;
                if (isRestOnly) {
                    // rests have no stems, so anchor to the actual rest glyph bounds
                    // instead of a stem-adjusted flag position (which would place the bracket
                    // a full quarter-stem length away from the rests).
                    if (direction === BeamDirection.Up) {
                        startY = Math.min(
                            this.getRestY(firstNonRestBeat, NoteYPosition.Top),
                            this.getRestY(lastNonRestBeat, NoteYPosition.Top)
                        );
                    } else {
                        startY = Math.max(
                            this.getRestY(firstNonRestBeat, NoteYPosition.Bottom),
                            this.getRestY(lastNonRestBeat, NoteYPosition.Bottom)
                        );
                    }
                    endY = startY;
                } else {
                    startY = this.calculateBeamYWithDirection(firstNonRestBeamingHelper, startX, direction);
                    endY = this.calculateBeamYWithDirection(lastNonRestBeamingHelper, endX, direction);
                }

                // align line centered in available space
                if (direction === BeamDirection.Down) {
                    startY += shift;
                    endY += shift;
                } else {
                    startY -= shift;
                    endY -= shift;
                }

                //
                // Calculate how many space the text will need
                const sw: number = s.reduce((acc, sym) => acc + res.engravingSettings.glyphWidths.get(sym)!, 0);
                const sp = res.engravingSettings.oneStaffSpace * 0.5;

                //
                // Calculate the offsets where to break the bracket
                const middleX: number = (startX + endX) / 2;
                const offset1X: number = middleX - sw / 2 - sp;
                const offset2X: number = middleX + sw / 2 + sp;

                const k: number = (endY - startY) / (endX - startX);
                const d: number = startY - k * startX;
                const offset1Y: number = k * offset1X + d;
                const middleY: number = k * middleX + d;
                const offset2Y: number = k * offset2X + d;

                const angleStartY = direction === BeamDirection.Down ? startY - size * 0.5 : startY + size * 0.5;
                const angleEndY = direction === BeamDirection.Down ? endY - size * 0.5 : endY + size * 0.5;

                //
                // draw the bracket
                const pixelAlignment = canvas.lineWidth % 2 === 0 ? 0 : 0.5;
                cx += pixelAlignment;
                cy += pixelAlignment;

                if (offset1X > startX) {
                    canvas.beginPath();
                    canvas.moveTo(cx + this.x + startX, cy + this.y + angleStartY);
                    if (bracketsAsArcs) {
                        canvas.quadraticCurveTo(
                            cx + this.x + (offset1X + startX) / 2,
                            cy + this.y + offset1Y,
                            cx + this.x + offset1X,
                            cy + this.y + offset1Y
                        );
                    } else {
                        canvas.lineTo(cx + this.x + startX, cy + this.y + startY);
                        canvas.lineTo(cx + this.x + offset1X, cy + this.y + offset1Y);
                    }

                    canvas.moveTo(cx + this.x + offset2X, cy + this.y + offset2Y);
                    if (bracketsAsArcs) {
                        canvas.quadraticCurveTo(
                            cx + this.x + (endX + offset2X) / 2,
                            cy + this.y + offset2Y,
                            cx + this.x + endX,
                            cy + this.y + angleEndY
                        );
                    } else {
                        canvas.lineTo(cx + this.x + endX, cy + this.y + endY);
                        canvas.lineTo(cx + this.x + endX, cy + this.y + angleEndY);
                    }

                    canvas.stroke();
                }

                //
                // Draw the string
                canvas.fillMusicFontSymbols(cx + this.x + middleX, cy + this.y + middleY + size * 0.5, 1, s, true);
            }

            canvas.textAlign = oldAlign;
            canvas.textBaseline = oldBaseLine;
            canvas.lineWidth = l;
        } finally {
            ElementStyleHelper.restore(canvas, previousColor);
        }
    }

    protected paintBeams(
        cx: number,
        cy: number,
        canvas: ICanvas,
        flagsElement: BeatSubElement,
        beamsElement: BeatSubElement
    ): void {
        for (const v of this.voiceContainer.voiceDrawOrder!) {
            for (const h of this.helpers.beamHelpers[v]) {
                this.paintBeamHelper(cx, cy, canvas, h, flagsElement, beamsElement);
            }
        }
    }

    public drawBeamHelperAsFlags(h: BeamingHelper): boolean {
        return h.beats.length === 1;
    }

    public hasFlag(beat: Beat) {
        if (beat.isRest) {
            return false;
        }

        const helper = this.helpers.getBeamingHelperForBeat(beat);
        if (helper) {
            return helper.hasFlag(this.drawBeamHelperAsFlags(helper), beat);
        }

        return BeamingHelper.beatHasFlag(beat);
    }

    public hasStem(beat: Beat) {
        if (beat.isRest) {
            return false;
        }

        const helper = this.helpers.getBeamingHelperForBeat(beat);
        if (helper) {
            return helper.hasStem(this.drawBeamHelperAsFlags(helper), beat);
        }

        return BeamingHelper.beatHasStem(beat);
    }

    protected paintBeamHelper(
        cx: number,
        cy: number,
        canvas: ICanvas,
        h: BeamingHelper,
        flagsElement: BeatSubElement,
        beamsElement: BeatSubElement
    ): void {
        ElementStyleHelper.applyVoice(canvas, VoiceSubElement.Glyphs, h.voice!, true);
        if (this.shouldPaintBeamingHelper(h)) {
            if (this.drawBeamHelperAsFlags(h)) {
                this.paintFlag(cx, cy, canvas, h, flagsElement);
            } else {
                this.paintBar(cx, cy, canvas, h, beamsElement);
            }
        }
    }

    protected shouldPaintBeamingHelper(h: BeamingHelper) {
        return !h.isRestBeamHelper;
    }

    protected abstract getFlagTopY(beat: Beat, direction: BeamDirection): number;
    protected abstract getFlagBottomY(beat: Beat, direction: BeamDirection): number;

    protected shouldPaintFlag(beat: Beat): boolean {
        // no flags for bend grace beats
        if (beat.graceType === GraceType.BendGrace) {
            return false;
        }

        if (beat.deadSlapped) {
            return false;
        }

        // no flags for any grace notes on songbook mode
        if (beat.graceType !== GraceType.None && this.settings.notation.notationMode === NotationMode.SongBook) {
            return false;
        }

        // only flags for durations with stems
        if (
            beat.duration === Duration.Whole ||
            beat.duration === Duration.DoubleWhole ||
            beat.duration === Duration.QuadrupleWhole
        ) {
            return false;
        }

        return true;
    }

    protected paintFlag(cx: number, cy: number, canvas: ICanvas, h: BeamingHelper, flagsElement: BeatSubElement): void {
        for (const beat of h.beats) {
            if (!this.shouldPaintFlag(beat)) {
                continue;
            }

            const isGrace: boolean = beat.graceType !== GraceType.None;
            //
            // draw line
            //
            const beatLineX: number = this.getBeatX(beat, BeatXPosition.Stem);
            const direction: BeamDirection = this.getBeamDirection(h);
            const topY: number = cy + this.y + this.getFlagTopY(beat, direction);
            const bottomY: number = cy + this.y + this.getFlagBottomY(beat, direction);
            let flagY: number = 0;
            if (direction === BeamDirection.Down) {
                flagY = bottomY;
            } else {
                flagY = topY;
            }

            if (!h.hasStem(true, beat)) {
                continue;
            }

            this.paintBeamingStem(beat, cy + this.y, cx + this.x + beatLineX, topY, bottomY, canvas);

            const previousColor = ElementStyleHelper.applyBeat(canvas, flagsElement, beat);
            try {
                let flagWidth = 0;

                //
                // Draw flag
                //
                if (h.hasFlag(true, beat)) {
                    flagWidth =
                        FlagGlyph.paintFlag(
                            canvas,
                            this.smuflMetrics,
                            cx + this.x + beatLineX,
                            flagY,
                            beat.duration,
                            direction,
                            isGrace
                        ) / 2;
                }

                if (beat.graceType === GraceType.BeforeBeat) {
                    if (direction === BeamDirection.Down) {
                        CanvasHelper.fillMusicFontSymbolSafe(
                            canvas,
                            cx + this.x + beatLineX + flagWidth / 2,
                            (topY +
                                bottomY -
                                this.smuflMetrics.glyphHeights.get(MusicFontSymbol.GraceNoteSlashStemDown)!) /
                                2,
                            EngravingSettings.GraceScale,
                            MusicFontSymbol.GraceNoteSlashStemDown,
                            true
                        );
                    } else {
                        CanvasHelper.fillMusicFontSymbolSafe(
                            canvas,
                            cx + this.x + beatLineX + flagWidth / 2,
                            (topY +
                                bottomY +
                                this.smuflMetrics.glyphHeights.get(MusicFontSymbol.GraceNoteSlashStemUp)!) /
                                2,
                            EngravingSettings.GraceScale,
                            MusicFontSymbol.GraceNoteSlashStemUp,
                            true
                        );
                    }
                }
            } finally {
                ElementStyleHelper.restore(canvas, previousColor);
            }
        }
    }

    protected abstract paintBeamingStem(
        beat: Beat,
        cy: number,
        x: number,
        topY: number,
        bottomY: number,
        canvas: ICanvas
    ): void;

    public calculateBeamY(h: BeamingHelper, x: number): number {
        return this.calculateBeamYWithDirection(h, x, this.getBeamDirection(h));
    }

    /**
     * Gets the y position of the stem end of the given beat, respecting the beam or flag it belongs to.
     */
    public getBeatStemEndY(beat: Beat): number {
        const helper = this.helpers.getBeamingHelperForBeat(beat)!;
        return this.calculateBeamY(helper, this.getBeatX(beat, BeatXPosition.Stem));
    }

    protected override createPreBeatGlyphs(): void {
        super.createPreBeatGlyphs();
        this.addPreBeatGlyph(new BarLineGlyph(false, this.bar.staff.track.score.stylesheet.extendBarLines));
        this.createStartSpacing();
        this.createLinePreBeatGlyphs();
    }

    private static readonly _laneKinds: Map<string, number> = new Map<string, number>();

    protected override buildHeaderKey(key: HeaderKey): void {
        const staff = this.staff!;
        const kinds = LineBarRenderer._laneKinds;
        if (!kinds.has(staff.staffId)) {
            kinds.set(staff.staffId, kinds.size);
        }
        const bar = this.bar;
        const isStart = this.isFirstOfStaff;
        const previous = this.previousRenderer;
        const previousRight =
            previous && previous.staff === staff ? (previous.bar.getActualBarLineRight() as number) : -1;
        // the lane (staff kind, track and staff) determines the vertical geometry
        key.addHigh(kinds.get(staff.staffId)!, 4);
        key.addHigh(staff.trackIndex, 8);
        key.addHigh(staff.modelStaff.index, 4);
        key.addHighFlag(isStart);
        key.addHigh(bar.getActualBarLineLeft(isStart) as number, 4);
        key.addHighFlag(bar.masterBar.isRepeatStart);
        key.addHigh(previousRight + 1, 4);
        this.buildLineHeaderKey(key);
    }

    /**
     * Adds the inputs of the glyphs created by {@link createLinePreBeatGlyphs} to the header key.
     */
    protected buildLineHeaderKey(_key: HeaderKey): void {
        // to be implemented in subclasses
    }

    protected buildTimeSignatureHeaderKey(key: HeaderKey): void {
        const masterBar = this.bar.masterBar;
        const previousBar = this.bar.previousBar;
        const previousMasterBar = masterBar.previousMasterBar;
        key.addLowFlag(StaffDisplayResolver.isPrimaryForElement(this.staff!, this.resolveTimeSignatureDisplay()));
        key.addLow(masterBar.timeSignatureNumerator, 8);
        key.addLow(masterBar.timeSignatureDenominator, 8);
        key.addLowFlag(masterBar.timeSignatureCommon);
        key.addLowFlag(masterBar.isFreeTime);
        key.addLowFlag(previousBar !== null);
        if (previousBar) {
            const previous = previousBar.masterBar;
            key.addLow(previous.timeSignatureNumerator, 8);
            key.addLow(previous.timeSignatureDenominator, 8);
            key.addLowFlag(previous.isFreeTime);
        }
        key.addLowFlag(previousMasterBar !== null);
        if (previousMasterBar) {
            key.addLowFlag(previousMasterBar.isFreeTime);
        }
    }

    public resolveClefDisplay(): ElementDisplay {
        return { isVisible: false };
    }

    public resolveKeySignatureDisplay(): ElementDisplay {
        return { isVisible: false };
    }

    public abstract resolveTimeSignatureDisplay(): ElementDisplay;

    protected abstract resolveBarNumberDisplay(): BarNumberDisplay;

    public resolveRestsDisplay(): ElementDisplay {
        return { isVisible: false };
    }

    public resolveRhythm(): TabRhythmMode {
        return TabRhythmMode.Hidden;
    }

    /**
     * Whether this bar may carry a bar number at all. Depends only on the model and settings
     * (not on the position of the bar within the layout), hence it is safe to use during glyph creation.
     */
    public get hasBarNumber(): boolean {
        return (
            this.settings.notation.isNotationElementVisible(NotationElement.BarNumber) &&
            this.resolveBarNumberDisplay() !== BarNumberDisplay.Hide
        );
    }

    /**
     * Whether the bar number is displayed in the current layout. Depends on the position of the bar
     * within the layout (first visible staff, first bar of the system) and must therefore only be evaluated
     * once the system is assembled (e.g. during placement and painting).
     */
    public get isBarNumberVisible(): boolean {
        if (!this.hasBarNumber || !this.staff!.isFirstInSystem) {
            return false;
        }
        return this.resolveBarNumberDisplay() !== BarNumberDisplay.FirstOfSystem || this.isFirstOfStaff;
    }

    protected abstract createLinePreBeatGlyphs(): void;

    protected override createPostBeatGlyphs(): void {
        super.createPostBeatGlyphs();
        const lastBar = this.lastBar;

        this.addPostBeatGlyph(new BarLineGlyph(true, this.bar.staff.track.score.stylesheet.extendBarLines));

        if (
            lastBar.masterBar.isRepeatEnd &&
            lastBar.masterBar.repeatCount > 2 &&
            this.settings.notation.isNotationElementVisible(NotationElement.RepeatCount)
        ) {
            this.addPostBeatGlyph(new RepeatCountGlyph(0, this.getLineHeight(-0.5), this.bar.masterBar.repeatCount));
        }
    }

    public abstract get repeatsBarSubElement(): BarSubElement;
    public abstract get barNumberBarSubElement(): BarSubElement;
    public abstract get barLineBarSubElement(): BarSubElement;
    public abstract get staffLineBarSubElement(): BarSubElement;

    protected paintBar(cx: number, cy: number, canvas: ICanvas, h: BeamingHelper, beamsElement: BeatSubElement): void {
        const direction: BeamDirection = this.getBeamDirection(h);
        const isGrace: boolean = h.graceType !== GraceType.None;
        const scaleMod: number = isGrace ? EngravingSettings.GraceScale : 1;
        let barSpacing: number = (this.beamSpacing + this.beamThickness) * scaleMod;
        let barSize: number = this.beamThickness * scaleMod;
        if (direction === BeamDirection.Down) {
            barSpacing = -barSpacing;
            barSize = -barSize;
        }

        for (let i = 0, j = h.beats.length; i < j; i++) {
            const beat: Beat = h.beats[i];
            if (beat.deadSlapped) {
                continue;
            }

            const stemX: number = this.getBeatX(beat, BeatXPosition.Stem);
            let y1: number = cy + this.y;
            if (direction === BeamDirection.Up) {
                y1 += this.getFlagBottomY(beat, direction);
            } else {
                y1 += this.getFlagTopY(beat, direction);
            }

            const y2: number = cy + this.y + this.calculateBeamY(h, stemX);

            // improve subpixel related artifacts on stem/beam overlaps
            let stemY1: number;
            let stemY2: number;
            if (y1 < y2) {
                stemY1 = y1;
                stemY2 = y2;
            } else {
                stemY1 = y2;
                stemY2 = y1;
            }

            this.paintBeamingStem(beat, cy + this.y, cx + this.x + stemX, stemY1, stemY2, canvas);

            const previousColor = ElementStyleHelper.applyBeat(canvas, beamsElement, beat);
            try {
                const brokenBarOffset: number = this.smuflMetrics.brokenBeamWidth * scaleMod;
                const barCount: number = ModelUtils.getIndex(beat.duration) - 2;
                const barStart: number = cy + this.y;
                const stemThickness = this.smuflMetrics.stemThickness;

                for (let barIndex = 0; barIndex < barCount; barIndex++) {
                    let barStartX: number = Math.floor(stemX + stemThickness);
                    let barEndX: number = 0;
                    let barStartY: number = 0;
                    let barEndY: number = 0;
                    const barY: number = barStart + barIndex * barSpacing;

                    //
                    // Bar to Next?
                    //
                    if (i < h.beats.length - 1) {
                        const isFullBarJoin = BeamingHelper.isFullBarJoin(beat, h.beats[i + 1], barIndex);

                        // force two broken bars on secondary (last) beam?
                        if (
                            barIndex === barCount - 1 &&
                            isFullBarJoin &&
                            beat.beamingMode === BeatBeamingMode.ForceSplitOnSecondaryToNext
                        ) {
                            // start part
                            barEndX = Math.ceil(barStartX + brokenBarOffset);
                            barStartY = barY + this.calculateBeamY(h, barStartX);
                            barEndY = barY + this.calculateBeamY(h, barEndX);
                            LineBarRenderer.paintSingleBar(
                                canvas,
                                cx + this.x + barStartX,
                                barStartY,
                                cx + this.x + barEndX,
                                barEndY,
                                barSize
                            );

                            // end part
                            barEndX = Math.floor(this.getBeatX(h.beats[i + 1], BeatXPosition.Stem));
                            barStartX = Math.floor(barEndX - brokenBarOffset);
                            barStartY = barY + this.calculateBeamY(h, barStartX);
                            barEndY = barY + this.calculateBeamY(h, barEndX);
                            LineBarRenderer.paintSingleBar(
                                canvas,
                                cx + this.x + barStartX,
                                barStartY,
                                cx + this.x + barEndX,
                                barEndY,
                                barSize
                            );
                        } else {
                            if (isFullBarJoin) {
                                // full bar?
                                barEndX = Math.ceil(this.getBeatX(h.beats[i + 1], BeatXPosition.Stem));
                            } else if (i === 0 || !BeamingHelper.isFullBarJoin(h.beats[i - 1], beat, barIndex)) {
                                barEndX = Math.ceil(barStartX + brokenBarOffset);
                            } else {
                                continue;
                            }
                            barStartY = barY + this.calculateBeamY(h, barStartX);
                            barEndY = barY + this.calculateBeamY(h, barEndX);

                            LineBarRenderer.paintSingleBar(
                                canvas,
                                cx + this.x + barStartX,
                                barStartY,
                                cx + this.x + barEndX,
                                barEndY,
                                barSize
                            );
                        }
                    } else if (i > 0 && !BeamingHelper.isFullBarJoin(beat, h.beats[i - 1], barIndex)) {
                        barEndX = Math.ceil(stemX);
                        barStartX = Math.floor(stemX - brokenBarOffset);
                        barStartY = barY + this.calculateBeamY(h, barStartX);
                        barEndY = barY + this.calculateBeamY(h, barEndX);
                        LineBarRenderer.paintSingleBar(
                            canvas,
                            cx + this.x + barStartX,
                            barStartY,
                            cx + this.x + barEndX,
                            barEndY,
                            barSize
                        );
                    }
                }
            } finally {
                ElementStyleHelper.restore(canvas, previousColor);
            }
        }

        // const firstStartX = this.getBeatX(h.beats[0], BeatXPosition.Stem);
        // const firstStartY = this.calculateBeamY(h, firstStartX);
        // const lastEndX = this.getBeatX(h.beats[h.beats.length - 1], BeatXPosition.Stem);
        // const lastEndY = this.calculateBeamY(h, lastEndX);
        // canvas.lineWidth = 0.5;
        // const c = canvas.color;
        // canvas.color = new Color(255, 0, 0);
        // canvas.moveTo(cx + this.x + firstStartX, cy + this.y + firstStartY);
        // canvas.lineTo(cx + this.x + lastEndX, cy + this.y + lastEndY);
        // canvas.stroke();
        // canvas.lineWidth = 1;
        // canvas.color = c;

        if (h.graceType === GraceType.BeforeBeat) {
            const beatLineX: number = this.getBeatX(h.beats[0], BeatXPosition.Stem);
            const flagWidth =
                this.smuflMetrics.glyphWidths.get(MusicFontSymbol.Flag8thUp)! * EngravingSettings.GraceScale;
            let slashY: number = (cy + this.y + this.calculateBeamY(h, beatLineX)) | 0;
            slashY += barSize + barSpacing;

            if (direction === BeamDirection.Down) {
                CanvasHelper.fillMusicFontSymbolSafe(
                    canvas,
                    cx + this.x + beatLineX + flagWidth / 2,
                    slashY,
                    EngravingSettings.GraceScale,
                    MusicFontSymbol.GraceNoteSlashStemDown,
                    true
                );
            } else {
                CanvasHelper.fillMusicFontSymbolSafe(
                    canvas,
                    cx + this.x + beatLineX + flagWidth / 2,
                    slashY,
                    EngravingSettings.GraceScale,
                    MusicFontSymbol.GraceNoteSlashStemUp,
                    true
                );
            }
        }
    }

    protected static paintSingleBar(
        canvas: ICanvas,
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        size: number
    ): void {
        canvas.beginPath();
        canvas.moveTo(x1, y1);
        canvas.lineTo(x2, y2);
        canvas.lineTo(x2, y2 + size);
        canvas.lineTo(x1, y1 + size);
        canvas.closePath();
        canvas.fill();
    }

    /** Writes the helper's beam/flag/tuplet-bracket y-extent into `out` (0 = no overflow on that side). */
    private _computeBeamingBounds(h: BeamingHelper, out: BeamingBounds): void {
        let topY = 0;
        let bottomY = 0;
        if (!this.shouldPaintBeamingHelper(h)) {
            // Beam isn't drawn, but a rest-only tuplet still draws a bracket.
            if (h.hasTuplet && h.isRestBeamHelper) {
                const tupletGroup = h.beats[0].tupletGroup!;
                const tupletFirst = tupletGroup.beats[0];
                const tupletLast = tupletGroup.beats[tupletGroup.beats.length - 1];
                const tupletDirection = this.getTupletBeamDirection(h);
                if (tupletDirection === BeamDirection.Up) {
                    const restTop = Math.min(
                        this.getRestY(tupletFirst, NoteYPosition.Top),
                        this.getRestY(tupletLast, NoteYPosition.Top)
                    );
                    topY = restTop - this.tupletSize - this.tupletOffset;
                } else {
                    const restBottom = Math.max(
                        this.getRestY(tupletFirst, NoteYPosition.Bottom),
                        this.getRestY(tupletLast, NoteYPosition.Bottom)
                    );
                    bottomY = restBottom + this.tupletSize + this.tupletOffset;
                }
            }
        } else if (h.beats.length === 1 && h.beats[0].duration >= Duration.Half) {
            const tupletDirection = this.getTupletBeamDirection(h);
            const direction = this.getBeamDirection(h);
            const flagOverflow = this.smuflMetrics.stemFlagOffsets.get(h.beats[0].duration)!;
            if (direction === BeamDirection.Up) {
                topY = this.getFlagTopY(h.beats[0], direction) - flagOverflow;
                if (h.hasTuplet && tupletDirection === direction) {
                    topY -= this.tupletSize + this.tupletOffset;
                }
                if (h.hasTuplet && tupletDirection !== direction) {
                    bottomY = this.getFlagBottomY(h.beats[0], tupletDirection);
                    bottomY += this.tupletSize + this.tupletOffset;
                }
                // bottom handled via beat container bBox
            } else {
                bottomY = this.getFlagBottomY(h.beats[0], direction) + flagOverflow;
                if (h.hasTuplet && tupletDirection === direction) {
                    bottomY += this.tupletSize + this.tupletOffset;
                }
                if (h.hasTuplet && tupletDirection !== direction) {
                    topY = this.getFlagTopY(h.beats[0], tupletDirection);
                    topY -= this.tupletSize + this.tupletOffset;
                }
                // top handled via beat container bBox
            }
        } else {
            const direction = this.getBeamDirection(h);
            this.ensureBeamDrawingInfo(h, direction);
            const drawingInfo = h.getDrawingInfo(direction);
            const tupletDirection = this.getTupletBeamDirection(h);
            // A painted rest-only helper (numbered notation) has no notes, the rest itself is the anchor.
            const isRest = h.isRestBeamHelper;
            if (direction === BeamDirection.Up) {
                topY = Math.min(drawingInfo.startY, drawingInfo.endY);
                if (h.hasTuplet && tupletDirection === direction) {
                    topY -= this.tupletSize + this.tupletOffset;
                }
                const lowestNote = h.lowestNoteInHelper;
                const lowestBeat = lowestNote ? lowestNote.beat : h.beats[0];
                if (h.hasTuplet && tupletDirection !== direction) {
                    // Use flag position (matches paintTuplets); getLowestNoteY skips content below the notehead.
                    bottomY = this.getFlagBottomY(lowestBeat, tupletDirection) + this.tupletSize + this.tupletOffset;
                } else if (isRest) {
                    bottomY = this.getRestY(lowestBeat, NoteYPosition.Bottom);
                } else if (lowestNote) {
                    bottomY = this.voiceContainer.getLowestNoteY(lowestBeat, NoteYPosition.Bottom);
                }
            } else {
                bottomY = Math.max(drawingInfo.startY, drawingInfo.endY);
                if (h.hasTuplet && tupletDirection === direction) {
                    bottomY += this.tupletSize + this.tupletOffset;
                }
                const highestNote = h.highestNoteInHelper;
                const highestBeat = highestNote ? highestNote.beat : h.beats[0];
                if (h.hasTuplet && tupletDirection !== direction) {
                    // Use flag position (matches paintTuplets); getHighestNoteY skips octave dots.
                    topY = this.getFlagTopY(highestBeat, tupletDirection) - this.tupletSize - this.tupletOffset;
                } else if (isRest) {
                    topY = this.getRestY(highestBeat, NoteYPosition.Top);
                } else if (highestNote) {
                    topY = this.voiceContainer.getHighestNoteY(highestBeat, NoteYPosition.Top);
                }
            }
        }
        out.topY = topY;
        out.bottomY = bottomY;
    }

    protected calculateBeamingOverflows(rendererTop: number, rendererBottom: number) {
        const out = this.scoreRenderer.layout!.beamingBoundsScratch;
        for (const v of this.helpers.beamHelpers) {
            for (const h of v) {
                this._computeBeamingBounds(h, out);
                if (out.topY < rendererTop) {
                    this.registerOverflowTop(Math.abs(out.topY));
                }
                if (out.bottomY > rendererBottom) {
                    this.registerOverflowBottom(Math.abs(out.bottomY) - rendererBottom);
                }
            }
        }
    }

    protected override emitHelperSkyline(h: BeamingHelper): void {
        const rendererBottom = this.height;
        const out = this.scoreRenderer.layout!.beamingBoundsScratch;
        this._computeBeamingBounds(h, out);
        if (out.topY >= 0 && out.bottomY <= rendererBottom) {
            return;
        }

        const firstBeat = h.beats[0];
        const lastBeat = h.beats[h.beats.length - 1];

        // Tuplet brackets/numbers are painted through a separate code path (per
        // TupletGroup, not per BeamingHelper) with their own horizontal footprint
        // that doesn't necessarily line up with `h.beats`, so leave those on the
        // conservative pre/post-notes span below.
        if (!this.shouldPaintBeamingHelper(h) || h.hasTuplet) {
            const xStart = this.getBeatX(firstBeat, BeatXPosition.PreNotes);
            const xEnd = this.getBeatX(lastBeat, BeatXPosition.PostNotes);
            if (out.topY < 0) {
                this.insertSkylineTop(xStart, xEnd, -out.topY);
            }
            if (out.bottomY > rendererBottom) {
                this.insertSkylineBottom(xStart, xEnd, out.bottomY - rendererBottom);
            }
            return;
        }

        const direction = this.getBeamDirection(h);
        const stemStartX = this.getBeatX(firstBeat, BeatXPosition.Stem);

        if (h.beats.length === 1) {
            // Single stem, no beam. Its only horizontal extent past the stem is a flag,
            // which is anchored at the stem and never reaches left of it (confirmed via
            // the Bravura flag bboxes, for both up and down). Height is a single value
            // (flag tip / stem tip), so a flat rect is exact.
            const flagOverflow = this.smuflMetrics.stemFlagOffsets.get(firstBeat.duration)!;
            let xEnd: number;
            if (flagOverflow !== 0) {
                const symbol = FlagGlyph.getSymbol(
                    firstBeat.duration,
                    direction,
                    firstBeat.graceType !== GraceType.None
                );
                xEnd = stemStartX + this.smuflMetrics.glyphWidths.get(symbol)!;
            } else {
                xEnd = stemStartX + this.smuflMetrics.stemThickness;
            }
            if (out.topY < 0) {
                this.insertSkylineTop(stemStartX, xEnd, -out.topY);
            }
            if (out.bottomY > rendererBottom) {
                this.insertSkylineBottom(stemStartX, xEnd, out.bottomY - rendererBottom);
            }
            return;
        }

        // Real beam spanning >1 stem. Two independent edges, each registered along its true
        // shape instead of one flat rectangle at the group's extreme (the "flat box despite
        // a sloped shape" problem):
        //  - beam side (top for up-stems, bottom for down-stems): a straight, usually sloped
        //    line -> trace it as a stair-step following the slope;
        //  - note side (opposite the beam): the noteheads sit at per-beat heights (a melodic
        //    contour) -> register each notehead's own x-extent at its own height.
        const stemEndX = this.getBeatX(lastBeat, BeatXPosition.Stem) + this.smuflMetrics.stemThickness;
        if (direction === BeamDirection.Up) {
            if (out.topY < 0) {
                this._emitSlopedBeamEdge(h, stemStartX, stemEndX, /* isTop */ true, rendererBottom);
            }
            if (out.bottomY > rendererBottom) {
                this._emitPerBeatNoteEdge(h, /* isTop */ false, rendererBottom);
            }
        } else {
            if (out.bottomY > rendererBottom) {
                this._emitSlopedBeamEdge(h, stemStartX, stemEndX, /* isTop */ false, rendererBottom);
            }
            if (out.topY < 0) {
                this._emitPerBeatNoteEdge(h, /* isTop */ true, rendererBottom);
            }
        }
    }

    /**
     * Registers the note side of a beamed group per beat: each notehead's own x-extent at
     * its own height, so an ascending/descending run registers as a matching contour rather
     * than one flat rectangle at the highest/lowest note across the whole group.
     */
    private _emitPerBeatNoteEdge(h: BeamingHelper, isTop: boolean, rendererBottom: number): void {
        for (const beat of h.beats) {
            const xL = this.getBeatX(beat, BeatXPosition.OnNotes);
            const xR = this.getBeatX(beat, BeatXPosition.PostNotes);
            if (xR <= xL) {
                continue;
            }
            if (isTop) {
                const y = this.voiceContainer.getHighestNoteY(beat, NoteYPosition.Top);
                if (y < 0) {
                    this.insertSkylineTop(xL, xR, -y);
                }
            } else {
                const y = this.voiceContainer.getLowestNoteY(beat, NoteYPosition.Bottom);
                if (y > rendererBottom) {
                    this.insertSkylineBottom(xL, xR, y - rendererBottom);
                }
            }
        }
    }

    /**
     * Registers the (linear) beam edge between `xStart` and `xEnd` as a stair-step that
     * follows its slope. Each step is raised to the outer (highest for top / lowest for
     * bottom) beam-y within that step, so the skyline never under-reaches the beam yet
     * doesn't claim the beam's peak height across its whole width. Step count scales with
     * the slope's total rise (flat beam → one segment).
     */
    private _emitSlopedBeamEdge(
        h: BeamingHelper,
        xStart: number,
        xEnd: number,
        isTop: boolean,
        rendererBottom: number
    ): void {
        const span = xEnd - xStart;
        if (span <= 0) {
            return;
        }
        const yStart = this.calculateBeamY(h, xStart);
        const yEnd = this.calculateBeamY(h, xEnd);
        const steps = Math.max(1, Math.min(16, Math.ceil(Math.abs(yEnd - yStart) / 2)));
        for (let i = 0; i < steps; i++) {
            const xa = xStart + (span * i) / steps;
            const xb = xStart + (span * (i + 1)) / steps;
            const ya = yStart + ((yEnd - yStart) * i) / steps;
            const yb = yStart + ((yEnd - yStart) * (i + 1)) / steps;
            if (isTop) {
                const ov = Math.max(-ya, -yb);
                if (ov > 0) {
                    this.insertSkylineTop(xa, xb, ov);
                }
            } else {
                const ov = Math.max(ya, yb) - rendererBottom;
                if (ov > 0) {
                    this.insertSkylineBottom(xa, xb, ov);
                }
            }
        }
    }

    protected initializeBeamDrawingInfo(h: BeamingHelper, direction: BeamDirection) {
        // Populate the helper's pre-allocated slot in place; caller marks it
        // valid once mid-element shifts complete.
        const drawingInfo = h.getDrawingInfo(direction);

        const firstBeat = h.beats[0];
        const lastBeat = h.beats[h.beats.length - 1];

        // 1. put direct diagonal line.
        drawingInfo.startBeat = firstBeat;
        drawingInfo.startX = this.getBeatX(firstBeat, BeatXPosition.Stem);
        drawingInfo.startY =
            direction === BeamDirection.Up
                ? this.getFlagTopY(firstBeat, direction)
                : this.getFlagBottomY(firstBeat, direction);

        drawingInfo.endBeat = lastBeat;
        drawingInfo.endX = this.getBeatX(lastBeat, BeatXPosition.Stem);
        drawingInfo.endY =
            direction === BeamDirection.Up
                ? this.getFlagTopY(lastBeat, direction)
                : this.getFlagBottomY(lastBeat, direction);

        // 2. ensure max slope
        // we use the min/max notes to place the beam along their real position
        // we only want a maximum of 10 offset for their gradient
        const maxSlope: number = this.smuflMetrics.oneStaffSpace;
        if (
            direction === BeamDirection.Down &&
            drawingInfo.startY > drawingInfo.endY &&
            drawingInfo.startY - drawingInfo.endY > maxSlope
        ) {
            drawingInfo.endY = drawingInfo.startY - maxSlope;
        }
        if (
            direction === BeamDirection.Down &&
            drawingInfo.endY > drawingInfo.startY &&
            drawingInfo.endY - drawingInfo.startY > maxSlope
        ) {
            drawingInfo.startY = drawingInfo.endY - maxSlope;
        }
        if (
            direction === BeamDirection.Up &&
            drawingInfo.startY < drawingInfo.endY &&
            drawingInfo.endY - drawingInfo.startY > maxSlope
        ) {
            drawingInfo.endY = drawingInfo.startY + maxSlope;
        }
        if (
            direction === BeamDirection.Up &&
            drawingInfo.endY < drawingInfo.startY &&
            drawingInfo.startY - drawingInfo.endY > maxSlope
        ) {
            drawingInfo.startY = drawingInfo.endY + maxSlope;
        }

        return drawingInfo;
    }

    protected get beamSpacing() {
        return this.smuflMetrics.beamSpacing;
    }
    protected get beamThickness() {
        return this.smuflMetrics.beamThickness;
    }

    /**
     * The vertical space the given number of beams take from the stem end, each beam with the gap to the next one.
     */
    public getBeamsHeightForCount(barCount: number, isGrace: boolean): number {
        if (barCount <= 0) {
            return 0;
        }
        const scaleMod: number = isGrace ? EngravingSettings.GraceScale : 1;
        return barCount * (this.beamSpacing + this.beamThickness) * scaleMod;
    }

    protected ensureBeamDrawingInfo(h: BeamingHelper, direction: BeamDirection): void {
        if (h.hasDrawingInfo(direction)) {
            return;
        }

        // the beaming logic works like this:
        // 1. we take the first and last note, add the stem, and put a diagnal line between them.
        // 2. the height of the diagonal line must not exceed a max height,
        //    - if this is the case, the line on the more distant note just gets longer
        // 3. any middle elements (notes or rests) shift this diagonal line up/down to avoid overlaps

        const drawingInfo = this.initializeBeamDrawingInfo(h, direction);
        h.markDrawingInfoValid(direction);

        const barCount: number = ModelUtils.getIndex(h.shortestDuration) - 2;

        // 3. adjust beam drawing order
        // we can only draw up to 2 beams towards the noteheads, then we have to grow to the other side
        // here we shift accordingly
        const barDrawingShift = this.applyBarShift(h, direction, drawingInfo, barCount);

        // 4. let middle elements shift up/down
        if (h.beats.length > 1) {
            // check if highest note shifts bar up or down
            const highestNote = h.highestNoteInHelper;
            const lowestNote = h.lowestNoteInHelper;
            if (direction === BeamDirection.Up) {
                if (highestNote) {
                    const highestBeat = highestNote.beat;
                    const yNeededForHighestNote = barDrawingShift + this.getFlagTopY(highestBeat, direction);
                    const yGivenByCurrentValues = drawingInfo.calcY(this.getBeatX(highestBeat, BeatXPosition.Stem));

                    const diff = yGivenByCurrentValues - yNeededForHighestNote;
                    if (diff > 0) {
                        drawingInfo.startY -= diff;
                        drawingInfo.endY -= diff;
                    }
                }
            } else if (lowestNote) {
                const lowestBeat = lowestNote.beat;
                const yNeededForLowestNote = barDrawingShift + this.getFlagBottomY(lowestBeat, direction);
                const yGivenByCurrentValues = drawingInfo.calcY(this.getBeatX(lowestBeat, BeatXPosition.Stem));

                const diff = yNeededForLowestNote - yGivenByCurrentValues;
                if (diff > 0) {
                    drawingInfo.startY += diff;
                    drawingInfo.endY += diff;
                }
            }

            // check if rest shifts bar up or down
            let barSpacing = 0;
            const restBeats = h.restBeats;
            if (restBeats && restBeats.length > 0) {
                // space needed for the bars, rests need to be below them
                barSpacing = this.getBeamsHeightForCount(barCount, h.graceType !== GraceType.None);
            }

            if (restBeats) {
                for (const b of restBeats) {
                    // rest beats which are "under" the beam
                    if (b.isRest && b.index > h.beats[0].index && b.index < h.beats[h.beats.length - 1].index) {
                        if (direction === BeamDirection.Up) {
                            const yNeededForRest = this.getBeatContainer(b)!.getBoundingBoxTop() - barSpacing;
                            const yGivenByCurrentValues = drawingInfo.calcY(this.getBeatX(b, BeatXPosition.Stem));

                            const diff = yGivenByCurrentValues - yNeededForRest;
                            if (diff > 0) {
                                drawingInfo.startY -= diff;
                                drawingInfo.endY -= diff;
                            }
                        } else if (direction === BeamDirection.Down) {
                            const yNeededForRest = this.getBeatContainer(b)!.getBoundingBoxBottom() + barSpacing;
                            const yGivenByCurrentValues = drawingInfo.calcY(this.getBeatX(b, BeatXPosition.Stem));

                            const diff = yNeededForRest - yGivenByCurrentValues;
                            if (diff > 0) {
                                drawingInfo.startY += diff;
                                drawingInfo.endY += diff;
                            }
                        }
                    }
                }
            }

            // check if slash shifts bar up or down
            const slashBeats = h.slashBeats;
            if (slashBeats && slashBeats.length > 0) {
                for (const b of slashBeats) {
                    const yGivenByCurrentValues = drawingInfo.calcY(this.getBeatX(b, BeatXPosition.Stem));
                    const yNeededForSlash =
                        direction === BeamDirection.Up
                            ? this.getFlagTopY(b, direction)
                            : this.getFlagBottomY(b, direction);

                    const diff = yNeededForSlash - yGivenByCurrentValues;
                    if (diff > 0) {
                        drawingInfo.startY += diff;
                        drawingInfo.endY += diff;
                    }
                }
            }
        }

        // avoid subpixel induced problems by rounding
        if (direction === BeamDirection.Up) {
            drawingInfo.startY = Math.round(drawingInfo.startY);
            drawingInfo.endY = Math.round(drawingInfo.endY);
        } else {
            drawingInfo.startY = Math.round(drawingInfo.startY);
            drawingInfo.endY = Math.round(drawingInfo.endY);
        }
    }
    protected applyBarShift(
        h: BeamingHelper,
        direction: BeamDirection,
        drawingInfo: BeamingHelperDrawInfo,
        barCount: number
    ) {
        let barDrawingShift = 0;
        const isRest = h.isRestBeamHelper;
        const scale = h.graceType !== GraceType.None ? EngravingSettings.GraceScale : 1;

        if (barCount > 2 && !isRest) {
            const beamSpacing = this.beamSpacing * scale;
            const beamThickness = this.beamThickness * scale;
            const totalBarsHeight = barCount * beamThickness + (barCount - 1) * beamSpacing;

            if (direction === BeamDirection.Up) {
                const bottomBarY = drawingInfo.startY + 2 * beamThickness + beamSpacing;
                const barTopY = bottomBarY - totalBarsHeight;
                const diff = drawingInfo.startY - barTopY;
                if (diff > 0) {
                    barDrawingShift = diff * -1;
                    drawingInfo.startY -= diff;
                    drawingInfo.endY -= diff;
                }
            } else {
                const topBarY = drawingInfo.startY - 2 * beamThickness + beamSpacing;
                const barBottomY = topBarY + totalBarsHeight;
                const diff = barBottomY - drawingInfo.startY;
                if (diff > 0) {
                    barDrawingShift = diff;
                    drawingInfo.startY += diff;
                    drawingInfo.endY += diff;
                }
            }
        }
        return barDrawingShift;
    }

    protected getMinLineOfBeat(_beat: Beat): number {
        return 0;
    }

    protected getMaxLineOfBeat(_beat: Beat): number {
        return 0;
    }

    public abstract getNoteLine(note: Note): number;
}

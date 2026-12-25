import type { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import { BarSubElement } from '@coderline/alphatab/model/Bar';
import type { Note } from '@coderline/alphatab/model/Note';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import type { NoteHeadGlyphBase } from '@coderline/alphatab/rendering/glyphs/NoteHeadGlyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 * @record
 */
export interface ScoreChordNoteHeadGroup {
    /**
     * All notes on the "correct" side of the stem,
     * that's left for upwards stems, and right for downward stems.
     * If we have more than 2 filled voices at the same spot, we might have the additional voices
     * placed where the secondary voice already is.
     */
    correctNotes: NoteHeadGlyphBase[];
    /**
     * The width of the {@link correctNotes}.
     */
    correctNotesWidth: number;
    /**
     * The smallest X-coordinate of the {@link correctNotes}.
     */
    correctNotesMinX: number;
    /**
     * All displaced notes (the other side of the stem compared to {@link correctNotes})
     */
    displacedNotes: NoteHeadGlyphBase[] | null;

    /**
     * The direction this group defines.
     */
    direction: BeamDirection;

    minStep: number;
    maxStep: number;

    /**
     * The offset of the stem for this group.
     * Offset is relative to the group.
     */
    stemX: number;

    /**
     * Smallest X-coordinate in this group.
     * Offset is relative to the group.
     */
    minX: number;
    /**
     * Largest X-coordinate in this group.
     * Offset is relative to the group.
     */
    maxX: number;

    /**
     * The shift applied for the group to avoid overlaps.
     */
    multiVoiceShiftX: number;

    hasFlag: boolean;
    hasStem: boolean;
    hasDots: boolean;
}

/**
 * @internal
 */
export class ScoreChordNoteHeadInfo {
    /**
     * The group of the chords with an upwards stem.
     */
    public upGroup: ScoreChordNoteHeadGroup | null = null;
    /**
     * The group of the chords with a downwards stem.
     */
    public downGroup: ScoreChordNoteHeadGroup | null = null;
    private _isFinished = false;

    public getGroup(direction: BeamDirection): ScoreChordNoteHeadGroup | null {
        return direction === BeamDirection.Up ? this.upGroup : this.downGroup;
    }

    public setGroup(group: ScoreChordNoteHeadGroup) {
        if (group.direction === BeamDirection.Up) {
            this.upGroup = group;
        } else {
            this.downGroup = group;
        }
    }

    /**
     * Places the two groups next to each other once all their note heads are known. The part with the stems down goes
     * to the right. It goes to the left where the parts cross, or where only the other part has dots, which would lie
     * on its note heads (Behind Bars pp. 53, 57). The right part moves as little as the stems need, then on until no
     * note heads overlap.
     */
    finish(smufl: EngravingSettings) {
        const up = this.upGroup;
        const down = this.downGroup;
        if (this._isFinished || !up || !down) {
            return;
        }
        this._isFinished = true;

        // steps count downwards, a part without note heads has none (NaN)
        const crossing = up.maxStep - down.minStep;
        if (!(crossing >= -1)) {
            return;
        }
        const isCrossing = crossing > 0;
        const isDownLeft = isCrossing || (up.hasDots && !down.hasDots);
        const left = isDownLeft ? down : up;
        const right = isDownLeft ? up : down;
        // the parts are aligned by the centers of their note heads
        const offset =
            left.correctNotesMinX - right.correctNotesMinX + (left.correctNotesWidth - right.correctNotesWidth) / 2;

        const spacing = smufl.multiVoiceDisplacedNoteHeadSpacing;
        let shift = 0;
        if (crossing === 1 || (isCrossing && (up.hasStem || down.hasStem))) {
            // side by side, the right part starts at the stem of the left one
            shift = (left.correctNotesWidth + right.correctNotesWidth) / 2 - (left.hasStem ? smufl.stemThickness : 0);
            if (down.hasFlag) {
                shift += spacing;
            } else if (crossing > 1) {
                shift -= spacing;
            }
        } else if (crossing === -1 && !isDownLeft) {
            // stems in one line
            shift = left.stemX - right.stemX - offset;
        }
        right.multiVoiceShiftX =
            ScoreChordNoteHeadInfo._moveClear(left, right, offset + shift, spacing, smufl.stemThickness) - offset;
    }

    public static noteHeads(group: ScoreChordNoteHeadGroup): NoteHeadGlyphBase[] {
        return group.displacedNotes
            ? group.correctNotes.concat(group.displacedNotes as NoteHeadGlyphBase[])
            : group.correctNotes;
    }

    /** The first offset from `startOffset` on at which no note head of the right part overlaps one of the left part. */
    private static _moveClear(
        left: ScoreChordNoteHeadGroup,
        right: ScoreChordNoteHeadGroup,
        startOffset: number,
        spacing: number,
        tolerance: number
    ): number {
        // notes without stems take a note head for each part (Behind Bars p. 52)
        const canShare = left.hasStem && right.hasStem;
        const rightHeads = ScoreChordNoteHeadInfo.noteHeads(right);
        let offset = startOffset;
        let previousOffset: number;
        do {
            previousOffset = offset;
            for (const a of ScoreChordNoteHeadInfo.noteHeads(left)) {
                for (const b of rightHeads) {
                    const x = b.x + offset;
                    if (
                        Math.abs(a.steps - b.steps) <= 1 &&
                        Math.min(a.x + a.width, x + b.width) - Math.max(a.x, x) > tolerance &&
                        !(
                            canShare &&
                            a.steps === b.steps &&
                            Math.abs(x - a.x) < tolerance &&
                            ScoreChordNoteHeadInfo._isSameNoteHead(a, b)
                        )
                    ) {
                        offset = a.x + a.width - b.x + spacing;
                    }
                }
            }
            // a move can reach into note heads checked before
        } while (offset > previousOffset);
        return offset;
    }

    private static _isSameNoteHead(a: NoteHeadGlyphBase, b: NoteHeadGlyphBase) {
        return a.glyphScale === b.glyphScale && a.centerOnStem === b.centerOnStem && a.symbol === b.symbol;
    }
}

/**
 * How much the ledger lines above (top) or below (bottom) the staff are shortened on the left or right side.
 * @internal
 */
export class LedgerLineTrims {
    public topLeft: number = 0;
    public topRight: number = 0;
    public bottomLeft: number = 0;
    public bottomRight: number = 0;
}

/**
 * @internal
 */
export abstract class ScoreNoteChordGlyphBase extends Glyph {
    private _infos: NoteHeadGlyphBase[] = [];
    /**
     * The shared note head info and the group of this chord, only kept until the (multi-voice) layout is final.
     */
    private _noteHeadInfo: ScoreChordNoteHeadInfo | null = null;
    private _noteGroup: ScoreChordNoteHeadGroup | null = null;
    private _stemX = 0;
    private _multiVoiceShiftX = 0;

    public minStepsNote: NoteHeadGlyphBase | null = null;
    public maxStepsNote: NoteHeadGlyphBase | null = null;
    public get stemX(): number {
        return this._stemX;
    }

    public noteStartX: number = 0;

    public get hasTopLedgerLines(): boolean {
        if (!this.minStepsNote) {
            return false;
        }
        const scoreRenderer: ScoreBarRenderer = this.renderer as ScoreBarRenderer;
        return scoreRenderer.getLineY(-1) >= scoreRenderer.getLineY(this.minStepsNote!.steps / 2);
    }

    public get hasBottomLedgerLines(): boolean {
        if (!this.minStepsNote) {
            return false;
        }
        const scoreRenderer: ScoreBarRenderer = this.renderer as ScoreBarRenderer;
        return (
            scoreRenderer.getLineY(scoreRenderer.drawnLineCount) <= scoreRenderer.getLineY(this.maxStepsNote!.steps / 2)
        );
    }

    /**
     * How much the ledger lines are shortened to keep them apart from the ledger lines of the neighbouring
     * beat (Behind Bars, p. 26: ledger lines of adjacent notes should not join up, they may be slightly
     * shortened in cramped conditions). `null` while no ledger line was shortened.
     */
    private _ledgerLineTrims: LedgerLineTrims | null = null;

    public setLedgerLineTrimsLeft(top: number, bottom: number): void {
        const trims = this._ensureLedgerLineTrims(top, bottom);
        if (trims) {
            trims.topLeft = top;
            trims.bottomLeft = bottom;
        }
    }

    public setLedgerLineTrimsRight(top: number, bottom: number): void {
        const trims = this._ensureLedgerLineTrims(top, bottom);
        if (trims) {
            trims.topRight = top;
            trims.bottomRight = bottom;
        }
    }

    private _ensureLedgerLineTrims(top: number, bottom: number): LedgerLineTrims | null {
        let trims = this._ledgerLineTrims;
        if (!trims && (top !== 0 || bottom !== 0)) {
            trims = new LedgerLineTrims();
            this._ledgerLineTrims = trims;
        }
        return trims;
    }

    /**
     * How far the ledger lines reach beyond the note heads on each side (before shortening).
     */
    public get ledgerLineExtension(): number {
        return this.renderer.smuflMetrics.legerLineExtension * this.scale;
    }

    public onTimeX = 0;

    public constructor() {
        super(0, 0);
    }

    public abstract get direction(): BeamDirection;
    public abstract get hasFlag(): boolean;
    public abstract get hasStem(): boolean;
    public abstract get hasDots(): boolean;
    public abstract get scale(): number;

    public override getBoundingBoxTop(): number {
        return this.minStepsNote ? this.minStepsNote.getBoundingBoxTop() : this.y;
    }

    public override getBoundingBoxBottom(): number {
        return this.maxStepsNote ? this.maxStepsNote.getBoundingBoxBottom() : this.y + this.height;
    }

    protected add(noteGlyph: NoteHeadGlyphBase, noteSteps: number, note: Note | null = null): void {
        noteGlyph.steps = noteSteps;
        noteGlyph.note = note;
        const infos = this._infos;
        if (infos.length === 0) {
            this._infos = [noteGlyph];
        } else {
            infos.push(noteGlyph);
        }
        if (!this.minStepsNote || this.minStepsNote.steps > noteSteps) {
            this.minStepsNote = noteGlyph;
        }
        if (!this.maxStepsNote || this.maxStepsNote.steps < noteSteps) {
            this.maxStepsNote = noteGlyph;
        }
    }

    /**
     * The main note head of the given note, `null` if the note has none in this chord.
     */
    public getNoteGlyph(note: Note): NoteHeadGlyphBase | null {
        const infos = this._infos;
        for (let i = 0, j = infos.length; i < j; i++) {
            if (infos[i].note === note) {
                return infos[i];
            }
        }
        return null;
    }

    protected abstract getScoreChordNoteHeadInfo(): ScoreChordNoteHeadInfo;

    private _prepareForLayout(info: ScoreChordNoteHeadInfo | null): ScoreChordNoteHeadGroup {
        const direction: BeamDirection = this.direction;

        // obtain group we belong to
        let group = info ? info.getGroup(direction) : null;
        const hasFlag = this.hasFlag;
        const hasStem = this.hasStem;
        if (group) {
            if (hasFlag) {
                group.hasFlag = hasFlag;
            }
            if (hasStem) {
                group.hasStem = hasStem;
            }
            group.hasDots = group.hasDots || this.hasDots;
        } else {
            group = {
                correctNotes: [],
                correctNotesWidth: 0,
                correctNotesMinX: Number.NaN,
                displacedNotes: null,
                direction,
                stemX: 0,
                maxX: Number.NaN,
                minX: Number.NaN,
                minStep: Number.NaN,
                maxStep: Number.NaN,
                multiVoiceShiftX: 0,
                hasFlag,
                hasStem,
                hasDots: this.hasDots
            };
            if (info) {
                info.setGroup(group);
            }
        }
        return group;
    }

    /**
     * Stable in-place sort by steps (descending or ascending).
     */
    private static _sortBySteps(infos: NoteHeadGlyphBase[], descending: boolean) {
        for (let i = 1, j = infos.length; i < j; i++) {
            const info = infos[i];
            const steps = info.steps;
            let k = i - 1;
            while (k >= 0 && (descending ? infos[k].steps < steps : infos[k].steps > steps)) {
                infos[k + 1] = infos[k];
                k--;
            }
            infos[k + 1] = info;
        }
    }

    public override doLayout(): void {
        // generally we try to follow the rules defined in "behind the bars"
        // "Double-stemmed writing" but not all rules might be implemented

        // The note head alignment has following base logic and rules:
        // 1. we have two note groups:
        //    * stem up
        //    * stem down
        // 2. we have 4 x-positions for note heads
        //    * stem up non-displaced   (left from stem)
        //    * stem up displaced       (right from stem)
        //    * stem down non-displaced (right from stem)
        //    * stem down displaced     (left from stem)
        // 3. voices of the same stem direction share one stem and are set like one chord: from the stem's note head side
        //    on, a note head a unison or second away from its neighbour goes to the other side of the stem
        // 4. by default the non-displaced notes of both groups align vertically, ScoreChordNoteHeadInfo.finish moves
        //    the groups apart where they get in each other's way
        // 5. two groups share a note head if both have a stem and the heads look the same (size, symbol)

        // NOTE:
        // * This logic is close to what MuseScore does
        // * Dorico has own "note groups" for every voice, even if they are in the same stem-direction.
        //   Then they displace the groups similarly like with different stem-directions (never merging note heads)

        // only chords of different voices share note head groups and need the multi-voice layout
        const info = this.renderer.bar.isMultiVoice ? this.getScoreChordNoteHeadInfo() : null;
        const noteGroup = this._prepareForLayout(info);

        this._collectNoteDisplacements(noteGroup);
        this._alignNoteHeadsGroup(noteGroup);

        this._updateSizes(noteGroup);

        if (info) {
            this._noteGroup = noteGroup;
            this._noteHeadInfo = info;
        }
    }

    private _updateSizes(noteGroup: ScoreChordNoteHeadGroup) {
        this._stemX = noteGroup.stemX + noteGroup.multiVoiceShiftX;
        this._multiVoiceShiftX = noteGroup.multiVoiceShiftX;

        // NOTE: no noteGroup.multiVoiceShiftX for onTimeX. we don't shift the time position on displacement
        // otherwise the alignment would automatically be corrected and we get no actual "shift"

        // the center of score notes, (used for aligning the beat to the right on-time position)
        // is always the center of the "correct note" position.
        // a group without note heads (e.g. bend helper notes not shown in this notation mode) has no extent
        if (Number.isNaN(noteGroup.minX)) {
            this.onTimeX = this.noteStartX;
            this.width = this.noteStartX;
            return;
        }

        this.onTimeX = noteGroup.correctNotesMinX + noteGroup.correctNotesWidth / 2;

        this.width = this.noteStartX + noteGroup.multiVoiceShiftX + noteGroup.maxX - noteGroup.minX;
    }

    public doMultiVoiceLayout() {
        const info = this._noteHeadInfo;
        const noteGroup = this._noteGroup;
        if (info === null || noteGroup === null) {
            return;
        }
        info.finish(this.renderer.smuflMetrics);
        this._updateSizes(noteGroup);
        this._noteHeadInfo = null;
        this._noteGroup = null;
    }

    private _alignNoteHeadsGroup(noteGroup: ScoreChordNoteHeadGroup) {
        noteGroup.correctNotesWidth = 0;
        noteGroup.correctNotesMinX = Number.NaN;
        noteGroup.minX = Number.NaN;
        noteGroup.maxX = Number.NaN;
        // align all notes so that they align with the stem positions
        if (noteGroup.direction === BeamDirection.Up) {
            this._alignNoteHeads(noteGroup, noteGroup.correctNotes, true, true);
            if (noteGroup.displacedNotes) {
                this._alignNoteHeads(noteGroup, noteGroup.displacedNotes!, false, false);
            }
        } else {
            this._alignNoteHeads(noteGroup, noteGroup.correctNotes, false, true);
            if (noteGroup.displacedNotes) {
                this._alignNoteHeads(noteGroup, noteGroup.displacedNotes!, true, false);
            }
        }
    }
    private _alignNoteHeads(
        noteGroup: ScoreChordNoteHeadGroup,
        infos: NoteHeadGlyphBase[],
        leftOfStem: boolean,
        isCorrectSide: boolean
    ) {
        // NOTE: for now we do not displace "third" voices even further but they overlap
        for (let i = 0, j = infos.length; i < j; i++) {
            const glyph = infos[i];
            // align directly
            glyph.x = noteGroup.stemX;

            //
            if (glyph.centerOnStem) {
                // no offset
            }
            // shift left/right according to stem position or glyph size
            else if (leftOfStem) {
                glyph.x -= glyph.getStemX(this.renderer.smuflMetrics, BeamDirection.Up);
            } else {
                glyph.x += glyph.getStemX(this.renderer.smuflMetrics, BeamDirection.Down);
            }

            if (isCorrectSide) {
                noteGroup.correctNotesWidth = Math.max(noteGroup.correctNotesWidth, glyph.width);
                if (Number.isNaN(noteGroup.correctNotesMinX) || glyph.x < noteGroup.correctNotesMinX) {
                    noteGroup.correctNotesMinX = glyph.x;
                }
            }

            // update whole group
            if (Number.isNaN(noteGroup.minX) || glyph.x < noteGroup.minX) {
                noteGroup.minX = glyph.x;
            }
            const maxX = glyph.x + glyph.width;
            if (Number.isNaN(noteGroup.maxX) || maxX > noteGroup.maxX) {
                noteGroup.maxX = maxX;
            }
        }
    }

    private static _hasCollision(infos: NoteHeadGlyphBase[], info: NoteHeadGlyphBase) {
        // empty note heads (e.g. of drum keys without a note head) leave the others in place
        if (info.width === 0) {
            return false;
        }
        const steps = info.steps;
        for (let i = 0, j = infos.length; i < j; i++) {
            const s = infos[i].steps;
            if (infos[i].width > 0 && (s === steps || s === steps + 1 || s === steps - 1)) {
                return true;
            }
        }
        return false;
    }

    private _collectNoteDisplacements(noteGroup: ScoreChordNoteHeadGroup) {
        // the voices of a group share one stem and are set like one chord
        let infos = this._infos;
        if (noteGroup.correctNotes.length > 0) {
            infos = ScoreChordNoteHeadInfo.noteHeads(noteGroup).concat(infos as NoteHeadGlyphBase[]);
            noteGroup.correctNotes = [];
            noteGroup.displacedNotes = null;
        }
        // sorting helps avoiding weird alignments
        // if the stem is upwards we go bottom-up otherwise top-down
        // this ensures we start placing notes on the primary side.
        ScoreNoteChordGlyphBase._sortBySteps(infos, noteGroup.direction === BeamDirection.Up);
        for (const info of infos) {
            info.renderer = this.renderer;
            info.doLayout();

            const isGroupCollision = ScoreNoteChordGlyphBase._hasCollision(noteGroup.correctNotes, info);

            if (!isGroupCollision) {
                const correctNotes = noteGroup.correctNotes;
                if (correctNotes.length === 0) {
                    noteGroup.correctNotes = [info];
                } else {
                    correctNotes.push(info);
                }
            } else if (!noteGroup.displacedNotes) {
                noteGroup.displacedNotes = [info];
            } else {
                noteGroup.displacedNotes!.push(info);
            }

            if (Number.isNaN(noteGroup.minStep) || info.steps < noteGroup.minStep) {
                noteGroup.minStep = info.steps;
            }

            if (Number.isNaN(noteGroup.maxStep) || info.steps > noteGroup.maxStep) {
                noteGroup.maxStep = info.steps;
            }

            this._updateGroupStemXPosition(info, noteGroup);
        }
    }

    private _updateGroupStemXPosition(info: NoteHeadGlyphBase, noteGroup: ScoreChordNoteHeadGroup) {
        let stemX = info.getStemX(
            this.renderer.smuflMetrics,
            noteGroup.direction === BeamDirection.Up || noteGroup.displacedNotes ? BeamDirection.Up : BeamDirection.Down
        );
        stemX += this.noteStartX;

        if (stemX > noteGroup.stemX) {
            noteGroup.stemX = stemX;
        }
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        cx += this.x;
        cy += this.y;

        this._paintLedgerLines(cx, cy, canvas);
        cx += this._multiVoiceShiftX;

        const infos = this._infos;
        for (let i = 0, j = infos.length; i < j; i++) {
            const g = infos[i];
            g.renderer = this.renderer;
            g.paint(cx, cy, canvas);
        }
    }

    private _paintLedgerLines(cx: number, cy: number, canvas: ICanvas) {
        if (!this.minStepsNote) {
            return;
        }

        const scoreRenderer: ScoreBarRenderer = this.renderer as ScoreBarRenderer;

        const previousColor = ElementStyleHelper.applyBar(
            canvas,
            BarSubElement.StandardNotationStaffLine,
            scoreRenderer.bar,
            true
        );
        try {
            const scale = this.scale;
            const lineExtension: number = this.ledgerLineExtension;
            const lineWidth: number = this.width + lineExtension * 2 - this.noteStartX;

            const lineSpacing = scoreRenderer.getLineHeight(1);
            const firstTopLedgerY = scoreRenderer.getLineY(-1);
            const firstBottomLedgerY = scoreRenderer.getLineY(scoreRenderer.drawnLineCount);
            const minNoteLineY = scoreRenderer.getLineY(this.minStepsNote!.steps / 2);
            const maxNoteLineY = scoreRenderer.getLineY(this.maxStepsNote!.steps / 2);

            const lineYOffset = (this.renderer.smuflMetrics.legerLineThickness * scale) / 2;
            const trims = this._ledgerLineTrims;
            const topTrimLeft = trims ? trims.topLeft : 0;
            const topTrimRight = trims ? trims.topRight : 0;
            const bottomTrimLeft = trims ? trims.bottomLeft : 0;
            const bottomTrimRight = trims ? trims.bottomRight : 0;

            let y = firstTopLedgerY;
            while (y >= minNoteLineY) {
                canvas.fillRect(
                    cx - lineExtension + this.noteStartX + topTrimLeft,
                    cy + y - lineYOffset,
                    lineWidth - topTrimLeft - topTrimRight,
                    this.renderer.smuflMetrics.legerLineThickness * scale
                );
                y -= lineSpacing;
            }

            y = firstBottomLedgerY;
            while (y <= maxNoteLineY) {
                canvas.fillRect(
                    cx - lineExtension + this.noteStartX + bottomTrimLeft,
                    cy + y - lineYOffset,
                    lineWidth - bottomTrimLeft - bottomTrimRight,
                    this.renderer.smuflMetrics.legerLineThickness * scale
                );
                y += lineSpacing;
            }
        } finally {
            ElementStyleHelper.restore(canvas, previousColor);
        }
    }
}

import { AccidentalType } from '@coderline/alphatab/model/AccidentalType';
import { type Bar, BarSubElement } from '@coderline/alphatab/model/Bar';
import { type Beat, BeatSubElement } from '@coderline/alphatab/model/Beat';
import { Clef } from '@coderline/alphatab/model/Clef';
import type { ElementDisplay } from '@coderline/alphatab/model/ElementDisplay';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { KeySignature } from '@coderline/alphatab/model/KeySignature';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import type { Note } from '@coderline/alphatab/model/Note';
import type { BarNumberDisplay } from '@coderline/alphatab/model/RenderStylesheet';
import { Staff } from '@coderline/alphatab/model/Staff';
import type { Voice } from '@coderline/alphatab/model/Voice';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { CurveLineFit } from '@coderline/alphatab/rendering/bows/Bow';
import { AccidentalGlyph } from '@coderline/alphatab/rendering/glyphs/AccidentalGlyph';
import { ClefGlyph } from '@coderline/alphatab/rendering/glyphs/ClefGlyph';
import type { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import { KeySignatureGlyph } from '@coderline/alphatab/rendering/glyphs/KeySignatureGlyph';
import { ScoreChordNoteHeadInfo } from '@coderline/alphatab/rendering/glyphs/ScoreNoteChordGlyphBase';
import { ScoreTimeSignatureGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreTimeSignatureGlyph';
import { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import { ScoreBeatContainerGlyph } from '@coderline/alphatab/rendering/ScoreBeatContainerGlyph';
import type { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { HeaderKey } from '@coderline/alphatab/rendering/staves/HeaderProfile';
import { StaffDisplayResolver } from '@coderline/alphatab/rendering/staves/StaffDisplayResolver';
import { AccidentalHelper } from '@coderline/alphatab/rendering/utils/AccidentalHelper';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import type { BeamingHelper } from '@coderline/alphatab/rendering/utils/BeamingHelper';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * This BarRenderer renders a bar using standard music notation.
 * @internal
 */
export class ScoreBarRenderer extends LineBarRenderer {
    public static readonly StaffId: string = 'score';

    private static _sharpKsSteps: number[] = [-1, 2, -2, 1, 4, 0, 3];
    private static _flatKsSteps: number[] = [3, 0, 4, 1, 5, 2, 6];

    public accidentalHelper: AccidentalHelper;

    public constructor(renderer: ScoreRenderer, bar: Bar) {
        super(renderer, bar);
        this.accidentalHelper = new AccidentalHelper(this);
    }

    public override resolveClefDisplay(): ElementDisplay {
        return StaffDisplayResolver.merge(
            this.bar.scoreDisplay?.clef,
            this.bar.staff.scoreConfig?.clef,
            this.bar.staff.track.score.stylesheet.scoreConfig.clef
        );
    }

    public override resolveKeySignatureDisplay(): ElementDisplay {
        return StaffDisplayResolver.merge(
            this.bar.scoreDisplay?.keySignature,
            this.bar.staff.scoreConfig?.keySignature,
            this.bar.staff.track.score.stylesheet.scoreConfig.keySignature
        );
    }

    public override resolveTimeSignatureDisplay(): ElementDisplay {
        return StaffDisplayResolver.merge(
            this.bar.scoreDisplay?.timeSignature,
            this.bar.staff.scoreConfig?.timeSignature,
            this.bar.staff.track.score.stylesheet.scoreConfig.timeSignature
        );
    }

    protected override resolveBarNumberDisplay(): BarNumberDisplay {
        return (
            this.bar.scoreDisplay?.barNumber ??
            this.bar.staff.scoreConfig?.barNumber ??
            this.bar.staff.track.score.stylesheet.scoreConfig.barNumber!
        );
    }

    public override get repeatsBarSubElement(): BarSubElement {
        return BarSubElement.StandardNotationRepeats;
    }

    public override get barNumberBarSubElement(): BarSubElement {
        return BarSubElement.StandardNotationBarNumber;
    }

    public override get barLineBarSubElement(): BarSubElement {
        return BarSubElement.StandardNotationBarLines;
    }

    public override get staffLineBarSubElement(): BarSubElement {
        return BarSubElement.StandardNotationStaffLine;
    }

    public override get lineSpacing(): number {
        return this.smuflMetrics.oneStaffSpace;
    }

    public override get curveLineFit(): CurveLineFit {
        return CurveLineFit.TieEndsAndApexes;
    }

    public override get tracesContent(): boolean {
        return true;
    }

    public override get heightLineCount(): number {
        return Math.max(5, this.bar.staff.standardNotationLineCount);
    }

    public override get drawnLineCount(): number {
        return this.bar.staff.standardNotationLineCount;
    }

    /**
     * Gets the relative y position of the given steps relative to first line.
     * @param steps the amount of steps while 2 steps are one line
     * @returns
     */
    public getScoreY(steps: number): number {
        return super.getLineY(steps / 2);
    }

    /**
     * Gets the height of an element that spans the given amount of steps.
     * @param steps the amount of steps while 2 steps are one line
     * @param correction
     * @returns
     */
    public getScoreHeight(steps: number): number {
        return super.getLineHeight(steps / 2);
    }

    protected override calculateOverflows(rendererTop: number, rendererBottom: number): void {
        super.calculateOverflows(rendererTop, rendererBottom);
        if (this.bar.isEmpty) {
            return;
        }
        this.calculateBeamingOverflows(rendererTop, rendererBottom);
    }

    protected override get flagsSubElement(): BeatSubElement {
        return BeatSubElement.StandardNotationFlags;
    }

    protected override get beamsSubElement(): BeatSubElement {
        return BeatSubElement.StandardNotationBeams;
    }

    protected override get tupletSubElement(): BeatSubElement {
        return BeatSubElement.StandardNotationTuplet;
    }

    protected override getFlagTopY(beat: Beat, direction: BeamDirection): number {
        const position = direction === BeamDirection.Up ? NoteYPosition.TopWithStem : NoteYPosition.StemDown;
        if (beat.isRest) {
            return this.getRestY(beat, position);
        } else {
            return this.voiceContainer.getHighestNoteY(beat, position);
        }
    }

    protected override getFlagBottomY(beat: Beat, direction: BeamDirection): number {
        const position = direction === BeamDirection.Up ? NoteYPosition.StemUp : NoteYPosition.BottomWithStem;

        if (beat.isRest) {
            return this.getRestY(beat, position);
        } else {
            return this.voiceContainer.getLowestNoteY(beat, position);
        }
    }

    protected override getBeamDirection(helper: BeamingHelper): BeamDirection {
        return helper.beamDirection;
    }

    public centerStaffStemY(direction: BeamDirection) {
        const isStandardFive = this.bar.staff.standardNotationLineCount === Staff.DefaultStandardNotationLineCount;
        if (isStandardFive) {
            // center on the middle line for a standard 5-line staff
            return this.getScoreY(this.bar.staff.standardNotationLineCount - 1);
        }

        // for other staff line counts, we align the stem either on the top or bottom line
        if (direction === BeamDirection.Up) {
            return this.getScoreY(this.bar.staff.standardNotationLineCount * 2);
        }
        return this.getScoreY(0);
    }

    public override get middleYPosition(): number {
        return this.getScoreY(this.bar.staff.standardNotationLineCount - 1);
    }

    public override applyLayoutingInfo(): void {
        super.applyLayoutingInfo();
        if (this.bar.isMultiVoice) {
            const top: number = this.getScoreY(-2);
            const minMax = this.helpers.collisionHelper.getBeatMinMaxY();
            if (minMax[0] < top) {
                this.registerOverflowTop(Math.abs(minMax[0]));
            }
            if (minMax[1] > this.height) {
                this.registerOverflowBottom(minMax[1] - this.height);
            }
        }
    }

    protected override getMinLineOfBeat(beat: Beat): number {
        return this.accidentalHelper.getMinSteps(beat) / 2;
    }

    protected override getMaxLineOfBeat(beat: Beat): number {
        return this.accidentalHelper.getMaxSteps(beat) / 2;
    }

    protected override buildLineHeaderKey(key: HeaderKey): void {
        const bar = this.bar;
        const previous = bar.previousBar;
        key.addHighFlag(StaffDisplayResolver.isPrimaryForElement(this.staff!, this.resolveClefDisplay()));
        key.addHigh(bar.clef as number, 3);
        key.addHigh(bar.clefOttava as number, 3);
        key.addHighFlag(StaffDisplayResolver.isPrimaryForElement(this.staff!, this.resolveKeySignatureDisplay()));
        key.addHigh((bar.keySignature as number) + 7, 4);
        key.addHighFlag(previous !== null);
        if (previous) {
            key.addHigh(previous.clef as number, 3);
            key.addHigh(previous.clefOttava as number, 3);
            key.addHigh((previous.keySignature as number) + 7, 4);
        }
        this.buildTimeSignatureHeaderKey(key);
    }

    protected override createLinePreBeatGlyphs(): void {
        // Clef
        let hasClef = false;
        const clefDisplay = this.resolveClefDisplay();
        if (
            StaffDisplayResolver.isPrimaryForElement(this.staff!, clefDisplay) &&
            (this.isFirstOfStaff ||
                this.bar.clef !== this.bar.previousBar!.clef ||
                this.bar.clefOttava !== this.bar.previousBar!.clefOttava)
        ) {
            // SMUFL: Clefs should be positioned such that the pitch the clef refers to is on the baseline
            // (e.g. the F clef is placed such that the upper dot is above and the lower dot below the baseline).
            // If a clef does not refer specifically to a pitch, its y=0 should coincide with the center staff line on a five-line staff, or the visual center for staves with more or fewer than five lines (e.g. tablature staves).

            let offset = 0;
            switch (this.bar.clef) {
                case Clef.Neutral:
                    offset = this.bar.staff.standardNotationLineCount - 1;
                    break;
                case Clef.F4:
                    offset = 2;
                    break;
                case Clef.C3:
                    offset = 4;
                    break;
                case Clef.C4:
                    offset = 2;
                    break;
                case Clef.G2:
                    offset = 6;
                    break;
            }
            this.addPreBeatGlyph(new ClefGlyph(0, this.getScoreY(offset), this.bar.clef, this.bar.clefOttava));
            hasClef = true;
        }
        // Key signature
        const keySignatureDisplay = this.resolveKeySignatureDisplay();
        if (
            StaffDisplayResolver.isPrimaryForElement(this.staff!, keySignatureDisplay) &&
            (hasClef ||
                (this.index === 0 && this.bar.keySignature !== KeySignature.C) ||
                (this.bar.previousBar && this.bar.keySignature !== this.bar.previousBar.keySignature))
        ) {
            this._createKeySignatureGlyphs();
        }
        // Time Signature
        const timeSignatureDisplay = this.resolveTimeSignatureDisplay();
        if (
            StaffDisplayResolver.isPrimaryForElement(this.staff!, timeSignatureDisplay) &&
            (!this.bar.previousBar ||
                (this.bar.previousBar &&
                    this.bar.masterBar.timeSignatureNumerator !==
                        this.bar.previousBar.masterBar.timeSignatureNumerator) ||
                (this.bar.previousBar &&
                    this.bar.masterBar.timeSignatureDenominator !==
                        this.bar.previousBar.masterBar.timeSignatureDenominator) ||
                (this.bar.previousBar &&
                    this.bar.masterBar.isFreeTime &&
                    this.bar.masterBar.isFreeTime !== this.bar.previousBar.masterBar.isFreeTime))
        ) {
            this._createTimeSignatureGlyphs();
        }
    }

    private _createKeySignatureGlyphs(): void {
        let offsetClef: number = 0;
        const currentKey = this.bar.keySignature as number;
        const previousKey = !this.bar.previousBar ? 0 : (this.bar.previousBar.keySignature as number);
        switch (this.bar.clef) {
            case Clef.Neutral:
                offsetClef = 0;
                break;
            case Clef.G2:
                offsetClef = 1;
                break;
            case Clef.F4:
                offsetClef = 3;
                break;
            case Clef.C3:
                offsetClef = 2;
                break;
            case Clef.C4:
                offsetClef = 0;
                break;
        }

        const glyph = new KeySignatureGlyph();
        glyph.gap = this.smuflMetrics.accidentalPadding;
        glyph.renderer = this;

        const newLines: Map<number, boolean> = new Map<number, boolean>();
        const newGlyphs: Glyph[] = [];
        // how many symbols do we need to get from a C-keysignature
        // to the new one
        // var offsetSymbols = (currentKey <= 7) ? currentKey : currentKey - 7;
        // a sharp keysignature
        if (ModelUtils.keySignatureIsSharp(currentKey)) {
            for (let i = 0; i < Math.abs(currentKey); i++) {
                const step: number = ScoreBarRenderer._sharpKsSteps[i] + offsetClef;
                newGlyphs.push(new AccidentalGlyph(0, this.getScoreY(step), AccidentalType.Sharp, 1));
                newLines.set(step, true);
            }
        } else {
            for (let i = 0; i < Math.abs(currentKey); i++) {
                const step: number = ScoreBarRenderer._flatKsSteps[i] + offsetClef;
                newGlyphs.push(new AccidentalGlyph(0, this.getScoreY(step), AccidentalType.Flat, 1));
                newLines.set(step, true);
            }
        }
        // naturalize previous key if naturalizing
        if (this.bar.keySignature === KeySignature.C) {
            const naturalizeSymbols: number = Math.abs(previousKey);
            const previousKeyPositions = ModelUtils.keySignatureIsSharp(previousKey)
                ? ScoreBarRenderer._sharpKsSteps
                : ScoreBarRenderer._flatKsSteps;
            for (let i = 0; i < naturalizeSymbols; i++) {
                const step: number = previousKeyPositions[i] + offsetClef;
                if (!newLines.has(step)) {
                    glyph.addGlyph(
                        new AccidentalGlyph(
                            0,
                            this.getScoreY(previousKeyPositions[i] + offsetClef),
                            AccidentalType.Natural,
                            1
                        )
                    );
                }
            }
        }

        for (const newGlyph of newGlyphs) {
            glyph.addGlyph(newGlyph);
        }

        this.addPreBeatGlyph(glyph);
    }

    private _createTimeSignatureGlyphs(): void {
        const lines = this.bar.staff.standardNotationLineCount - 1;
        this.addPreBeatGlyph(
            new ScoreTimeSignatureGlyph(
                0,
                this.getScoreY(lines),
                this.bar.masterBar.timeSignatureNumerator,
                this.bar.masterBar.timeSignatureDenominator,
                this.bar.masterBar.timeSignatureCommon,
                this.bar.masterBar.isFreeTime
            )
        );
    }

    protected override createVoiceGlyphs(v: Voice): void {
        super.createVoiceGlyphs(v);
        for (const b of v.beats) {
            this.addBeatGlyph(new ScoreBeatContainerGlyph(b));
        }
    }

    private _chordNoteHeadInfoStarts: number[] | null = null;
    private _chordNoteHeadInfos: ScoreChordNoteHeadInfo[] | null = null;

    protected override createBeatGlyphs(): void {
        super.createBeatGlyphs();
        this._chordNoteHeadInfoStarts = null;
        this._chordNoteHeadInfos = null;
    }

    /**
     * The note head info shared by the chords of all voices starting at the given display start in this bar,
     * created with the given main voice direction on the first request. Only available while the beat glyphs
     * are created.
     */
    public getChordNoteHeadInfo(displayStart: number, mainVoiceDirection: BeamDirection): ScoreChordNoteHeadInfo {
        const starts = this._chordNoteHeadInfoStarts;
        const infos = this._chordNoteHeadInfos;
        if (starts === null || infos === null) {
            const first = new ScoreChordNoteHeadInfo(mainVoiceDirection);
            this._chordNoteHeadInfoStarts = [displayStart];
            this._chordNoteHeadInfos = [first];
            return first;
        }
        for (let i = 0, j = starts.length; i < j; i++) {
            if (starts[i] === displayStart) {
                return infos[i];
            }
        }
        const info = new ScoreChordNoteHeadInfo(mainVoiceDirection);
        starts.push(displayStart);
        infos.push(info);
        return info;
    }

    public override getNoteLine(note: Note): number {
        return this.accidentalHelper.getNoteSteps(note) / 2;
    }

    public getNoteSteps(n: Note): number {
        return this.accidentalHelper.getNoteSteps(n);
    }

    public override completeBeamingHelper(helper: BeamingHelper) {
        helper.beamDirection = this._calculateBeamDirection(helper);
    }

    private _calculateBeamDirection(helper: BeamingHelper): BeamDirection {
        // no proper voice (should not happen usually)
        if (!helper.voice) {
            return BeamDirection.Up;
        }
        // we have a preferred direction
        if (helper.preferredBeamDirection !== null) {
            return helper.preferredBeamDirection!;
        }
        // rests of several voices keep to the side set for the stems of their voice
        if (helper.isRestBeamHelper && helper.voice.bar.isMultiVoice) {
            const direction = ScoreBarRenderer._nearestPreferredDirection(helper.beats[0]);
            if (direction !== null) {
                return direction;
            }
        }
        // on multi-voice setups secondary voices are always down
        if (helper.voice.index > 0) {
            return this._invertBeamDirection(helper, BeamDirection.Down);
        }
        // on multi-voice setups primary voices are always up
        if (helper.voice.bar.isMultiVoice) {
            return this._invertBeamDirection(helper, BeamDirection.Up);
        }
        // grace notes are always up
        if (helper.beats[0].graceType !== GraceType.None) {
            return this._invertBeamDirection(helper, BeamDirection.Up);
        }

        if (helper.beats.length === 1 && helper.beats[0].slashed) {
            return this._invertBeamDirection(helper, BeamDirection.Down);
        }

        // the average line is used for determination
        //      key lowerequal than middle line -> up
        //      key higher than middle line -> down
        if (helper.highestNoteInHelper && helper.lowestNoteInHelper) {
            // NOTE: This is the only place where we need the locations before we have positioned the notes
            // TODO: we should first register all note-heads and calculate the accidentals+steps
            const highestNotePosition = this._getNoteCenterYBeforeLayouting(helper.highestNoteInHelper);
            const lowestNotePosition = this._getNoteCenterYBeforeLayouting(helper.lowestNoteInHelper);

            const avg = (highestNotePosition + lowestNotePosition) / 2;
            return this._invertBeamDirection(
                helper,
                this.middleYPosition < avg ? BeamDirection.Up : BeamDirection.Down
            );
        }

        return this._invertBeamDirection(helper, BeamDirection.Up);
    }

    /** The direction set on the beat of the voice nearest to the given one, the earlier beat at equal distance. */
    private static _nearestPreferredDirection(beat: Beat): BeamDirection | null {
        let direction: BeamDirection | null = null;
        let distance = beat.voice.beats.length;
        for (const b of beat.voice.beats) {
            const d = Math.abs(b.index - beat.index);
            if (b.preferredBeamDirection !== null && d < distance) {
                direction = b.preferredBeamDirection;
                distance = d;
            }
        }
        return direction;
    }

    private _getNoteCenterYBeforeLayouting(note: Note): number {
        const steps = AccidentalHelper.computeStepsWithoutAccidentals(this.bar, note);
        return this.getScoreY(steps);
    }

    private _invertBeamDirection(helper: BeamingHelper, direction: BeamDirection): BeamDirection {
        if (!helper.invertBeamDirection) {
            return direction;
        }
        switch (direction) {
            case BeamDirection.Down:
                return BeamDirection.Up;
            // case BeamDirection.Up:
            default:
                return BeamDirection.Down;
        }
    }
    protected override paintBeamingStem(
        beat: Beat,
        _cy: number,
        x: number,
        topY: number,
        bottomY: number,
        canvas: ICanvas
    ): void {
        const previousColor = ElementStyleHelper.applyBeat(canvas, BeatSubElement.StandardNotationStem, beat);
        try {
            canvas.fillRect(x, topY, this.smuflMetrics.stemThickness, bottomY - topY);
        } finally {
            ElementStyleHelper.restore(canvas, previousColor);
        }
    }
}

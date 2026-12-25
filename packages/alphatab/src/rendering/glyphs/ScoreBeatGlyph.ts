import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import { Logger } from '@coderline/alphatab/Logger';
import { BeatSubElement } from '@coderline/alphatab/model/Beat';
import { Duration } from '@coderline/alphatab/model/Duration';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { TechniqueSymbolPlacement } from '@coderline/alphatab/model/InstrumentArticulation';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { type Note, NoteSubElement } from '@coderline/alphatab/model/Note';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PickStroke } from '@coderline/alphatab/model/PickStroke';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { type NoteXPosition, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { AugmentationDotGlyph } from '@coderline/alphatab/rendering/glyphs/AugmentationDotGlyph';
import { BeatOnNoteGlyphBase } from '@coderline/alphatab/rendering/glyphs/BeatOnNoteGlyphBase';
import { DeadNoteHeadGlyph } from '@coderline/alphatab/rendering/glyphs/DeadNoteHeadGlyph';
import { DiamondNoteHeadGlyph } from '@coderline/alphatab/rendering/glyphs/DiamondNoteHeadGlyph';
import type { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { GhostNoteContainerGlyph } from '@coderline/alphatab/rendering/glyphs/GhostNoteContainerGlyph';
import type { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import { GlyphGroup } from '@coderline/alphatab/rendering/glyphs/GlyphGroup';
import { GuitarGolpeGlyph } from '@coderline/alphatab/rendering/glyphs/GuitarGolpeGlyph';
import { NoteHeadGlyph, type NoteHeadGlyphBase } from '@coderline/alphatab/rendering/glyphs/NoteHeadGlyph';
import { PercussionNoteHeadGlyph } from '@coderline/alphatab/rendering/glyphs/PercussionNoteHeadGlyph';
import { PickStrokeGlyph } from '@coderline/alphatab/rendering/glyphs/PickStrokeGlyph';
import { PictEdgeOfCymbalGlyph } from '@coderline/alphatab/rendering/glyphs/PictEdgeOfCymbalGlyph';
import { ScoreNoteChordGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreNoteChordGlyph';
import { ScoreRestGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreRestGlyph';
import { ScoreWhammyBarGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreWhammyBarGlyph';
import { SlashNoteHeadGlyph } from '@coderline/alphatab/rendering/glyphs/SlashNoteHeadGlyph';
import { StringNumberContainerGlyph } from '@coderline/alphatab/rendering/glyphs/StringNumberContainerGlyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import type { ScoreBeatContainerGlyph } from '@coderline/alphatab/rendering/ScoreBeatContainerGlyph';
import { AccidentalHelper } from '@coderline/alphatab/rendering/utils/AccidentalHelper';
import { ArticulationMark, ArticulationMarks } from '@coderline/alphatab/rendering/utils/ArticulationMarks';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';
import type { IBoundsLookupWriter } from '@coderline/alphatab/rendering/utils/IBoundsLookupWriter';

/**
 * @internal
 */
export class ScoreBeatGlyph extends BeatOnNoteGlyphBase {
    private _skipPaint: boolean = false;
    private _whammy?: ScoreWhammyBarGlyph;

    public get whammy(): ScoreWhammyBarGlyph | undefined {
        return this._whammy;
    }

    public noteHeads: ScoreNoteChordGlyph | null = null;
    public restGlyph: ScoreRestGlyph | null = null;

    protected override get effectElement() {
        return BeatSubElement.StandardNotationEffects;
    }

    protected override get mainGlyph(): Glyph | null {
        if (this.noteHeads) {
            return this.noteHeads;
        }
        return this.restGlyph;
    }

    public override buildBoundingsLookup(writer: IBoundsLookupWriter, cx: number, cy: number) {
        if (this.noteHeads) {
            this.noteHeads.buildBoundingsLookup(writer, cx + this.x, cy + this.y);
        }
    }

    /** The top of the note heads or the rest, without the whammy helper notes. */
    public getNotesBoundingBoxTop(): number {
        if (this.noteHeads) {
            return this.y + this.noteHeads.getBoundingBoxTop();
        }
        return this.restGlyph ? this.y + this.restGlyph.getBoundingBoxTop() : this.y;
    }

    /** The bottom of the note heads or the rest, without the whammy helper notes. */
    public getNotesBoundingBoxBottom(): number {
        if (this.noteHeads) {
            return this.y + this.noteHeads.getBoundingBoxBottom();
        }
        return this.restGlyph ? this.y + this.restGlyph.getBoundingBoxBottom() : this.y + this.height;
    }

    public override getBoundingBoxTop(): number {
        const y = this.getNotesBoundingBoxTop();
        return this._whammy?.hasBoundingBox ? Math.min(y, this._whammy.getEstimatedBoundingBoxTop()) : y;
    }

    public override getBoundingBoxBottom(): number {
        const y = this.getNotesBoundingBoxBottom();
        return this._whammy?.hasBoundingBox ? Math.max(y, this._whammy.getEstimatedBoundingBoxBottom()) : y;
    }

    public override getLowestNoteY(requestedPosition: NoteYPosition): number {
        // NOTE: slash handled automatically
        return this.noteHeads ? this.noteHeads.getLowestNoteY(requestedPosition) : 0;
    }

    public override getHighestNoteY(requestedPosition: NoteYPosition): number {
        // NOTE: slash handled automatically
        return this.noteHeads ? this.noteHeads.getHighestNoteY(requestedPosition) : 0;
    }

    public override getNoteY(note: Note, requestedPosition: NoteYPosition): number {
        // for slashed beats always lookup first note
        if (note.beat.slashed) {
            note = note.beat.notes[0];
        }
        return this.noteHeads ? this.noteHeads.getNoteY(note, requestedPosition) : 0;
    }

    public override getNoteX(note: Note, requestedPosition: NoteXPosition): number {
        // for slashed beats always lookup first note
        if (note.beat.slashed) {
            note = note.beat.notes[0];
        }
        return this.noteHeads ? this.noteHeads.getNoteX(note, requestedPosition) : 0;
    }

    public override getRestY(requestedPosition: NoteYPosition): number {
        return this.getRestGlyphY(this.restGlyph, requestedPosition);
    }

    private get _hasManualRestPosition(): boolean {
        const beat = this.container.beat;
        return !Number.isNaN(beat.restDisplayTone) && !Number.isNaN(beat.restDisplayOctave);
    }

    private get _isAutomaticRest(): boolean {
        return this.restGlyph !== null && !this._hasManualRestPosition;
    }

    private _isStemUp(): boolean {
        return (this.renderer as ScoreBarRenderer).getBeatDirection(this.container.beat) === BeamDirection.Up;
    }

    /**
     * Reserves the beat for the rests of the other voices at its time. Equal rests at one position are drawn once. A
     * rest without a manual position first moves in whole stave spaces towards the side of its voice until it clears
     * what is reserved already (Behind Bars pp. 36-37: upper-part rests above, lower-part rests below).
     */
    private _placeAmongVoices(): void {
        const beat = this.container.beat;
        // grace notes have the time of the beat they lead to, but their own space before it
        if (beat.isEmpty || beat.graceType !== GraceType.None) {
            return;
        }
        const restGlyph = this.restGlyph;
        if (restGlyph) {
            const collisionHelper = this.renderer.collisionHelper;
            if (!collisionHelper.registerRest(restGlyph)) {
                this._skipPaint = true;
                return;
            }
            if (this._isAutomaticRest) {
                const staveSpace = (this.renderer as ScoreBarRenderer).getScoreHeight(2);
                const voice = beat.voice;
                // without a written direction, the rests of the third voice stay below the first one
                const isUp =
                    this._isStemUp() &&
                    (voice.index !== 2 || voice.bar.voices[0].isEmpty || voice.preferredBeamDirection !== null);
                this.y += collisionHelper.getFreeOffset(
                    beat,
                    restGlyph.getBoundingBoxTop(),
                    restGlyph.getBoundingBoxBottom(),
                    isUp ? -staveSpace : staveSpace
                );
            }
        }
        this._reserveSlot();
    }

    private _addRestLegerLine(): void {
        const restGlyph = this.restGlyph;
        const sr = this.renderer as ScoreBarRenderer;
        if (!restGlyph || sr.drawnLineCount === 0) {
            return;
        }
        const position = sr.getLinePosition(this.y + restGlyph.y);
        // a double whole rest stands between its line and the one above
        const topPosition = this.container.beat.duration === Duration.DoubleWhole ? position - 2 : position;
        if (position % 2 === 0 && (sr.isLedgerPosition(position) || sr.isLedgerPosition(topPosition))) {
            restGlyph.addLegerLine();
        }
    }

    /**
     * Reserves the extent of the notes or the rest with their stem and tuplet. Notes without a stem count with the
     * stem they would have, so that the rests of the other voices keep to their side of the notes.
     */
    private _reserveSlot(): void {
        const sr = this.renderer as ScoreBarRenderer;
        const beat = this.container.beat;
        const stemUp = this._isStemUp();
        let top: number;
        let bottom: number;
        if (this.noteHeads) {
            top = this.getHighestNoteY(stemUp ? NoteYPosition.TopWithStem : NoteYPosition.Top);
            bottom = this.getLowestNoteY(stemUp ? NoteYPosition.Bottom : NoteYPosition.BottomWithStem);
        } else {
            top = this.getNotesBoundingBoxTop();
            bottom = this.getNotesBoundingBoxBottom();
        }
        const beamed = sr.helpers.getBeamingHelperForBeat(beat)!.beats;
        if (this.noteHeads && beamed[beamed.length - 1] !== beat) {
            // the edge at the stems, the inner lines of a beam of 16ths or shorter notes do not count
            const thickness = sr.getScoreHeight(1);
            const beam = stemUp ? top : bottom - thickness;
            sr.collisionHelper.beams.push(beat.displayStart, beat.displayEnd, beam, beam + thickness);
        }
        if (beat.hasTuplet) {
            const tuplet = sr.tupletOffset + sr.tupletSize;
            // over a rest, the tuplet is outside the staff
            if (stemUp) {
                top = (this.restGlyph ? Math.min(top, sr.getScoreY(0)) : top) - tuplet;
            } else {
                const lastLine = sr.getScoreY((sr.bar.staff.standardNotationLineCount - 1) * 2);
                bottom = (this.restGlyph ? Math.max(bottom, lastLine) : bottom) + tuplet;
            }
        }
        this.renderer.collisionHelper.reserveBeatSlot(beat, top, bottom);
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        if (!this._skipPaint) {
            super.paint(cx, cy, canvas);
        }
    }

    public doMultiVoiceLayout(): void {
        if (this._isAutomaticRest) {
            this._placeAmongVoices();
            this._addRestLegerLine();
        }
        this.noteHeads?.doMultiVoiceLayout();
        this._whammy?.doMultiVoiceLayout();

        let w: number = 0;
        const main = this.mainGlyph;
        if (main) {
            main.x = 0;
            w = main.width;
        }
        if (this.glyphs) {
            for (const g of this.glyphs) {
                g.x = w;
                w += g.width;
            }
        }
        this.width = w;
        this.computedWidth = w;

        this._updatePositions();
    }

    public override doLayout(): void {
        this._createGlyphs();
        super.doLayout();
        this._updatePositions();
        // the other rests follow in the multi-voice layout, once all notes and manual rests are reserved
        if (!this._isAutomaticRest) {
            if (this.renderer.bar.isMultiVoice) {
                this._placeAmongVoices();
            }
            this._addRestLegerLine();
        }
    }

    private _updatePositions() {
        if (this.container.beat.isEmpty) {
            this.onTimeX = this.width / 2;
            this.middleX = this.onTimeX;
            this.stemX = this.middleX;
        } else if (this.restGlyph) {
            this.onTimeX = this.restGlyph!.x + this.restGlyph!.width / 2;
            this.middleX = this.onTimeX;
            this.stemX = this.middleX;
        } else if (this.noteHeads) {
            this.onTimeX = this.noteHeads!.x + this.noteHeads!.onTimeX;
            this.middleX = this.noteHeads!.x + this.noteHeads!.width / 2;
            this.stemX = this.noteHeads!.x + this.noteHeads!.stemX;
        }
    }

    private _createGlyphs() {
        if (this.container.beat.isEmpty) {
            return;
        }

        if (!this.container.beat.isRest) {
            this._createNoteGlyphs();
        } else {
            this._createRestGlyphs();
        }
    }

    private _createNoteGlyphs() {
        const sr = this.renderer as ScoreBarRenderer;

        //
        // Note heads
        const noteHeads = new ScoreNoteChordGlyph();
        this.noteHeads = noteHeads;
        noteHeads.beat = this.container.beat;
        let ghost: GhostNoteContainerGlyph | null = null;

        if (this.container.beat.slashed) {
            const steps = sr.heightLineCount - 1;
            const slash = new SlashNoteHeadGlyph(0, sr.getScoreY(steps), this.container.beat);
            slash.colorOverride = ElementStyleHelper.noteColor(
                sr.resources,
                NoteSubElement.StandardNotationNoteHead,
                this.container.beat.notes[0]
            );
            this.noteHeads!.addMainNoteGlyph(slash, this.container.beat.notes[0], steps);
        } else {
            const notes = this.container.beat.notes;
            if (GhostNoteContainerGlyph.hasAnyParenthesis(sr, notes)) {
                ghost = new GhostNoteContainerGlyph(false);
                ghost.renderer = this.renderer;
            }
            this._createArticulationGlyphs(noteHeads);
            for (const note of notes) {
                if (note.isVisible) {
                    this._createNoteGlyph(note);
                    ghost?.addParenthesis(note);
                }
            }
        }

        noteHeads.renderer = this.renderer;
        if (ghost) {
            this.addEffect(ghost);
        }

        //
        // Whammy Bar
        if (this.container.beat.hasWhammyBar) {
            const whammy: ScoreWhammyBarGlyph = new ScoreWhammyBarGlyph(this.container as ScoreBeatContainerGlyph);
            this._whammy = whammy;
            whammy.renderer = this.renderer;
            whammy.createHelperNotes();
            whammy.doLayout();
            this.container.addTie(whammy);
        }
        //
        // Note dots
        if (this.container.beat.dots > 0) {
            for (let i = 0; i < this.container.beat.dots; i++) {
                const group: GlyphGroup = new GlyphGroup(0, 0);
                group.renderer = this.renderer;
                for (const note of this.container.beat.notes) {
                    if (note.isVisible) {
                        const g = this._createBeatDot(sr.getNoteSteps(note), group);
                        g.colorOverride = ElementStyleHelper.noteColor(
                            sr.resources,
                            NoteSubElement.StandardNotationEffects,
                            note
                        );
                    }
                }
                this.addEffect(group);
            }
        }
    }

    private _createRestGlyphs() {
        const sr = this.renderer as ScoreBarRenderer;
        const beat = this.container.beat;
        const lineCount = this.renderer.bar.staff.standardNotationLineCount;

        let steps: number;
        if (this._hasManualRestPosition) {
            // Per-beat override: same step as a note at that pitch. SMuFL rest glyphs use the same
            // baseline convention as note heads, so no further adjustment is applied.
            steps = AccidentalHelper.calculateRestDisplaySteps(sr.bar, beat.restDisplayTone, beat.restDisplayOctave);
        } else {
            // Default placement: centred on the staff. Whole rests sit one line above (per SMuFL/Guitar Pro
            // convention) so their hanging body lines up with where half/shorter rest bodies appear.
            // 1- and 3-line staves keep the whole rest on the default rest line (Guitar Pro convention;
            // see musescore/MuseScore#25279).
            steps = Math.ceil((lineCount - 1) / 2) * 2;
            if (beat.duration === Duration.Whole && lineCount !== 1 && lineCount !== 3) {
                steps -= 2;
            }
        }

        const scale = this.container.scale;
        const restGlyph = new ScoreRestGlyph(0, sr.getScoreY(steps), this.container.beat.duration, scale);
        this.restGlyph = restGlyph;
        restGlyph.beat = this.container.beat;
        restGlyph.renderer = this.renderer;

        //
        // Note dots
        //
        if (this.container.beat.dots > 0) {
            for (let i = 0; i < this.container.beat.dots; i++) {
                const group: GlyphGroup = new GlyphGroup(0, 0);
                group.renderer = this.renderer;
                this._createBeatDot(steps, group);
                this.addEffect(group);
            }
        }
    }

    private _createBeatDot(line: number, group: GlyphGroup) {
        const sr: ScoreBarRenderer = this.renderer as ScoreBarRenderer;
        const g = new AugmentationDotGlyph(0, sr.getScoreY(line), this.container.scale);
        group.addGlyph(g);
        return g;
    }

    private _createNoteHeadGlyph(n: Note): NoteHeadGlyphBase {
        const scale = this.container.scale;

        const style = n.style;
        if (style?.noteHead !== undefined) {
            const noteHead = new NoteHeadGlyph(0, 0, n.beat.duration, scale);
            // NOTE: sizes are not yet perfect
            // will be done in https://github.com/CoderLine/alphaTab/issues/1949
            noteHead.symbol = style!.noteHead!;
            if (style.noteHeadCenterOnStem) {
                noteHead.centerOnStem = true;
            }
            return noteHead;
        }

        // TODO: here we should unify it to one common glyph which knows all sizes.

        if (n.beat.voice.bar.staff.isPercussion) {
            const articulation = PercussionMapper.getArticulation(n);
            if (articulation) {
                return new PercussionNoteHeadGlyph(0, 0, articulation, n.beat.duration, scale);
            }
            Logger.warning('Rendering', `No articulation found for percussion instrument ${n.percussionArticulation}`);
        }

        if (n.isDead) {
            return new DeadNoteHeadGlyph(0, 0, scale);
        }
        if (n.beat.graceType === GraceType.BendGrace) {
            return new NoteHeadGlyph(0, 0, Duration.Quarter, EngravingSettings.GraceScale);
        }
        if (n.harmonicType === HarmonicType.Natural) {
            return new DiamondNoteHeadGlyph(0, 0, n.beat.duration, scale);
        }

        return new NoteHeadGlyph(0, 0, n.beat.duration, scale);
    }

    private _createNoteGlyph(n: Note): void {
        if (n.beat.graceType === GraceType.BendGrace && !n.hasBend) {
            return;
        }
        const sr: ScoreBarRenderer = this.renderer as ScoreBarRenderer;
        const noteHeadGlyph = this._createNoteHeadGlyph(n);
        noteHeadGlyph.colorOverride = ElementStyleHelper.noteColor(
            sr.resources,
            NoteSubElement.StandardNotationNoteHead,
            n
        );

        // calculate y position
        let steps = sr.getNoteSteps(n);

        noteHeadGlyph.y = sr.getScoreY(steps);
        this.noteHeads!.addMainNoteGlyph(noteHeadGlyph, n, steps);

        if (!n.beat.slashed && n.harmonicType !== HarmonicType.None && n.harmonicType !== HarmonicType.Natural) {
            // create harmonic note head.
            const harmonicFret: number = n.displayValue + n.harmonicPitch;
            const harmonicsGlyph = new DiamondNoteHeadGlyph(0, 0, n.beat.duration, this.container.scale);
            harmonicsGlyph.colorOverride = noteHeadGlyph.colorOverride;
            steps = sr.accidentalHelper.getNoteStepsForValue(harmonicFret, false);
            harmonicsGlyph.y = sr.getScoreY(steps);
            this.noteHeads!.addEffectNoteGlyph(harmonicsGlyph, steps);
        }

        // the effect maps are created on first access, only touch them for notes with effects
        const noteHeads = this.noteHeads!;
        const outsideIsBelow = sr.getBeatDirection(this.container.beat) === BeamDirection.Up;

        if (n.showStringNumber && !Number.isNaN(n.string)) {
            const aboveBeatEffects = noteHeads.aboveBeatEffects;
            let container: StringNumberContainerGlyph;
            if (!aboveBeatEffects.has('StringNumber')) {
                container = new StringNumberContainerGlyph(0, 0);
                aboveBeatEffects.set('StringNumber', container);
            } else {
                container = aboveBeatEffects.get('StringNumber')! as StringNumberContainerGlyph;
            }
            container.addString(n.string, n.realValue, n);
        }
        if (n.isPercussion) {
            const articulation = PercussionMapper.getArticulation(n);
            if (articulation && articulation.techniqueSymbolPlacement !== TechniqueSymbolPlacement.Inside) {
                let isBelow: boolean;

                switch (articulation.techniqueSymbolPlacement) {
                    case TechniqueSymbolPlacement.Above:
                        isBelow = false;
                        break;
                    case TechniqueSymbolPlacement.Below:
                        isBelow = true;
                        break;
                    case TechniqueSymbolPlacement.Outside:
                        isBelow = outsideIsBelow;
                        break;
                    default:
                        return;
                }
                const effectContainer = ScoreBeatGlyph._beatEffects(noteHeads, isBelow);

                switch (articulation.techniqueSymbol) {
                    case MusicFontSymbol.PictEdgeOfCymbal:
                        effectContainer.set('PictEdgeOfCymbal', new PictEdgeOfCymbalGlyph(0, 0));
                        break;
                    case MusicFontSymbol.ArticStaccatoAbove:
                        const staccatoKey = ArticulationMark[ArticulationMark.Staccato];
                        if (
                            this._articulationsVisible &&
                            !noteHeads.aboveBeatEffects.has(staccatoKey) &&
                            !noteHeads.belowBeatEffects.has(staccatoKey)
                        ) {
                            effectContainer.set(
                                staccatoKey,
                                ArticulationMarks.createGlyph(ArticulationMark.Staccato, !isBelow)
                            );
                        }
                        break;
                    case MusicFontSymbol.StringsUpBow:
                        effectContainer.set('StringsUpBow', new PickStrokeGlyph(0, 0, PickStroke.Up));
                        break;
                    case MusicFontSymbol.StringsDownBow:
                        effectContainer.set('StringsDownBow', new PickStrokeGlyph(0, 0, PickStroke.Down));
                        break;
                    case MusicFontSymbol.GuitarGolpe:
                        effectContainer.set('GuitarGolpe', new GuitarGolpeGlyph(0, 0, true));
                        break;
                }
            }
        }
    }

    private get _articulationsVisible(): boolean {
        return this.renderer.settings.notation.isNotationElementVisible(NotationElement.EffectArticulations);
    }

    private _createArticulationGlyphs(noteHeads: ScoreNoteChordGlyph) {
        if (!this._articulationsVisible) {
            return;
        }
        const marks = ArticulationMarks.ofBeat(this.container.beat);
        if (marks === 0) {
            return;
        }
        const sr = this.renderer as ScoreBarRenderer;
        const outsideIsBelow = sr.getBeatDirection(this.container.beat) === BeamDirection.Up;
        const effects = ScoreBeatGlyph._beatEffects(noteHeads, outsideIsBelow);
        for (const mark of ArticulationMarks.stackOrder) {
            if (ArticulationMarks.has(marks, mark)) {
                effects.set(ArticulationMark[mark], ArticulationMarks.createGlyph(mark, !outsideIsBelow));
            }
        }
    }

    private static _beatEffects(noteHeads: ScoreNoteChordGlyph, below: boolean): Map<string, EffectGlyph> {
        return below ? noteHeads.belowBeatEffects : noteHeads.aboveBeatEffects;
    }
}

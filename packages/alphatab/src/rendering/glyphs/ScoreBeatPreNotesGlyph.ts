import { AccidentalType } from '@coderline/alphatab/model/AccidentalType';
import { BeatSubElement } from '@coderline/alphatab/model/Beat';
import { BendType } from '@coderline/alphatab/model/BendType';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { type Note, NoteSubElement } from '@coderline/alphatab/model/Note';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { AccidentalGlyph } from '@coderline/alphatab/rendering/glyphs/AccidentalGlyph';
import { AccidentalGroupGlyph } from '@coderline/alphatab/rendering/glyphs/AccidentalGroupGlyph';
import { BeatGlyphBase } from '@coderline/alphatab/rendering/glyphs/BeatGlyphBase';
import { BendNoteHeadGroupGlyph } from '@coderline/alphatab/rendering/glyphs/BendNoteHeadGroupGlyph';
import { FingeringGroupGlyph } from '@coderline/alphatab/rendering/glyphs/FingeringGroupGlyph';
import { GhostNoteContainerGlyph } from '@coderline/alphatab/rendering/glyphs/GhostNoteContainerGlyph';
import { ScoreBrushGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreBrushGlyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 */
export class ScoreBeatPreNotesGlyph extends BeatGlyphBase {
    /**
     * The initial spacing (in stave-spaces) before the first beat of a bar without accidentals.
     * Behind Bars recommends 2.5sp after a clef/key signature (1sp after a barline), but the pre-beat
     * glyphs already have a bit spacing, hence it is a reduced value.
     */
    private static readonly _initialBeatSpacing: number = 0.6;

    private _prebends: BendNoteHeadGroupGlyph | null = null;
    public get prebendNoteHeadOffset(): number {
        return this._prebends ? this._prebends.x + this._prebends.onTimeX : 0;
    }

    protected override get effectElement() {
        return BeatSubElement.StandardNotationEffects;
    }

    public accidentals: AccidentalGroupGlyph | null = null;
    /** The opening parentheses of the beat's ghost notes. */
    public parenthesis: GhostNoteContainerGlyph | null = null;
    /** The fingerings before the beat's notes. */
    public fingering: FingeringGroupGlyph | null = null;

    /** The x of the ghost parentheses or the accidentals, which stand last; the width without either. */
    public override get accidentalsX(): number {
        if (this.parenthesis !== null) {
            return this.parenthesis.x;
        }
        return this.accidentals !== null ? this.accidentals.x : this.width;
    }

    /** The right edge of the accidentals, or of the ghost parentheses without accidentals; the width without either. */
    public override get accidentalsEndX(): number {
        if (this.accidentals !== null) {
            return this.accidentals.x + this.accidentals.width;
        }
        return this.parenthesis !== null ? this.parenthesis.x + this.parenthesis.width : this.width;
    }

    public doMultiVoiceLayout() {
        this._prebends?.doMultiVoiceLayout();
    }

    public override doLayout(): void {
        this.beginPlacement();
        if (!this.container.beat.isRest) {
            this._createGlyphs();
        } else if (this.container.beat.index === 0 && !this.container.beat.isEmpty) {
            // rests need the same initial spacing as notes (empty beats show no rest)
            this.placeSpacing(ScoreBeatPreNotesGlyph._initialBeatSpacing * this.renderer.smuflMetrics.oneStaffSpace);
        }
    }

    private _createGlyphs() {
        let accidentals: AccidentalGroupGlyph | null = null;

        let fingering: FingeringGroupGlyph | null = null;

        let ghost: GhostNoteContainerGlyph | null = null;
        if (GhostNoteContainerGlyph.hasAnyParenthesis(this.renderer, this.container.beat.notes)) {
            ghost = new GhostNoteContainerGlyph(true);
            ghost.renderer = this.renderer;
        }

        let preBends: BendNoteHeadGroupGlyph | null = null;

        let hasSimpleSlideIn = false;

        for (const note of this.container.beat.notes) {
            const color = ElementStyleHelper.noteColor(
                this.renderer.resources,
                NoteSubElement.StandardNotationEffects,
                note
            );
            if (note.isVisible) {
                if (note.hasBend) {
                    switch (note.bendType) {
                        case BendType.PrebendBend:
                        case BendType.Prebend:
                        case BendType.PrebendRelease:
                            if (!preBends) {
                                preBends = new BendNoteHeadGroupGlyph(this.container.beat, true);
                                preBends.renderer = this.renderer;
                            }
                            preBends.addGlyph(note.displayValue - ((note.bendPoints![0].value / 2) | 0), false, color);
                            break;
                    }
                } else if (note.beat.hasWhammyBar) {
                    switch (note.beat.whammyBarType) {
                        case WhammyType.PrediveDive:
                        case WhammyType.Predive:
                            if (!preBends) {
                                preBends = new BendNoteHeadGroupGlyph(this.container.beat, true);
                                preBends.renderer = this.renderer;
                            }
                            preBends.addGlyph(
                                note.displayValue - ((note.beat.whammyBarPoints![0].value / 2) | 0),
                                false,
                                color
                            );
                            break;
                    }
                }
                accidentals = this._createAccidentalGlyph(note, accidentals);
                ghost?.addParenthesis(note);
                if (!fingering && FingeringGroupGlyph.hasFingers(this.renderer.settings, note)) {
                    fingering = new FingeringGroupGlyph();
                    fingering.renderer = this.renderer;
                }
                fingering?.addFingers(note);

                switch (note.slideInType) {
                    case SlideInType.IntoFromBelow:
                    case SlideInType.IntoFromAbove:
                        hasSimpleSlideIn = true;
                        break;
                }
            }
        }

        if (hasSimpleSlideIn) {
            this.placeSpacing(this.renderer.smuflMetrics.simpleSlideWidth * this.container.scale);
        }

        this._prebends = preBends;
        if (preBends) {
            this.placeEffect(preBends);
            this.placeSpacing(this.renderer.smuflMetrics.preNoteEffectPadding * this.container.scale);
        }
        if (this.container.beat.brushType !== BrushType.None) {
            this.placeEffect(new ScoreBrushGlyph(this.container.beat));
            this.placeSpacing(this.renderer.smuflMetrics.preNoteEffectPadding * this.container.scale);
        }
        if (fingering) {
            if (!this.isEmpty) {
                this.placeSpacing(this.renderer.smuflMetrics.preNoteEffectPadding * this.container.scale);
            }

            this.placeEffect(fingering);
            this.placeSpacing(this.renderer.smuflMetrics.preNoteEffectPadding * this.container.scale);
        }

        this.parenthesis = ghost;
        this.fingering = fingering;
        if (ghost) {
            this.placeEffect(ghost);
        }

        // Behind bars:
        // - if no accidental 2.5sp initial spacing (handled here)
        // - if 1 accidental 1.5sp initial spacing (handled in the accidental glyph)
        // - if more accidentals 1sp initial spacing (handled in the accidental glyph)
        // the pre-beat glyphs already have a bit spacing, hence we have reduced values here

        if (this.container.beat.index === 0) {
            if (!accidentals) {
                this.placeSpacing(
                    ScoreBeatPreNotesGlyph._initialBeatSpacing * this.renderer.smuflMetrics.oneStaffSpace
                );
            } else {
                accidentals.applyInitialNotePadding = true;
            }
        }

        if (accidentals) {
            this.accidentals = accidentals;
            this.placeNormal(accidentals);
            this.placeSpacing(this.renderer.smuflMetrics.preNoteEffectPadding * this.container.scale);
        }
    }

    /**
     * Adds the accidentals of the note to the given group, creating the group for the first one.
     * @returns the group, `null` if it was not created yet
     */
    private _createAccidentalGlyph(n: Note, accidentals: AccidentalGroupGlyph | null): AccidentalGroupGlyph | null {
        const sr: ScoreBarRenderer = this.renderer as ScoreBarRenderer;
        let accidental: AccidentalType = sr.accidentalHelper.applyAccidental(n);
        let noteSteps: number = sr.getNoteSteps(n);
        const color = ElementStyleHelper.noteColor(sr.resources, NoteSubElement.StandardNotationAccidentals, n);
        const scale = this.container.scale;
        if (accidental !== AccidentalType.None) {
            const g = new AccidentalGlyph(0, sr.getScoreY(noteSteps), accidental, scale);
            g.colorOverride = color;
            g.renderer = this.renderer;
            accidentals = this._addAccidental(accidentals, g);
        }
        if (n.harmonicType !== HarmonicType.None && n.harmonicType !== HarmonicType.Natural) {
            const harmonicFret: number = n.displayValue + n.harmonicPitch;
            accidental = sr.accidentalHelper.applyAccidentalForValue(n.beat, harmonicFret, false, false);
            noteSteps = sr.accidentalHelper.getNoteStepsForValue(harmonicFret, false);
            const g = new AccidentalGlyph(0, sr.getScoreY(noteSteps), accidental, scale);
            g.colorOverride = color;
            g.renderer = this.renderer;
            accidentals = this._addAccidental(accidentals, g);
        }
        return accidentals;
    }

    private _addAccidental(accidentals: AccidentalGroupGlyph | null, g: AccidentalGlyph): AccidentalGroupGlyph {
        if (!accidentals) {
            accidentals = new AccidentalGroupGlyph();
            accidentals.renderer = this.renderer;
        }
        accidentals.addGlyph(g);
        return accidentals;
    }
}

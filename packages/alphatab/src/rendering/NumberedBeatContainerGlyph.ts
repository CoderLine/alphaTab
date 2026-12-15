import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Note } from '@coderline/alphatab/model/Note';
import { NumberedTieGlyph } from '@coderline/alphatab/rendering//glyphs/NumberedTieGlyph';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { NumberedBeatGlyph, NumberedBeatPreNotesGlyph } from '@coderline/alphatab/rendering/glyphs/NumberedBeatGlyph';
import {
    type INumberedBeatDashGlyph,
    type NumberedDashBeatContainerGlyph,
    NumberedNoteBeatContainerGlyphBase
} from '@coderline/alphatab/rendering/glyphs/NumberedDashBeatContainerGlyph';
import { NumberedSlurGlyph } from '@coderline/alphatab/rendering/glyphs/NumberedSlurGlyph';
import type { TieGlyph } from '@coderline/alphatab/rendering/glyphs/TieGlyph';
import type { NumberedBarRenderer } from '@coderline/alphatab/rendering/NumberedBarRenderer';

/**
 * @internal
 */
export class NumberedBeatContainerGlyph extends BeatContainerGlyph {
    private _slurs: Map<string, TieGlyph> = new Map<string, TieGlyph>();
    private _effectSlurs: NumberedSlurGlyph[] = [];
    private _dashes?: INumberedBeatDashGlyph[];

    public hasAdditionalNumbers = false;
    public *iterateAdditionalNumbers() {
        const dashes = this._dashes;
        if (!dashes) {
            return;
        }
        for (const d of dashes) {
            if (d instanceof NumberedNoteBeatContainerGlyphBase) {
                yield d as NumberedNoteBeatContainerGlyphBase;
            }
        }
    }

    public constructor(beat: Beat) {
        super(beat);
        this.preNotes = new NumberedBeatPreNotesGlyph();
        this.onNotes = new NumberedBeatGlyph();
    }

    public addDash(dash: NumberedDashBeatContainerGlyph) {
        let dashes = this._dashes;
        if (!dashes) {
            dashes = [];
            this._dashes = dashes;
        }
        dashes.push(dash);
    }

    public addNotes(dash: NumberedNoteBeatContainerGlyphBase) {
        let dashes = this._dashes;
        if (!dashes) {
            dashes = [];
            this._dashes = dashes;
        }
        dashes.push(dash);
        this.hasAdditionalNumbers = true;
    }

    /**
     * The height of the duration underlines below the numbers of this beat.
     */
    public underlinesHeight: number = 0;

    /**
     * The beat that follows this one in its beam group, rests included; null for the last beat of the group.
     */
    public nextInGroup: NumberedBeatContainerGlyph | null = null;

    public override doLayout(): void {
        this._slurs.clear();
        this._effectSlurs = [];
        const onNotes = this.onNotes as NumberedBeatGlyph;
        onNotes.renderer = this.renderer;
        onNotes.container = this;
        onNotes.prepareNotes();
        super.doLayout();
    }

    /**
     * Moves the numbers with their accidentals and dots to the current slots of the renderer;
     * the horizontal layout stays as it is.
     */
    public updateVerticalPositions(): void {
        (this.onNotes as NumberedBeatGlyph).updateVerticalPositions();
        this.invalidateNoteExtent();
    }

    protected override getBoundsVisualWidth(visualX: number, width: number): number {
        // extend bounds to include dashes
        const dashes = this._dashes;
        if (dashes) {
            const lastDash = dashes[dashes.length - 1];
            return lastDash.x + lastDash.contentWidth - visualX;
        }
        return width;
    }

    protected override getBoundsRealWidth(realX: number, width: number): number {
        const dashes = this._dashes;
        if (dashes) {
            const lastDash = dashes[dashes.length - 1];
            return lastDash.x + lastDash.width - realX;
        }
        return width;
    }

    protected override createTies(n: Note): void {
        // create a tie if any effect requires it
        if (!n.isVisible) {
            return;
        }

        const renderer = this.renderer as NumberedBarRenderer;
        if (n.isTieOrigin && n.tieDestination!.isVisible && renderer.isNoteDisplayed(n)) {
            const tie = new NumberedTieGlyph(`numbered.tie.${n.id}`, n, n.tieDestination!, false);
            this.addTie(tie);
        }
        if (n.isTieDestination && renderer.isNoteDisplayed(n.tieOrigin!)) {
            const tie = new NumberedTieGlyph(`numbered.tie.${n.tieOrigin!.id}`, n.tieOrigin!, n, true);
            this.addTie(tie);
        }
        if (
            n.isLeftHandTapped &&
            !n.isHammerPullDestination &&
            !this._slurs.has(`numbered.tie.leftHandTap.${n.beat.id}`)
        ) {
            const tapSlur = new NumberedTieGlyph(`numbered.tie.leftHandTap.${n.beat.id}`, n, n, false);
            this.addTie(tapSlur);
            this._slurs.set(tapSlur.slurEffectId, tapSlur);
        }
        // a slur connects beats: whichever of their notes carry it, it runs above the top numbers
        if (n.isSlurOrigin && n.slurDestination!.isVisible) {
            this._addSlur('slur', n.beat, n.slurDestination!.beat, false);
        }
        if (n.isSlurDestination && n.slurOrigin!.isVisible) {
            this._addSlur('slur', n.slurOrigin!.beat, n.beat, true);
        }
        const beat = n.beat;
        if (beat.isLegatoOrigin && !beat.isLegatoDestination && beat.nextBeat) {
            let destination = beat.nextBeat;
            while (destination.isLegatoOrigin && destination.nextBeat) {
                destination = destination.nextBeat;
            }
            this._addSlur('legato', beat, destination, false);
        } else if (beat.isLegatoDestination && !beat.isLegatoOrigin) {
            let origin = beat.previousBeat!;
            while (origin.isLegatoDestination) {
                origin = origin.previousBeat!;
            }
            this._addSlur('legato', origin, beat, true);
        }
        // start effect slur on first beat
        if (n.isEffectSlurOrigin && n.effectSlurDestination) {
            let expanded: boolean = false;
            for (const slur of this._effectSlurs) {
                if (slur.tryExpand(n, n.effectSlurDestination, false, false)) {
                    expanded = true;
                    break;
                }
            }

            if (!expanded) {
                const effectSlur = new NumberedSlurGlyph(
                    `numbered.slur.effect.${n.beat.id}`,
                    n,
                    n.effectSlurDestination,
                    false,
                    false
                );
                this._effectSlurs.push(effectSlur);
                this.addTie(effectSlur);
            }
        }

        // end effect slur on last beat
        if (n.isEffectSlurDestination && n.effectSlurOrigin) {
            let expanded: boolean = false;
            for (const slur of this._effectSlurs) {
                if (slur.tryExpand(n.effectSlurOrigin, n, false, true)) {
                    expanded = true;
                    break;
                }
            }
            if (!expanded) {
                const effectSlur = new NumberedSlurGlyph(
                    `numbered.slur.effect.${n.effectSlurOrigin.beat.id}`,
                    n.effectSlurOrigin,
                    n,
                    false,
                    true
                );
                this._effectSlurs.push(effectSlur);
                this.addTie(effectSlur);
            }
        }
    }

    /**
     * Adds the slur between two beats once, however many of their notes the slur connects: it runs above the
     * top numbers of both beats.
     */
    private _addSlur(kind: string, startBeat: Beat, endBeat: Beat, forEnd: boolean): void {
        const id = `numbered.${kind}.${startBeat.id}.${endBeat.id}`;
        if (this._slurs.has(id)) {
            return;
        }
        const renderer = this.renderer as NumberedBarRenderer;
        const startNote = renderer.getTopDisplayedNote(startBeat);
        const endNote = renderer.getTopDisplayedNote(endBeat);
        if (!startNote || !endNote) {
            return;
        }
        const slur = new NumberedSlurGlyph(id, startNote, endNote, false, forEnd);
        this._slurs.set(id, slur);
        this.addTie(slur);
    }
}

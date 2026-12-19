import { BeatSubElement } from '@coderline/alphatab/model/Beat';
import { BeatSize } from '@coderline/alphatab/model/BeatSize';
import { Duration } from '@coderline/alphatab/model/Duration';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { type Note, NoteSubElement } from '@coderline/alphatab/model/Note';
import { TabRhythmMode } from '@coderline/alphatab/NotationSettings';
import { NoteXPosition, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { AugmentationDotGlyph } from '@coderline/alphatab/rendering/glyphs/AugmentationDotGlyph';
import { BeatOnNoteGlyphBase } from '@coderline/alphatab/rendering/glyphs/BeatOnNoteGlyphBase';
import type { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import { NoteNumberGlyph } from '@coderline/alphatab/rendering/glyphs/NoteNumberGlyph';
import { SlashNoteHeadGlyph } from '@coderline/alphatab/rendering/glyphs/SlashNoteHeadGlyph';
import { TabNoteChordGlyph } from '@coderline/alphatab/rendering/glyphs/TabNoteChordGlyph';
import { TabRestGlyph } from '@coderline/alphatab/rendering/glyphs/TabRestGlyph';
import { TremoloPickingGlyph } from '@coderline/alphatab/rendering/glyphs/TremoloPickingGlyph';
import type { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';
import { BeamingHelper } from '@coderline/alphatab/rendering/utils/BeamingHelper';
import type { IBoundsLookupWriter } from '@coderline/alphatab/rendering/utils/IBoundsLookupWriter';
import { TabFingering } from '@coderline/alphatab/rendering/utils/TabFingering';

/**
 * @internal
 */
export class TabBeatGlyph extends BeatOnNoteGlyphBase {
    public slash: SlashNoteHeadGlyph | null = null;
    public noteNumbers: TabNoteChordGlyph | null = null;
    public restGlyph: TabRestGlyph | null = null;

    protected override get mainGlyph(): Glyph | null {
        if (this.slash) {
            return this.slash;
        }
        if (this.noteNumbers) {
            return this.noteNumbers;
        }
        return this.restGlyph;
    }

    protected override get effectElement() {
        return BeatSubElement.GuitarTabEffects;
    }

    public override getNoteX(note: Note, requestedPosition: NoteXPosition): number {
        if (this.slash) {
            let pos = this.slash.x;
            switch (requestedPosition) {
                case NoteXPosition.Left:
                    break;
                case NoteXPosition.Center:
                    pos += this.slash.width / 2;
                    break;
                case NoteXPosition.Right:
                    pos += this.slash.width;
                    break;
            }
            return pos;
        }
        return this.noteNumbers ? this.noteNumbers.getNoteX(note, requestedPosition) : 0;
    }

    public override getNoteY(note: Note, requestedPosition: NoteYPosition): number {
        if (TabBeatGlyph._isStemEnd(requestedPosition)) {
            return this._getStemEndY(requestedPosition);
        }
        if (this.slash) {
            return this.slash.getNoteHeadY(this.renderer.smuflMetrics, requestedPosition);
        }
        return this.noteNumbers ? this.noteNumbers.getNoteY(note, requestedPosition) : 0;
    }

    private static _isStemEnd(requestedPosition: NoteYPosition): boolean {
        return requestedPosition === NoteYPosition.TopWithStem || requestedPosition === NoteYPosition.BottomWithStem;
    }

    /**
     * Stems end in the rhythm area above or below the staff, independent of the notes.
     */
    private _getStemEndY(requestedPosition: NoteYPosition): number {
        const rhythmHeight = this.renderer.settings.notation.rhythmHeight;
        const tremoloHeight = this._calculateTremoloHeightForStem();
        return requestedPosition === NoteYPosition.TopWithStem
            ? -rhythmHeight - tremoloHeight
            : this.renderer.height + rhythmHeight + tremoloHeight;
    }

    private _calculateTremoloHeightForStem(): number {
        const beat = this.container.beat;
        if (!beat.isTremolo) {
            return 0;
        }
        if (beat.duration <= Duration.Quarter) {
            return 0;
        }
        const symbol = TremoloPickingGlyph._getSymbol(beat.tremoloPicking!);
        const smufl = this.renderer.smuflMetrics;
        return smufl.glyphHeights.has(symbol) ? smufl.glyphHeights.get(symbol)! : 0;
    }

    public override getRestY(requestedPosition: NoteYPosition): number {
        return this.getRestGlyphY(this.restGlyph, requestedPosition);
    }

    public override getLowestNoteY(requestedPosition: NoteYPosition): number {
        if (TabBeatGlyph._isStemEnd(requestedPosition)) {
            return this._getStemEndY(requestedPosition);
        }
        if (this.slash) {
            return this.slash.getNoteHeadY(this.renderer.smuflMetrics, requestedPosition);
        }
        return this.noteNumbers ? this.noteNumbers.getLowestNoteY(requestedPosition) : 0;
    }

    public override getHighestNoteY(requestedPosition: NoteYPosition): number {
        if (TabBeatGlyph._isStemEnd(requestedPosition)) {
            return this._getStemEndY(requestedPosition);
        }
        if (this.slash) {
            return this.slash.getNoteHeadY(this.renderer.smuflMetrics, requestedPosition);
        }
        return this.noteNumbers ? this.noteNumbers.getHighestNoteY(requestedPosition) : 0;
    }

    public override buildBoundingsLookup(writer: IBoundsLookupWriter, cx: number, cy: number) {
        if (this.noteNumbers) {
            this.noteNumbers.buildBoundingsLookup(writer, cx + this.x, cy + this.y);
        }
    }

    public override doLayout(): void {
        const tabRenderer: TabBarRenderer = this.renderer as TabBarRenderer;

        let tremoloGlyph: Glyph | null = null;
        if (!this.container.beat.isRest) {
            //
            // Note numbers
            const beat = this.container.beat;
            const isSmall: boolean =
                beat.size === BeatSize.Cue ||
                (beat.size === BeatSize.Auto &&
                    beat.graceType !== GraceType.None &&
                    this.renderer.settings.notation.smallGraceTabNotes);

            if (this.container.beat.slashed) {
                const line = Math.floor((this.renderer.bar.staff.tuning.length - 1) / 2);
                const slashY = tabRenderer.getLineY(line);
                const slashNoteHead = new SlashNoteHeadGlyph(0, slashY, this.container.beat);
                slashNoteHead.noteHeadElement = NoteSubElement.GuitarTabFretNumber;
                slashNoteHead.effectElement = BeatSubElement.GuitarTabEffects;
                this.slash = slashNoteHead;
                slashNoteHead.beat = this.container.beat;
                slashNoteHead.renderer = this.renderer;
            } else {
                const tabNoteNumbers = new TabNoteChordGlyph(0, 0, isSmall);
                this.noteNumbers = tabNoteNumbers;
                tabNoteNumbers.beat = this.container.beat;
                tabNoteNumbers.renderer = this.renderer;
                for (const note of this.container.beat.notes) {
                    // pitched notes without tab position (e.g. string annotations) have no fret to show
                    if (note.isVisible && (note.isStringed || note.isPercussion)) {
                        const noteNumberGlyph = new NoteNumberGlyph(0, 0, note);
                        noteNumberGlyph.renderer = this.renderer;
                        tabNoteNumbers.addNoteGlyph(noteNumberGlyph);
                    }
                }
                TabFingering.assign(tabRenderer, tabNoteNumbers.noteGlyphs);
                for (let i = 0; i < tabNoteNumbers.noteGlyphs.length; i++) {
                    const noteNumberGlyph = tabNoteNumbers.noteGlyphs[i];
                    this._layoutNoteGlyph(noteNumberGlyph);
                }
                tabNoteNumbers.updateStringRange();
            }

            //
            // Tremolo Picking
            if (this.container.beat.isTremolo) {
                const beatEffects = this.container.beat.slashed
                    ? this.slash!.beatEffects
                    : this.noteNumbers!.beatEffects;
                if (!beatEffects.has('tremolo')) {
                    const glyph = new TremoloPickingGlyph(0, 0, this.container.beat.tremoloPicking!);
                    glyph.offsetY = this.renderer.smuflMetrics.glyphTop.get(glyph.symbol)!;
                    beatEffects.set('tremolo', glyph);
                    tremoloGlyph = glyph;
                }
            }

            //
            // Note dots
            //
            if (this.container.beat.dots > 0 && tabRenderer.rhythmMode !== TabRhythmMode.Hidden) {
                // the dots sit at the tip of a flag, or on top of the beams of the beat like a further beam would
                const smufl = this.renderer.smuflMetrics;
                const stemEndY = this._getStemEndY(NoteYPosition.BottomWithStem);
                const dotsBottomY = tabRenderer.hasFlag(beat)
                    ? stemEndY + smufl.stemFlagOffsets.get(beat.duration)!
                    : stemEndY -
                      tabRenderer.getBeamsHeightForCount(ModelUtils.getIndex(beat.duration) - 2, this.container.scale);
                const y: number = dotsBottomY + smufl.glyphBottom.get(MusicFontSymbol.AugmentationDot)!;

                for (let i = 0; i < this.container.beat.dots; i++) {
                    this.addEffect(new AugmentationDotGlyph(0, y, this.container.scale));
                }
            }
        } else {
            const line = Math.floor((this.renderer.bar.staff.tuning.length - 1) / 2);
            const y: number = tabRenderer.getLineY(line);
            const restGlyph = new TabRestGlyph(
                0,
                y,
                tabRenderer.showRests,
                this.container.beat.duration,
                this.container.scale
            );
            this.restGlyph = restGlyph;
            restGlyph.beat = this.container.beat;
            restGlyph.renderer = this.renderer;
            //
            // Note dots
            //
            if (this.container.beat.dots > 0 && tabRenderer.showRests) {
                for (let i = 0; i < this.container.beat.dots; i++) {
                    this.addEffect(new AugmentationDotGlyph(0, y, this.container.scale));
                }
            }
        }
        // left to right layout
        if (this.isEmpty) {
            return;
        }
        super.doLayout();
        if (this.container.beat.isEmpty) {
            this.onTimeX = this.width / 2;
        } else if (this.restGlyph) {
            this.onTimeX = this.restGlyph!.x + this.restGlyph!.width / 2;
        } else if (this.noteNumbers) {
            this.onTimeX = this.noteNumbers!.x + this.noteNumbers!.noteStringWidth / 2;
        } else if (this.slash) {
            this.onTimeX = this.slash!.x + this.slash!.width / 2;
        }
        this.middleX = this.onTimeX;
        // slashes attach the stem like regular note heads (SMuFL stem anchor)
        this.stemX = this.slash ? this.slash.x + this.slash.stemX : this.middleX;

        if (this.slash && this.renderer.drawsRhythm) {
            // reserve the slash area so stems are not painted through it
            this.renderer.collisionHelper.reserveBeatSlot(
                this.container.beat,
                this.slash.getNoteHeadY(this.renderer.smuflMetrics, NoteYPosition.Top),
                this.slash.getNoteHeadY(this.renderer.smuflMetrics, NoteYPosition.Bottom)
            );
        }

        // effects like tremolos sit on the (potentially hidden) stem
        const effectX = BeamingHelper.beatHasStem(this.container.beat) ? this.stemX : this.onTimeX;
        if (tremoloGlyph) {
            tremoloGlyph.x = effectX;
        }
    }

    private _layoutNoteGlyph(noteNumberGlyph: NoteNumberGlyph): void {
        const tr: TabBarRenderer = this.renderer as TabBarRenderer;
        const l: number = this.renderer.bar.staff.tuning.length - noteNumberGlyph.displayString;
        noteNumberGlyph.y = tr.getLineY(l);
        noteNumberGlyph.doLayout();
        if (tr.drawsRhythm) {
            tr.collisionHelper.reserveBeatSlot(
                this.container.beat,
                noteNumberGlyph.getBoundingBoxTop(),
                noteNumberGlyph.getBoundingBoxBottom()
            );
        }

        // minString/maxString track the topmost/bottommost used line (not the string number)
        const minString = tr.minString;
        const maxString = tr.maxString;
        if (Number.isNaN(minString) || l < minString) {
            tr.minString = l;
        }
        if (Number.isNaN(maxString) || l > maxString) {
            tr.maxString = l;
        }
    }
}

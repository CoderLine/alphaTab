import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Note } from '@coderline/alphatab/model/Note';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import type { NoteBox } from '@coderline/alphatab/rendering/bows/Bow';
import { BowDirection } from '@coderline/alphatab/rendering/bows/BowDirection';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { TabBeatGlyph } from '@coderline/alphatab/rendering/glyphs/TabBeatGlyph';
import { TabBeatPreNotesGlyph } from '@coderline/alphatab/rendering/glyphs/TabBeatPreNotesGlyph';
import { TabBendGlyph } from '@coderline/alphatab/rendering/glyphs/TabBendGlyph';
import { TabSlideLineGlyph } from '@coderline/alphatab/rendering/glyphs/TabSlideLineGlyph';
import type { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';
import type { BeamingHelper } from '@coderline/alphatab/rendering/utils/BeamingHelper';

/**
 * @internal
 */
export class TabBeatContainerGlyph extends BeatContainerGlyph {
    private _bend: TabBendGlyph | null = null;

    public constructor(beat: Beat) {
        super(beat);
        this.preNotes = new TabBeatPreNotesGlyph();
        this.onNotes = new TabBeatGlyph();
    }

    public override tieUp(note: Note): boolean {
        return BowDirection.tabUp(note, this.renderer as TabBarRenderer);
    }

    /**
     * The note's own fret number, at least the font's height, or where a drawn number would be at a note whose
     * number is not drawn, widened by 0.2 staff spaces; the same for ties and effect slurs, also where numbers of
     * other strings lie beyond it.
     */
    public override noteBox(note: Note, box: NoteBox): void {
        const on = this.onNotes as TabBeatGlyph;
        const chord = on.noteNumbers;
        const n = chord !== null && on.slash === null ? chord.getNoteGlyph(note) : null;
        if (n === null) {
            super.noteBox(note, box);
        } else {
            const left = chord!.x + n.x;
            const y = this.y + on.y + chord!.y + n.y;
            // fret numbers are painted centred in the column of the chord
            box.place(left, left + n.noteStringWidth / 2, left + chord!.width, y, n.height, Number.NaN);
        }
        const gap = 0.2 * this.renderer.smuflMetrics.oneStaffSpace;
        const half = this.renderer.resources.tablatureFont.size / 2;
        box.top = Math.min(box.top, box.centreY - half) - gap;
        box.bottom = Math.max(box.bottom, box.centreY + half) + gap;
    }

    /** Tab draws effect slurs only, one per side of the strings. */
    protected override createBeatTies(): void {
        super.createBeatTies();
        this.createSlurs(true, false);
    }

    protected override sharesEffectSlur(a: Note, b: Note): boolean {
        return this.tieUp(a) === this.tieUp(b);
    }

    /** On the side of the upper strings the higher string lies beyond, on the other side the lower one. */
    protected override isBeyond(a: Note, b: Note): boolean {
        const renderer = this.renderer as TabBarRenderer;
        const d = renderer.getDisplayString(a) - renderer.getDisplayString(b);
        return this.tieUp(a) ? d > 0 : d < 0;
    }

    /** The note on the top string (`up`) or on the bottom string. */
    public override outerNote(up: boolean): Note | null {
        const chord = (this.onNotes as TabBeatGlyph).noteNumbers;
        if (chord === null) {
            return null;
        }
        return up ? chord.maxStringNote : chord.minStringNote;
    }

    protected override drawBeamHelperAsFlags(helper: BeamingHelper): boolean {
        return helper.hasFlag((this.renderer as TabBarRenderer).drawBeamHelperAsFlags(helper), this.beat);
    }

    public override doLayout(): void {
        super.doLayout();
        if (this._bend) {
            this._bend.renderer = this.renderer;
            this._bend.doLayout();
            this.updateWidth();
        }
    }

    /** The bends of the tablature take the place of the ties. */
    protected override drawsTie(origin: Note): boolean {
        return !origin.hasBend && super.drawsTie(origin);
    }

    /**
     * Ties are drawn where tied notes are shown, on the primary staff of the cascade; tap arcs and the arcs of
     * effect slurs without a note to connect to always.
     */
    protected override createTies(n: Note): void {
        if (!n.isVisible) {
            return;
        }
        if ((this.renderer as TabBarRenderer).showTiedNotes) {
            this.createNoteTies(n);
        }
        this.addTap(n);
        this.addUnconnected(n);
        if (n.slideInType !== SlideInType.None || n.slideOutType !== SlideOutType.None) {
            const l: TabSlideLineGlyph = new TabSlideLineGlyph(n.slideInType, n.effectiveSlideOutType, n, this);
            this.addTie(l);
        }
        if (n.hasBend) {
            if (!this._bend) {
                const bend = new TabBendGlyph();
                this._bend = bend;
                bend.renderer = this.renderer;
                this.addTie(bend);
            }
            this._bend.addBends(n);
        }
    }
}

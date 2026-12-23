import type { Beat } from '@coderline/alphatab/model/Beat';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Note } from '@coderline/alphatab/model/Note';
import type { NoteBox } from '@coderline/alphatab/rendering/bows/Bow';
import { BowEnds } from '@coderline/alphatab/rendering/bows/BowEnds';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { FlagGlyph } from '@coderline/alphatab/rendering/glyphs/FlagGlyph';
import { SlashBeatGlyph } from '@coderline/alphatab/rendering/glyphs/SlashBeatGlyph';
import { SlashBeatPreNotesGlyph } from '@coderline/alphatab/rendering/glyphs/SlashBeatPreNotesGlyph';
import type { SlashBarRenderer } from '@coderline/alphatab/rendering/SlashBarRenderer';

/**
 * @internal
 */
export class SlashBeatContainerGlyph extends BeatContainerGlyph {
    public constructor(beat: Beat) {
        super(beat);
        this.preNotes = new SlashBeatPreNotesGlyph();
        this.onNotes = new SlashBeatGlyph();
    }

    public override doLayout(): void {
        // make space for flag
        const sr = this.renderer as SlashBarRenderer;
        const beat = this.beat;
        const isGrace = beat.graceType !== GraceType.None;
        const scale = this.scale;
        if (sr.hasFlag(beat)) {
            const direction = sr.getBeatDirection(beat);
            const symbol = FlagGlyph.getSymbol(beat.duration, direction);
            const flagWidth = sr.smuflMetrics.glyphWidths.get(symbol)! * scale;
            this._flagStretch = flagWidth;
        } else if (isGrace) {
            // always use flag size as spacing on grace notes
            this._flagStretch = sr.smuflMetrics.glyphWidths.get(MusicFontSymbol.Flag8thUp)! * scale;
        }

        super.doLayout();
    }

    private _flagStretch = 0;

    /** One tie per beat, below the slash, from the slash's right edge to the centre of the next. */
    protected override createTies(n: Note): void {
        if (n.isVisible && this.bowsOrNull === null && this.endedBowsOrNull === null) {
            this.createNoteTies(n);
        }
    }

    /** The staff shows the slashes of the first voice only. */
    protected override showsNote(note: Note): boolean {
        return super.showsNote(note) && note.beat.voice.index === 0;
    }

    /** A tie leaves the slash at its right edge. */
    protected override clearTieX(
        box: NoteBox,
        _y: number,
        _up: boolean,
        _inner: boolean,
        toward: number,
        x: number
    ): number {
        return toward > 0 ? BowEnds.beyond(x, box.right, toward) : x;
    }

    protected override get postBeatStretch(): number {
        return super.postBeatStretch + this._flagStretch;
    }

    /** A grace beat drawn without a flag has the width of one as its room, see {@link postBeatStretch}. */
    protected override get graceRoom(): number {
        const sr = this.renderer as SlashBarRenderer;
        return sr.hasFlag(this.beat) && sr.drawsStem(this.beat) ? super.graceRoom : 0;
    }

    protected override updateWidth(): void {
        super.updateWidth();
        this.width += this._flagStretch;
    }
}

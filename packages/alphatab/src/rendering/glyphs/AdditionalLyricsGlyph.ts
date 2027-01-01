import type { Beat } from '@coderline/alphatab/model/Beat';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import type { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { LyricsGlyph } from '@coderline/alphatab/rendering/glyphs/LyricsGlyph';

/**
 * The syllables at one beat of a staff that is not displayed, placed by the time of the beat.
 * @remarks
 * Grace notes have the time of their main note. The glyph of the first one draws the syllables of the whole group as
 * one text.
 * @internal
 */
export class AdditionalLyricsGlyph extends LyricsGlyph {
    public override doLayout(): void {
        super.doLayout();
        // does not depend on the notes, so the spacing rods can already consider it
        this.heldOffset = -this._halfNotehead(this.renderer);
    }

    /** There is no notehead: held syllables and their lines start and end where a quarter note would. */
    protected override beatX(renderer: BarRendererBase, beat: Beat, position: BeatXPosition): number {
        const halfNotehead = this._halfNotehead(renderer);
        return this.anchorX(renderer, beat) + (position === BeatXPosition.PostNotes ? halfNotehead : -halfNotehead);
    }

    private _halfNotehead(renderer: BarRendererBase): number {
        return renderer.smuflMetrics.glyphWidths.get(MusicFontSymbol.NoteheadBlack)! / 2;
    }

    protected override anchorX(renderer: BarRendererBase, beat: Beat): number {
        const x = renderer.layoutingInfo.timeToX(beat.absoluteDisplayStart, renderer.voiceContainer.width);
        return renderer.beatGlyphsStart + x;
    }

    /** Whether the syllables of the beat are drawn by the glyph of a grace note before it. */
    public static isJoined(beat: Beat): boolean {
        const previous = beat.previousBeat;
        return (
            previous !== null &&
            previous.voice === beat.voice &&
            previous.isSingable &&
            previous.displayStart === beat.displayStart
        );
    }

    protected override syllableIndex(verse: Lyrics, beat: Beat): number {
        let last = verse.getSyllableIndex(beat);
        if (beat.graceType === GraceType.None) {
            return last;
        }
        let index = last;
        let next = beat.nextBeat;
        while (next !== null && next.voice === beat.voice && next.displayStart === beat.displayStart) {
            if (next.isSingable) {
                index++;
                if (verse.getSyllable(index).length > 0) {
                    last = index;
                }
            }
            next = next.nextBeat;
        }
        return last;
    }

    protected override syllableText(verse: Lyrics, index: number, beat: Beat): string {
        let text = '';
        let connector = '';
        for (let i = verse.getSyllableIndex(beat); i <= index; i++) {
            const syllable = verse.getSyllable(i);
            if (syllable.length > 0) {
                text += connector + syllable;
                connector = verse.getConnector(i) === LyricsConnector.Hyphen ? '-' : ' ';
            }
        }
        return text;
    }

    protected override syllableWidth(verse: Lyrics, index: number, beat: Beat): number {
        let width = super.syllableWidth(verse, index, beat);
        for (let i = verse.getSyllableIndex(beat); i < index; i++) {
            const joined = super.syllableWidth(verse, i, beat);
            if (joined > 0) {
                width += joined + this.rows!.hyphenWidth;
            }
        }
        return width;
    }
}

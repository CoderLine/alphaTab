import type { Note } from '@coderline/alphatab/model/Note';
import { NoteXPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { type Bow, BowKind } from '@coderline/alphatab/rendering/bows/Bow';
import type { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import type { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * The direction rules of bows.
 * @internal
 */
export class BowDirection {
    /**
     * Sets the directions of the ties among `bows`, those of the chord at `container` (all starting there, or all
     * ending there): a forced direction wins; in a bar with several voices each tie goes to the stem side of its
     * voice; otherwise the chord, from the lowest note up (of two heads on one step, the right one first), splits as
     * {@link splitIndex} says. Stemless notes use the stem direction they are computed to have.
     */
    public static tieChord(bows: Bow[], container: BeatContainerGlyph, renderer: ScoreBarRenderer): void {
        // the larger, the lower; NaN for bows which are no ties
        const order: number[] = [];
        let count = 0;
        for (let i = 0; i < bows.length; i++) {
            const bow = bows[i];
            let key = Number.NaN;
            if (bow.kind === BowKind.Tie) {
                const note = bow.startContainer === container ? bow.startNote! : bow.endNote!;
                key = renderer.getNoteSteps(note) * 10000 + container.getNoteX(note, NoteXPosition.Center);
                count++;
            }
            order.push(key);
        }
        const stemUp = renderer.getBeatDirection(container.beat) === BeamDirection.Up;
        const split = BowDirection.splitIndex(count, stemUp);
        for (let i = 0; i < bows.length; i++) {
            if (bows[i].kind === BowKind.Tie) {
                let index = 0;
                for (let k = 0; k < bows.length; k++) {
                    index += order[k] > order[i] || (order[k] === order[i] && k < i) ? 1 : 0;
                }
                bows[i].direct(renderer.bar.isMultiVoice ? stemUp : index >= split);
            }
        }
    }

    /**
     * Whether a tab tie at `note` curves up when not forced: when its string is one of the upper half of the strings,
     * the middle string of an odd count included. It takes the other side where one of its ends would touch a number
     * of another voice next to its chord. Stems do not count, those of all voices stand below the tab.
     */
    public static tabUp(note: Note, renderer: TabBarRenderer): boolean {
        const up = renderer.getDisplayString(note) > Math.floor(renderer.bar.staff.tuning.length / 2);
        const end = note.tieDestination ?? note.effectSlurDestination;
        const isBlocked =
            BowDirection._meetsOtherVoice(note, up) || (end !== null && BowDirection._meetsOtherVoice(end, up));
        return isBlocked ? !up : up;
    }

    /** Whether another voice has a number next to the chord of `note` on the side `up`. */
    private static _meetsOtherVoice(note: Note, up: boolean): boolean {
        const step = up ? 1 : -1;
        let str = note.string + step;
        while (note.beat.hasNoteOnString(str)) {
            str += step;
        }
        for (const voice of note.beat.voice.bar.voices) {
            const beat = voice.getBeatAtPlaybackStart(note.beat.playbackStart);
            if (beat !== null && voice !== note.beat.voice && beat.hasNoteOnString(str)) {
                return true;
            }
        }
        return false;
    }

    /**
     * The index of the lowest tie that curves up, of `count` ties sorted by staff step from the lowest note up: half
     * and half, an odd middle tie opposite the stem.
     */
    public static splitIndex(count: number, stemUp: boolean): number {
        return (count + (count % 2 === 0 ? 0 : stemUp ? 1 : -1)) / 2;
    }
}

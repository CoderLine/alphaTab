import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { InstrumentArticulation } from '@coderline/alphatab/model/InstrumentArticulation';
import type { Score } from '@coderline/alphatab/model/Score';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class PercussionTabWithoutStringHelper {
    public svg: string = '';
    /**
     * The vertical centers of the numbers on the tab, per beat in the order of the notes.
     */
    public readonly numberY: number[][] = [];

    /**
     * @param strings The strings of the notes in the order of the song, all notes have none if omitted.
     */
    public constructor(notes: string, firstNoteOutputMidiNumber: number = -1, strings: number[] | null = null) {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        settings.core.includeNoteBounds = true;
        const score: Score = ScoreLoader.loadAlphaTex(
            `\\track { instrument percussion } \\staff {tabs} \\articulation defaults ${notes}`,
            settings
        );
        let noteIndex = 0;
        for (const bar of score.tracks[0].staves[0].bars) {
            for (const beat of bar.voices[0].beats) {
                for (const note of beat.notes) {
                    note.string = strings !== null ? strings[noteIndex] : Number.NaN;
                    noteIndex++;
                }
            }
        }
        if (firstNoteOutputMidiNumber >= 0) {
            const track = score.tracks[0];
            const articulation = new InstrumentArticulation();
            articulation.id = Number.NaN;
            articulation.outputMidiNumber = firstNoteOutputMidiNumber;
            track.staves[0].bars[0].voices[0].beats[0].notes[0].percussionArticulation =
                track.percussionArticulations.length;
            track.percussionArticulations.push(articulation);
        }
        score.finish(settings);

        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        renderer.partialRenderFinished.on(e => {
            this.svg += e.renderResult as string;
        });
        renderer.renderScore(score, [0]);

        for (const bar of score.tracks[0].staves[0].bars) {
            for (const beat of bar.voices[0].beats) {
                const bounds = renderer.boundsLookup!.findBeat(beat)!.notes!;
                this.numberY.push(bounds.map(b => Math.round(b.noteHeadBounds.y + b.noteHeadBounds.h / 2)));
            }
        }
    }
}

describe('PercussionTabWithoutStringTests', () => {
    it('string-by-place-on-staff', () => {
        const tab = new PercussionTabWithoutStringHelper('KickHit SnareHit HiHatClosed KickHit');
        const kick = tab.numberY[0][0];
        const snare = tab.numberY[1][0];
        const hiHat = tab.numberY[2][0];
        expect(kick > snare).toBe(true);
        expect(snare > hiHat).toBe(true);
        expect(tab.numberY[3][0]).toBe(kick);
    });

    it('own-string-for-every-note-of-a-beat', () => {
        const tab = new PercussionTabWithoutStringHelper('(HiHatClosed HiHatOpen KickHit PedalHiHatHit).1');
        const used = new Set<number>(tab.numberY[0]);
        expect(used.size).toBe(4);
    });

    it('later-note-of-a-beat-keeps-its-string', () => {
        const tab = new PercussionTabWithoutStringHelper('(SnareHit KickHit).4 SnareHit.4 SnareHit.4', -1, [
            Number.NaN,
            4,
            4,
            3
        ]);
        expect(tab.numberY[0][1]).toBe(tab.numberY[1][0]);
        expect(tab.numberY[0][0]).toBe(tab.numberY[2][0]);
        expect(tab.numberY[1][0]).not.toBe(tab.numberY[2][0]);
    });

    it('drum-outside-of-the-default-kit', () => {
        const tab = new PercussionTabWithoutStringHelper('KickHit SnareHit', 27);
        expect(tab.svg.includes('>27<')).toBe(true);
        expect(tab.svg.includes('>38<')).toBe(true);
        expect(tab.svg.includes('NaN')).toBe(false);
    });

    it('effects', () => {
        const tab = new PercussionTabWithoutStringHelper(
            `KickHit.4 KickHit{t}.4 (KickHit SnareHit).4{bu} (KickHit SnareHit).4{au} |
            SnareHit{sib}.4 KickHit{sod}.4 SnareHit{sl}.4 SnareHit{lht}.4 |
            KickHit{h}.8 KickHit.8 KickHit.8{tu 3} KickHit.8{tu 3} KickHit.8{tu 3} KickHit{b (0 4)}.2`
        );
        expect(tab.svg.includes('>38<')).toBe(true);
        expect(tab.svg.includes('NaN')).toBe(false);
    });
});

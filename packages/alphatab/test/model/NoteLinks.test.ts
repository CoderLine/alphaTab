import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Note } from '@coderline/alphatab/model/Note';
import type { Score } from '@coderline/alphatab/model/Score';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('NoteLinksTests', () => {
    function notesOf(score: Score): Note[] {
        const notes: Note[] = [];
        for (const bar of score.tracks[0].staves[0].bars) {
            for (const beat of bar.voices[0].beats) {
                for (const note of beat.notes) {
                    notes.push(note);
                }
            }
        }
        return notes;
    }

    describe('without-explicit-target', () => {
        it('hammer-on-next-beat-same-string', () => {
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{h} 7.3 r r | 5.3{h} | 7.3'));
            expect(notes[0].hammerPullDestination).toBe(notes[1]);
            expect(notes[1].hammerPullOrigin).toBe(notes[0]);
            expect(notes[2].hammerPullDestination).toBe(notes[3]);
        });

        it('hammer-on-not-over-skipped-beat', () => {
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{h} 0.2 7.3 r'));
            expect(notes[0].isHammerPullOrigin).toBe(true);
            expect(notes[0].hammerPullDestination).toBe(null);
            expect(notes[0].hasUnconnectedEffectSlur(new Settings())).toBe(true);
            expect(notes[2].hammerPullOrigin).toBe(null);
        });

        it('hammer-on-not-over-rest', () => {
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{h} r 7.3 r'));
            expect(notes[0].isHammerPullOrigin).toBe(true);
            expect(notes[0].hammerPullDestination).toBe(null);
            expect(notes[0].isEffectSlurOrigin).toBe(false);
        });

        it('hammer-on-to-left-hand-tap', () => {
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{h} 12.2{lht} r r'));
            expect(notes[0].hammerPullDestination).toBe(notes[1]);
        });

        it('slide-next-beat-same-string', () => {
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{sl} 7.3 5.3{ss} 9.3'));
            expect(notes[0].slideTarget).toBe(notes[1]);
            expect(notes[1].slideOrigin).toBe(notes[0]);
            expect(notes[2].slideTarget).toBe(notes[3]);
        });

        it('slide-without-target-kept', () => {
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{sl} 0.2 7.3{ss} r'));
            expect(notes[0].slideOutType).toBe(SlideOutType.Legato);
            expect(notes[0].slideTarget).toBe(null);
            expect(notes[0].effectiveSlideOutType).toBe(SlideOutType.OutDown);
            expect(notes[0].hasUnconnectedEffectSlur(new Settings())).toBe(true);
            expect(notes[2].slideOutType).toBe(SlideOutType.Shift);
            expect(notes[2].slideTarget).toBe(null);
            expect(notes[2].hasUnconnectedEffectSlur(new Settings())).toBe(false);
        });
    });

    describe('songbook', () => {
        function songBook(): Settings {
            const settings = new Settings();
            settings.notation.notationMode = NotationMode.SongBook;
            return settings;
        }

        it('hammer-on-over-other-beats', () => {
            const settings = songBook();
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{h} 0.2 r 7.3 | 5.3{h} 12.2{lht} r r', settings));
            expect(notes[0].hammerPullDestination).toBe(notes[2]);
            expect(notes[2].hammerPullOrigin).toBe(notes[0]);
            expect(notes[0].effectSlurDestination).toBe(notes[2]);
            expect(notes[3].hammerPullDestination).toBe(notes[4]);
        });

        it('hammer-on-without-destination-not-drawn', () => {
            const settings = songBook();
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{h} r r r', settings));
            expect(notes[0].isHammerPullOrigin).toBe(true);
            expect(notes[0].hammerPullDestination).toBe(null);
            expect(notes[0].hasUnconnectedEffectSlur(settings)).toBe(false);
        });

        it('slides-on-next-beat', () => {
            const settings = songBook();
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{sl} 0.2 7.3 r', settings));
            expect(notes[0].slideTarget).toBe(null);
            expect(notes[0].hasUnconnectedEffectSlur(settings)).toBe(true);
        });

        it('explicit-target-kept', () => {
            const settings = songBook();
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 5.3{h "a"} 0.2 7.3{h "a"} 9.3', settings));
            expect(notes[0].hammerPullDestination).toBe(notes[2]);
            expect(notes[2].hammerPullDestination).toBe(null);
        });
    });

    describe('explicit-target', () => {
        it('kept-on-finish', () => {
            const score = ScoreLoader.loadAlphaTex(':4 5.3 0.2 7.3 r | 5.3 7.3');
            const notes = notesOf(score);
            notes[0].isHammerPullOrigin = true;
            notes[0].hammerPullDestination = notes[2];
            notes[3].slideOutType = SlideOutType.Legato;
            notes[3].slideTarget = notes[4];
            score.finish(new Settings());
            expect(notes[0].hammerPullDestination).toBe(notes[2]);
            expect(notes[2].hammerPullOrigin).toBe(notes[0]);
            expect(notes[0].effectSlurDestination).toBe(notes[2]);
            expect(notes[3].slideTarget).toBe(notes[4]);
            expect(notes[4].slideOrigin).toBe(notes[3]);
        });

        it('survives-json', () => {
            // the targets lie in a later bar than the origins, which are finished before the targets are read
            const score = ScoreLoader.loadAlphaTex(':4 5.3 0.2 r r | 7.3 r r 5.4 | 0.2 7.4');
            const notes = notesOf(score);
            notes[0].isHammerPullOrigin = true;
            notes[0].hammerPullDestination = notes[2];
            notes[3].slideOutType = SlideOutType.Legato;
            notes[3].slideTarget = notes[5];
            score.finish(new Settings());

            const loaded = notesOf(JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), new Settings()));
            expect(loaded[0].hammerPullDestination).toBe(loaded[2]);
            expect(loaded[2].hammerPullOrigin).toBe(loaded[0]);
            expect(loaded[0].effectSlurDestination).toBe(loaded[2]);
            expect(loaded[1].hammerPullOrigin).toBe(null);
            expect(loaded[3].slideTarget).toBe(loaded[5]);
            expect(loaded[5].slideOrigin).toBe(loaded[3]);
            expect(loaded[3].effectSlurDestination).toBe(loaded[5]);
        });
    });
});

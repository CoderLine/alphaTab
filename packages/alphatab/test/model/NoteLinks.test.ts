import { NoteSerializer } from '@coderline/alphatab/generated/model/NoteSerializer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Note } from '@coderline/alphatab/model/Note';
import type { Score } from '@coderline/alphatab/model/Score';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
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

    describe('json-copy', () => {
        function position(n: Note | null): string {
            if (n === null) {
                return '-';
            }
            const bar = n.beat.voice.bar;
            return `${bar.staff.track.index}/${bar.index}/${n.beat.voice.index}/${n.beat.index}/${n.string}`;
        }

        function links(score: Score): string[] {
            const result: string[] = [];
            for (const track of score.tracks) {
                for (const bar of track.staves[0].bars) {
                    for (const voice of bar.voices) {
                        for (const beat of voice.beats) {
                            for (const n of beat.notes) {
                                result.push(
                                    [
                                        position(n),
                                        `t ${position(n.tieOrigin)} ${position(n.tieDestination)}`,
                                        `s ${position(n.slurOrigin)} ${position(n.slurDestination)}`,
                                        `h ${position(n.hammerPullOrigin)} ${position(n.hammerPullDestination)}`,
                                        `l ${position(n.slideOrigin)} ${position(n.slideTarget)}`
                                    ].join(', ')
                                );
                            }
                        }
                    }
                }
            }
            return result;
        }

        function copyOf(score: Score): Score {
            return JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), new Settings());
        }

        const linkedTex = (fret: number) =>
            `:8 (${fret}.3{h "a"} ${fret}.4{slur s1} ${fret}.5{sl "b"} ${fret}.6) r (${fret + 2}.3{h "a"} ${fret + 2}.4{slur s1} ${fret + 2}.5{sl "b"} -.6) r`;

        it('merged-scores', () => {
            const score = ScoreLoader.loadAlphaTex(linkedTex(3));
            const other = ScoreLoader.loadAlphaTex(linkedTex(12));
            const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
            const otherBeats = other.tracks[0].staves[0].bars[0].voices[0].beats;
            // the linked beats of the other score lie between the linked beats of the score
            beats[0].voice.insertBeat(beats[1], otherBeats[2]);
            beats[0].voice.insertBeat(beats[1], otherBeats[0]);
            const track = ScoreLoader.loadAlphaTex(linkedTex(7)).tracks[0];
            score.addTrack(track);
            score.finish(new Settings());

            const expected = links(score);
            expect(expected[0]).toBe('0/0/0/0/4, t - -, s - -, h - 0/0/0/4/4, l - -');
            expect(links(copyOf(score))).toEqual(expected);
        });

        it('origin-in-later-voice', () => {
            const score = ScoreLoader.loadAlphaTex('\\voice :4 r 5.3 7.4 r \\voice :4 3.3 r r r');
            const voices = score.tracks[0].staves[0].bars[0].voices;
            const origin = voices[1].beats[0].notes[0];
            const destination = voices[0].beats[1].notes[0];
            origin.isHammerPullOrigin = true;
            origin.hammerPullDestination = destination;
            origin.slurDestination = destination;
            destination.slurOrigin = origin;
            destination.isSlurDestination = true;
            score.finish(new Settings());

            expect(links(copyOf(score))).toEqual(links(score));
        });

        it('slur-to-earlier-staff-or-bar', () => {
            const score = ScoreLoader.loadAlphaTex(
                '\\track \\staff C5.4 C5.4 C5.2 | C5.1 \\staff C4.4 C4.4 C4.2 | C4.4 C4.4 C4.2'
            );
            const staves = score.tracks[0].staves;
            const upper = staves[0].bars[0].voices[0].beats;
            const lower = staves[1].bars;
            const slurs: Note[][] = [
                [lower[0].voices[0].beats[0].notes[0], upper[1].notes[0]],
                [upper[0].notes[0], lower[0].voices[0].beats[1].notes[0]],
                [lower[1].voices[0].beats[1].notes[0], lower[0].voices[0].beats[2].notes[0]]
            ];
            for (const slur of slurs) {
                slur[0].slurDestination = slur[1];
                slur[1].slurOrigin = slur[0];
                slur[1].isSlurDestination = true;
            }
            score.finish(new Settings());

            const copy = copyOf(score);
            expect(links(copy)).toEqual(links(score));
            const destination = copy.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0];
            expect(destination.isSlurDestination).toBe(true);
            expect(links(copyOf(copy))).toEqual(links(score));
        });

        it('link-to-missing-note-ignored', () => {
            const score = ScoreLoader.loadAlphaTex(':4 (3.3{slur s1} 3.4) (5.3{slur s1} -.4) 5.5 r');
            score.tracks[0].staves[0].bars[0].voices[0].beats.splice(0, 1);

            const notes = notesOf(copyOf(score));
            expect(notes.length).toBe(3);
            for (const n of notes) {
                expect(n.slurOrigin === null).toBe(true);
                expect(n.isSlurDestination).toBe(false);
                expect(n.tieOrigin === null).toBe(true);
                expect(n.isTieDestination).toBe(false);
            }
        });

        it('ids-survive', () => {
            const score = ScoreLoader.loadAlphaTex(':4 3.3{slur s1} 5.3{slur s1} 5.4 -.4');
            const notes = notesOf(score);
            for (let i = 0; i < notes.length; i++) {
                notes[i].id = 100 - i * 10;
                notes[i].beat.id = 200 - i * 10;
            }
            const copy = copyOf(score);
            expect(notesOf(copy).map(n => n.id)).toEqual([100, 90, 80, 70]);
            expect(notesOf(copy).map(n => n.beat.id)).toEqual([200, 190, 180, 170]);
            expect(links(copy)).toEqual(links(score));
        });

        function noteJson(note: Note): Map<string, unknown> {
            return TestPlatform.toJson(w => NoteSerializer.write(note, w));
        }

        it('notes-without-links-have-no-link-number', () => {
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 3.3{slur s1} 5.3{slur s1} 5.4 r'));
            expect(noteJson(notes[0]).get('link') as number).toBe(0);
            expect(noteJson(notes[0]).get('slurdestinationlink') as number).toBe(1);
            expect(noteJson(notes[1]).get('sluroriginlink') as number).toBe(1);
            expect(noteJson(notes[2]).has('link')).toBe(false);
        });
    });
});

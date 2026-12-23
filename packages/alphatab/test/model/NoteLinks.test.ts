import { NoteSerializer } from '@coderline/alphatab/generated/model/NoteSerializer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Note } from '@coderline/alphatab/model/Note';
import type { Score } from '@coderline/alphatab/model/Score';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { WorkerScoreEncoding } from '@coderline/alphatab/platform/worker/WorkerScoreEncoding';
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

        function copies(score: Score): Score[] {
            const settings = new Settings();
            const result: Score[] = [JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), settings)];
            /*@target web*/
            result.push(
                JsonConverter.jsonToScore(JsonConverter.scoreToJson(score), settings),
                WorkerScoreEncoding.decode(WorkerScoreEncoding.encode(score, 1024), settings)
            );
            return result;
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
            for (const copy of copies(score)) {
                expect(links(copy)).toEqual(expected);
            }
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

            for (const copy of copies(score)) {
                expect(links(copy)).toEqual(links(score));
            }
        });

        it('link-to-missing-note-ignored', () => {
            const score = ScoreLoader.loadAlphaTex(':4 (3.3{slur s1} 3.4) (5.3{slur s1} -.4) 5.5 r');
            score.tracks[0].staves[0].bars[0].voices[0].beats.splice(0, 1);

            for (const copy of copies(score)) {
                const notes = notesOf(copy);
                expect(notes.length).toBe(3);
                for (const n of notes) {
                    expect(n.slurOrigin === null).toBe(true);
                    expect(n.isSlurDestination).toBe(false);
                    expect(n.tieOrigin === null).toBe(true);
                    expect(n.isTieDestination).toBe(false);
                }
            }
        });

        it('ids-survive', () => {
            const score = ScoreLoader.loadAlphaTex(':4 3.3{slur s1} 5.3{slur s1} 5.4 -.4');
            const notes = notesOf(score);
            for (let i = 0; i < notes.length; i++) {
                notes[i].id = 100 - i * 10;
                notes[i].beat.id = 200 - i * 10;
            }
            for (const copy of copies(score)) {
                expect(notesOf(copy).map(n => n.id)).toEqual([100, 90, 80, 70]);
                expect(notesOf(copy).map(n => n.beat.id)).toEqual([200, 190, 180, 170]);
                expect(links(copy)).toEqual(links(score));
            }
        });

        function noteJson(note: Note): Map<string, unknown> {
            return TestPlatform.toJson(w => NoteSerializer.write(note, w));
        }

        it('notes-without-links-have-no-link-number', () => {
            const notes = notesOf(ScoreLoader.loadAlphaTex(':4 3.3{slur s1} 5.3{slur s1} 5.4 r'));
            expect(noteJson(notes[0]).get('link')).toBe(0);
            expect(noteJson(notes[0]).get('slurdestinationlink')).toBe(1);
            expect(noteJson(notes[1]).get('sluroriginlink')).toBe(1);
            expect(noteJson(notes[2]).has('link')).toBe(false);
        });

        /*@target web*/
        function rawNotes(json: any): any[] {
            const notes: any[] = [];
            for (const bar of json.tracks[0].staves[0].bars) {
                for (const beat of bar.voices[0].beats) {
                    notes.push(...beat.notes);
                }
            }
            return notes;
        }

        /*@target web*/
        it('ids-of-1.9-as-links-ignored', () => {
            // 1.9 writes the ids of the linked notes, which can be numbers of other notes here
            const score = ScoreLoader.loadAlphaTex(':4 3.3{slur s1} 5.3{slur s1} 5.4{h} 7.4 | 5.4 -.4 r r');
            const json = JSON.parse(JsonConverter.scoreToJson(score));
            const notes = rawNotes(json);
            for (const n of notes) {
                for (const key of Object.keys(n)) {
                    if (key.endsWith('link')) {
                        delete n[key];
                    }
                }
            }
            notes[0].slurdestinationnoteid = notes[1].id;
            notes[1].sluroriginnoteid = notes[0].id;
            notes[2].hammerpulldestinationnoteid = notes[3].id;
            notes[3].hammerpulloriginnoteid = notes[2].id;
            notes[4].tiedestinationnoteid = notes[5].id;
            notes[5].tieoriginnoteid = notes[4].id;

            const loaded = notesOf(JsonConverter.jsonToScore(JSON.stringify(json)));
            expect(loaded[0].slurDestination === null).toBe(true);
            expect(loaded[1].isSlurDestination).toBe(false);
            expect(loaded[2].hammerPullDestination === loaded[3]).toBe(true);
            expect(loaded[5].tieOrigin === loaded[4]).toBe(true);
        });

        /*@target web*/
        it('repeated-link-numbers-link-the-nearest-note', () => {
            const score = ScoreLoader.loadAlphaTex(':4 3.3{slur s1 h "a"} r 5.3{slur s1 h "a"} r');
            const json = JSON.parse(JsonConverter.scoreToJson(score));
            const bars = json.tracks[0].staves[0].bars;
            for (let i = 0; i < 2; i++) {
                json.masterbars.push(json.masterbars[0]);
                bars.push(bars[0]);
            }

            const loaded = notesOf(JsonConverter.jsonToScore(JSON.stringify(json)));
            expect(loaded.length).toBe(6);
            for (let i = 0; i < 6; i += 2) {
                expect(loaded[i].slurDestination === loaded[i + 1]).toBe(true);
                expect(loaded[i].hammerPullDestination === loaded[i + 1]).toBe(true);
            }
        });
    });
});

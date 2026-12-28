/** @target web */
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Note } from '@coderline/alphatab/model/Note';
import type { Score } from '@coderline/alphatab/model/Score';
import { WorkerScoreEncoding } from '@coderline/alphatab/platform/worker/WorkerScoreEncoding';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('NoteLinksJsonTests', () => {
    function notesOf(score: Score): Note[] {
        return score.tracks[0].staves[0].bars.flatMap(b => b.voices[0].beats.flatMap(e => e.notes));
    }

    it('merged-scores-with-every-writer', () => {
        const linkedTex = (fret: number) =>
            `:8 (${fret}.3{h "a"} ${fret}.4{slur s1} ${fret}.5{sl "b"} ${fret}.6) r (${fret + 2}.3{h "a"} ${fret + 2}.4{slur s1} ${fret + 2}.5{sl "b"} -.6) r`;
        const score = ScoreLoader.loadAlphaTex(linkedTex(3));
        const otherBeats = notesOf(ScoreLoader.loadAlphaTex(linkedTex(12))).map(n => n.beat);
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        beats[0].voice.insertBeat(beats[1], otherBeats[4]);
        beats[0].voice.insertBeat(beats[1], otherBeats[0]);
        score.finish(new Settings());

        // the JSON names every link and is written the same for the same score
        const json = JsonConverter.scoreToJson(score);
        const settings = new Settings();
        expect(JsonConverter.scoreToJson(JsonConverter.jsonToScore(json, settings))).toBe(json);
        const decoded = WorkerScoreEncoding.decode(WorkerScoreEncoding.encode(score, 1024), settings);
        expect(JsonConverter.scoreToJson(decoded)).toBe(json);
    });

    function rawNotes(json: any): any[] {
        const notes: any[] = [];
        for (const bar of json.tracks[0].staves[0].bars) {
            for (const beat of bar.voices[0].beats) {
                notes.push(...beat.notes);
            }
        }
        return notes;
    }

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

import { describe, expect, it } from 'vitest';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Bar } from '@coderline/alphatab/model/Bar';
import { Beat } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { MasterBar } from '@coderline/alphatab/model/MasterBar';
import { Note } from '@coderline/alphatab/model/Note';
import { Score } from '@coderline/alphatab/model/Score';
import { Track } from '@coderline/alphatab/model/Track';
import { Tuning } from '@coderline/alphatab/model/Tuning';
import { Voice } from '@coderline/alphatab/model/Voice';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { Settings } from '@coderline/alphatab/Settings';
describe('BeatTests', () => {
    it('add-stringed-note', () => {
        const beat = new Beat();
        const note = new Note();
        note.string = 2;
        beat.addNote(note);
        expect(beat.notes.length).toBe(1);
        expect(beat.hasNoteOnString(2)).toBe(true);
        expect(beat.getNoteOnString(2)).toBe(note);
    });

    it('remove-stringed-note', () => {
        const beat = new Beat();
        const note = new Note();
        note.string = 1;
        beat.addNote(note);
        beat.removeNote(note);
        expect(beat.notes.length).toBe(0);
        expect(beat.hasNoteOnString(2)).toBe(false);
        expect(beat.getNoteOnString(2)).toBe(null);
    });

    it('remove-note-renumbers-and-updates-lookups', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex('(1.1 2.2 3.3).4', settings);
        const beat = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        const first = beat.notes[0];
        const middle = beat.notes[1];
        const last = beat.notes[2];

        beat.removeNote(middle);
        score.finish(settings);

        expect(beat.notes.map(n => n.index)).toEqual([0, 1]);
        expect(beat.getNoteOnString(middle.string)).toBe(null);
        expect(beat.getNoteOnString(first.string)).toBe(first);
        expect(beat.getNoteOnString(last.string)).toBe(last);
        expect(beat.getNoteWithRealValue(middle.realValue)).toBe(null);
        expect(beat.getNoteWithRealValue(first.realValue)).toBe(first);
        expect(beat.getNoteWithRealValue(last.realValue)).toBe(last);
    });

    it('remove-note-keeps-string-lookup-of-other-note-on-string', () => {
        const beat = new Beat();
        const first = new Note();
        first.string = 2;
        beat.addNote(first);
        const second = new Note();
        second.string = 2;
        beat.addNote(second);

        beat.removeNote(second);
        expect(beat.getNoteOnString(2)).toBe(first);

        beat.addNote(second);
        beat.removeNote(first);
        expect(beat.getNoteOnString(2)).toBe(second);
        expect(second.index).toBe(0);
    });

    it('remove-tie-origin-unlinks-destination', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex('(1.1 2.2).4 (1.1 -.2).4', settings);
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        const origin = beats[0].notes[1];
        const destination = beats[1].notes[1];
        expect(destination.tieOrigin).toBe(origin);

        beats[0].removeNote(origin);
        score.finish(settings);

        expect(destination.tieOrigin).toBe(null);
        expect(destination.isTieDestination).toBe(false);
        expect(origin.tieDestination).toBe(null);
        const copy = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), settings);
        expect(copy.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[1].tieOrigin).toBe(null);
    });

    it('remove-tie-destination-unlinks-origin', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex('(1.1 2.2).4 (1.1 -.2).4', settings);
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        const origin = beats[0].notes[1];
        const destination = beats[1].notes[1];

        beats[1].removeNote(destination);
        score.finish(settings);

        expect(origin.tieDestination).toBe(null);
        expect(origin.isTieOrigin).toBe(false);
    });

    it('remove-tie-origin-on-pitched-staff-unlinks-destination', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex('(C4 E4).4 E4{t}.4', settings);
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        const origin = beats[0].notes[1];
        const destination = beats[1].notes[0];
        expect(destination.tieOrigin).toBe(origin);

        beats[0].removeNote(origin);
        score.finish(settings);

        expect(destination.tieOrigin).toBe(null);
        expect(destination.isTieDestination).toBe(false);
    });

    it('explicit-tie-after-dash-tie-on-pitched-staff', () => {
        const score = ScoreLoader.loadAlphaTex(':4 C4 - C4{t}', new Settings());
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        const dashTied = beats[1].notes[0];

        expect(dashTied.tieOrigin).toBe(beats[0].notes[0]);
        expect(beats[1].getNoteWithRealValue(dashTied.realValue)).toBe(dashTied);
        expect(beats[2].notes[0].tieOrigin).toBe(dashTied);
        expect(dashTied.tieDestination).toBe(beats[2].notes[0]);
    });

    it('removed-whammy-is-not-continued', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex('3.3.4{tb (0 -4)} 3.3.4{tb (-4 -4)}', settings);
        const beat = score.tracks[0].staves[0].bars[0].voices[0].beats[1];
        expect(beat.isContinuedWhammy).toBe(true);

        beat.whammyBarPoints = null;
        score.finish(settings);

        expect(beat.isContinuedWhammy).toBe(false);
        expect(beat.notes[0].initialBendValue).toBe(0);
    });

    it('songbook-bend-shows-dynamics-once', () => {
        const score = new Score();
        score.addMasterBar(new MasterBar());
        const track = new Track();
        track.ensureStaveCount(1);
        track.staves[0].stringTuning = Tuning.getDefaultTuningFor(6)!;
        score.addTrack(track);
        const bar = new Bar();
        track.staves[0].addBar(bar);
        const voice = new Voice();
        bar.addVoice(voice);
        const beat = new Beat();
        beat.showDynamics = true;
        voice.addBeat(beat);
        const note = new Note();
        note.string = 3;
        note.fret = 5;
        note.addBendPoint(new BendPoint(0, 0));
        note.addBendPoint(new BendPoint(BendPoint.MaxPosition, 4));
        beat.addNote(note);

        const settings = new Settings();
        settings.setSongBookModeSettings();
        score.finish(settings);

        expect(voice.beats.map(b => b.graceType)).toEqual([GraceType.BendGrace, GraceType.None]);
        expect(voice.beats.map(b => b.showDynamics)).toEqual([true, false]);
    });

    it('songbook-bend-tied-into-next-bar-is-not-split', () => {
        const settings = new Settings();
        settings.setSongBookModeSettings();
        const score = ScoreLoader.loadAlphaTex(':2 r.2 5.4{b (0 4)}.2 | -.4{b release (4 0)}.2 r.2', settings);
        const bars = score.tracks[0].staves[0].bars;

        const bent = bars[0].voices[0].beats[1];
        expect(bars[0].voices[0].beats.length).toBe(2);
        expect(bent.graceType).toBe(GraceType.None);
        expect(bent.notes[0].tieDestination).toBe(bars[1].voices[0].beats[0].notes[0]);
        expect(bars[1].voices[0].beats[0].notes[0].bendOrigin).toBe(bent.notes[0]);
    });

    it('songbook-continued-bend-ties-through-grace-to-target-pitch', () => {
        const settings = new Settings();
        settings.setSongBookModeSettings();
        const score = ScoreLoader.loadAlphaTex(':2 15.1{b (0 2)}.4 -.1{b (2 4)}.4 r.4 r.4', settings);
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;

        expect(beats.map(b => b.graceType).slice(0, 3)).toEqual([GraceType.None, GraceType.BendGrace, GraceType.None]);
        const first = beats[0].notes[0];
        const grace = beats[1].notes[0];
        const clone = beats[2].notes[0];
        expect(first.tieDestination).toBe(grace);
        expect(grace.tieOrigin).toBe(first);
        expect(grace.tieDestination).toBe(clone);
        expect(clone.tieOrigin).toBe(grace);
        expect(clone.bendOrigin).toBe(grace);
        expect(clone.displayValue).toBe(first.displayValue + 2);
    });
});

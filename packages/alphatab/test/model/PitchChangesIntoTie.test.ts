import { describe, expect, it } from 'vitest';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { BendType } from '@coderline/alphatab/model/BendType';
import type { Note } from '@coderline/alphatab/model/Note';
import { Settings } from '@coderline/alphatab/Settings';

function firstNotes(tex: string, songBook: boolean = false): Note[] {
    const settings = new Settings();
    if (songBook) {
        settings.setSongBookModeSettings();
    }
    const score = ScoreLoader.loadAlphaTex(tex, settings);
    return score.tracks[0].staves[0].bars.flatMap(b => b.voices[0].beats.map(beat => beat.notes[0]));
}

function changes(tex: string, songBook: boolean = false): boolean[] {
    return firstNotes(tex, songBook).map(n => n.pitchChangesIntoTie);
}

describe('PitchChangesIntoTie', () => {
    it('untied-note-does-not-change', () => {
        expect(changes('3.3{b (0 4)} 3.3{tb dip (0 -4 0)}')).toEqual([false, false]);
    });

    it('plain-tie-does-not-change', () => {
        expect(changes('3.3 -.3')).toEqual([false, false]);
    });

    it('bend-changes', () => {
        expect(changes('3.3{b (0 4)} -.3')).toEqual([true, false]);
    });

    it('release-changes', () => {
        expect(changes('3.3{b release (4 0)} -.3')).toEqual([true, false]);
    });

    it('bend-release-changes', () => {
        expect(changes('3.3{b bendrelease (0 4 4 0)} -.3')).toEqual([true, false]);
    });

    it('prebend-bend-changes', () => {
        expect(changes('3.3{b prebendbend (2 4)} -.3')).toEqual([true, false]);
    });

    it('hold-does-not-change', () => {
        expect(changes('3.3{b hold (4 4)} -.3')).toEqual([false, false]);
    });

    it('prebend-does-not-change', () => {
        expect(changes('3.3{b prebend (4 4)} -.3')).toEqual([false, false]);
    });

    it('songbook-bend-release-chain-bends-holds-and-releases', () => {
        const notes = firstNotes('3.3{b bendrelease (0 4 4 0)} -.3 -.3', true);
        expect(notes.map(n => n.bendType)).toEqual([BendType.Bend, BendType.Hold, BendType.Release]);
        expect(notes.map(n => n.pitchChangesIntoTie)).toEqual([true, false, false]);
    });

    it('whammy-dip-changes', () => {
        expect(changes('3.3{tb dip (0 -4 0)} -.3')).toEqual([true, false]);
    });

    it('whammy-dive-ending-on-its-beat-does-not-change', () => {
        expect(changes('3.3{tb dive (0 -4)} -.3')).toEqual([false, false]);
    });

    it('whammy-dive-into-a-whammy-changes', () => {
        expect(changes('3.3{tb dive (0 -4)} -.3{tb dive (-4 -8)}')).toEqual([true, false]);
    });

    it('continued-whammy-dive-changes', () => {
        expect(changes('3.3{tb dive (0 -4)} 3.3{tb dive (-4 -8)} -.3')).toEqual([false, true, false]);
    });

    it('whammy-hold-does-not-change', () => {
        expect(changes('3.3{tb dive (0 -4)} 3.3{tb hold (-4 -4)} -.3{tb hold (-4 -4)}')).toEqual([false, false, false]);
    });

    it('whammy-predive-does-not-change', () => {
        expect(changes('3.3{tb predive (-4 -4)} -.3{tb hold (-4 -4)}')).toEqual([false, false]);
    });

    it('held-bend-with-whammy-dip-changes', () => {
        expect(changes('3.3{b hold (4 4) tb dip (0 -4 0)} -.3')).toEqual([true, false]);
    });
});

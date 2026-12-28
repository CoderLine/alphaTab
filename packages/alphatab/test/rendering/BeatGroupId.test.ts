import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Bar } from '@coderline/alphatab/model/Bar';
import { Beat } from '@coderline/alphatab/model/Beat';
import { Staff } from '@coderline/alphatab/model/Staff';
import { Track } from '@coderline/alphatab/model/Track';
import { Voice } from '@coderline/alphatab/model/Voice';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('BeatGroupIdTests', () => {
    function groupId(track: number, staff: number, bar: number, voice: number, beat: number): string {
        const b = new Beat();
        b.index = beat;
        b.voice = new Voice();
        b.voice.index = voice;
        b.voice.bar = new Bar();
        b.voice.bar.index = bar;
        b.voice.bar.staff = new Staff();
        b.voice.bar.staff.index = staff;
        b.voice.bar.staff.track = new Track();
        b.voice.bar.staff.track.index = track;
        return BeatContainerGlyph.getGroupId(b);
    }

    it('packs-the-position-within-the-range', () => {
        expect(groupId(0, 0, 0, 0, 0)).toBe('_0');
        expect(groupId(0, 0, 0, 0, 35)).toBe('_z');
        expect(groupId(0, 0, 0, 0, 63)).toBe('_1r');
        expect(groupId(0, 0, 0, 1, 0)).toBe('_1s');
        expect(groupId(0, 0, 1, 0, 0)).toBe('_74');
        expect(groupId(0, 1, 0, 0, 0)).toBe('_5m9s');
        expect(groupId(1, 0, 0, 0, 0)).toBe('_mh34');
        expect(groupId(63, 3, 1023, 3, 63)).toBe('_13ydj3');
    });

    it('lists-the-indexes-beyond-the-range', () => {
        expect(groupId(64, 0, 0, 0, 0)).toBe('_64_0_0_0_0');
        expect(groupId(0, 4, 0, 0, 0)).toBe('_0_4_0_0_0');
        expect(groupId(0, 0, 1024, 0, 0)).toBe('_0_0_1024_0_0');
        expect(groupId(0, 0, 0, 4, 0)).toBe('_0_0_0_4_0');
        expect(groupId(0, 0, 0, 0, 64)).toBe('_0_0_0_0_64');
    });

    it('is-different-for-every-position-around-the-limits', () => {
        const ids = new Set<string>();
        let count = 0;
        for (const track of [0, 1, 63, 64, 65]) {
            for (const staff of [0, 1, 3, 4, 5]) {
                for (const bar of [0, 1, 1023, 1024, 1025]) {
                    for (const voice of [0, 1, 3, 4, 5]) {
                        for (const beat of [0, 1, 63, 64, 65]) {
                            ids.add(groupId(track, staff, bar, voice, beat));
                            count++;
                        }
                    }
                }
            }
        }
        expect(ids.size).toBe(count);
    });

    it('is-the-same-in-every-notation-mode', () => {
        const tex = ':4 3.3{b (0 4)} 5.3 7.3{b (0 4)} 5.3';
        const settings = new Settings();
        const guitarPro = ScoreLoader.loadAlphaTex(tex, settings).tracks[0].staves[0].bars[0].voices[0].beats;
        settings.notation.notationMode = NotationMode.SongBook;
        const songBook = ScoreLoader.loadAlphaTex(tex, settings).tracks[0].staves[0].bars[0].voices[0].beats;

        // the target of a bend has the name of the beat with the bend
        expect(guitarPro.map(b => BeatContainerGlyph.getGroupId(b)).join(' ')).toBe('_0 _1 _2 _3');
        expect(songBook.map(b => BeatContainerGlyph.getGroupId(b)).join(' ')).toBe('_0 _0 _1 _2 _2 _3');
    });
});

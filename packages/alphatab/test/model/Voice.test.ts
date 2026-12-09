import { describe, expect, it } from 'vitest';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import type { Voice } from '@coderline/alphatab/model/Voice';
import { Settings } from '@coderline/alphatab/Settings';

describe('VoiceTests', () => {
    const firstVoice = (tex: string, settings: Settings): Voice => {
        return ScoreLoader.loadAlphaTex(tex, settings).tracks[0].staves[0].bars[0].voices[0];
    };

    const septuplet = '3.3.16{tu 7} '.repeat(7);

    it('septuplet-ends-on-exact-tick', () => {
        const voice = firstVoice(`${septuplet} 3.3.4 3.3.4 3.3.4`, new Settings());

        expect(voice.beats.map(b => b.playbackStart)).toEqual([0, 137, 274, 411, 549, 686, 823, 960, 1920, 2880]);
        for (const beat of voice.beats.slice(0, 7)) {
            expect(beat.displayDuration).toBe(960 / 7);
        }
        expect(voice.beats.slice(7).map(b => b.displayStart)).toEqual([960, 1920, 2880]);
        expect(voice.beats.slice(0, 7).map(b => b.playbackDuration)).toEqual([137, 137, 137, 138, 137, 137, 137]);
        expect(voice.calculateDuration()).toBe(3840);
        expect(voice.beats[0].tupletGroup!.beats.length).toBe(7);
        expect(voice.beats[0].tupletGroup!.isFull).toBe(true);
    });

    it('nonuplet-ends-on-exact-tick', () => {
        const voice = firstVoice(`${'3.3.16{tu 9} '.repeat(9)} 3.3.2`, new Settings());

        expect(voice.beats.map(b => b.playbackStart)).toEqual([0, 213, 427, 640, 853, 1067, 1280, 1493, 1707, 1920]);
        expect(voice.calculateDuration()).toBe(3840);
    });

    it('consecutive-septuplets-end-on-exact-ticks', () => {
        const voice = firstVoice(`${septuplet} ${septuplet} 3.3.2`, new Settings());

        expect(voice.beats[7].playbackStart).toBe(960);
        expect(voice.beats[14].playbackStart).toBe(1920);
        expect(voice.beats[7].tupletGroup).not.toBe(voice.beats[0].tupletGroup);
        expect(voice.calculateDuration()).toBe(3840);
    });

    it('mixed-septuplet-ends-on-exact-tick', () => {
        const voice = firstVoice(`3.3.8{tu 7} ${'3.3.16{tu 7} '.repeat(5)} 3.3.4 3.3.2`, new Settings());

        expect(voice.beats.map(b => b.playbackStart)).toEqual([0, 274, 411, 549, 686, 823, 960, 1920]);
        expect(voice.beats[0].tupletGroup!.beats.length).toBe(6);
    });

    it('septuplet-aligns-with-other-voice', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\voice ${septuplet} 3.3.4 3.3.2
            \\voice 5.4.4 5.4.4 5.4.2
        `);
        const voices = score.tracks[0].staves[0].bars[0].voices;

        expect(voices[0].beats[7].displayStart).toBe(voices[1].beats[1].displayStart);
        expect(voices[0].beats[7].playbackStart).toBe(voices[1].beats[1].playbackStart);
    });

    it('bend-in-septuplet-keeps-whole-ticks', () => {
        const settings = new Settings();
        settings.setSongBookModeSettings();
        const voice = firstVoice(`3.3{b (0 4)}.16{tu 7} ${'3.3.16{tu 7} '.repeat(6)} 3.3.4 3.3.2`, settings);

        expect(voice.beats[0].graceType).toBe(GraceType.BendGrace);
        for (const beat of voice.beats) {
            expect(Number.isInteger(beat.playbackStart)).toBe(true);
            expect(Number.isInteger(beat.playbackDuration)).toBe(true);
        }
        expect(voice.beats[0].playbackDuration + voice.beats[1].playbackDuration).toBe(137);
        expect(voice.beats[8].playbackStart).toBe(960);
    });
});

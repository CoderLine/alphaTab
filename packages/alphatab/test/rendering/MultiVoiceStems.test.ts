import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('MultiVoiceStemsTests', () => {
    /** The stem directions of the first notes of all voices in the first bar; `-` for a voice without notes. */
    function stems(voices: string[]): string {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        const tex = `\\track \\staff {score} \\voice ${voices.join(' \\voice ')}`;
        renderer.renderScore(ScoreLoader.loadAlphaTex(tex, settings), [0]);
        const bar = renderer.layout!.systems[0].allStaves[0].barRenderers[0] as ScoreBarRenderer;
        const directions: string[] = [];
        for (const voice of bar.bar.voices) {
            const beat = voice.beats.find(b => b.notes.length > 0);
            directions.push(!beat ? '-' : bar.getBeatDirection(beat) === BeamDirection.Up ? 'up' : 'down');
        }
        return directions.join(' ');
    }

    it('all-voices', () => {
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2'])).toBe('up down');
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.2 E4.2'])).toBe('up down up');
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.2 E4.2', 'A3.2 A3.2'])).toBe('up down up down');
    });

    it('beams-and-flags', () => {
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.8 E4.8 r.4 r.2'])).toBe('up down up');
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.8 r.8 r.4 r.2'])).toBe('up down up');
    });

    it('third-voice-as-second-one-in-use', () => {
        expect(stems(['C5.2 C5.2', '', 'E4.2 E4.2'])).toBe('up - down');
        expect(stems(['', 'C5.2 C5.2', 'E4.2 E4.2'])).toBe('- down down');
        // a voice with rests is in use, one with only a text is not
        expect(stems(['C5.2 C5.2', 'r.1', 'E4.2 E4.2'])).toBe('up - up');
        expect(stems(['C5.2 C5.2', '().1 {txt "Text"}', 'E4.2 E4.2'])).toBe('up - down');
    });

    it('third-voice-as-first-one-in-use', () => {
        expect(stems(['', '', 'E4.2 E4.2', 'A3.2 A3.2'])).toBe('- - up down');
    });

    it('directions-of-the-file-win', () => {
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.2 {beam down} E4.2 {beam down}'])).toBe('up down down');
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.2 {beam invert} E4.2'])).toBe('up down down');
    });
});

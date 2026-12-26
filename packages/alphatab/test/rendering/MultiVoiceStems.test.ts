import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('MultiVoiceStemsTests', () => {
    const noteHeadWidth = 10.62;

    function createRenderer(): ScoreRenderer {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        return renderer;
    }

    function render(renderer: ScoreRenderer, voices: string[]): void {
        const tex = `\\track \\staff {score} \\voice ${voices.join(' \\voice ')}`;
        renderer.renderScore(ScoreLoader.loadAlphaTex(tex, renderer.settings), [0]);
    }

    /** The stem directions of the first beats of all voices; `-` for a voice without content. */
    function stems(voices: string[]): string {
        const renderer = createRenderer();
        render(renderer, voices);
        const bar = renderer.layout!.systems[0].allStaves[0].barRenderers[0] as ScoreBarRenderer;
        const directions: string[] = [];
        for (const voice of bar.bar.voices) {
            const isUp = !voice.isEmpty && bar.getBeatDirection(voice.beats[0]) === BeamDirection.Up;
            directions.push(voice.isEmpty ? '-' : isUp ? 'up' : 'down');
        }
        return directions.join(' ');
    }

    /** The left edges of all black note heads, from the lowest note to the highest and from left to right. */
    function noteHeads(voices: string[]): number[] {
        const renderer = createRenderer();
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        render(renderer, voices);
        const heads: number[][] = [];
        for (const group of svg.split('<g transform="translate(')) {
            if (group.indexOf(`&#${MusicFontSymbol.NoteheadBlack as number};`) >= 0) {
                const position = group.substring(0, group.indexOf(')')).split(' ');
                heads.push([Number.parseFloat(position[0]), Number.parseFloat(position[1])]);
            }
        }
        heads.sort((a, b) => (a[1] === b[1] ? a[0] - b[0] : b[1] - a[1]));
        return heads.map(h => h[0]);
    }

    it('third-voice-is-up-beside-two-voices', () => {
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.2 E4.2'])).toBe('up down up');
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.2 E4.2', 'A3.2 A3.2'])).toBe('up down up down');
    });

    it('third-voice-is-down-beside-one-voice', () => {
        expect(stems(['C5.2 C5.2', '', 'E4.2 E4.2'])).toBe('up - down');
        expect(stems(['', 'C5.2 C5.2', 'E4.2 E4.2'])).toBe('- down down');
    });

    it('written-direction-of-the-third-voice-wins', () => {
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.2 {beam down} E4.2'])).toBe('up down down');
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'E4.2 {beam invert} E4.2'])).toBe('up down down');
    });

    it('rest-of-the-third-voice-keeps-to-the-lower-voices', () => {
        expect(stems(['C5.2 C5.2', 'C4.2 C4.2', 'r.2 E4.2'])).toBe('up down down');
    });

    it('second-voice-is-clear-of-a-unison-of-up-stems', () => {
        const heads = noteHeads(['C5.4', 'B4.4', 'C5.4']);
        expect(heads.length).toBe(3);
        expect(heads[2]).toBeGreaterThan(heads[1] + noteHeadWidth * 0.8);
        expect(heads[0]).toBeGreaterThan(heads[2] + noteHeadWidth);
    });

    it('second-voice-stands-below-the-second-of-a-chord', () => {
        const heads = noteHeads(['(C5 D5).4', 'B4.4']);
        expect(heads.length).toBe(3);
        expect(heads[2]).toBeGreaterThan(heads[1] + noteHeadWidth * 0.8);
        expect(heads[0]).toBeCloseTo(heads[2], 5);
    });
});

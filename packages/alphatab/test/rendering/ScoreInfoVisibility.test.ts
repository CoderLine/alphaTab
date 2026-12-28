import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('ScoreInfoVisibilityTests', () => {
    it('elements-above-the-score-are-hidden-and-shown-again', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const score = ScoreLoader.loadAlphaTex('\\title "Song" \\chord ("Cmaj" 0 1 0 2 3 x) 3.3.1 | 3.3.1', settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 970;
        const parts: string[] = [];
        renderer.partialRenderFinished.on(r => {
            parts.push(r.renderResult as string);
        });
        const elements = [NotationElement.ScoreTitle, NotationElement.GuitarTuning, NotationElement.ChordDiagrams];
        const texts = ['Song', 'Guitar Standard Tuning', 'Cmaj'];

        for (const isVisible of [true, false, true]) {
            for (const element of elements) {
                settings.notation.elements.set(element, isVisible);
            }
            parts.splice(0, parts.length);
            renderer.renderScore(score, [0]);
            const svg = parts.join('');
            for (const text of texts) {
                expect(svg.indexOf(text) >= 0, `${text} visible=${isVisible}`).toBe(isVisible);
            }
        }
    });

    /**
     * Renders the first partial with the elements above the score.
     */
    function renderHeader(tex: string, tracks: number[], settings: Settings): string {
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 970;
        const parts: string[] = [];
        renderer.partialRenderFinished.on(r => {
            parts.push(r.renderResult as string);
        });
        renderer.renderScore(ScoreLoader.loadAlphaTex(tex, settings), tracks);
        return parts[0];
    }

    function textY(svg: string, text: string): number {
        for (const chunk of svg.split('<text ')) {
            if (chunk.indexOf(`>${text}</text>`) >= 0) {
                const start = chunk.indexOf(' y="') + 4;
                return Number.parseFloat(chunk.substring(start, chunk.indexOf('"', start)));
            }
        }
        return -1;
    }

    it('tunings-of-several-tracks-keep-a-line-for-the-track-name', () => {
        const settings = new Settings();
        const svg = renderHeader(
            '\\track "mono" \\tuning e4 b3 g3 d3 a2 e2 3.3.1 \\track "Guitar" \\tuning g2 d2 a1 e1 3.3.1',
            [0, 1],
            settings
        );
        const resources = settings.display.resources;
        const line =
            resources.elementFonts.get(NotationElement.GuitarTuning)!.size +
            resources.engravingSettings.tuningGlyphStringRowPadding;

        expect(textY(svg, 'mono')).toBe(0);
        expect(textY(svg, 'Guitar')).toBe(0);
        expect(textY(svg, 'Guitar Standard Tuning')).toBeGreaterThanOrEqual(line);
        expect(textY(svg, 'Bass Standard Tuning')).toBe(textY(svg, 'Guitar Standard Tuning'));
    });

    it('tuning-of-a-single-track-is-shown-without-track-name', () => {
        const svg = renderHeader('\\track "mono" \\tuning e4 b3 g3 d3 a2 e2 3.3.1', [0], new Settings());
        expect(textY(svg, 'mono')).toBe(-1);
        expect(textY(svg, 'Guitar Standard Tuning')).toBe(0);
    });
});

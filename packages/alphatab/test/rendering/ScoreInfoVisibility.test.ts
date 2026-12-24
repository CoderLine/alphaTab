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
});

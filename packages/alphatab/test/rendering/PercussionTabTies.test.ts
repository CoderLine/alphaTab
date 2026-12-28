import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('PercussionTabTiesTests', () => {
    it('tie-into-the-next-bar', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const score = ScoreLoader.loadAlphaTex(
            `\\track { instrument percussion } \\staff {tabs} \\articulation defaults
            "Snare (hit)"@3.1 | ("Snare (hit)"@3 {t}).1`,
            settings
        );
        const notes = score.tracks[0].staves[0].bars.map(b => b.voices[0].beats[0].notes[0]);
        expect(notes[1].tieOrigin).toBe(notes[0]);

        let svg = '';
        const renderer = new ScoreRenderer(settings);
        renderer.width = 600;
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        renderer.renderScore(score, [0]);

        expect(svg.includes('>38<')).toBe(true);
        expect(svg.includes('>(38)<')).toBe(true);
        expect(svg.includes('NaN')).toBe(false);
    });
});

import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Bar } from '@coderline/alphatab/model/Bar';
import type { Score } from '@coderline/alphatab/model/Score';
import type { RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class ReparsedRenderHints implements RenderHints {
    public reuseViewport?: boolean;
    public firstChangedMasterBar?: number;
}

// An app re-parses its text after every edit and renders from the edited bar on: the kept bars show the beats of
// the earlier score, all lookups are done with the beats of the new one.
describe('ReparsedPartialUpdateTests', () => {
    function parse(barCount: number, settings: Settings): Score {
        let tex = '';
        for (let t = 0; t < 2; t++) {
            tex += `\\track "T${t}" \\staff {score tabs} `;
            for (let b = 0; b < barCount; b++) {
                tex += `${b > 0 ? '|' : ''} 1.1.4 2.1.4 3.1.4 4.1.4 `;
            }
        }
        return ScoreLoader.loadAlphaTex(tex, settings);
    }

    function position(bar: Bar): string {
        return `track ${bar.staff.track.index} bar ${bar.index}`;
    }

    it('lookups-find-the-bars-and-beats-of-the-new-score', () => {
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Page;
        settings.display.barsPerRow = 2;
        settings.core.enableLazyLoading = true;
        settings.core.engine = 'svg';

        const renderer = new ScoreRenderer(settings);
        renderer.width = 1000;
        renderer.renderScore(parse(6, settings), [0, 1]);

        const score = parse(7, settings);
        const hints = new ReparsedRenderHints();
        hints.firstChangedMasterBar = 5;
        renderer.renderScore(score, [0, 1], hints);

        const lookup = renderer.boundsLookup!;
        for (const track of score.tracks) {
            for (const bar of track.staves[0].bars) {
                for (const staffId of [ScoreBarRenderer.StaffId, TabBarRenderer.StaffId]) {
                    const barRenderer = renderer.layout!.getRendererForBar(staffId, bar);
                    expect(position(barRenderer!.bar)).toBe(position(bar));
                }
                for (const beat of bar.voices[0].beats) {
                    const all = lookup.findBeats(beat)!;
                    // score and tablature
                    expect(all.length).toBe(2);
                    expect(all[0] === lookup.findBeat(beat)).toBe(true);
                    for (const found of all) {
                        expect(position(found.beat.voice.bar)).toBe(position(bar));
                        expect(found.beat.index).toBe(beat.index);
                    }
                }
            }
        }
    });

    it('multi-bar-rests-and-simile-bars-are-found', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        const score = ScoreLoader.loadAlphaTex(
            '\\track { multiBarRest } \\staff {score} C4.1 | r.1 | r.1 | r.1 | D4.1 | \\simile simple r.1 | \\simile none E4.1',
            settings
        );
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1000;
        renderer.renderScore(score, [0]);

        const bars = score.tracks[0].staves[0].bars;
        const rendererBars = bars.map(b => renderer.layout!.getRendererForBar(ScoreBarRenderer.StaffId, b)!.bar.index);
        expect(rendererBars).toEqual([0, 1, 1, 1, 4, 5, 6]);

        for (const i of [0, 4, 5, 6]) {
            const beat = bars[i].voices[0].beats[0];
            expect(renderer.boundsLookup!.findBeat(beat)!.beat === beat, `bar ${i}`).toBe(true);
        }
    });
});

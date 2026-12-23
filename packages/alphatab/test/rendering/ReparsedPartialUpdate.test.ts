import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Bar } from '@coderline/alphatab/model/Bar';
import type { Score } from '@coderline/alphatab/model/Score';
import { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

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
        renderer.renderScore(score, [0, 1], { firstChangedMasterBar: 5 });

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
                    expect(all[0]).toBe(lookup.findBeat(beat));
                    for (const found of all) {
                        expect(position(found.beat.voice.bar)).toBe(position(bar));
                        expect(found.beat.index).toBe(beat.index);
                    }
                }
            }
        }
    });
});

import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { MasterBarBounds } from '@coderline/alphatab/rendering/utils/MasterBarBounds';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';
import { VisualTestHelper } from '../visualTests/VisualTestHelper';

// The helper note heads of a bend stand before the next beat of its own voice. Beats of other voices, staves and
// tracks in between give them space, too.
describe('BendSpacing', () => {
    const sixteenths = `:16 ${'A4 '.repeat(16)}`;

    /** The bars in the width they need on their own. */
    async function layout(tex: string): Promise<MasterBarBounds[]> {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.core.engine = 'svg';
        settings.display.layoutMode = LayoutMode.Horizontal;
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.error.on(e => {
            throw e;
        });
        renderer.width = 1000;
        renderer.renderScore(
            score,
            score.tracks.map(t => t.index)
        );
        return renderer.boundsLookup!.staffSystems[0].bars;
    }

    /** The guitar bars above bars with sixteenths on another track. */
    function overSixteenths(bars: string[]): string {
        const keys = bars.map(_ => sixteenths).join(' | ');
        return `\\track "Guitar" \\staff {score tabs} ${bars.join(' | ')} \\track "Keys" \\staff {score} ${keys}`;
    }

    /** The distances between the notes of the first staff in `bar`. */
    function distances(bar: MasterBarBounds): number[] {
        const beats = bar.bars[0].beats;
        const result: number[] = [];
        for (let i = 1; i < beats.length; i++) {
            result.push(beats[i].onNotesX - beats[i - 1].onNotesX);
        }
        return result;
    }

    it('long-bend-over-faster-track', async () => {
        const bars = await layout(overSixteenths([':1 5.3', '5.3', '5.3{b (0 4)}', '5.3{b (0 4 0)}', '5.3']));
        expect(bars[2].visualBounds.w).toBe(bars[1].visualBounds.w);
        expect(bars[3].visualBounds.w).toBe(bars[1].visualBounds.w);
    });

    it('long-bend-over-faster-voice', async () => {
        const low = `:16 ${'0.6 '.repeat(16)}`;
        const bars = await layout(
            `\\staff {score tabs} \\voice :1 5.3 | 5.3 | 5.3{b (0 4 0)} | 5.3 \\voice ${low} | ${low} | ${low} | ${low}`
        );
        expect(bars[2].visualBounds.w).toBe(bars[1].visualBounds.w);
    });

    it('short-bend-keeps-its-room', async () => {
        const eighths = `:8 ${'5.3{b (0 4 0)} 6.3 '.repeat(4)}`;
        const alone = await layout(`\\staff {score tabs} ${eighths} | ${eighths}`);
        const together = await layout(overSixteenths([eighths, eighths]));
        const room = distances(alone[1])[0];
        for (const distance of distances(together[1])) {
            expect(distance).toBeGreaterThanOrEqual(room);
            expect(distance).toBeLessThan(room * 1.1);
        }
    });

    it('long-and-short-bend-at-the-same-start', async () => {
        const rest = '5.3 '.repeat(15);
        const short = `:16 5.3{b (0 4)} ${rest}`;
        const bars = await layout(
            `\\track "A" \\staff {score tabs} :1 5.3 | 5.3 | 5.3{b (0 4 0)} | 5.3 ` +
                `\\track "B" \\staff {score tabs} :16 5.3 ${rest} | ${short} | ${short} | :16 5.3 ${rest}`
        );
        expect(bars[2].visualBounds.w).toBe(bars[1].visualBounds.w);
        expect(bars[2].visualBounds.w).toBeGreaterThan(bars[3].visualBounds.w);
    });

    it('bend-in-septuplet-keeps-its-room', async () => {
        // the ticks of septuplets are fractions, the start and duration of a beat do not add up to the next start
        const note = '5.3{tu 7 4} ';
        const bars: string[] = [];
        for (let i = 0; i < 13; i++) {
            bars.push(`:8 ${note.repeat(i)}5.3{b (0 4 0) tu 7 4} ${note.repeat(13 - i)}`);
        }
        const layouted = await layout(`\\staff {score tabs} ${bars.join(' | ')}`);
        const room = distances(layouted[1])[0];
        for (const bar of layouted) {
            for (const distance of distances(bar)) {
                expect(distance).toBeCloseTo(room, 1);
            }
        }
    });
});

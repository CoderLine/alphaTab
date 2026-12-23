import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { Score } from '@coderline/alphatab/model/Score';
import type { Staff } from '@coderline/alphatab/model/Staff';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * Renders to SVG and holds the painted partials of the last render.
 * @internal
 */
class PartialRecorder {
    public readonly renderer: ScoreRenderer;
    public partials: RenderFinishedEventArgs[] = [];
    public finishedCount: number = 0;
    public errors: string[] = [];

    public constructor(layoutMode: LayoutMode) {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        settings.display.layoutMode = layoutMode;
        settings.display.barCountPerPartial = 2;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 800;
        renderer.preRender.on(_ => {
            this.partials = [];
        });
        renderer.partialRenderFinished.on(e => {
            this.partials.push(e);
        });
        renderer.renderFinished.on(_ => {
            this.finishedCount++;
        });
        renderer.error.on(e => {
            this.errors.push(e.message);
        });
        this.renderer = renderer;
    }

    public load(tex: string): Score {
        return ScoreLoader.loadAlphaTex(tex, this.renderer.settings);
    }

    public systemPartials(): string {
        const parts: string[] = [];
        for (const p of this.partials) {
            if (p.firstMasterBarIndex >= 0) {
                parts.push(
                    `${p.firstMasterBarIndex}-${p.lastMasterBarIndex} ${p.x} ${p.width}x${p.height} ${PartialRecorder._withoutBeatIds(p.renderResult as string)}`
                );
            }
        }
        return parts.join('\n');
    }

    private static _withoutBeatIds(svg: string): string {
        const parts = svg.split(' class="_');
        let result = parts[0];
        for (let i = 1; i < parts.length; i++) {
            result += parts[i].substring(parts[i].indexOf('"') + 1);
        }
        return result;
    }

    public texts(): string {
        const parts: string[] = [];
        for (const p of this.partials) {
            parts.push(p.renderResult as string);
        }
        return parts.join('\n');
    }
}

describe('HiddenStavesTests', () => {
    const bars = 'C4 D4 E4 F4 | G4.2 A4.2 | r.1 | r.1 | r.1 | C5.8 *8 | C4.1 | D4.4 *4';

    function hide(staff: Staff): void {
        staff.showStandardNotation = false;
        staff.showTablature = false;
        staff.showSlash = false;
        staff.showNumbered = false;
    }

    /**
     * Expects the score with the hidden staff to paint what a score without that staff paints.
     */
    function expectSameSystems(hiddenTex: string, expectedTex: string): void {
        const hidden = new PartialRecorder(LayoutMode.Horizontal);
        const hiddenScore = hidden.load(hiddenTex);
        hide(hiddenScore.tracks[0].staves[0]);
        hidden.renderer.renderScore(
            hiddenScore,
            hiddenScore.tracks.map(t => t.index)
        );
        expect(hidden.errors.join('\n')).toBe('');

        const expected = new PartialRecorder(LayoutMode.Horizontal);
        const expectedScore = expected.load(expectedTex);
        expected.renderer.renderScore(
            expectedScore,
            expectedScore.tracks.map(t => t.index)
        );
        expect(hidden.partials.length).toBeGreaterThan(2);
        expect(hidden.systemPartials()).toBe(expected.systemPartials());
        hidden.renderer.destroy();
        expected.renderer.destroy();
    }

    it('horizontal-first-staff-hidden', () => {
        const track = '\\track "Piano" "pno."';
        expectSameSystems(
            `${track} \\staff {score} ${bars} \\staff {score} ${bars}`,
            `${track} \\staff {score} ${bars}`
        );
    });

    it('horizontal-first-track-hidden', () => {
        const names = '\\singleTrackTrackNamePolicy FirstSystem \\multiTrackTrackNamePolicy FirstSystem';
        const visible = `\\track "Piano" "pno." \\staff {score} ${bars} \\staff {score} ${bars}`;
        expectSameSystems(`${names} \\track "Flute" "fl." \\staff {score} ${bars} ${visible}`, `${names} ${visible}`);
    });

    it('horizontal-first-staff-hidden-multi-bar-rests', () => {
        const track = '\\track "Piano" "pno." { multiBarRest }';
        expectSameSystems(
            `${track} \\staff {score} ${bars} \\staff {score} ${bars}`,
            `${track} \\staff {score} ${bars}`
        );
    });

    function testAllHidden(layoutMode: LayoutMode): void {
        const recorder = new PartialRecorder(layoutMode);
        const renderer = recorder.renderer;
        const score = recorder.load(
            `\\title "Song Title" \\copyright "Song Copyright" \\track "Piano" \\staff {score} ${bars} \\staff {score} ${bars}`
        );
        hide(score.tracks[0].staves[0]);
        hide(score.tracks[0].staves[1]);

        renderer.renderScore(score, [0]);
        expect(recorder.errors.join('\n')).toBe('');
        expect(recorder.finishedCount).toBe(1);
        expect(recorder.systemPartials()).toBe('');
        expect(recorder.texts()).toContain('Song Copyright');
        if (layoutMode !== LayoutMode.Horizontal) {
            expect(recorder.texts()).toContain('Song Title');
        }
        expect(renderer.layout!.systems.length).toBe(0);
        expect(renderer.boundsLookup!.staffSystems.length).toBe(0);
        expect(renderer.boundsLookup!.findBeat(score.tracks[0].staves[0].bars[0].voices[0].beats[0])).toBe(null);
        expect(renderer.boundsLookup!.getBeatAtPos(10, 10)).toBe(null);

        renderer.width = 500;
        renderer.resizeRender();
        expect(recorder.errors.join('\n')).toBe('');
        expect(renderer.layout!.systems.length).toBe(0);
        // the horizontal layout does not react to a resize
        expect(recorder.finishedCount).toBe(layoutMode === LayoutMode.Horizontal ? 1 : 2);
        expect(recorder.systemPartials()).toBe('');

        // shown again on the same renderer
        score.tracks[0].staves[1].showStandardNotation = true;
        renderer.renderScore(score, [0]);
        expect(recorder.errors.join('\n')).toBe('');
        expect(renderer.layout!.systems.length).toBeGreaterThan(0);
        expect(recorder.systemPartials()).not.toBe('');
        renderer.destroy();
    }

    it('all-staves-hidden-page', () => {
        testAllHidden(LayoutMode.Page);
    });

    it('all-staves-hidden-parchment', () => {
        testAllHidden(LayoutMode.Parchment);
    });

    it('all-staves-hidden-horizontal', () => {
        testAllHidden(LayoutMode.Horizontal);
    });
});

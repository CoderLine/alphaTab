/**
 * The elements the browser UI facade returns for a beat and the ones playback highlighting marks, over the real
 * renderer and render surface.
 *
 * @target web
 */
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerSettings } from '@coderline/alphatab/PlayerSettings';
import { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { BrowserUiFacade } from '@coderline/alphatab/platform/javascript/BrowserUiFacade';
import { WebHost } from '@coderline/alphatab/platform/javascript/host/WebHost';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';
import { type FakeElement, FakeWindow } from './FakeDom';

describe('BeatElementsTests', () => {
    class Fixture {
        public readonly settings = new Settings();
        public readonly surface: AlphaTabSurface;
        public readonly renderer: ScoreRenderer;
        public readonly facade: BrowserUiFacade;
        /** Replaces what a part draws, e.g. by a canvas element. */
        public resultOverride: unknown = undefined;
        private readonly _window = new FakeWindow();
        private readonly _host: WebHost;
        private _session = 0;

        public constructor() {
            const root = this._window.document.createElement('div');
            root.offsetWidth = 1000;
            root.offsetHeight = 600;
            this._window.document.body.appendChild(root);
            const player = new PlayerSettings();
            this.surface = new AlphaTabSurface(
                () => 0,
                () => {}
            );
            this._host = new WebHost(
                root as unknown as HTMLElement,
                'at',
                () => player,
                () => false
            );
            this._host.attach(this.surface);

            // the constructor requires a browser
            this.facade = Object.create(BrowserUiFacade.prototype) as BrowserUiFacade;
            const facade = this.facade as unknown as Record<string, unknown>;
            facade.browser = { host: this._host };
            facade._surface = this.surface;

            this.settings.core.engine = 'svg';
            this.settings.display.barsPerRow = 2;
            const model = this.surface.renderSurface;
            const renderer = new ScoreRenderer(this.settings);
            this.renderer = renderer;
            renderer.width = 1000;
            renderer.partialLayoutFinished.on(r => model.add(r, this._session));
            renderer.partialRenderFinished.on(r => {
                if (this.resultOverride !== undefined) {
                    r.renderResult = this.resultOverride;
                }
                model.fill(r, this._session, this.surface.renderScale);
            });
            renderer.renderFinished.on(r => model.endLayout(this._session, r.totalWidth, r.totalHeight));
            this.surface.requestRenderResult = id => renderer.renderResult(id);
        }

        public parse(barCount: number): Score {
            let tex = '';
            for (let t = 0; t < 2; t++) {
                tex += `\\track "T${t}" \\staff {score tabs} `;
                for (let b = 0; b < barCount; b++) {
                    tex += `${b > 0 ? '|' : ''} 1.1.4 2.1.4 3.1.4 4.1.4 `;
                }
            }
            return ScoreLoader.loadAlphaTex(tex, this.settings);
        }

        public render(score: Score, firstChangedMasterBar?: number): void {
            this._session++;
            this.surface.renderSurface.beginLayout(this._session);
            this.renderer.renderScore(
                score,
                [0, 1],
                firstChangedMasterBar === undefined ? undefined : { firstChangedMasterBar, reuseViewport: true }
            );
        }

        public setAllVisible(visible: boolean): void {
            for (let i = 0; i < this.surface.renderSurface.count; i++) {
                const p = this._host.painter.placeholderAt(i) as unknown as FakeElement;
                this._window.intersectionObserverOf(p).report(p, visible, 1000, 500);
            }
        }

        public elements(beat: Beat): FakeElement[] {
            return Array.from(this.facade.getBeatElements(beat)) as unknown as FakeElement[];
        }
    }

    function beats(score: Score): Beat[] {
        return score.tracks.flatMap(t => t.staves[0].bars.flatMap(b => b.voices[0].beats));
    }

    it('returns-the-groups-of-score-and-tab-while-the-part-is-shown', () => {
        const f = new Fixture();
        const score = f.parse(6);
        f.render(score);
        for (const beat of beats(score)) {
            expect(f.elements(beat)).toEqual([]);
        }

        f.setAllVisible(true);
        const seen = new Set<FakeElement>();
        for (const beat of beats(score)) {
            const elements = f.elements(beat);
            expect(elements.length).toBe(2);
            for (const e of elements) {
                seen.add(e);
            }
        }
        expect(seen.size).toBe(beats(score).length * 2);

        f.setAllVisible(false);
        expect(f.elements(beats(score)[0])).toEqual([]);
    });

    it('is-empty-when-the-render-engine-draws-no-svg', () => {
        const f = new Fixture();
        f.resultOverride = Object.assign(new FakeWindow().document.createElement('canvas'), { nodeType: 1 });
        const score = f.parse(2);
        f.render(score);
        f.setAllVisible(true);
        expect(f.surface.renderSurface.shownIndexOf(0)).toBeGreaterThanOrEqual(0);
        expect(f.elements(beats(score)[0])).toEqual([]);
    });

    it('finds-and-highlights-the-beats-of-a-re-parsed-score-in-kept-parts', () => {
        const f = new Fixture();
        f.render(f.parse(6));
        f.setAllVisible(true);

        const rendered: string[] = [];
        f.renderer.partialRenderFinished.on((r: RenderFinishedEventArgs) => {
            rendered.push(`${r.firstMasterBarIndex}-${r.lastMasterBarIndex}`);
        });
        const score = f.parse(7);
        f.render(score, 5);
        f.setAllVisible(true);
        // bars 0-3 are kept
        expect(rendered.filter(r => !r.startsWith('-1'))).toEqual(['4-5', '6-6']);

        const surface = f.surface.renderSurface;
        for (const beat of beats(score)) {
            const elements = f.elements(beat);
            expect(elements.length).toBe(2);
            surface.highlight(BeatContainerGlyph.getGroupId(beat), beat.voice.bar.index);
            const highlighted = beats(score).filter(b => f.elements(b).some(e => e.classes.includes('at-highlight')));
            expect(highlighted).toEqual([beat]);
            surface.removeHighlights();
        }
    });
});

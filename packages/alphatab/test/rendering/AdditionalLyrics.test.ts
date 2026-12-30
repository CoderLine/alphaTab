import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { LyricsPlacement } from '@coderline/alphatab/model/RenderStylesheet';
import type { Score } from '@coderline/alphatab/model/Score';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import type { AdditionalLyricsContainerGlyph } from '@coderline/alphatab/rendering/glyphs/AdditionalLyricsContainerGlyph';
import type { AdditionalLyricsGlyph } from '@coderline/alphatab/rendering/glyphs/AdditionalLyricsGlyph';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('AdditionalLyricsTests', () => {
    function song(): Score {
        return ScoreLoader.loadAlphaTex(`
            \\track "Bass" \\staff {score} :2 C3 D3
            \\track "Drums" \\staff {score} \\instrument percussion \\lyrics "RH+RF LH"
            :4 (42 36) 38 :2 42
            \\track "Voice" \\staff {score} \\lyrics "One and Two end"
            C4.8 D4.8 E4.4 r.4 G4.4
        `);
    }

    function createRenderer(settings: Settings): ScoreRenderer {
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        renderer.error.on(e => {
            throw e;
        });
        return renderer;
    }

    function additionalSyllables(bar: BarRendererBase): AdditionalLyricsGlyph[] {
        const band = bar.bottomEffects.getBand(bar.bar.voices[0], 'EffectAdditionalLyrics')!;
        return (band.glyphs[0] as AdditionalLyricsContainerGlyph).syllables;
    }

    function onTimeX(bar: BarRendererBase, beat: Beat): number {
        const container = bar.getBeatContainer(beat)!;
        return bar.beatGlyphsStart + container.x + container.onTimeX;
    }

    function render(score: Score, tracks: number[], settings: Settings): string {
        const renderer = createRenderer(settings);
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        renderer.renderScore(score, tracks);
        renderer.destroy();
        return svg;
    }

    it('keeps the own lyrics independent and shows the chosen singer once', () => {
        const score = song();
        const settings = new Settings();
        expect(settings.notation.additionalLyricsTrackIndex).toBe(-1);
        for (const index of [-1, -2, 0, 1, 3]) {
            settings.notation.additionalLyricsTrackIndex = index;
            const svg = render(score, [1], settings);
            expect(svg.includes('>One<')).toBe(false);
            expect(svg.includes('>RH RF<')).toBe(true);
        }
        settings.notation.additionalLyricsTrackIndex = 2;
        for (const tracks of [[1], [0], [1, 0], [0, 1], [1, 2], [2], [2, 0, 1]]) {
            const svg = render(score, tracks, settings);
            const first = svg.indexOf('>One<');
            expect(first).toBeGreaterThan(-1);
            expect(svg.indexOf('>One<', first + 1)).toBe(-1);
            expect(svg.includes('>RH RF<')).toBe(tracks.includes(1));
        }
        settings.notation.elements.set(NotationElement.EffectLyrics, false);
        const lead = render(score, [1], settings);
        expect(lead.includes('>One<')).toBe(true);
        expect(lead.includes('>RH RF<')).toBe(false);
        expect(render(score, [1, 2], settings).includes('>One<')).toBe(false);
        settings.notation.elements.set(NotationElement.EffectAdditionalLyrics, false);
        expect(render(score, [1], settings).includes('>One<')).toBe(false);
        settings.notation.elements.clear();
        score.stylesheet.lyricsPlacement = LyricsPlacement.Hidden;
        expect(render(score, [1], settings).includes('>One<')).toBe(false);
    });

    it('interpolates between anchors and from the last beat to the barline', () => {
        const score = song();
        const settings = new Settings();
        settings.notation.additionalLyricsTrackIndex = 2;
        const renderer = createRenderer(settings);
        renderer.renderScore(score, [1]);
        const bar = renderer.layout!.systems[0].allStaves[0].barRenderers[0];
        const glyphs = additionalSyllables(bar);
        const beats = bar.bar.voices[0].beats;
        const first = onTimeX(bar, beats[0]);
        const second = onTimeX(bar, beats[1]);
        const last = onTimeX(bar, beats[2]);
        expect(glyphs.length).toBe(4);
        expect(glyphs[0].x).toBeCloseTo(first, 4);
        expect(glyphs[2].x).toBeCloseTo(second, 4);
        expect(glyphs[1].x).toBeCloseTo((first + second) / 2, 4);
        expect(glyphs[3].x).toBeCloseTo((last + bar.beatGlyphsStart + bar.voiceContainer.width) / 2, 4);
        renderer.destroy();
    });

    it('uses the first staff and keeps equal beat distances on resize', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track "Guitar" \\staff {score} :4 C4 C4 C4 C4
            \\track "Choir" \\staff {score} \\lyrics "One extraordinary word" :8 C5 D5 E5 r :2 G5
            \\staff {score} \\lyrics "Other" C4.1
        `);
        const settings = new Settings();
        settings.notation.additionalLyricsTrackIndex = 1;
        const renderer = createRenderer(settings);
        renderer.renderScore(score, [0]);
        const staff = score.tracks[1].staves[0];
        expect(renderer.layout!.additionalLyricsStaff === staff).toBe(true);
        const rows = renderer.layout!.lyricsRows.get(staff)!;
        for (const width of [600, 1050, 1200]) {
            renderer.width = width;
            renderer.resizeRender();
            expect(renderer.layout!.lyricsRows.get(staff) === rows).toBe(true);
            const bar = renderer.layout!.systems[0].allStaves[0].barRenderers[0];
            const beats = bar.bar.voices[0].beats;
            const x = beats.map(b => onTimeX(bar, b));
            expect(x[1] - x[0]).toBeCloseTo(x[2] - x[1], 4);
            expect(x[1] - x[0]).toBeCloseTo(x[3] - x[2], 4);
            const glyphs = additionalSyllables(bar);
            expect(glyphs[1].x).toBeCloseTo((x[0] + x[1]) / 2, 4);
            // A system narrower than a single bar squeezes even the minimum spacing.
            if (width >= 1050) {
                expect(glyphs[1].getBoundingBoxLeft()).toBeGreaterThan(glyphs[0].getBoundingBoxRight());
            }
        }
        renderer.destroy();
    });

    it('adds nothing if only another staff of the track has lyrics', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track "Guitar" \\staff {score} C4.1
            \\track "Piano" \\staff {score} C4.1 \\staff {score} \\lyrics "Word" C4.1
        `);
        const settings = new Settings();
        settings.notation.additionalLyricsTrackIndex = 1;
        expect(render(score, [0], settings).includes('>Word<')).toBe(false);
    });

    it('reserves room for own lyrics on a grace note ending the bar', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track "Voice" \\staff {score} \\lyrics "one two wonderful splendid next"
            C4.4 D4.4 r.4 E4.4 F4.8{gr} | G4.4 r.4 r.2
        `);
        const renderer = createRenderer(new Settings());
        renderer.renderScore(score, [0]);
        const bar = renderer.layout!.systems[0].allStaves[0].barRenderers[0];
        const glyphs = bar.bottomEffects.getBand(bar.bar.voices[0], 'EffectLyrics')!.glyphs;
        expect(glyphs.length).toBe(4);
        expect(glyphs[3].getBoundingBoxLeft()).toBeGreaterThan(glyphs[2].getBoundingBoxRight());
        renderer.destroy();
    });

    it('keeps the partials of the horizontal layout small', () => {
        const bars = 30;
        const score = ScoreLoader.loadAlphaTex(`
            \\track "Bass" \\staff {score} ${'C3.1 | '.repeat(bars)}
            \\track "Voice" \\staff {score} \\lyrics "${'word '.repeat(bars)}" ${'C4.1 | '.repeat(bars)}
        `);
        const settings = new Settings();
        settings.display.layoutMode = LayoutMode.Horizontal;
        settings.notation.additionalLyricsTrackIndex = 1;
        const renderer = createRenderer(settings);
        let partials = 0;
        renderer.partialRenderFinished.on(_ => {
            partials++;
        });
        renderer.renderScore(score, [0]);
        expect(partials).toBeGreaterThanOrEqual(bars / settings.display.barCountPerPartial);
        renderer.destroy();
    });

    it('keeps the rows of a voice while another voice rests', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track "Bass" \\staff {score} C3.1 | C3.1
            \\track "Voice" \\staff {score} \\lyrics "one two" \\lyrics "low er sing on" {voice 1}
            \\voice C5.2 D5.2 | r.1
            \\voice C4.2 D4.2 | C4.2 D4.2
        `);
        const settings = new Settings();
        settings.notation.additionalLyricsTrackIndex = 1;
        const renderer = createRenderer(settings);
        renderer.renderScore(score, [0]);
        const bars = renderer.layout!.systems[0].allStaves[0].barRenderers;
        const both = additionalSyllables(bars[0]);
        const second = additionalSyllables(bars[1]);
        expect(both.length).toBe(4);
        expect(both[2].y).toBeGreaterThan(both[0].y);
        expect(second.length).toBe(2);
        expect(second[0].y).toBe(both[2].y);
        renderer.destroy();
    });

    it('joins simultaneous syllables only for display and preserves their connectors', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track "Backing" \\staff {score} C3.1
            \\track "Lead" \\staff {score} \\lyrics "Mon-day with me love_ me once"
            :8 D4{gr} C4.4 D4{gr} C4.4 D4{gr} C4.4 D4{gr} C4.4
        `);
        const settings = new Settings();
        settings.notation.additionalLyricsTrackIndex = 1;
        const svg = render(score, [0], settings);
        for (const syllable of ['Mon-day', 'with me', 'love me', 'once']) {
            expect(svg.includes(`>${syllable}<`)).toBe(true);
        }
        const copy = ScoreLoader.loadScoreFromBytes(new Gp7Exporter().export(score));
        expect(copy.tracks[0].staves[0].lyrics).toBeNull();
        expect(copy.tracks[1].staves[0].lyrics![0].getSyllable(0)).toBe('Mon');
        expect(copy.tracks[1].staves[0].lyrics![0].getSyllable(1)).toBe('day');
    });
});

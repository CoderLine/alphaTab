import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { LyricsPlacement } from '@coderline/alphatab/model/RenderStylesheet';
import type { Score } from '@coderline/alphatab/model/Score';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('SharedLyricsTests', () => {
    function song(): Score {
        return ScoreLoader.loadAlphaTex(`
            \\track "Voice" \\staff {score} \\lyrics "One and Two end"
            C4.8 D4.8 E4.4 r.4 G4.4
            \\track "Drums" \\staff {score} \\instrument percussion \\lyrics "RH+RF LH"
            :4 (42 36) 38 :2 42
            \\track "Guitar" \\staff {score tabs}
            0.1.2 2.1.2
        `);
    }

    function render(score: Score, tracks: number[], visible: boolean = true): string {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        settings.notation.elements.set(NotationElement.EffectLyrics, visible);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        renderer.renderScore(score, tracks);
        renderer.destroy();
        return svg;
    }

    it('keeps the local verses and shows the first track only once', () => {
        const score = song();
        const original = render(score, [1]);
        expect(original.includes('>One<')).toBe(false);
        expect(original.includes('>RH RF<')).toBe(true);
        score.stylesheet.showFirstTrackLyrics = true;
        const serialized = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), new Settings());
        expect(serialized.stylesheet.showFirstTrackLyrics).toBe(true);
        for (const tracks of [[1], [2], [1, 2], [2, 1], [1, 0], [0, 1, 2]]) {
            const svg = render(serialized, tracks);
            const first = svg.indexOf('>One<');
            expect(first).toBeGreaterThan(-1);
            expect(svg.indexOf('>One<', first + 1)).toBe(-1);
            expect(svg.includes('>RH RF<')).toBe(tracks.includes(1));
        }
        expect(render(score, [1], false).includes('>One<')).toBe(false);
        score.stylesheet.lyricsPlacement = LyricsPlacement.Hidden;
        expect(render(score, [1]).includes('>One<')).toBe(false);
    });

    it('aligns by musical time between beats and between the final beat and the barline', () => {
        const score = song();
        score.stylesheet.showFirstTrackLyrics = true;
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const renderer = new ScoreRenderer(settings);
        renderer.width = 900;
        renderer.renderScore(score, [1]);
        const bar = renderer.layout!.systems[0].allStaves[0].barRenderers[0];
        const glyphs = bar.bottomEffects.getBand(score.tracks[0].staves[0].bars[0].voices[0], 'SharedLyrics')!.glyphs;
        const beats = bar.bar.voices[0].beats;
        const first = bar.getBeatContainer(beats[0])!;
        const second = bar.getBeatContainer(beats[1])!;
        const last = bar.getBeatContainer(beats[2])!;
        const x = bar.beatGlyphsStart;
        expect(glyphs.length).toBe(4);
        expect(glyphs[0].x).toBeCloseTo(x + first.x + first.onTimeX, 4);
        expect(glyphs[2].x).toBeCloseTo(x + second.x + second.onTimeX, 4);
        expect(glyphs[1].x).toBeCloseTo((glyphs[0].x + glyphs[2].x) / 2, 4);
        expect(glyphs[3].x).toBeCloseTo(x + (last.x + last.onTimeX + bar.voiceContainer.width) / 2, 4);
        renderer.destroy();
    });

    it('keeps sung bars visible through rests without copying verses into the export', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track "Voice" \\staff {score} \\lyrics "Start fin-ish"
            C4.1 | D4.1 | E4.1
            \\track "Guitar" \\staff {score} r.1 | r.1 | r.1
        `);
        score.stylesheet.showFirstTrackLyrics = true;
        score.stylesheet.lyricsPlacement = LyricsPlacement.Above;
        score.stylesheet.perTrackMultiBarRest = new Set<number>([1]);
        const svg = render(score, [1]);
        expect(svg.includes('>fin<')).toBe(true);
        expect(svg.includes('>ish<')).toBe(true);
        expect(score.tracks[1].staves[0].lyrics).toBeNull();
        const copy = ScoreLoader.loadScoreFromBytes(new Gp7Exporter().export(score));
        expect(copy.tracks[1].staves[0].lyrics).toBeNull();
        expect(copy.stylesheet.showFirstTrackLyrics).toBe(false);
    });
});

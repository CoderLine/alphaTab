import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Score } from '@coderline/alphatab/model/Score';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * The first bar of a rendered range shows the time signature, tempo and other marks in effect there, also when they
 * were written before the range.
 */
describe('BarRangeStartTests', () => {
    function createSettings(startBar: number): Settings {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        settings.display.startBar = startBar;
        return settings;
    }

    function renderScore(score: Score, settings: Settings): string {
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1000;
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        renderer.renderScore(score, [0]);
        return svg;
    }

    function render(tex: string, startBar: number): string {
        const settings = createSettings(startBar);
        return renderScore(ScoreLoader.loadAlphaTex(tex, settings), settings);
    }

    function count(svg: string, text: string): number {
        let found = 0;
        let index = svg.indexOf(text);
        while (index >= 0) {
            found++;
            index = svg.indexOf(text, index + text.length);
        }
        return found;
    }

    function countSymbol(svg: string, symbol: MusicFontSymbol): number {
        return count(svg, `&#${symbol as number};`);
    }

    function expectTimeSignature(staff: string): void {
        const tex = `\\staff {${staff}} \\ts 7 8 3.3.4 | 3.3.4 | 3.3.4 | \\ts 3 8 3.3.4 | 3.3.4`;
        const full = render(tex, 1);
        expect(countSymbol(full, MusicFontSymbol.TimeSig7)).toBe(1);
        expect(countSymbol(full, MusicFontSymbol.TimeSig3)).toBe(1);
        const range = render(tex, 3);
        expect(countSymbol(range, MusicFontSymbol.TimeSig7)).toBe(1);
        expect(countSymbol(range, MusicFontSymbol.TimeSig3)).toBe(1);
        const change = render(tex, 4);
        expect(countSymbol(change, MusicFontSymbol.TimeSig7)).toBe(0);
        expect(countSymbol(change, MusicFontSymbol.TimeSig3)).toBe(1);
    }

    it('time-signature-score', () => {
        expectTimeSignature('score');
    });

    it('time-signature-tabs', () => {
        expectTimeSignature('tabs');
    });

    it('time-signature-slash', () => {
        expectTimeSignature('slash');
    });

    it('time-signature-numbered', () => {
        expectTimeSignature('numbered');
    });

    it('tempo-from-before-the-range', () => {
        const tex = '\\tempo 90 "Slow" 3.3.1 | \\tempo 140 "Fast" 3.3.1 | 3.3.1 | 3.3.1 | \\tempo 70 3.3.1';
        const range = render(tex, 4);
        expect(count(range, 'Slow')).toBe(0);
        expect(count(range, 'Fast')).toBe(1);
        expect(count(range, ' = 140')).toBe(1);
        expect(count(range, ' = 70')).toBe(1);

        const change = render(tex, 5);
        expect(count(change, 'Fast')).toBe(0);
        expect(count(change, ' = 70')).toBe(1);
    });

    it('tempo-change-within-the-first-bar', () => {
        const range = render('\\tempo 90 3.3.1 | 3.3.1 | 3.3.2 3.3.2 {tempo 60}', 3);
        expect(count(range, ' = 90')).toBe(1);
        expect(count(range, ' = 60')).toBe(1);
        expect(range.indexOf(' = 90')).toBeLessThan(range.indexOf(' = 60'));
    });

    it('tempo-hidden-in-the-file', () => {
        const range = render('\\tempo 90 3.3.1 | \\tempo (140 hide) 3.3.1 | 3.3.1', 3);
        expect(count(range, ' = ')).toBe(0);
    });

    it('tempo-absent', () => {
        const settings = createSettings(2);
        const score = ScoreLoader.loadAlphaTex('3.3.1 | 3.3.1', settings);
        score.masterBars[0].tempoAutomations = [];
        expect(count(renderScore(score, settings), ' = ')).toBe(0);
    });

    it('tempo-element-hidden', () => {
        const settings = createSettings(2);
        settings.notation.elements.set(NotationElement.EffectTempo, false);
        const score = ScoreLoader.loadAlphaTex('\\tempo 90 3.3.1 | 3.3.1', settings);
        expect(count(renderScore(score, settings), ' = ')).toBe(0);
    });

    function groupId(score: Score, bar: number): string {
        return BeatContainerGlyph.getGroupId(score.tracks[0].staves[0].bars[bar].voices[0].beats[0]);
    }

    /** The last of three bars with the same settings looks like the only bar of a score with these settings. */
    function expectSameAsSingleBar(staff: string): void {
        const start = `\\staff {${staff}} \\capo 3 \\tempo 90 "Slow"`;
        const bar = '\\ts 6 8 \\ft \\tf triplet8th \\ks g 3.3.2';
        const settings = createSettings(1);
        settings.notation.elements.set(NotationElement.BarNumber, false);
        settings.notation.elements.set(NotationElement.EffectDynamics, false);
        const singleScore = ScoreLoader.loadAlphaTex(`${start} ${bar}`, settings);
        const single = renderScore(singleScore, settings);
        expect(count(single, 'Slow')).toBe(1);
        expect(count(single, 'Capo. fret 3')).toBe(1);

        settings.display.startBar = 3;
        const score = ScoreLoader.loadAlphaTex(`${start} ${bar} | ${bar} | ${bar}`, settings);
        // the group of the beat is named after its position in the score
        const range = renderScore(score, settings)
            .split(`class="${groupId(score, 2)}"`)
            .join(`class="${groupId(singleScore, 0)}"`);
        expect(range).toBe(single);
    }

    it('same-as-a-single-bar-score', () => {
        expectSameAsSingleBar('score');
    });

    it('same-as-a-single-bar-tabs', () => {
        expectSameAsSingleBar('tabs');
    });

    it('same-as-a-single-bar-slash', () => {
        expectSameAsSingleBar('slash');
    });

    it('same-as-a-single-bar-numbered', () => {
        expectSameAsSingleBar('numbered');
    });

    it('triplet-feel-and-free-time-on-the-first-bar-only', () => {
        const tex = '\\ft \\tf triplet8th 3.3.1 | \\ft \\tf triplet8th 3.3.1 | \\ft \\tf triplet8th 3.3.1';
        expect(count(render(tex, 2), 'Free time')).toBe(1);
        expect(count(render(tex, 2), ' )')).toBe(count(render(tex, 1), ' )'));
    });

    it('numbered-key', () => {
        const tex = '\\staff {numbered} \\ks g 3.3.1 | 3.3.1 | 3.3.1';
        expect(count(render(tex, 1), '1 = ')).toBe(1);
        expect(count(render(tex, 3), '1 = ')).toBe(1);
    });

    it('score-is-not-modified', () => {
        const settings = createSettings(2);
        const score = ScoreLoader.loadAlphaTex('3.3.2 3.3.2 {tempo 60 "Slow"} | 3.3.1', settings);
        const range = renderScore(score, settings);
        expect(count(range, 'Slow')).toBe(1);
        expect(score.masterBars[1].tempoAutomations.length).toBe(0);
        expect(score.masterBars[0].tempoAutomations.length).toBe(2);
        expect(score.masterBars[0].tempoAutomations[1].ratioPosition).toBe(0.5);
    });
});

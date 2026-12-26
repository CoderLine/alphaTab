import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendType } from '@coderline/alphatab/model/BendType';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { FlatMidiEventGenerator } from 'test/audio/FlatMidiEventGenerator';
import { describe, expect, it } from 'vitest';

/**
 * Bends and whammys whose type is given explicitly can have fewer points than the importers write.
 */
describe('BendPointCountTests', () => {
    function render(tex: string): string {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        const score = ScoreLoader.loadAlphaTex(`\\staff {score tabs} ${tex}`, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 800;
        let svg = '';
        renderer.partialRenderFinished.on(e => {
            svg += e.renderResult as string;
        });
        renderer.renderScore(score, [0]);
        return svg;
    }

    function midi(tex: string, mode: NotationMode): string {
        const settings = new Settings();
        settings.notation.notationMode = mode;
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, settings, handler).generate();
        return handler.midiEvents.map(e => e.toString()).join('\n');
    }

    function expectSame(tex: string, complete: string): void {
        expect(render(tex)).toBe(render(complete));
        expect(midi(tex, NotationMode.GuitarPro)).toBe(midi(complete, NotationMode.GuitarPro));
        expect(midi(tex, NotationMode.SongBook)).toBe(midi(complete, NotationMode.SongBook));
    }

    function pointsText(points: BendPoint[]): string {
        return points.map(p => `${p.offset}:${p.value}`).join(' ');
    }

    it('prebend-with-one-point', () => {
        expect(render('3.3{b prebend (4)}.1')).toBe(render('3.3{b prebend (4 4)}.1'));
    });

    it('predive-with-one-point', () => {
        expect(render('3.3.1{tb predive (-4)}')).toBe(render('3.3.1{tb predive (-4 -4)}'));
    });

    it('bend-release-with-three-points', () => {
        expect(render('3.3{b bendrelease (0 4 0)}.1')).toBe(render('3.3{b bendrelease (0 4 4 0)}.1'));
    });

    it('bend-with-one-point', () => {
        expectSame('10.3{b (bend 4)}.2', '10.3{b (bend 4 4)}.2');
    });

    it('bend-release-with-one-point', () => {
        expectSame('10.3{b (bendrelease 4)}.2', '10.3{b (bendrelease 0 4 0)}.2');
    });

    it('bend-release-with-two-points', () => {
        expectSame('10.3{b (bendrelease 0 4)}.2', '10.3{b (bendrelease 0 4 0)}.2');
        expectSame('10.3{b (bendrelease 4 0)}.2', '10.3{b (bendrelease 0 4 0)}.2');
    });

    it('dip-with-one-point', () => {
        expectSame('10.3.2{tb (dip 4)}', '10.3.2{tb (dip 0 4 0)}');
    });

    it('dip-with-two-points', () => {
        expectSame('10.3.2{tb (dip 0 -4)}', '10.3.2{tb (dip 0 -4 0)}');
    });

    it('dip-with-two-points-and-a-style', () => {
        expectSame('10.3.2{tb (dip fast 0 -4)}', '10.3.2{tb (dip fast 0 -4 0)}');
        expectSame('10.3.2{tb (dip gradual 0 -4)}', '10.3.2{tb (dip gradual 0 -4 0)}');
    });

    it('completed-points-stay-the-same-when-finished-again', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex('10.3{b (bendrelease 4)}.2 10.3.2{tb (dip -4)}', settings);
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        for (let i = 0; i < 2; i++) {
            const note = beats[0].notes[0];
            expect(note.bendType).toBe(BendType.BendRelease);
            expect(pointsText(note.bendPoints!)).toBe('0:0 30:4 60:0');
            expect(note.maxBendPoint!.value).toBe(4);
            expect(beats[1].whammyBarType).toBe(WhammyType.Dip);
            expect(pointsText(beats[1].whammyBarPoints!)).toBe('0:0 30:-4 60:0');
            expect(beats[1].maxWhammyPoint!.value).toBe(0);
            expect(beats[1].minWhammyPoint!.value).toBe(-4);
            score.finish(settings);
        }
    });

    it('points-without-a-type-have-no-effect', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex('10.3{b (bendrelease 4)}.2 10.3.2{tb (dip -4)}', settings);
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        const note = beats[0].notes[0];
        note.bendPoints!.splice(1, 2);
        note.bendType = BendType.None;
        beats[1].whammyBarPoints!.splice(1, 2);
        beats[1].whammyBarType = WhammyType.None;
        score.finish(settings);
        expect(note.hasBend).toBe(false);
        expect(beats[1].hasWhammyBar).toBe(false);
    });
});

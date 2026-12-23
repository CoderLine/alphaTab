/**
 * The ids of bars, voices, beats, notes and grace groups are deprecated. Rendering, bounds, MIDI, the tick lookup and
 * highlighting must neither read them nor depend on their values: a score merged from two files repeats them.
 *
 * @target web
 */
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Score } from '@coderline/alphatab/model/Score';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { StaveProfile } from '@coderline/alphatab/StaveProfile';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

describe('ModelIdsTests', () => {
    const idReads: string[] = [];

    function repeatIds(score: Score): void {
        const repeat = (o: object) =>
            Object.defineProperty(o, 'id', {
                configurable: true,
                get() {
                    idReads.push(new Error('id read').stack!);
                    return 1;
                },
                set() {}
            });
        for (const beat of beatsOf(score)) {
            for (const o of [beat.voice.bar, beat.voice, beat, ...beat.notes]) {
                repeat(o);
            }
            if (beat.graceGroup) {
                repeat(beat.graceGroup);
            }
        }
    }

    function beatsOf(score: Score): Beat[] {
        return score.tracks.flatMap(t => t.staves.flatMap(s => s.bars.flatMap(b => b.voices.flatMap(v => v.beats))));
    }

    function render(renderer: ScoreRenderer, run: () => void): string[] {
        const parts: string[] = [];
        const unsubscribe = [
            renderer.partialRenderFinished.on(r => parts.push(r.renderResult as string)),
            renderer.error.on(e => {
                throw e;
            })
        ];
        run();
        for (const u of unsubscribe) {
            u();
        }
        return parts;
    }

    /** Everything alphaTab computes from the score, by name. */
    function outputs(score: Score, settings: Settings, width: number, renderer: ScoreRenderer): Map<string, string> {
        const result = new Map<string, string>();
        renderer.width = width;
        const parts = render(renderer, () =>
            renderer.renderScore(
                score,
                score.tracks.map(t => t.index)
            )
        );
        for (let i = 0; i < parts.length; i++) {
            result.set(`svg ${i}`, parts[i]);
        }

        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, settings, new AlphaSynthMidiFileHandler(midi, true));
        generator.generate();
        result.set('midi', midi.toBinary().join(','));

        const beats = beatsOf(score);
        const name = (b: Beat) =>
            [b.voice.bar.staff.track.index, b.voice.bar.staff.index, b.voice.bar.index, b.voice.index, b.index].join(
                '.'
            );
        const lookup = renderer.boundsLookup!;
        const bounds = beats.map(b => (lookup.findBeats(b) ?? []).map(f => [name(b), name(f.beat), f.realBounds]));
        result.set('bounds', JSON.stringify(bounds));

        const ticks = generator.tickLookup;
        result.set('ticks', beats.map(b => `${name(b)} ${ticks.getBeatStart(b)} ${b.timer}`).join('\n'));
        const highlights: string[] = [];
        for (const masterBar of ticks.masterBars) {
            for (let slice = masterBar.firstBeat; slice !== null; slice = slice.nextBeat) {
                highlights.push(slice.highlightedBeats.map(h => BeatContainerGlyph.getGroupId(h.beat)).join(' '));
            }
        }
        result.set('highlights', highlights.join('\n'));
        return result;
    }

    function expectSame(actual: Map<string, string>, expected: Map<string, string>): void {
        expect(Array.from(actual.keys())).toEqual(Array.from(expected.keys()));
        for (const [key, value] of expected) {
            expect(actual.get(key) === value, `${key} differs`).toBe(true);
        }
    }

    function check(load: (settings: Settings) => Score): void {
        idReads.length = 0;
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        settings.display.staveProfile = StaveProfile.Default;

        const reference = load(settings);
        const referenceRenderer = new ScoreRenderer(settings);
        const score = load(settings);
        const renderer = new ScoreRenderer(settings);
        repeatIds(score);
        expectSame(outputs(score, settings, 900, renderer), outputs(reference, settings, 900, referenceRenderer));
        expect(idReads).toEqual([]);

        // finishing creates the grace groups again, the layout keeps the sizes measured before
        for (const s of [reference, score]) {
            s.finish(settings);
        }
        repeatIds(score);
        const resize = (r: ScoreRenderer) =>
            render(r, () => {
                r.width = 600;
                r.resizeRender();
            });
        const resized = resize(renderer);
        expect(resized.length).toBeGreaterThan(0);
        expect(resized.join('\n') === resize(referenceRenderer).join('\n'), 'resize differs').toBe(true);
    }

    it('all-kinds-of-staves', () => {
        check(settings =>
            ScoreLoader.loadAlphaTex(
                `
                \\multiBarRest
                \\track "A" \\staff {score tabs slash numbered} \\ts 4 4
                3.3{gr}.8 5.3{timer}.4 5.3{b (0 4)}.4 5.3{t}.4 (1.1{h} 3.2{h}).8 (3.1 5.2).8 |
                \\simile simple r.1 |
                3.3{gr}.16 4.3{gr}.16 5.3.4 3.3{ss}.4 5.3{gr ob}.8 7.3.2 |
                r.1 | r.1 | r.1 |
                \\voice 1.1{slur s}.2 3.1{slur s}.4 7.1{sl}.8 8.1.8 \\voice :8 1.6{tu 3} 2.6{tu 3} 3.6{tu 3} 1.6.4 1.6{t}.2 |
                1.1.2 3.1.4 5.3{gr}.8
                \\track "B" \\staff {score}
                c4.4 {gr} c#4.4 c4 d4 e4 | r.1 | c4.1 | r.1 | r.1 | r.1 | c4.1 | c4.1
                `,
                settings
            )
        );
    });

    for (const file of [
        'guitarpro5/canon.gp5',
        'visual-tests/special-notes/grace-notes-advanced.gp',
        'visual-tests/special-notes/grace-notes.gp',
        'visual-tests/special-notes/tied-notes.gp'
    ]) {
        it(file, async () => {
            const data = await TestPlatform.loadFile(`test-data/${file}`);
            check(settings => ScoreLoader.loadScoreFromBytes(data, settings));
        });
    }
});

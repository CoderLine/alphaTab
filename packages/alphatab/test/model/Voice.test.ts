import { describe, expect, it } from 'vitest';
import { AlphaTexExporter } from '@coderline/alphatab/exporter/AlphaTexExporter';
import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { Bar } from '@coderline/alphatab/model/Bar';
import { Beat } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { MasterBar } from '@coderline/alphatab/model/MasterBar';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { Note } from '@coderline/alphatab/model/Note';
import { Score } from '@coderline/alphatab/model/Score';
import { Track } from '@coderline/alphatab/model/Track';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { Voice } from '@coderline/alphatab/model/Voice';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { FlatMidiEventGenerator, FlatNoteEvent } from 'test/audio/FlatMidiEventGenerator';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';

describe('VoiceTests', () => {
    const firstVoice = (tex: string, settings: Settings): Voice => {
        return ScoreLoader.loadAlphaTex(tex, settings).tracks[0].staves[0].bars[0].voices[0];
    };

    const septuplet = '3.3.16{tu 7} '.repeat(7);

    it('septuplet-ends-on-exact-tick', () => {
        const voice = firstVoice(`${septuplet} 3.3.4 3.3.4 3.3.4`, new Settings());

        expect(voice.beats.map(b => b.playbackStart)).toEqual([0, 137, 274, 411, 549, 686, 823, 960, 1920, 2880]);
        for (const beat of voice.beats.slice(0, 7)) {
            expect(beat.displayDuration).toBe(960 / 7);
        }
        expect(voice.beats.slice(7).map(b => b.displayStart)).toEqual([960, 1920, 2880]);
        expect(voice.beats.slice(0, 7).map(b => b.playbackDuration)).toEqual([137, 137, 137, 138, 137, 137, 137]);
        expect(voice.calculateDuration()).toBe(3840);
        expect(voice.beats[0].tupletGroup!.beats.length).toBe(7);
        expect(voice.beats[0].tupletGroup!.isFull).toBe(true);
    });

    it('nonuplet-ends-on-exact-tick', () => {
        const voice = firstVoice(`${'3.3.16{tu 9} '.repeat(9)} 3.3.2`, new Settings());

        expect(voice.beats.map(b => b.playbackStart)).toEqual([0, 213, 427, 640, 853, 1067, 1280, 1493, 1707, 1920]);
        expect(voice.calculateDuration()).toBe(3840);
    });

    it('consecutive-septuplets-end-on-exact-ticks', () => {
        const voice = firstVoice(`${septuplet} ${septuplet} 3.3.2`, new Settings());

        expect(voice.beats[7].playbackStart).toBe(960);
        expect(voice.beats[14].playbackStart).toBe(1920);
        expect(voice.beats[7].tupletGroup).not.toBe(voice.beats[0].tupletGroup);
        expect(voice.calculateDuration()).toBe(3840);
    });

    it('mixed-septuplet-ends-on-exact-tick', () => {
        const voice = firstVoice(`3.3.8{tu 7} ${'3.3.16{tu 7} '.repeat(5)} 3.3.4 3.3.2`, new Settings());

        expect(voice.beats.map(b => b.playbackStart)).toEqual([0, 274, 411, 549, 686, 823, 960, 1920]);
        expect(voice.beats[0].tupletGroup!.beats.length).toBe(6);
    });

    it('septuplet-aligns-with-other-voice', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\voice ${septuplet} 3.3.4 3.3.2
            \\voice 5.4.4 5.4.4 5.4.2
        `);
        const voices = score.tracks[0].staves[0].bars[0].voices;

        expect(voices[0].beats[7].displayStart).toBe(voices[1].beats[1].displayStart);
        expect(voices[0].beats[7].playbackStart).toBe(voices[1].beats[1].playbackStart);
    });

    it('bend-in-septuplet-keeps-whole-ticks', () => {
        const settings = new Settings();
        settings.setSongBookModeSettings();
        const voice = firstVoice(`3.3{b (0 4)}.16{tu 7} ${'3.3.16{tu 7} '.repeat(6)} 3.3.4 3.3.2`, settings);

        expect(voice.beats[0].graceType).toBe(GraceType.BendGrace);
        for (const beat of voice.beats) {
            expect(beat.playbackStart).toBe(Math.floor(beat.playbackStart));
            expect(beat.playbackDuration).toBe(Math.floor(beat.playbackDuration));
        }
        expect(voice.beats[0].playbackDuration + voice.beats[1].playbackDuration).toBe(137);
        expect(voice.beats[8].playbackStart).toBe(960);
    });

    function addNote(beat: Beat, string: number, fret: number): Note {
        const note = new Note();
        note.string = string;
        note.fret = fret;
        beat.addNote(note);
        beat.isEmpty = false;
        return note;
    }

    /**
     * Builds a score with one bar per entry of `filledVoicesPerBar`. Bar `i` has `voiceCounts[i]` voices,
     * the voices listed in `filledVoicesPerBar[i]` contain one beat, the others are empty.
     */
    const buildScore = (filledVoicesPerBar: number[][], voiceCounts: number[]): Score => {
        const score = new Score();
        const track = new Track();
        track.ensureStaveCount(1);
        score.addTrack(track);
        for (let i = 0; i < filledVoicesPerBar.length; i++) {
            score.addMasterBar(new MasterBar());
            const bar = new Bar();
            track.staves[0].addBar(bar);
            for (let v = 0; v < voiceCounts[i]; v++) {
                const voice = new Voice();
                bar.addVoice(voice);
                if (filledVoicesPerBar[i].indexOf(v) >= 0) {
                    voice.addBeat(new Beat());
                }
            }
        }
        return score;
    };

    it('finish-with-voice-missing-in-next-bar', () => {
        const score = buildScore([[0, 1], [0]], [2, 1]);
        const bars = score.tracks[0].staves[0].bars;

        score.finish(new Settings());

        expect(bars[0].voices[0].beats[0].nextBeat).toBe(bars[1].voices[0].beats[0]);
        expect(bars[0].voices[1].beats[0].nextBeat).toBe(null);
    });

    it('finish-with-empty-voice-in-next-bar', () => {
        const score = buildScore([[0], [], [0]], [1, 1, 1]);
        const bars = score.tracks[0].staves[0].bars;

        score.finish(new Settings());

        const added = bars[1].voices[0].beats[0];
        expect(added.isEmpty).toBe(true);
        expect(bars[0].voices[0].beats[0].nextBeat).toBe(added);
        expect(bars[2].voices[0].beats[0].previousBeat).toBe(added);
    });

    it('refinish-after-emptying-voice-updates-beat-links', () => {
        const settings = new Settings();
        const score = buildScore(
            [
                [0, 1],
                [0, 1],
                [0, 1]
            ],
            [2, 2, 2]
        );
        const bars = score.tracks[0].staves[0].bars;
        score.finish(settings);
        expect(bars[0].voices[1].beats[0].nextBeat).toBe(bars[1].voices[1].beats[0]);

        bars[1].voices[0].beats = [];
        bars[1].voices[1].beats = [];
        score.finish(settings);

        const added = bars[1].voices[0].beats[0];
        expect(bars[0].voices[0].beats[0].nextBeat).toBe(added);
        expect(bars[2].voices[0].beats[0].previousBeat).toBe(added);
        expect(bars[0].voices[1].beats[0].nextBeat).toBe(null);
        expect(bars[2].voices[1].beats[0].previousBeat).toBe(null);
    });

    it('refinish-after-removing-voice', () => {
        const settings = new Settings();
        const score = buildScore(
            [
                [0, 1],
                [0, 1]
            ],
            [2, 2]
        );
        const staff = score.tracks[0].staves[0];
        for (const bar of staff.bars) {
            for (const voice of bar.voices) {
                addNote(voice.beats[0], 1, 3);
            }
        }
        score.finish(settings);
        expect(staff.filledVoices.has(1)).toBe(true);

        for (const bar of staff.bars) {
            bar.voices.splice(1, 1);
        }
        score.finish(settings);

        expect(staff.filledVoices.has(1)).toBe(false);
        expect(staff.bars.map(b => b.voices.length)).toEqual([1, 1]);
    });

    /**
     * The voice patterns by the voices used in each bar, with the voice counts of the bars.
     */
    function countOf(text: string, searched: string): number {
        let count = 0;
        let index = text.indexOf(searched);
        while (index >= 0) {
            count++;
            index = text.indexOf(searched, index + 1);
        }
        return count;
    }

    describe('uneven-voices', () => {
        /**
         * Every used voice has two beats with a note, let ring, palm mute, vibrato and whammy.
         */
        function buildNotes(usedVoicesPerBar: number[][], voiceCounts: number[]): Score {
            const score = buildScore(usedVoicesPerBar, voiceCounts);
            const staff = score.tracks[0].staves[0];
            staff.stringTuning.tunings = [64, 59, 55, 50, 45, 40];
            for (const bar of staff.bars) {
                for (const voice of bar.voices) {
                    if (voice.beats.length > 0) {
                        voice.addBeat(new Beat());
                    }
                    for (const beat of voice.beats) {
                        const note = addNote(beat, voice.index + 1, bar.index + 3);
                        note.isLetRing = true;
                        note.isPalmMute = true;
                        note.vibrato = VibratoType.Slight;
                        beat.vibrato = VibratoType.Slight;
                        beat.whammyBarType = WhammyType.Dive;
                        beat.addWhammyBarPoint(new BendPoint(0, 0));
                        beat.addWhammyBarPoint(new BendPoint(60, -4));
                    }
                }
            }
            score.finish(new Settings());
            return score;
        }

        /**
         * The note count of each voice with notes as `bar/voice:notes`.
         */
        function usedVoices(score: Score): string[] {
            const used: string[] = [];
            for (const bar of score.tracks[0].staves[0].bars) {
                for (const voice of bar.voices) {
                    let notes = 0;
                    for (const beat of voice.beats) {
                        notes += beat.notes.length;
                    }
                    if (notes > 0) {
                        used.push(`${bar.index}/${voice.index}:${notes}`);
                    }
                }
            }
            return used;
        }

        async function render(score: Score, notation: boolean): Promise<string> {
            await VisualTestHelper.prepareAlphaSkia();
            const settings = new Settings();
            VisualTestHelper.prepareSettingsForTest(settings);
            settings.core.engine = 'svg';
            const staff = score.tracks[0].staves[0];
            staff.showStandardNotation = notation;
            staff.showTablature = notation;
            staff.showNumbered = !notation;
            staff.showSlash = !notation;
            const renderer = new ScoreRenderer(settings);
            renderer.width = 1300;
            const errors: Error[] = [];
            renderer.error.on(e => {
                errors.push(e);
            });
            let svg = '';
            renderer.partialRenderFinished.on(r => {
                svg += r.renderResult as string;
            });
            renderer.renderScore(score, [0]);
            expect(errors.map(e => e.message).join('\n')).toBe('');

            for (const bar of staff.bars) {
                expect(renderer.boundsLookup!.findBeat(bar.voices[0].beats[0])).not.toBe(null);
                for (const voice of bar.voices) {
                    if (!voice.isEmpty) {
                        for (const beat of voice.beats) {
                            expect(renderer.boundsLookup!.findBeat(beat)).not.toBe(null);
                        }
                    }
                }
            }
            return svg;
        }

        async function test(usedVoicesPerBar: number[][], voiceCounts: number[]): Promise<void> {
            const settings = new Settings();
            const score = buildNotes(usedVoicesPerBar, voiceCounts);
            const bars = score.tracks[0].staves[0].bars;

            const used = usedVoices(score);
            const expected: string[] = [];
            for (let i = 0; i < bars.length; i++) {
                expect(bars[i].voices.length).toBe(Math.max(voiceCounts[i], 1));
                for (let v = 0; v < bars[i].voices.length; v++) {
                    if (usedVoicesPerBar[i].indexOf(v) >= 0) {
                        expected.push(`${i}/${v}:2`);
                    } else {
                        expect(bars[i].voices[v].beats.length).toBe(v === 0 ? 1 : 0);
                    }
                }
            }
            expect(used).toEqual(expected);

            const midi = new FlatMidiEventGenerator();
            const generator = new MidiFileGenerator(score, settings, midi);
            generator.generate();
            expect(midi.midiEvents.filter(e => e instanceof FlatNoteEvent).length).toBe(used.length * 2);
            for (const bar of generator.tickLookup.masterBars) {
                expect(bar.firstBeat).not.toBe(null);
            }

            const json = JsonConverter.scoreToJsObject(score);
            const fromJson = JsonConverter.jsObjectToScore(json, settings);
            const beatCounts = (s: Score) =>
                s.tracks[0].staves[0].bars.map(b => b.voices.map(v => v.beats.length).join(',')).join('|');
            expect(beatCounts(fromJson)).toBe(beatCounts(score));

            const gp7 = ScoreLoader.loadScoreFromBytes(new Gp7Exporter().export(score, settings), settings);
            expect(usedVoices(gp7)).toEqual(used);

            const tex = new AlphaTexExporter().exportToString(score, settings);
            const fromTex = ScoreLoader.loadAlphaTex(tex, settings);
            expect(fromTex.masterBars.length).toBe(score.masterBars.length);
            expect(usedVoices(fromTex)).toEqual(used);

            await render(score, true);
            await render(score, false);
        }

        it('second-voice-ends', async () => await test([[0, 1], [0]], [2, 1]));
        it('second-voice-starts-later', async () => await test([[0], [0, 1]], [1, 2]));
        it('second-voice-pauses', async () => await test([[0, 1], [0], [0, 1]], [2, 1, 2]));
        it('empty-first-voice', async () => await test([[0, 1], [1], [0]], [2, 2, 1]));
        it('empty-first-voice-in-first-bar', async () => await test([[1], [0, 1]], [2, 2]));
        it('first-voice-never-used', async () => await test([[1], [1]], [2, 2]));
        it('bar-without-voices', async () => await test([[0], [], [0, 1]], [1, 0, 2]));
        it('unused-middle-voice', async () => await test([[0, 2], [0], [0, 2]], [3, 1, 3]));

        function gapScore(): Score {
            const score = buildScore([[0, 1], [0], [0], [0, 1]], [2, 1, 1, 2]);
            const staff = score.tracks[0].staves[0];
            staff.stringTuning.tunings = [64, 59, 55, 50, 45, 40];
            for (const bar of staff.bars) {
                for (const voice of bar.voices) {
                    addNote(voice.beats[0], voice.index + 1, 3);
                }
            }
            return score;
        }

        it('lyrics-continue-after-pause', () => {
            const score = gapScore();
            const staff = score.tracks[0].staves[0];
            const verse = new Lyrics();
            verse.voice = 1;
            verse.text = 'one two';
            staff.lyrics = [verse];
            score.finish(new Settings());

            expect(verse.getBeat(0)).toBe(staff.bars[0].voices[1].beats[0]);
            expect(verse.getBeat(1)).toBe(staff.bars[3].voices[1].beats[0]);
        });

        it('tie-across-pause', () => {
            const score = gapScore();
            const bars = score.tracks[0].staves[0].bars;
            const destination = bars[3].voices[1].beats[0].notes[0];
            destination.isTieDestination = true;
            score.finish(new Settings());

            expect(destination.tieOrigin).toBe(bars[0].voices[1].beats[0].notes[0]);
            expect(bars[3].voices[1].beats[0].previousBeat).toBe(null);
        });

        it('tie-across-long-pause-is-dropped', () => {
            const used: number[][] = [[0, 1]];
            const counts: number[] = [2];
            for (let i = 0; i < 4; i++) {
                used.push([0]);
                counts.push(1);
            }
            used.push([0, 1]);
            counts.push(2);
            const score = buildScore(used, counts);
            const bars = score.tracks[0].staves[0].bars;
            addNote(bars[0].voices[1].beats[0], 2, 3);
            const destination = addNote(bars[5].voices[1].beats[0], 2, 3);
            destination.isTieDestination = true;
            score.finish(new Settings());

            expect(destination.tieOrigin).toBe(null);
            expect(destination.isTieDestination).toBe(false);
        });

        it('exported-dynamics-after-pause', () => {
            const score = gapScore();
            const bars = score.tracks[0].staves[0].bars;
            bars[0].voices[1].beats[0].dynamics = DynamicValue.PP;
            bars[3].voices[1].beats[0].dynamics = DynamicValue.PP;
            score.finish(new Settings());

            const tex = new AlphaTexExporter().exportToString(score);
            expect(countOf(tex, 'dy pp')).toBe(1);
        });

        async function countDynamicsAfterPause(dynamics: DynamicValue): Promise<number> {
            const score = gapScore();
            const bars = score.tracks[0].staves[0].bars;
            bars[0].voices[1].beats[0].dynamics = DynamicValue.PP;
            bars[3].voices[1].beats[0].dynamics = dynamics;
            score.finish(new Settings());
            const svg = await render(score, true);
            return countOf(svg, `&#${MusicFontSymbol.DynamicPP as number};`);
        }

        it('dynamics-after-pause', async () => {
            expect(await countDynamicsAfterPause(DynamicValue.PP)).toBe(1);
        });
    });

    describe('grace-ticks', () => {
        // the playback start and duration of every beat of the first voice of a bar
        function ticks(score: Score, barIndex: number): string {
            return score.tracks[0].staves[0].bars[barIndex].voices[0].beats
                .map(b => `${b.playbackStart}+${b.playbackDuration}`)
                .join(' ');
        }

        function load(tex: string): Score {
            return ScoreLoader.loadAlphaTex(tex, new Settings());
        }

        it('before-beat-within-the-bar', () => {
            const score = load('3.3.2 1.1{gr} 3.3.2');
            expect(ticks(score, 0)).toBe('0+1800 1800+120 1920+1920');
        });

        it('groups-share-the-time-of-one-grace-note', () => {
            expect(ticks(load('3.3.2 1.1{gr} 2.1{gr} 3.1{gr} 3.3.2'), 0)).toBe(
                '0+1800 1800+40 1840+40 1880+40 1920+1920'
            );
            expect(ticks(load('3.3.2 1.1{gr} 2.1{gr} 3.1{gr} 4.1{gr} 3.3.2'), 0)).toBe(
                '0+1800 1800+30 1830+30 1860+30 1890+30 1920+1920'
            );
        });

        it('written-values-do-not-change-the-time', () => {
            const score = load('3.3.2 1.1{gr} 3.3.2');
            const grace = score.tracks[0].staves[0].bars[0].voices[0].beats[1];
            grace.duration = Duration.SixtyFourth;
            score.finish(new Settings());
            expect(grace.duration).toBe(Duration.SixtyFourth);
            expect(ticks(score, 0)).toBe('0+1800 1800+120 1920+1920');
        });

        it('written-values-of-bent-grace-notes-in-the-songbook', () => {
            const settings = new Settings();
            settings.notation.notationMode = NotationMode.SongBook;
            const score = ScoreLoader.loadAlphaTex('3.3.2 1.1{b (0 4)}.16{gr} 2.1.16{gr} 3.3.2', settings);
            const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
            const values = () => beats.map(b => `${GraceType[b.graceType]} ${b.duration as number}`).join(', ');
            const expected = 'None 2, BendGrace 16, BeforeBeat 16, BeforeBeat 16, None 2';
            expect(values()).toBe(expected);
            score.finish(settings);
            expect(values()).toBe(expected);
        });

        describe('songbook-bends', () => {
            // a bend adds a beat, `~` marks the beat it starts on; both share the time of the bent beat
            function songBookTicks(tex: string): string {
                const settings = new Settings();
                settings.notation.notationMode = NotationMode.SongBook;
                const score = ScoreLoader.loadAlphaTex(tex, settings);
                const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
                const read = () => {
                    // one group of all grace beats, known by the beat after them
                    const graces = beats.filter(b => b.graceType !== GraceType.None);
                    const indices = graces.map(b => b.index).join(' ');
                    for (let i = 0; i < graces.length; i++) {
                        expect(graces[i].graceIndex).toBe(i);
                        expect(graces[i].graceGroup!.beats.map(b => b.index).join(' ')).toBe(indices);
                    }
                    return beats
                        .map(b => {
                            const bend = b.graceType === GraceType.BendGrace ? '~' : '';
                            return `${bend}${b.playbackStart}+${b.playbackDuration}`;
                        })
                        .join(' ');
                };
                const first = read();
                score.finish(settings);
                expect(read()).toBe(first);
                return first;
            }
            const bent = '6.3{b (0 4)}';

            it('grace-beat', () => {
                expect(songBookTicks(`3.3.2 ${bent} {gr} 3.3.2`)).toBe('0+1800 ~1800+60 1860+60 1920+1920');
                expect(songBookTicks(`3.3.2 ${bent} {gr ob} 3.3.2`)).toBe('0+1920 ~1920+60 1980+60 2040+1800');
            });

            it('beat-after-a-grace-beat', () => {
                expect(songBookTicks(`3.3.2 5.3 {gr} ${bent}.2`)).toBe('0+1800 1800+120 ~1920+960 2880+960');
                expect(songBookTicks(`3.3.2 5.3 {gr ob} ${bent}.2`)).toBe('0+1920 1920+120 ~2040+900 2940+900');
                expect(songBookTicks(`3.3.2 ${bent} {gr} ${bent}.2`)).toBe(
                    '0+1800 ~1800+60 1860+60 ~1920+960 2880+960'
                );
            });

            it('several-grace-beats', () => {
                expect(songBookTicks(`3.3.2 5.3 {gr} ${bent} {gr} 3.3.2`)).toBe(
                    '0+1800 1800+60 ~1860+30 1890+30 1920+1920'
                );
                expect(songBookTicks(`3.3.2 5.3 {gr} ${bent} {gr} 5.3 {gr} 3.3.2`)).toBe(
                    '0+1800 1800+40 ~1840+20 1860+20 1880+40 1920+1920'
                );
                expect(songBookTicks(`3.3.2 ${bent} {gr ob} ${bent} {gr ob} ${bent} {gr ob} 3.3.2`)).toBe(
                    '0+1920 ~1920+20 1940+20 ~1960+20 1980+20 ~2000+20 2020+20 2040+1800'
                );
                // the first one ends the previous beat
                expect(songBookTicks(`3.3.2 ${bent} {gr} 5.3 {gr ob} 3.3.2`)).toBe(
                    '0+1860 ~1860+30 1890+30 1920+60 1980+1860'
                );
            });

            it('end-of-the-bar', () => {
                expect(songBookTicks(`3.3.2 3.3.2 ${bent} {gr} | 3.3.1`)).toBe('0+1920 1920+1800 ~3720+60 3780+60');
                expect(songBookTicks(`3.3.2 3.3.2 5.3 {gr} ${bent} {gr} | 3.3.1`)).toBe(
                    '0+1920 1920+1800 3720+60 ~3780+30 3810+30'
                );
            });

            it('midi', () => {
                const settings = new Settings();
                settings.notation.notationMode = NotationMode.SongBook;
                const score = ScoreLoader.loadAlphaTex(`3.3.2 ${bent} {gr} 5.3.2 | ${bent}.1`, settings);
                const handler = new FlatMidiEventGenerator();
                new MidiFileGenerator(score, settings, handler).generate();
                const notes = handler.midiEvents
                    .filter(e => e instanceof FlatNoteEvent)
                    .map(e => `${e.tick}+${(e as FlatNoteEvent).length}`);
                // the added beats are tied, a bent note sounds once
                expect(notes.join(' ')).toBe('0+1800 1800+120 1920+1920 3840+3840');
            });
        });

        it('before-beat-first-in-the-bar', () => {
            const score = load('3.3.2 3.3.2 | 1.1{gr} 3.3.1');
            expect(ticks(score, 0)).toBe('0+1920 1920+1800');
            expect(ticks(score, 1)).toBe('-120+120 0+3840');
        });

        it('on-beat-within-the-bar', () => {
            const score = load('3.3.2 1.1{gr ob} 3.3.2');
            expect(ticks(score, 0)).toBe('0+1920 1920+120 2040+1800');
        });

        it('on-beat-first-in-the-bar', () => {
            const score = load('3.3.2 3.3.2 | 1.1{gr ob} 3.3.1');
            expect(ticks(score, 0)).toBe('0+1920 1920+1920');
            expect(ticks(score, 1)).toBe('0+120 120+3720');
        });

        it('on-beat-last-in-the-bar', () => {
            const score = load('3.3.2 3.3.2 1.1{gr ob} | 3.3.1');
            expect(ticks(score, 0)).toBe('0+1920 1920+1920 3840+120');
            expect(ticks(score, 1)).toBe('0+3840');
        });

        it('before-beat-last-in-the-bar', () => {
            const score = load('3.3.2 3.3.2 1.1{gr} | 3.3.2 3.3.2 1.1{gr} 2.1{gr} | 3.3.1');
            expect(ticks(score, 0)).toBe('0+1920 1920+1800 3720+120');
            expect(ticks(score, 1)).toBe('0+1920 1920+1800 3720+60 3780+60');
            expect(ticks(score, 2)).toBe('0+3840');
            // the displayed positions stay
            const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
            expect(beats.map(b => b.displayStart)).toEqual([0, 1920, 3840]);
        });

        it('before-beat-last-after-a-rest', () => {
            const score = load('3.3.2 r.2 1.1{gr} | 3.3.1');
            expect(ticks(score, 0)).toBe('0+1920 1920+1800 3720+120');
        });

        it('before-beat-last-takes-half-of-a-short-beat', () => {
            const score = load('3.3.2{d} 3.3.8 3.3.16 3.3.32 3.3.64 3.3.64 1.1{gr} 2.1{gr} | 3.3.1');
            const beats = ticks(score, 0).split(' ');
            expect(beats.slice(5).join(' ')).toBe('3780+30 3810+15 3825+15');
        });

        it('before-beat-only-in-the-bar', () => {
            const score = load('3.3.1 | 1.1{gr} 2.1{gr} | 3.3.1');
            expect(ticks(score, 0)).toBe('0+3840');
            expect(ticks(score, 1)).toBe('0+60 60+60');
            expect(ticks(score, 2)).toBe('0+3840');
        });

        it('before-beat-last-and-first-in-the-next-bar', () => {
            const score = load('3.3.2 3.3.2 1.1{gr} 2.1{gr} | 4.1{gr} 3.3.1');
            expect(ticks(score, 0)).toBe('0+1920 1920+1680 3600+60 3660+60');
            expect(ticks(score, 1)).toBe('-120+120 0+3840');
        });

        it('before-beat-last-in-one-voice', () => {
            const score = load('\\voice 3.3.2 3.3.2 1.1{gr} | 3.3.1 \\voice 5.5.4 5.5.2{d} | 5.5.1');
            const bar = score.tracks[0].staves[0].bars[0];
            expect(ticks(score, 0)).toBe('0+1920 1920+1800 3720+120');
            expect(bar.voices[1].beats.map(b => b.playbackStart)).toEqual([0, 960]);
            expect(bar.voices[1].beats.map(b => b.playbackDuration)).toEqual([960, 2880]);
            expect(bar.calculateDuration()).toBe(3840);
        });

        it('before-beat-last-in-a-repeated-bar', () => {
            const score = load('\\ro \\rc 2 3.3.2 3.3.2 1.1{gr} | 4.1{gr} 3.3.1');
            const handler = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, new Settings(), handler).generate();
            const notes = handler.midiEvents
                .filter(e => e instanceof FlatNoteEvent)
                .map(e => `${e.tick}+${(e as FlatNoteEvent).length}`);
            expect(notes.join(' ')).toBe('0+1920 1920+1680 3600+120 3840+1920 5760+1680 7440+120 7560+120 7680+3840');
        });
    });

    describe('filled-voices', () => {
        /** Two bars with two voices, the second bar has one beat per voice. */
        function expectMultiVoice(first: Beat, second: Beat, expected: boolean) {
            const settings = new Settings();
            const score = ScoreLoader.loadAlphaTex('\\voice 3.3.1 | 3.3.1 \\voice 3.3.1 | 3.3.1');
            const bar = score.tracks[0].staves[0].bars[1];
            bar.voices[0].beats = [];
            bar.voices[0].addBeat(first);
            bar.voices[1].beats = [];
            bar.voices[1].addBeat(second);
            score.finish(settings);
            expect(bar.isMultiVoice).toBe(expected);
            // the transfer to a worker finishes the score a second time
            const transferred = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), settings);
            expect(transferred.tracks[0].staves[0].bars[1].isMultiVoice).toBe(expected);
        }

        function emptyBeat(text: string | null): Beat {
            const beat = new Beat();
            beat.isEmpty = true;
            beat.text = text;
            return beat;
        }

        it('empty-beat', () => {
            expectMultiVoice(new Beat(), emptyBeat(null), false);
        });

        it('empty-beat-with-text', () => {
            expectMultiVoice(new Beat(), emptyBeat('A'), true);
        });
    });
});

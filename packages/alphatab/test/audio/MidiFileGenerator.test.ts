import { Gp3To5Importer } from '@coderline/alphatab/importer/Gp3To5Importer';
import { Gp7To8Importer } from '@coderline/alphatab/importer/Gp7To8Importer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AutomationType } from '@coderline/alphatab/model/Automation';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { Logger } from '@coderline/alphatab/Logger';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { ControllerType } from '@coderline/alphatab/midi/ControllerType';
import {
    type ControlChangeEvent,
    type MidiEvent,
    MidiEventType,
    NoteOffEvent,
    NoteOnEvent,
    PitchBendEvent,
    TempoChangeEvent,
    type TimeSignatureEvent
} from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile, MidiFileFormat } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { MidiTickLookup } from '@coderline/alphatab/midi/MidiTickLookup';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import type { Note } from '@coderline/alphatab/model/Note';
import type { PlaybackInformation } from '@coderline/alphatab/model/PlaybackInformation';
import type { Score } from '@coderline/alphatab/model/Score';
import { SpelledPitch } from '@coderline/alphatab/model/SpelledPitch';
import { TremoloPickingEffect, TremoloPickingStyle } from '@coderline/alphatab/model/TremoloPickingEffect';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { Settings } from '@coderline/alphatab/Settings';
import { AlphaSynthWrapper } from '@coderline/alphatab/synth/AlphaSynthWrapper';
import { AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { SynthConstants } from '@coderline/alphatab/synth/SynthConstants';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import {
    FlatBendEvent,
    FlatControlChangeEvent,
    type FlatMidiEvent,
    FlatMidiEventGenerator,
    FlatNoteBendEvent,
    FlatNoteEvent,
    FlatProgramChangeEvent,
    FlatRestEvent,
    FlatTempoEvent,
    FlatTimeSignatureEvent,
    FlatTrackEndEvent
} from 'test/audio/FlatMidiEventGenerator';
import { InProcessStart, InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

describe('MidiFileGeneratorTest', () => {
    const parseTex: (tex: string) => Score = (tex: string): Score => {
        return ScoreLoader.loadAlphaTex(tex);
    };

    const assertEvents: (actualEvents: FlatMidiEvent[], expectedEvents: FlatMidiEvent[]) => void = (
        actualEvents: FlatMidiEvent[],
        expectedEvents: FlatMidiEvent[]
    ) => {
        for (let i = 0; i < actualEvents.length; i++) {
            Logger.info('Test', `i[${i}] ${actualEvents[i]}`);
            if (i < expectedEvents.length) {
                expect(
                    expectedEvents[i].equals(actualEvents[i]),
                    `i[${i}] expected[${expectedEvents[i]}] !== actual[${actualEvents[i]}]`
                ).toBe(true);
            }
        }
        expect(actualEvents.length).toBe(expectedEvents.length);
    };

    describe('track-sound', () => {
        const generate = (score: Score) => {
            const handler = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, null, handler).generate();
            return handler;
        };
        const programChanges = (handler: FlatMidiEventGenerator, channel: number) =>
            handler.midiEvents
                .filter(e => e instanceof FlatProgramChangeEvent && e.channel === channel)
                .map(e => [e.tick, (e as FlatProgramChangeEvent).program] as number[]);
        const bankSelects = (handler: FlatMidiEventGenerator, channel: number) =>
            handler.midiEvents
                .filter(
                    e =>
                        e instanceof FlatControlChangeEvent &&
                        e.channel === channel &&
                        (e.controller === ControllerType.BankSelectCoarse ||
                            e.controller === ControllerType.BankSelectFine)
                )
                .map(
                    e =>
                        [
                            e.tick,
                            (e as FlatControlChangeEvent).controller as number,
                            (e as FlatControlChangeEvent).value
                        ] as number[]
                );

        it('plays a changed starting program', () => {
            const score = parseTex('\\instrument 25 . :4 c4 c4 c4 c4');
            score.tracks[0].playbackInfo.program = 30;
            const channel = score.tracks[0].playbackInfo.primaryChannel;
            expect(programChanges(generate(score), channel)).toEqual([[0, 30]]);
        });

        it('plays the starting sound again on a repeat back to the first bar', () => {
            const score = parseTex('\\instrument 25 . \\ro :1 c4 | \\rc 2 c4 {instrument 30} | c4');
            const channel = score.tracks[0].playbackInfo.primaryChannel;
            expect(programChanges(generate(score), channel)).toEqual([
                [0, 25],
                [3840, 30],
                [7680, 25],
                [11520, 30]
            ]);
        });

        it('keeps the current sound on a repeat back to a later bar', () => {
            const score = parseTex('\\instrument 25 . :1 c4 | \\ro c4 | \\rc 2 c4 {instrument 30} | c4');
            const channel = score.tracks[0].playbackInfo.primaryChannel;
            expect(programChanges(generate(score), channel)).toEqual([
                [0, 25],
                [7680, 30]
            ]);
        });

        describe('guitar-pro-jumps', () => {
            // Guitar Pro plays a sound change when playback passes it: the bar 1 sound again after a jump
            // back to bar 1, the sound playing after a jump back to bar 2 (one whole note per bar)
            async function testJumps(file: string, bars: number[]): Promise<void> {
                const score = ScoreLoader.loadScoreFromBytes(
                    await TestPlatform.loadFile(`test-data/guitarpro8/${file}.gp`)
                );
                const starting = score.tracks[0].playbackInfo.program;
                const changed = score.tracks[0].staves[0].bars[2].voices[0].beats[0].getAutomation(
                    AutomationType.Instrument
                )!.value;
                expect(starting).not.toBe(changed);
                const expected: number[][] = [];
                let current = -1;
                for (let i = 0; i < bars.length; i++) {
                    const program = bars[i] === 1 ? starting : bars[i] === 3 ? changed : current;
                    if (program !== current) {
                        expected.push([i * 3840, program]);
                        current = program;
                    }
                }
                const channel = score.tracks[0].playbackInfo.primaryChannel;
                expect(programChanges(generate(score), channel)).toEqual(expected);
            }

            it('repeat-to-start', async () => {
                await testJumps('sound-repeat-start', [1, 2, 3, 4, 1, 2, 3, 4, 5]);
            });
            it('repeat-to-later-bar', async () => {
                await testJumps('sound-repeat-later', [1, 2, 3, 4, 2, 3, 4, 5]);
            });
            it('da-capo', async () => {
                await testJumps('sound-dacapo', [1, 2, 3, 4, 1, 2, 3, 4]);
            });
            it('dal-segno', async () => {
                await testJumps('sound-dalsegno', [1, 2, 3, 4, 2, 3, 4]);
            });
        });

        it('selects a bank only when it changes', () => {
            const score = parseTex('\\track { instrument 25 bank 256 } :4 c4 c4 {bank 256} c4 {bank 0} c4');
            const channel = score.tracks[0].playbackInfo.primaryChannel;
            const handler = generate(score);
            expect(bankSelects(handler, channel)).toEqual([
                [0, ControllerType.BankSelectCoarse, 2],
                [0, ControllerType.BankSelectFine, 0],
                [1920, ControllerType.BankSelectCoarse, 0],
                [1920, ControllerType.BankSelectFine, 0]
            ]);
            // MIDI devices apply a bank select with the next program change
            expect(programChanges(handler, channel)).toEqual([
                [0, 25],
                [1920, 25]
            ]);
        });

        it('plays a beat with the sound and tempo in effect at the beat', () => {
            const score = parseTex(
                '\\instrument 25 \\tempo 90 . :4 c4 c4 {instrument 30} c4 {bank 256} c4 | \\tempo 60 c4 c4 c4 c4'
            );
            const channel = score.tracks[0].playbackInfo.primaryChannel;
            const beatAt = (bar: number, beat: number) => score.tracks[0].staves[0].bars[bar].voices[0].beats[beat];
            const tempos = (handler: FlatMidiEventGenerator) =>
                handler.midiEvents.filter(e => e instanceof FlatTempoEvent).map(e => (e as FlatTempoEvent).tempo);

            const first = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, null, first).generateSingleBeat(beatAt(0, 0));
            expect(programChanges(first, channel)).toEqual([[0, 25]]);
            expect(tempos(first)).toEqual([90]);

            const changed = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, null, changed).generateSingleBeat(beatAt(0, 1));
            expect(programChanges(changed, channel)).toEqual([
                [0, 25],
                [0, 30]
            ]);

            const later = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, null, later).generateSingleNote(beatAt(1, 2).notes[0]);
            expect(programChanges(later, channel)).toEqual([
                [0, 25],
                [0, 30]
            ]);
            expect(bankSelects(later, channel)).toEqual([
                [0, ControllerType.BankSelectCoarse, 0],
                [0, ControllerType.BankSelectFine, 0],
                [0, ControllerType.BankSelectCoarse, 2],
                [0, ControllerType.BankSelectFine, 0]
            ]);
            expect(tempos(later)).toEqual([60]);
        });

        it('plays a beat with the sound its voice had before a pause', () => {
            const score = parseTex('\\instrument 25 . \\voice c4 | c4 | c4 \\voice c5 c5 {instrument 30} | | c5');
            const bars = score.tracks[0].staves[0].bars;
            expect(bars[1].voices.length).toBe(1);

            const handler = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, null, handler).generateSingleBeat(bars[2].voices[1].beats[0]);
            expect(programChanges(handler, score.tracks[0].playbackInfo.primaryChannel)).toEqual([
                [0, 25],
                [0, 30]
            ]);
        });
    });

    it('scales note duration and staccato, and keeps let ring to the rest', () => {
        const score = parseTex(':4 0.6{durationPercent 0.5} 1.6{st durationPercent 0.5} 2.6{lr durationPercent 0.5} r');
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();
        const lengths: number[] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent) {
                lengths.push(event.length);
            }
        }
        expect(lengths).toEqual([480, 240, 960]);
    });

    it('slide-without-target-plays-as-slide-out-down', () => {
        const bends = (tex: string) => {
            const handler = new FlatMidiEventGenerator();
            new MidiFileGenerator(parseTex(tex), null, handler).generate();
            const values: number[][] = [];
            for (const event of handler.midiEvents) {
                if (event instanceof FlatNoteBendEvent) {
                    values.push([event.tick, event.value]);
                }
            }
            return values;
        };
        const slideOutDown = bends(':4 5.3{sod} r 5.3{sod} 0.2');
        expect(slideOutDown.length).toBeGreaterThan(0);
        expect(bends(':4 5.3{sl} r 5.3{ss} 0.2')).toEqual(slideOutDown);
    });

    it('adds lead-in for early notes and combines offsets with a brush', () => {
        const score = parseTex(
            ':4 0.6{playbackStartOffset -24 playbackEndOffset -24} ' +
                '(1.6 0.5{playbackStartOffset 24 playbackEndOffset 24}){bd 120} 2.6{playbackStartOffset -48} r'
        );
        const handler = new FlatMidiEventGenerator();
        const generator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        expect(generator.tickLookup.tickShift).toBe(24);
        const timing: number[][] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent) {
                timing.push([event.key, event.tick, event.length]);
            }
        }
        const expected: number[][] = [
            [40, -24, 960],
            [41, 960, 960],
            [45, 1104, 840],
            [42, 1872, 1008]
        ];
        expect(timing).toEqual(expected);

        const midi = new MidiFile();
        midi.format = MidiFileFormat.MultiTrack;
        new MidiFileGenerator(score, null, new AlphaSynthMidiFileHandler(midi, true)).generate();
        const noteOnTicks: number[] = [];
        for (const event of midi.events) {
            if (event instanceof NoteOnEvent) {
                noteOnTicks.push(event.tick);
            }
        }
        expect(noteOnTicks).toEqual([0, 984, 1128, 1896]);
    });

    it('applies articulations to explicit velocity and clamps the gain result', () => {
        const score = parseTex(
            ':4 0.6{playbackVelocity 80 ac} 0.6{playbackVelocity 80 g} ' +
                '0.6{playbackVelocity 80 playbackVelocityGain 6} 0.6{playbackVelocity 80 playbackVelocityGain -6} | ' +
                '0.6{playbackVelocity 125 playbackVelocityGain 6} 0.6{playbackVelocity 1 playbackVelocityGain -6} r r'
        );
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();
        const velocities: number[] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent) {
                velocities.push(event.velocity);
            }
        }
        expect(velocities).toEqual([
            80 + MidiUtils.VelocityIncrement,
            80 - MidiUtils.VelocityIncrement,
            113,
            56,
            127,
            1
        ]);
    });

    it('plays no melodic track on a percussion channel', () => {
        let tex = '';
        for (let i = 0; i < 13; i++) {
            tex += `\\track "T${i}" 3.3{b (0 4)}.4 5.3 r r\n`;
        }
        const score = parseTex(tex);
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();
        const percussionTracks: number[] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent && event.channel % 16 === SynthConstants.PercussionChannel) {
                percussionTracks.push(event.track);
            }
        }
        expect(percussionTracks.join(' ')).toBe('');
        // the fifth track continues after the percussion channel
        expect(score.tracks[4].playbackInfo.primaryChannel).toBe(8);
        expect(score.tracks[4].playbackInfo.secondaryChannel).toBe(10);
    });

    it('keeps the percussion channel a file sets for a track', () => {
        const score = parseTex('\\track "A" C4 \\track "B" C4');
        const info = score.tracks[1].playbackInfo;
        info.primaryChannel = SynthConstants.PercussionChannel;
        info.secondaryChannel = SynthConstants.PercussionChannel;
        ModelUtils.consolidate(score);
        expect(info.primaryChannel).toBe(SynthConstants.PercussionChannel);
        expect(info.secondaryChannel).toBe(SynthConstants.PercussionChannel);
    });

    describe('silent-notes', () => {
        const generate = (tex: string) => {
            const handler = new FlatMidiEventGenerator();
            new MidiFileGenerator(parseTex(tex), null, handler).generate();
            return handler.midiEvents;
        };
        const describeEvents = (events: FlatMidiEvent[]) => events.map(e => e.toString());
        const noteEvents = (events: FlatMidiEvent[]) =>
            events.filter(e => e instanceof FlatNoteEvent).map(e => e as FlatNoteEvent);
        const restTicks = (events: FlatMidiEvent[]) => events.filter(e => e instanceof FlatRestEvent).map(e => e.tick);
        const keys = (events: FlatMidiEvent[]) => noteEvents(events).map(e => e.key);
        const bends = (events: FlatMidiEvent[]): FlatMidiEvent[] => events.filter(e => e instanceof FlatBendEvent);

        it('generates no note and keeps the beat in the tick lookup', () => {
            const score = parseTex(':4 0.6 1.6{playbackVelocity 0} 2.6 3.6');
            const handler = new FlatMidiEventGenerator();
            const generator = new MidiFileGenerator(score, null, handler);
            generator.generate();
            expect(keys(handler.midiEvents)).toEqual([40, 42, 43]);
            expect(restTicks(handler.midiEvents)).toEqual([MidiUtils.QuarterTime]);
            const silentBeat = score.tracks[0].staves[0].bars[0].voices[0].beats[1];
            const lookup = generator.tickLookup.findBeat(new Set<number>([0]), MidiUtils.QuarterTime);
            expect(lookup).toBeTruthy();
            expect(lookup!.beat).toBe(silentBeat);
            expect(lookup!.tickDuration).toBe(MidiUtils.QuarterTime);
        });

        it('plays a beat without audible notes as a rest', () => {
            const events = generate(
                ':4 (0.6{playbackVelocity 0} 0.5{playbackVelocity 0}){v f} 0.6 (0.6{playbackVelocity 0}){tb (0 4)} 0.6'
            );
            expect(keys(events)).toEqual([40, 40]);
            expect(restTicks(events)).toEqual([0, MidiUtils.QuarterTime * 2]);
            expect(describeEvents(events)).toEqual(describeEvents(generate(':4 r 0.6 r 0.6')));
        });

        it('plays the audible notes of a chord', () => {
            const events = generate(':4 (0.6 2.5{playbackVelocity 0} 2.4) r r r');
            expect(keys(events)).toEqual([40, 52]);
            expect(restTicks(events)).toEqual([
                MidiUtils.QuarterTime,
                MidiUtils.QuarterTime * 2,
                MidiUtils.QuarterTime * 3
            ]);
        });

        it('plays the whammy with the first audible note', () => {
            const expected = bends(generate(':4 (0.5 0.4){tb (0 4)} r r r'));
            expect(expected.length).toBeGreaterThan(0);
            assertEvents(bends(generate(':4 (0.6{playbackVelocity 0} 0.5 0.4){tb (0 4)} r r r')), expected);
        });

        it('keeps let ring through a silent note on the same string', () => {
            const firstLength = (tex: string) => noteEvents(generate(tex))[0].length;
            expect(firstLength(':4 0.6{lr} (0.6{playbackVelocity 0} 0.4) r r')).toBe(MidiUtils.QuarterTime * 2);
            expect(firstLength(':4 0.6{lr} (0.6 0.4) r r')).toBe(MidiUtils.QuarterTime);
            // a beat without audible notes ends the let ring like a rest
            expect(firstLength(':4 0.6{lr} 0.4{playbackVelocity 0} 0.3 r')).toBe(MidiUtils.QuarterTime);
        });

        it('spreads a brush over the audible notes', () => {
            const brushTicks = (tex: string) => {
                const ticks = noteEvents(generate(tex)).map(e => e.tick);
                ticks.sort((a, b) => a - b);
                return ticks;
            };
            const expected = brushTicks(':4 (0.6 0.5){bd 120} r r r');
            expect(expected).toEqual([0, 120]);
            expect(brushTicks(':4 (0.6 0.5 0.4{playbackVelocity 0}){bd 120} r r r')).toEqual(expected);
        });

        it('extends an audible tie origin through silent tie destinations', () => {
            const audible = generate(':2 0.6{v} 0.6{t playbackVelocity 0}');
            expect(describeEvents(audible)).toEqual(describeEvents(generate(':2 0.6{v} 0.6{t}')));
            expect(noteEvents(audible).map(e => [e.tick, e.length] as number[])).toEqual([
                [0, MidiUtils.QuarterTime * 4]
            ]);

            const silent = generate(':2 0.6{playbackVelocity 0 v} 0.6{t}');
            expect(silent.filter(e => e instanceof FlatNoteEvent || e instanceof FlatNoteBendEvent).length).toBe(0);
        });

        it('generates no note for a single silent note or beat', () => {
            const score = parseTex(':4 (0.6{playbackVelocity 0} 0.5{playbackVelocity 0}) 0.6');
            const beat = score.tracks[0].staves[0].bars[0].voices[0].beats[0];

            const singleNote = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, null, singleNote).generateSingleNote(beat.notes[0]);
            expect(
                singleNote.midiEvents.filter(e => e instanceof FlatNoteEvent || e instanceof FlatNoteBendEvent).length
            ).toBe(0);

            const singleBeat = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, null, singleBeat).generateSingleBeat(beat);
            expect(noteEvents(singleBeat.midiEvents).length).toBe(0);
            expect(restTicks(singleBeat.midiEvents)).toEqual([0]);
        });

        it('plays only the regular staff of a track', () => {
            const events = generate(`
                \\track "Guitar"
                    \\staff {score} 3.3.4 5.3 7.3 8.3
                    \\staff {tabs} \\staffRole alternate 0.1.4 0.1 0.1 0.1
            `);
            expect(keys(events)).toEqual([58, 60, 62, 63]);
        });

        it('plays no notes of a staff with a non-regular role', () => {
            for (const role of ['alternate', 'cue', 'ossia', 'editorial']) {
                const events = generate(`
                    \\track "Guitar"
                        \\staff {tabs} 3.3.4 r r r
                        \\staff {tabs} \\staffRole ${role} :4 0.1{v} ().4{ds} 0.1{lr} (0.1 0.2){tb (0 4) bd 120}
                `);
                expect(keys(events), role).toEqual([58]);
                expect(bends(events).length, role).toBe(0);
            }
        });
    });

    it('releases a tied note before ending the MIDI track', () => {
        const score = parseTex(':2 0.6{playbackStartOffset 24 durationPercent 1.25} 0.6{t}');
        const midi = new MidiFile();
        midi.format = MidiFileFormat.MultiTrack;
        new MidiFileGenerator(score, null, new AlphaSynthMidiFileHandler(midi, true)).generate();

        const noteOnTicks: number[] = [];
        const noteOffTicks: number[] = [];
        let noteTrack = 0;
        for (const event of midi.events) {
            if (event instanceof NoteOnEvent) {
                noteOnTicks.push(event.tick);
            }
            if (event instanceof NoteOffEvent) {
                noteOffTicks.push(event.tick);
                noteTrack = event.track;
            }
        }
        expect(noteOnTicks).toEqual([24]);
        expect(noteOffTicks).toEqual([4800]);
        const trackEvents = midi.tracks[noteTrack].events;
        expect(trackEvents[trackEvents.length - 1].type).toBe(MidiEventType.EndOfTrack);
        expect(trackEvents[trackEvents.length - 1].tick).toBe(4800);
    });

    it('applies the playback settings of the first tied note to the whole tie', () => {
        const score = parseTex(
            ':2 0.6{durationPercent 0.5} :4 0.6{t} r | ' +
                ':2 0.6 :4 0.6{t durationPercent 0.5 playbackStartOffset 120 playbackEndOffset 120} r | ' +
                ':2 0.6{playbackStartOffset 120 playbackEndOffset 120} :4 0.6{t} r'
        );
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();
        const timing: number[][] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent) {
                timing.push([event.tick, event.length]);
            }
        }
        expect(timing).toEqual([
            [0, 1440],
            [3840, 2880],
            [7800, 2880]
        ]);
    });

    it('shifts the initial note bend once in SMF1 mode', () => {
        const score = parseTex(':4 7.3{playbackStartOffset -24 b (0 4)} r r r');
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, null, new AlphaSynthMidiFileHandler(midi, true));
        generator.generate();
        expect(generator.tickLookup.tickShift).toBe(24);

        const noteOnTicks: number[] = [];
        const bendTicks: number[] = [];
        for (const event of midi.events) {
            if (event instanceof NoteOnEvent) {
                noteOnTicks.push(event.tick);
            } else if (event instanceof PitchBendEvent) {
                bendTicks.push(event.tick);
            }
        }
        expect(noteOnTicks).toEqual([0]);
        expect(bendTicks[0]).toBe(0);
    });

    /**
     * The `.mid` files next to the scores are Guitar Pro 8.1.5 MIDI exports (480 PPQN). Each row is
     * `[key, tick, length, velocity, compared]` from that export, `compared` flags timing (1) and velocity (2).
     * Guitar Pro's export leaves out brushes, accents and the explicit `<Velocity>`,
     * and clamps notes before the song start to tick 0: those values are not compared.
     */
    async function expectPlaybackLikeGuitarPro(file: string, guitarPro: number[][]): Promise<void> {
        const buffer = await TestPlatform.loadFile(`test-data/guitarpro8/${file}`);
        const importer = new Gp7To8Importer();
        importer.init(ByteBuffer.fromBuffer(buffer), new Settings());
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(importer.readScore(), null, handler).generate();
        const notes: FlatNoteEvent[] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent) {
                notes.push(event);
            }
        }
        expect(notes.length).toBe(guitarPro.length);

        const ticksPerGuitarProTick = MidiUtils.QuarterTime / 480;
        const guitarProForte = 89;
        const forte = MidiUtils.dynamicToVelocity(DynamicValue.F);
        for (const expected of guitarPro) {
            const key = expected[0];
            const tick = expected[1] * ticksPerGuitarProTick;
            let actual: FlatNoteEvent | null = null;
            for (const note of notes) {
                if (
                    note.key === key &&
                    (actual === null || Math.abs(note.tick - tick) < Math.abs(actual.tick - tick))
                ) {
                    actual = note;
                }
            }
            const label = `${file}: key ${key} at ${expected[1]}`;
            expect(actual, label).not.toBeNull();
            if ((expected[4] & 1) !== 0) {
                expect(actual!.tick, label).toBe(tick);
                expect(actual!.length, label).toBe(expected[2] * ticksPerGuitarProTick);
            }
            if ((expected[4] & 2) !== 0) {
                expect(actual!.velocity, label).toBe(Math.min(127, Math.floor((expected[3] * forte) / guitarProForte)));
            }
        }
    }

    it('plays per-note audio settings like Guitar Pro 8', async () => {
        await expectPlaybackLikeGuitarPro('note-audio-settings.gp', [
            [40, 0, 480, 89, 3],
            [41, 480, 240, 89, 3],
            [42, 960, 5760, 89, 3],
            [43, 1500, 480, 89, 3],
            [44, 1860, 480, 89, 3],
            [45, 2400, 480, 125, 3],
            [46, 2880, 480, 79, 3],
            [47, 3390, 240, 105, 3],
            // Duration 50 % on the tie destination has no effect
            [48, 3840, 1440, 89, 3],
            // explicit velocity 60
            [45, 5280, 480, 89, 1],
            [49, 5280, 480, 89, 3],
            // brushed chord
            [50, 5760, 480, 89, 2],
            [46, 5790, 480, 89, 2],
            [51, 6240, 120, 89, 3],
            [52, 6720, 240, 89, 3]
        ]);
        await expectPlaybackLikeGuitarPro('note-audio-settings-2.gp', [
            // offset before the song start
            [40, 0, 450, 89, 2],
            [41, 480, 240, 89, 3],
            [42, 960, 5760, 89, 3],
            [43, 1500, 480, 89, 3],
            [44, 1860, 480, 89, 3],
            // accent
            [45, 2400, 480, 89, 1],
            [46, 2880, 480, 79, 3],
            [47, 3390, 240, 105, 3],
            // Duration 50 % on the tie origin applies to the whole tie
            [48, 3840, 720, 89, 3],
            // explicit velocity 60, accent
            [45, 5280, 480, 89, 1],
            [49, 5280, 480, 89, 1],
            // brushed chord
            [50, 5760, 480, 89, 2],
            [46, 5760, 240, 89, 2],
            [51, 6240, 120, 89, 3],
            [52, 6720, 240, 89, 3]
        ]);
    });

    it('full-song', async () => {
        const buffer = await TestPlatform.loadFile('test-data/audio/full-song.gp5');
        const readerBase: Gp3To5Importer = new Gp3To5Importer();
        readerBase.init(ByteBuffer.fromBuffer(buffer), new Settings());
        const score: Score = readerBase.readScore();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, new FlatMidiEventGenerator());
        generator.generate();
    });

    it('midi-order', () => {
        const midiFile: MidiFile = new MidiFile();
        midiFile.addEvent(new NoteOnEvent(0, 0, 0, 0, 0));
        midiFile.addEvent(new NoteOnEvent(0, 0, 0, 1, 0));
        midiFile.addEvent(new NoteOnEvent(0, 100, 0, 2, 0));
        midiFile.addEvent(new NoteOnEvent(0, 50, 0, 3, 0));
        midiFile.addEvent(new NoteOnEvent(0, 50, 0, 4, 0));
        expect((midiFile.tracks[0].events[0] as NoteOnEvent).noteKey).toBe(0);
        expect((midiFile.tracks[0].events[1] as NoteOnEvent).noteKey).toBe(1);
        expect((midiFile.tracks[0].events[2] as NoteOnEvent).noteKey).toBe(3);
        expect((midiFile.tracks[0].events[3] as NoteOnEvent).noteKey).toBe(4);
        expect((midiFile.tracks[0].events[4] as NoteOnEvent).noteKey).toBe(2);
    });

    it('bend', () => {
        const tex: string = ':4 15.6{b(0 4)} 15.6';
        const score: Score = parseTex(tex);
        expect(score.tracks.length).toBe(1);
        expect(score.tracks[0].staves[0].bars.length).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices.length).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats.length).toBe(2);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes.length).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes.length).toBe(1);
        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // bend effect
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note.realValue, 8192), // no bend
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note.realValue, 8192),
            new FlatNoteBendEvent(1 * 80, 0, info.secondaryChannel, note.realValue, 8277),
            new FlatNoteBendEvent(2 * 80, 0, info.secondaryChannel, note.realValue, 8363),
            new FlatNoteBendEvent(3 * 80, 0, info.secondaryChannel, note.realValue, 8448),
            new FlatNoteBendEvent(4 * 80, 0, info.secondaryChannel, note.realValue, 8533),
            new FlatNoteBendEvent(5 * 80, 0, info.secondaryChannel, note.realValue, 8619),
            new FlatNoteBendEvent(6 * 80, 0, info.secondaryChannel, note.realValue, 8704),
            new FlatNoteBendEvent(7 * 80, 0, info.secondaryChannel, note.realValue, 8789),
            new FlatNoteBendEvent(8 * 80, 0, info.secondaryChannel, note.realValue, 8875),
            new FlatNoteBendEvent(9 * 80, 0, info.secondaryChannel, note.realValue, 8960),
            new FlatNoteBendEvent(10 * 80, 0, info.secondaryChannel, note.realValue, 9045),
            new FlatNoteBendEvent(11 * 80, 0, info.secondaryChannel, note.realValue, 9131),
            new FlatNoteBendEvent(12 * 80, 0, info.secondaryChannel, note.realValue, 9216),

            // note itself
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                MidiUtils.toTicks(note.beat.duration),
                note.realValue,
                MidiUtils.dynamicToVelocity(note.dynamics)
            ),

            // reset bend
            new FlatNoteBendEvent(960, 0, info.primaryChannel, note.realValue, 8192),
            new FlatNoteEvent(
                960,
                0,
                info.primaryChannel,
                MidiUtils.toTicks(note.beat.duration),
                note.realValue,
                MidiUtils.dynamicToVelocity(note.dynamics)
            ),

            // end of track
            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('grace-beats', async () => {
        const reader: Gp7To8Importer = new Gp7To8Importer();
        const buffer = await TestPlatform.loadFile('test-data/audio/grace-beats.gp');
        const settings: Settings = Settings.songBook;
        reader.init(ByteBuffer.fromBuffer(buffer), settings);
        const score: Score = reader.readScore();
        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, settings, handler);
        generator.generate();
        // on beat
        let tick: number = 0;
        const ticks: number[] = [];
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].absolutePlaybackStart).toBe(tick);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].playbackDuration).toBe(3840);
        ticks.push(tick);
        tick += score.tracks[0].staves[0].bars[0].voices[0].beats[0].playbackDuration;
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].absolutePlaybackStart).toBe(tick);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].playbackDuration).toBe(120);
        ticks.push(tick);
        tick += score.tracks[0].staves[0].bars[1].voices[0].beats[0].playbackDuration;
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].absolutePlaybackStart).toBe(tick);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].playbackDuration).toBe(3720);
        ticks.push(tick);
        tick += score.tracks[0].staves[0].bars[1].voices[0].beats[1].playbackDuration;
        // before beat
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].absolutePlaybackStart).toBe(tick);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].playbackDuration).toBe(3720);
        ticks.push(tick);
        tick += score.tracks[0].staves[0].bars[2].voices[0].beats[0].playbackDuration;
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].absolutePlaybackStart).toBe(tick);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].playbackDuration).toBe(120);
        ticks.push(tick);
        tick += score.tracks[0].staves[0].bars[3].voices[0].beats[0].playbackDuration;
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].absolutePlaybackStart).toBe(tick);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].playbackDuration).toBe(3840);
        ticks.push(tick);
        tick += score.tracks[0].staves[0].bars[3].voices[0].beats[1].playbackDuration;
        // bend
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].graceType).toBe(GraceType.BendGrace);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].absolutePlaybackStart).toBe(tick);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].playbackDuration).toBe(1920);
        ticks.push(tick);
        tick += score.tracks[0].staves[0].bars[4].voices[0].beats[0].playbackDuration;
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[1].absolutePlaybackStart).toBe(tick);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[1].playbackDuration).toBe(1920);
        ticks.push(tick);
        tick += score.tracks[0].staves[0].bars[4].voices[0].beats[1].playbackDuration;
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const mfVelocity = MidiUtils.dynamicToVelocity(DynamicValue.MF);
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 101),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 101),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // on beat
            new FlatNoteBendEvent(ticks[0], 0, info.primaryChannel, 67, 8192),
            new FlatNoteEvent(ticks[0], 0, info.primaryChannel, 3840, 67, mfVelocity),

            new FlatNoteBendEvent(ticks[1], 0, info.primaryChannel, 67, 8192),
            new FlatNoteEvent(ticks[1], 0, info.primaryChannel, 120, 67, mfVelocity),

            new FlatNoteBendEvent(ticks[2], 0, info.primaryChannel, 67, 8192),
            new FlatNoteEvent(ticks[2], 0, info.primaryChannel, 3720, 67, mfVelocity),

            // before beat
            new FlatNoteBendEvent(ticks[3], 0, info.primaryChannel, 67, 8192),
            new FlatNoteEvent(ticks[3], 0, info.primaryChannel, 3720, 67, mfVelocity),

            new FlatNoteBendEvent(ticks[4], 0, info.primaryChannel, 67, 8192),
            new FlatNoteEvent(ticks[4], 0, info.primaryChannel, 120, 67, mfVelocity),

            new FlatNoteBendEvent(ticks[5], 0, info.primaryChannel, 67, 8192),
            new FlatNoteEvent(ticks[5], 0, info.primaryChannel, 3840, 67, mfVelocity),

            // bend beat
            new FlatNoteBendEvent(ticks[6], 0, info.secondaryChannel, 67, 8192),
            new FlatNoteBendEvent(ticks[6] + 12 * 0, 0, info.secondaryChannel, 67, 8192),
            new FlatNoteBendEvent(ticks[6] + 12 * 1, 0, info.secondaryChannel, 67, 8277),
            new FlatNoteBendEvent(ticks[6] + 12 * 2, 0, info.secondaryChannel, 67, 8363),
            new FlatNoteBendEvent(ticks[6] + 12 * 3, 0, info.secondaryChannel, 67, 8448),
            new FlatNoteBendEvent(ticks[6] + 12 * 4, 0, info.secondaryChannel, 67, 8533),
            new FlatNoteBendEvent(ticks[6] + 12 * 5, 0, info.secondaryChannel, 67, 8619),
            new FlatNoteBendEvent(ticks[6] + 12 * 6, 0, info.secondaryChannel, 67, 8704),
            new FlatNoteBendEvent(ticks[6] + 12 * 7, 0, info.secondaryChannel, 67, 8789),
            new FlatNoteBendEvent(ticks[6] + 12 * 8, 0, info.secondaryChannel, 67, 8875),
            new FlatNoteBendEvent(ticks[6] + 12 * 9, 0, info.secondaryChannel, 67, 8960),
            new FlatNoteBendEvent(ticks[6] + 12 * 10, 0, info.secondaryChannel, 67, 9045),
            new FlatNoteBendEvent(ticks[6] + 12 * 11, 0, info.secondaryChannel, 67, 9131),
            new FlatNoteBendEvent(ticks[6] + 12 * 12, 0, info.secondaryChannel, 67, 9216),
            new FlatNoteEvent(ticks[6], 0, info.secondaryChannel, 3840, 67, mfVelocity),

            // end of track
            new FlatTrackEndEvent(19200, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('volume-and-balance-range', () => {
        // fractions come from Guitar Pro files, the highest value of a controller is 127
        const score = ScoreLoader.loadAlphaTex(
            '\\track { volume 12.8 balance 16 } 3.3.4 {volume 0.5} 3.3.4 {volume 16}'
        );
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();
        const values = (type: ControllerType) =>
            handler.midiEvents
                .filter(e => e instanceof FlatControlChangeEvent && e.controller === type && e.channel === 0)
                .map(e => (e as FlatControlChangeEvent).value);
        expect(values(ControllerType.VolumeCoarse)).toEqual([102, 4, 127]);
        expect(values(ControllerType.PanCoarse)).toEqual([127]);
    });

    function noteBends(score: Score, settings: Settings, barIndex: number): FlatNoteBendEvent[] {
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, settings, handler).generate();
        const beat = score.tracks[0].staves[0].bars[barIndex].voices[0].beats[0];
        const end = beat.absolutePlaybackStart + beat.playbackDuration;
        const bends: FlatNoteBendEvent[] = [];
        for (const e of handler.midiEvents) {
            if (e instanceof FlatNoteBendEvent && e.tick >= beat.absolutePlaybackStart && e.tick <= end) {
                bends.push(e);
            }
        }
        return bends;
    }

    it('bend-with-hold-reaches-target-early', async () => {
        // the first bend of the file is up within the first quarter of the note, then held
        const data = await TestPlatform.loadFile('test-data/guitarpro5/bends.gp5');
        const settings = new Settings();
        const score = ScoreLoader.loadScoreFromBytes(data, settings);
        const beat = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        const target = MidiFileGenerator.getPitchWheel(4);

        const end = beat.absolutePlaybackStart + beat.playbackDuration;
        const bends = noteBends(score, settings, 0).filter(e => e.tick < end);
        const first = bends.find(e => e.value === target)!;
        expect(first.tick).toBe(beat.absolutePlaybackStart + beat.playbackDuration / 4);
        expect(bends[bends.length - 1].value).toBe(target);
    });

    it('bend-release-songbook-returns', () => {
        const settings = new Settings();
        settings.setSongBookModeSettings();
        for (const points of ['0 0 15 4 45 4 60 0', '0 0 10 4 20 4 30 0 60 0']) {
            const score = ScoreLoader.loadAlphaTex(`3.3{be (${points})}.1`, settings);
            const bends = noteBends(score, settings, 0);
            expect(bends.some(e => e.value === MidiFileGenerator.getPitchWheel(4))).toBe(true);
            expect(bends[bends.length - 1].value).toBe(MidiFileGenerator.getPitchWheel(0));
        }
    });

    it('bend-multi-point', () => {
        const tex: string = ':4 15.6{b(0 4 0)} 15.6';
        const score: Score = parseTex(tex);
        expect(score.tracks.length).toBe(1);
        expect(score.tracks[0].staves[0].bars.length).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices.length).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats.length).toBe(2);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes.length).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes.length).toBe(1);
        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // bend effect
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note.realValue, 8192),
            new FlatNoteBendEvent(0 * 40, 0, info.secondaryChannel, note.realValue, 8192), // no bend
            new FlatNoteBendEvent(1 * 40, 0, info.secondaryChannel, note.realValue, 8277),
            new FlatNoteBendEvent(2 * 40, 0, info.secondaryChannel, note.realValue, 8363),
            new FlatNoteBendEvent(3 * 40, 0, info.secondaryChannel, note.realValue, 8448),
            new FlatNoteBendEvent(4 * 40, 0, info.secondaryChannel, note.realValue, 8533),
            new FlatNoteBendEvent(5 * 40, 0, info.secondaryChannel, note.realValue, 8619),
            new FlatNoteBendEvent(6 * 40, 0, info.secondaryChannel, note.realValue, 8704),
            new FlatNoteBendEvent(7 * 40, 0, info.secondaryChannel, note.realValue, 8789),
            new FlatNoteBendEvent(8 * 40, 0, info.secondaryChannel, note.realValue, 8875),
            new FlatNoteBendEvent(9 * 40, 0, info.secondaryChannel, note.realValue, 8960),
            new FlatNoteBendEvent(10 * 40, 0, info.secondaryChannel, note.realValue, 9045),
            new FlatNoteBendEvent(11 * 40, 0, info.secondaryChannel, note.realValue, 9131),
            new FlatNoteBendEvent(12 * 40, 0, info.secondaryChannel, note.realValue, 9216), // full bend
            new FlatNoteBendEvent(12 * 40, 0, info.secondaryChannel, note.realValue, 9216), // full bend
            new FlatNoteBendEvent(12 * 40, 0, info.secondaryChannel, note.realValue, 9216), // full bend
            new FlatNoteBendEvent(13 * 40, 0, info.secondaryChannel, note.realValue, 9131),
            new FlatNoteBendEvent(14 * 40, 0, info.secondaryChannel, note.realValue, 9045),
            new FlatNoteBendEvent(15 * 40, 0, info.secondaryChannel, note.realValue, 8960),
            new FlatNoteBendEvent(16 * 40, 0, info.secondaryChannel, note.realValue, 8875),
            new FlatNoteBendEvent(17 * 40, 0, info.secondaryChannel, note.realValue, 8789),
            new FlatNoteBendEvent(18 * 40, 0, info.secondaryChannel, note.realValue, 8704),
            new FlatNoteBendEvent(19 * 40, 0, info.secondaryChannel, note.realValue, 8619),
            new FlatNoteBendEvent(20 * 40, 0, info.secondaryChannel, note.realValue, 8533),
            new FlatNoteBendEvent(21 * 40, 0, info.secondaryChannel, note.realValue, 8448),
            new FlatNoteBendEvent(22 * 40, 0, info.secondaryChannel, note.realValue, 8363),
            new FlatNoteBendEvent(23 * 40, 0, info.secondaryChannel, note.realValue, 8277),
            new FlatNoteBendEvent(24 * 40, 0, info.secondaryChannel, note.realValue, 8192), // no bend

            // note itself
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                MidiUtils.toTicks(note.beat.duration),
                note.realValue,
                MidiUtils.dynamicToVelocity(note.dynamics)
            ),

            // reset bend
            new FlatNoteBendEvent(960, 0, info.primaryChannel, note.realValue, 8192), // finish
            new FlatNoteEvent(
                960,
                0,
                info.primaryChannel,
                MidiUtils.toTicks(note.beat.duration),
                note.realValue,
                MidiUtils.dynamicToVelocity(note.dynamics)
            ), // end of track
            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('bend-continued', () => {
        const tex: string = '7.3{b (0 4)} -.3{b (4 0)}';
        const score: Score = parseTex(tex);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // bend up
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, 62, 8192),
            new FlatNoteBendEvent(0 * 80, 0, info.secondaryChannel, 62, 8192), // no bend
            new FlatNoteBendEvent(1 * 80, 0, info.secondaryChannel, 62, 8277),
            new FlatNoteBendEvent(2 * 80, 0, info.secondaryChannel, 62, 8363),
            new FlatNoteBendEvent(3 * 80, 0, info.secondaryChannel, 62, 8448),
            new FlatNoteBendEvent(4 * 80, 0, info.secondaryChannel, 62, 8533),
            new FlatNoteBendEvent(5 * 80, 0, info.secondaryChannel, 62, 8619),
            new FlatNoteBendEvent(6 * 80, 0, info.secondaryChannel, 62, 8704),
            new FlatNoteBendEvent(7 * 80, 0, info.secondaryChannel, 62, 8789),
            new FlatNoteBendEvent(8 * 80, 0, info.secondaryChannel, 62, 8875),
            new FlatNoteBendEvent(9 * 80, 0, info.secondaryChannel, 62, 8960),
            new FlatNoteBendEvent(10 * 80, 0, info.secondaryChannel, 62, 9045),
            new FlatNoteBendEvent(11 * 80, 0, info.secondaryChannel, 62, 9131),
            new FlatNoteBendEvent(12 * 80, 0, info.secondaryChannel, 62, 9216),

            // note itself
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                MidiUtils.toTicks(note.beat.duration) * 2,
                note.realValue,
                MidiUtils.dynamicToVelocity(note.dynamics)
            ),

            // release on tied note
            new FlatNoteBendEvent(12 * 80, 0, info.secondaryChannel, 62, 9216), // reset bend for tied note
            new FlatNoteBendEvent(12 * 80, 0, info.secondaryChannel, 62, 9216), // full bend
            new FlatNoteBendEvent(13 * 80, 0, info.secondaryChannel, 62, 9131),
            new FlatNoteBendEvent(14 * 80, 0, info.secondaryChannel, 62, 9045),
            new FlatNoteBendEvent(15 * 80, 0, info.secondaryChannel, 62, 8960),
            new FlatNoteBendEvent(16 * 80, 0, info.secondaryChannel, 62, 8875),
            new FlatNoteBendEvent(17 * 80, 0, info.secondaryChannel, 62, 8789),
            new FlatNoteBendEvent(18 * 80, 0, info.secondaryChannel, 62, 8704),
            new FlatNoteBendEvent(19 * 80, 0, info.secondaryChannel, 62, 8619),
            new FlatNoteBendEvent(20 * 80, 0, info.secondaryChannel, 62, 8533),
            new FlatNoteBendEvent(21 * 80, 0, info.secondaryChannel, 62, 8448),
            new FlatNoteBendEvent(22 * 80, 0, info.secondaryChannel, 62, 8363),
            new FlatNoteBendEvent(23 * 80, 0, info.secondaryChannel, 62, 8277),
            new FlatNoteBendEvent(24 * 80, 0, info.secondaryChannel, 62, 8192), // no bend

            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('pre-bend-release-continued', () => {
        const tex: string = '7.3{b (4 0)} -.3';
        const score: Score = parseTex(tex);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // bend up
            new FlatNoteBendEvent(0 * 80, 0, info.secondaryChannel, 62, 9216), // pre-bend
            new FlatNoteBendEvent(0 * 160, 0, info.secondaryChannel, 62, 9216), // bend start
            new FlatNoteBendEvent(1 * 160, 0, info.secondaryChannel, 62, 9131),
            new FlatNoteBendEvent(2 * 160, 0, info.secondaryChannel, 62, 9045),
            new FlatNoteBendEvent(3 * 160, 0, info.secondaryChannel, 62, 8960),
            new FlatNoteBendEvent(4 * 160, 0, info.secondaryChannel, 62, 8875),
            new FlatNoteBendEvent(5 * 160, 0, info.secondaryChannel, 62, 8789),
            new FlatNoteBendEvent(6 * 160, 0, info.secondaryChannel, 62, 8704),
            new FlatNoteBendEvent(7 * 160, 0, info.secondaryChannel, 62, 8619),
            new FlatNoteBendEvent(8 * 160, 0, info.secondaryChannel, 62, 8533),
            new FlatNoteBendEvent(9 * 160, 0, info.secondaryChannel, 62, 8448),
            new FlatNoteBendEvent(10 * 160, 0, info.secondaryChannel, 62, 8363),
            new FlatNoteBendEvent(11 * 160, 0, info.secondaryChannel, 62, 8277),
            new FlatNoteBendEvent(12 * 160, 0, info.secondaryChannel, 62, 8192),

            // note itself
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                MidiUtils.toTicks(note.beat.duration) * 2,
                note.realValue,
                MidiUtils.dynamicToVelocity(note.dynamics)
            ),

            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('pre-bend-release-continued-songbook', () => {
        const tex: string = '7.3{b (4 0)} -.3';
        const score: Score = parseTex(tex);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const settings = new Settings();
        settings.setSongBookModeSettings();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, settings, handler);
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // bend up
            new FlatNoteBendEvent(0 * 80, 0, info.secondaryChannel, 62, 9216), // pre-bend
            new FlatNoteBendEvent(0 * 80, 0, info.secondaryChannel, 62, 9216), // bend start
            new FlatNoteBendEvent(1 * 80, 0, info.secondaryChannel, 62, 9131),
            new FlatNoteBendEvent(2 * 80, 0, info.secondaryChannel, 62, 9045),
            new FlatNoteBendEvent(3 * 80, 0, info.secondaryChannel, 62, 8960),
            new FlatNoteBendEvent(4 * 80, 0, info.secondaryChannel, 62, 8875),
            new FlatNoteBendEvent(5 * 80, 0, info.secondaryChannel, 62, 8789),
            new FlatNoteBendEvent(6 * 80, 0, info.secondaryChannel, 62, 8704),
            new FlatNoteBendEvent(7 * 80, 0, info.secondaryChannel, 62, 8619),
            new FlatNoteBendEvent(8 * 80, 0, info.secondaryChannel, 62, 8533),
            new FlatNoteBendEvent(9 * 80, 0, info.secondaryChannel, 62, 8448),
            new FlatNoteBendEvent(10 * 80, 0, info.secondaryChannel, 62, 8363),
            new FlatNoteBendEvent(11 * 80, 0, info.secondaryChannel, 62, 8277),
            new FlatNoteBendEvent(12 * 80, 0, info.secondaryChannel, 62, 8192),

            // note itself
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                MidiUtils.toTicks(note.beat.duration) * 2,
                note.realValue,
                MidiUtils.dynamicToVelocity(note.dynamics)
            ),

            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    describe('triplet-feel', () => {
        function testTripletFeel(
            tex: string,
            expectedPlaybackStartTimes: number[],
            expectedPlaybackDurations: number[],
            expectedMidiStartTimes: number[],
            expectedMidiDurations: number[]
        ) {
            const score: Score = parseTex(tex);

            const actualPlaybackStartTimes: number[] = [];
            const actualPlaybackDurations: number[] = [];
            let beat: Beat | null = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
            while (beat) {
                actualPlaybackStartTimes.push(beat.playbackStart);
                actualPlaybackDurations.push(beat.playbackDuration);
                beat = beat.nextBeat;
            }
            expect(actualPlaybackStartTimes.join(','), 'expectedPlaybackStartTimes').toBe(
                expectedPlaybackStartTimes.join(',')
            );
            expect(actualPlaybackDurations.join(','), 'expectedPlaybackDurations').toBe(
                expectedPlaybackDurations.join(',')
            );

            const actualMidiStartTimes: number[] = [];
            const actualMidiDurations: number[] = [];
            const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
            const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
            generator.generate();
            for (const midiEvent of handler.midiEvents) {
                if (midiEvent instanceof FlatNoteEvent) {
                    actualMidiStartTimes.push(midiEvent.tick);
                    actualMidiDurations.push(midiEvent.length);
                }
            }
            expect(actualMidiStartTimes.join(','), 'expectedMidiStartTimes').toBe(expectedMidiStartTimes.join(','));
            expect(actualMidiDurations.join(','), 'expectedMidiDurations').toBe(expectedMidiDurations.join(','));
        }

        it('variants', () => {
            const tex: string =
                '\\ts 2 4 \\tf t8 3.2.8*4 | \\tf t16 3.2.16*8 | \\tf d8 3.2.8*4 | \\tf d16 3.2.16*8 | \\tf s8 3.2.8*4 | \\tf s16 3.2.16*8';
            const expectedPlaybackStartTimes: number[] = [
                0, 480, 960, 1440, 0, 240, 480, 720, 960, 1200, 1440, 1680, 0, 480, 960, 1440, 0, 240, 480, 720, 960,
                1200, 1440, 1680, 0, 480, 960, 1440, 0, 240, 480, 720, 960, 1200, 1440, 1680
            ];
            const expectedPlaybackDurations: number[] = [
                480, 480, 480, 480, 240, 240, 240, 240, 240, 240, 240, 240, 480, 480, 480, 480, 240, 240, 240, 240, 240,
                240, 240, 240, 480, 480, 480, 480, 240, 240, 240, 240, 240, 240, 240, 240
            ];
            const expectedMidiStartTimes: number[] = [
                0, 640, 960, 1600, 1920, 2240, 2400, 2720, 2880, 3200, 3360, 3680, 3840, 4560, 4800, 5520, 5760, 6120,
                6240, 6600, 6720, 7080, 7200, 7560, 7680, 7920, 8640, 8880, 9600, 9720, 10080, 10200, 10560, 10680,
                11040, 11160
            ];
            const expectedMidiDurations: number[] = [
                640, 320, 640, 320, 320, 160, 320, 160, 320, 160, 320, 160, 720, 240, 720, 240, 360, 120, 360, 120, 360,
                120, 360, 120, 240, 720, 240, 720, 120, 360, 120, 360, 120, 360, 120, 360
            ];
            testTripletFeel(
                tex,
                expectedPlaybackStartTimes,
                expectedPlaybackDurations,
                expectedMidiStartTimes,
                expectedMidiDurations
            );
        });

        it('not-matching-with-grace', () => {
            testTripletFeel(
                `
            \\tf triplet8th
            0.1.8
            0.1.8{gr onbeat}
            0.1.4
            0.1.8
            0.1.8
            0.1.8
            0.1.8
            0.1.8 |
            0.1.8 * 8
            `,
                // no swing on playback start/durations
                [
                    // Bar 1
                    0, 480, 600, 1440, 1920, 2400, 2880, 3360,
                    // Bar 2
                    0, 480, 960, 1440, 1920, 2400, 2880, 3360
                ],
                [
                    // Bar 1
                    480, 120, 840, 480, 480, 480, 480, 480,
                    // Bar 2
                    480, 480, 480, 480, 480, 480, 480, 480
                ],
                // swing on generated midi
                [
                    // Bar 1
                    // no swing on the first 4 notes as they do not align with the swing definition
                    0, 480, 600, 1440,
                    // the last two 8th note pairs swing
                    1920, 2560, 2880, 3520,
                    // Bar 2 fully swings
                    3840, 4480, 4800, 5440, 5760, 6400, 6720, 7360
                ],
                [
                    // no swing
                    480, 120, 840, 480,
                    // the last two 8th note pairs swing
                    640, 320, 640, 320,
                    // Swing on second bar
                    640, 320, 640, 320, 640, 320, 640, 320
                ]
            );
        });

        it('anacrusis', () => {
            // the pick-up forms the end of a full bar: the first eighth is an offbeat
            testTripletFeel(
                '\\ts 2 4 \\ac \\tf t8 3.2.8*3 | \\tf t8 3.2.8*4',
                [0, 480, 960, 0, 480, 960, 1440],
                [480, 480, 480, 480, 480, 480, 480],
                [0, 480, 1120, 1440, 2080, 2400, 3040],
                [480, 640, 320, 640, 320, 640, 320]
            );
        });
    });

    it('beat-multi-bend', () => {
        const tex: string = ':4 (15.6{b(0 4)} 14.6{b(0 8)}) 15.6';
        const score: Score = parseTex(tex);
        expect(score.tracks.length).toBe(1);
        expect(score.tracks[0].staves[0].bars.length).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices.length).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats.length).toBe(2);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes.length).toBe(2);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes.length).toBe(1);
        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note1: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const note2: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[1];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // bend effect (note 1)
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note1.realValue, 8192), // no bend
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(1 * 80, 0, info.secondaryChannel, note1.realValue, 8277),
            new FlatNoteBendEvent(2 * 80, 0, info.secondaryChannel, note1.realValue, 8363),
            new FlatNoteBendEvent(3 * 80, 0, info.secondaryChannel, note1.realValue, 8448),
            new FlatNoteBendEvent(4 * 80, 0, info.secondaryChannel, note1.realValue, 8533),
            new FlatNoteBendEvent(5 * 80, 0, info.secondaryChannel, note1.realValue, 8619),
            new FlatNoteBendEvent(6 * 80, 0, info.secondaryChannel, note1.realValue, 8704),
            new FlatNoteBendEvent(7 * 80, 0, info.secondaryChannel, note1.realValue, 8789),
            new FlatNoteBendEvent(8 * 80, 0, info.secondaryChannel, note1.realValue, 8875),
            new FlatNoteBendEvent(9 * 80, 0, info.secondaryChannel, note1.realValue, 8960),
            new FlatNoteBendEvent(10 * 80, 0, info.secondaryChannel, note1.realValue, 9045),
            new FlatNoteBendEvent(11 * 80, 0, info.secondaryChannel, note1.realValue, 9131),
            new FlatNoteBendEvent(12 * 80, 0, info.secondaryChannel, note1.realValue, 9216),

            // note itself
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                MidiUtils.toTicks(note1.beat.duration),
                note1.realValue,
                MidiUtils.dynamicToVelocity(note1.dynamics)
            ),

            // bend effect (note 2)
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note2.realValue, 8192), // no bend
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note2.realValue, 8192),
            new FlatNoteBendEvent(1 * 40, 0, info.secondaryChannel, note2.realValue, 8277),
            new FlatNoteBendEvent(2 * 40, 0, info.secondaryChannel, note2.realValue, 8363),
            new FlatNoteBendEvent(3 * 40, 0, info.secondaryChannel, note2.realValue, 8448),
            new FlatNoteBendEvent(4 * 40, 0, info.secondaryChannel, note2.realValue, 8533),
            new FlatNoteBendEvent(5 * 40, 0, info.secondaryChannel, note2.realValue, 8619),
            new FlatNoteBendEvent(6 * 40, 0, info.secondaryChannel, note2.realValue, 8704),
            new FlatNoteBendEvent(7 * 40, 0, info.secondaryChannel, note2.realValue, 8789),
            new FlatNoteBendEvent(8 * 40, 0, info.secondaryChannel, note2.realValue, 8875),
            new FlatNoteBendEvent(9 * 40, 0, info.secondaryChannel, note2.realValue, 8960),
            new FlatNoteBendEvent(10 * 40, 0, info.secondaryChannel, note2.realValue, 9045),
            new FlatNoteBendEvent(11 * 40, 0, info.secondaryChannel, note2.realValue, 9131),
            new FlatNoteBendEvent(12 * 40, 0, info.secondaryChannel, note2.realValue, 9216),
            new FlatNoteBendEvent(13 * 40, 0, info.secondaryChannel, note2.realValue, 9301),
            new FlatNoteBendEvent(14 * 40, 0, info.secondaryChannel, note2.realValue, 9387),
            new FlatNoteBendEvent(15 * 40, 0, info.secondaryChannel, note2.realValue, 9472),
            new FlatNoteBendEvent(16 * 40, 0, info.secondaryChannel, note2.realValue, 9557),
            new FlatNoteBendEvent(17 * 40, 0, info.secondaryChannel, note2.realValue, 9643),
            new FlatNoteBendEvent(18 * 40, 0, info.secondaryChannel, note2.realValue, 9728),
            new FlatNoteBendEvent(19 * 40, 0, info.secondaryChannel, note2.realValue, 9813),
            new FlatNoteBendEvent(20 * 40, 0, info.secondaryChannel, note2.realValue, 9899),
            new FlatNoteBendEvent(21 * 40, 0, info.secondaryChannel, note2.realValue, 9984),
            new FlatNoteBendEvent(22 * 40, 0, info.secondaryChannel, note2.realValue, 10069),
            new FlatNoteBendEvent(23 * 40, 0, info.secondaryChannel, note2.realValue, 10155),
            new FlatNoteBendEvent(24 * 40, 0, info.secondaryChannel, note2.realValue, 10240),

            // note itself
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                MidiUtils.toTicks(note2.beat.duration),
                note2.realValue,
                MidiUtils.dynamicToVelocity(note2.dynamics)
            ),

            // reset bend
            new FlatNoteBendEvent(960, 0, info.primaryChannel, note1.realValue, 8192),
            new FlatNoteEvent(
                960,
                0,
                info.primaryChannel,
                MidiUtils.toTicks(note1.beat.duration),
                note1.realValue,
                MidiUtils.dynamicToVelocity(note1.dynamics)
            ),

            // end of track
            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('tied-vibrato', () => {
        const tex: string = '3.3{v}.4 -.3{v}.4';
        const score: Score = parseTex(tex);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].vibrato).toBe(VibratoType.Slight);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].isTieDestination).toBe(true);
        score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].vibrato = VibratoType.None;
        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const settings = new Settings();
        settings.player.vibrato.noteSlightLength = MidiUtils.QuarterTime / 2; // to reduce the number of vibrato events
        const generator: MidiFileGenerator = new MidiFileGenerator(score, settings, handler);
        generator.vibratoResolution = settings.player.vibrato.noteSlightLength / 4;
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note1: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            new FlatNoteBendEvent(0, 0, info.primaryChannel, note1.realValue, 8192), // no bend (note itself)
            new FlatNoteBendEvent(0, 0, info.primaryChannel, note1.realValue, 8192), // no bend (vibrato start on main note)
            new FlatNoteBendEvent(120, 0, info.primaryChannel, note1.realValue, 8320),
            new FlatNoteBendEvent(240, 0, info.primaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(360, 0, info.primaryChannel, note1.realValue, 8064),
            new FlatNoteBendEvent(480, 0, info.primaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(600, 0, info.primaryChannel, note1.realValue, 8320),
            new FlatNoteBendEvent(720, 0, info.primaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(840, 0, info.primaryChannel, note1.realValue, 8064),
            new FlatNoteBendEvent(960, 0, info.primaryChannel, note1.realValue, 8192), // end of quarter note (main)
            new FlatNoteEvent(
                0,
                0,
                info.primaryChannel,
                1920,
                note1.realValue,
                MidiUtils.dynamicToVelocity(note1.dynamics)
            ),

            new FlatNoteBendEvent(960, 0, info.primaryChannel, note1.realValue, 8192), // no bend (vibrato start on main note)
            new FlatNoteBendEvent(1080, 0, info.primaryChannel, note1.realValue, 8320), // continued vibrato on tied note
            new FlatNoteBendEvent(1200, 0, info.primaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(1320, 0, info.primaryChannel, note1.realValue, 8064),
            new FlatNoteBendEvent(1440, 0, info.primaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(1560, 0, info.primaryChannel, note1.realValue, 8320),
            new FlatNoteBendEvent(1680, 0, info.primaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(1800, 0, info.primaryChannel, note1.realValue, 8064),
            new FlatNoteBendEvent(1920, 0, info.primaryChannel, note1.realValue, 8192), // end of second quarter note

            // end of track
            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('bend-tied-no-vibrato', () => {
        const tex: string = '3.3{b (0 4)}.4 -.3.4';
        const score: Score = parseTex(tex);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const settings = new Settings();
        settings.player.vibrato.noteSlightLength = MidiUtils.QuarterTime / 2; // to reduce the number of vibrato events
        const generator: MidiFileGenerator = new MidiFileGenerator(score, settings, handler);
        generator.vibratoResolution = settings.player.vibrato.noteSlightLength / 4;
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note1: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // bend spans the whole range of both quarter notes
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note1.realValue, 8192), // no bend
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(160, 0, info.secondaryChannel, note1.realValue, 8277),
            new FlatNoteBendEvent(320, 0, info.secondaryChannel, note1.realValue, 8363),
            new FlatNoteBendEvent(480, 0, info.secondaryChannel, note1.realValue, 8448),
            new FlatNoteBendEvent(640, 0, info.secondaryChannel, note1.realValue, 8533),
            new FlatNoteBendEvent(800, 0, info.secondaryChannel, note1.realValue, 8619),
            new FlatNoteBendEvent(960, 0, info.secondaryChannel, note1.realValue, 8704),
            new FlatNoteBendEvent(1120, 0, info.secondaryChannel, note1.realValue, 8789),
            new FlatNoteBendEvent(1280, 0, info.secondaryChannel, note1.realValue, 8875),
            new FlatNoteBendEvent(1440, 0, info.secondaryChannel, note1.realValue, 8960),
            new FlatNoteBendEvent(1600, 0, info.secondaryChannel, note1.realValue, 9045),
            new FlatNoteBendEvent(1760, 0, info.secondaryChannel, note1.realValue, 9131),
            new FlatNoteBendEvent(1920, 0, info.secondaryChannel, note1.realValue, 9216),
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                1920,
                note1.realValue,
                MidiUtils.dynamicToVelocity(note1.dynamics)
            ),

            // end of track
            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('tied-bend', () => {
        const tex: string = '3.3.4 -.3.8 -.3{b (0 4)}.8';
        const score: Score = parseTex(tex);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const settings = new Settings();
        settings.player.vibrato.noteSlightLength = MidiUtils.QuarterTime / 2; // to reduce the number of vibrato events
        const generator: MidiFileGenerator = new MidiFileGenerator(score, settings, handler);
        generator.vibratoResolution = settings.player.vibrato.noteSlightLength / 4;
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note1: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note1.realValue, 8192), // no bend
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                1920,
                note1.realValue,
                MidiUtils.dynamicToVelocity(note1.dynamics)
            ),

            // tied note (no bend)

            // tied note (with bend)
            new FlatNoteBendEvent(1440, 0, info.secondaryChannel, note1.realValue, 8192), // reset to start
            new FlatNoteBendEvent(1440, 0, info.secondaryChannel, note1.realValue, 8192), // begin bend
            new FlatNoteBendEvent(1480, 0, info.secondaryChannel, note1.realValue, 8277),
            new FlatNoteBendEvent(1520, 0, info.secondaryChannel, note1.realValue, 8363),
            new FlatNoteBendEvent(1560, 0, info.secondaryChannel, note1.realValue, 8448),
            new FlatNoteBendEvent(1600, 0, info.secondaryChannel, note1.realValue, 8533),
            new FlatNoteBendEvent(1640, 0, info.secondaryChannel, note1.realValue, 8619),
            new FlatNoteBendEvent(1680, 0, info.secondaryChannel, note1.realValue, 8704),
            new FlatNoteBendEvent(1720, 0, info.secondaryChannel, note1.realValue, 8789),
            new FlatNoteBendEvent(1760, 0, info.secondaryChannel, note1.realValue, 8875),
            new FlatNoteBendEvent(1800, 0, info.secondaryChannel, note1.realValue, 8960),
            new FlatNoteBendEvent(1840, 0, info.secondaryChannel, note1.realValue, 9045),
            new FlatNoteBendEvent(1880, 0, info.secondaryChannel, note1.realValue, 9131),
            new FlatNoteBendEvent(1920, 0, info.secondaryChannel, note1.realValue, 9216),

            // end of track
            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('tied-bend-hammer', async () => {
        const score: Score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/audio/tied-bend-hammer.gp')
        );

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const settings = new Settings();
        settings.player.vibrato.noteSlightLength = MidiUtils.QuarterTime / 2; // to reduce the number of vibrato events
        const generator: MidiFileGenerator = new MidiFileGenerator(score, settings, handler);
        generator.vibratoResolution = settings.player.vibrato.noteSlightLength / 4;
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note1: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const note2: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 101),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 101),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 6, 4),
            new FlatTempoEvent(0, 120),

            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note1.realValue, 8192), // no bend
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                2880,
                note1.realValue,
                MidiUtils.dynamicToVelocity(note1.dynamics)
            ),

            // tied note (with bend)
            new FlatNoteBendEvent(1920, 0, info.secondaryChannel, note1.realValue, 8192), // reset to start
            new FlatNoteBendEvent(1920, 0, info.secondaryChannel, note1.realValue, 8192), // begin bend
            new FlatNoteBendEvent(1927, 0, info.secondaryChannel, note1.realValue, 8277),
            new FlatNoteBendEvent(1934, 0, info.secondaryChannel, note1.realValue, 8363),
            new FlatNoteBendEvent(1942, 0, info.secondaryChannel, note1.realValue, 8448),
            new FlatNoteBendEvent(1949, 0, info.secondaryChannel, note1.realValue, 8533),
            new FlatNoteBendEvent(1957, 0, info.secondaryChannel, note1.realValue, 8619),
            new FlatNoteBendEvent(1964, 0, info.secondaryChannel, note1.realValue, 8704),
            new FlatNoteBendEvent(1972, 0, info.secondaryChannel, note1.realValue, 8789),
            new FlatNoteBendEvent(1979, 0, info.secondaryChannel, note1.realValue, 8875),
            new FlatNoteBendEvent(1987, 0, info.secondaryChannel, note1.realValue, 8960), // end

            new FlatNoteBendEvent(1987, 0, info.secondaryChannel, note1.realValue, 8960), // begin hold
            new FlatNoteBendEvent(2112, 0, info.secondaryChannel, note1.realValue, 8960), // end hold

            new FlatNoteBendEvent(2112, 0, info.secondaryChannel, note1.realValue, 8960), // begin release
            new FlatNoteBendEvent(2120, 0, info.secondaryChannel, note1.realValue, 8875), //
            new FlatNoteBendEvent(2129, 0, info.secondaryChannel, note1.realValue, 8789), //
            new FlatNoteBendEvent(2137, 0, info.secondaryChannel, note1.realValue, 8704), //
            new FlatNoteBendEvent(2146, 0, info.secondaryChannel, note1.realValue, 8619), //
            new FlatNoteBendEvent(2154, 0, info.secondaryChannel, note1.realValue, 8533), //
            new FlatNoteBendEvent(2163, 0, info.secondaryChannel, note1.realValue, 8448), //
            new FlatNoteBendEvent(2171, 0, info.secondaryChannel, note1.realValue, 8363), //
            new FlatNoteBendEvent(2180, 0, info.secondaryChannel, note1.realValue, 8277), //
            new FlatNoteBendEvent(2188, 0, info.secondaryChannel, note1.realValue, 8192), // end release

            // last note
            new FlatNoteBendEvent(2880, 0, info.primaryChannel, note2.realValue, 8192),
            new FlatNoteEvent(
                2880,
                0,
                info.primaryChannel,
                1920,
                note2.realValue,
                MidiUtils.dynamicToVelocity(note2.dynamics, -1) // -1 on velocity because of pull-off
            ),

            // end of track
            new FlatTrackEndEvent(5760, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('bend-tied-vibrato', () => {
        const tex: string = '3.3{b (0 4)}.4 -.3{v}.4';
        const score: Score = parseTex(tex);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const settings = new Settings();
        settings.player.vibrato.noteSlightLength = MidiUtils.QuarterTime / 2; // to reduce the number of vibrato events
        const generator: MidiFileGenerator = new MidiFileGenerator(score, settings, handler);
        generator.vibratoResolution = settings.player.vibrato.noteSlightLength / 4;
        generator.generate();
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note1: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            // bend only takes first quarter note until tied note
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note1.realValue, 8192), // no bend
            new FlatNoteBendEvent(0, 0, info.secondaryChannel, note1.realValue, 8192),
            new FlatNoteBendEvent(80, 0, info.secondaryChannel, note1.realValue, 8277),
            new FlatNoteBendEvent(160, 0, info.secondaryChannel, note1.realValue, 8363),
            new FlatNoteBendEvent(240, 0, info.secondaryChannel, note1.realValue, 8448),
            new FlatNoteBendEvent(320, 0, info.secondaryChannel, note1.realValue, 8533),
            new FlatNoteBendEvent(400, 0, info.secondaryChannel, note1.realValue, 8619),
            new FlatNoteBendEvent(480, 0, info.secondaryChannel, note1.realValue, 8704),
            new FlatNoteBendEvent(560, 0, info.secondaryChannel, note1.realValue, 8789),
            new FlatNoteBendEvent(640, 0, info.secondaryChannel, note1.realValue, 8875),
            new FlatNoteBendEvent(720, 0, info.secondaryChannel, note1.realValue, 8960),
            new FlatNoteBendEvent(800, 0, info.secondaryChannel, note1.realValue, 9045),
            new FlatNoteBendEvent(880, 0, info.secondaryChannel, note1.realValue, 9131),
            new FlatNoteBendEvent(960, 0, info.secondaryChannel, note1.realValue, 9216),
            new FlatNoteEvent(
                0,
                0,
                info.secondaryChannel,
                1920,
                note1.realValue,
                MidiUtils.dynamicToVelocity(note1.dynamics)
            ),

            // vibrato starts on tied note on height of the bend-end
            new FlatNoteBendEvent(960, 0, info.secondaryChannel, note1.realValue, 9216),
            new FlatNoteBendEvent(1080, 0, info.secondaryChannel, note1.realValue, 9344),
            new FlatNoteBendEvent(1200, 0, info.secondaryChannel, note1.realValue, 9216),
            new FlatNoteBendEvent(1320, 0, info.secondaryChannel, note1.realValue, 9088),
            new FlatNoteBendEvent(1440, 0, info.secondaryChannel, note1.realValue, 9216),
            new FlatNoteBendEvent(1560, 0, info.secondaryChannel, note1.realValue, 9344),
            new FlatNoteBendEvent(1680, 0, info.secondaryChannel, note1.realValue, 9216),
            new FlatNoteBendEvent(1800, 0, info.secondaryChannel, note1.realValue, 9088),
            new FlatNoteBendEvent(1920, 0, info.secondaryChannel, note1.realValue, 9216),

            // end of track
            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        assertEvents(handler.midiEvents, expectedEvents);
    });

    it('full-bar-rest', () => {
        const tex: string = '\\ts 3 4 3.3.4 3.3.4 3.3.4 | r.1 | 3.3.4 3.3.4 3.3.4';
        const score: Score = parseTex(tex);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].isFullBarRest).toBe(true);

        const expectedNoteOnTimes: number[] = [
            0 * MidiUtils.QuarterTime, // note 1
            1 * MidiUtils.QuarterTime, // note 2
            2 * MidiUtils.QuarterTime, // note 3
            3 * MidiUtils.QuarterTime, // 3/4 rest
            6 * MidiUtils.QuarterTime, // note 4
            7 * MidiUtils.QuarterTime, // note 5
            8 * MidiUtils.QuarterTime // note 6
        ];
        let noteOnTimes: number[] = [];
        let beat: Beat | null = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        while (beat != null) {
            noteOnTimes.push(beat.absolutePlaybackStart);
            beat = beat.nextBeat;
        }

        expect(noteOnTimes.join(',')).toBe(expectedNoteOnTimes.join(','));

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        noteOnTimes = [];
        for (const evt of handler.midiEvents) {
            if (evt instanceof FlatNoteEvent) {
                noteOnTimes.push(evt.tick);
            } else if (evt instanceof FlatRestEvent) {
                noteOnTimes.push(evt.tick);
            }
        }
        expect(noteOnTimes.join(',')).toBe(expectedNoteOnTimes.join(','));
    });

    it('septuplet-note-ticks', () => {
        const score: Score = parseTex(`${'3.3.16{tu 7} '.repeat(7)} 3.3.4 3.3.4 3.3.4`);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        const noteStarts: number[] = [];
        const noteEnds: number[] = [];
        for (const midiEvent of handler.midiEvents) {
            if (midiEvent instanceof FlatNoteEvent) {
                noteStarts.push(midiEvent.tick);
                noteEnds.push(midiEvent.tick + midiEvent.length);
            }
        }

        expect(noteStarts).toEqual([0, 137, 274, 411, 549, 686, 823, 960, 1920, 2880]);
        expect(noteEnds).toEqual([137, 274, 411, 549, 686, 823, 960, 1920, 2880, 3840]);
    });

    it('time-signature', () => {
        const tex: string = '\\ts 3 4 3.3.4 3.3.4 3.3.4';
        const score: Score = parseTex(tex);

        const file = new MidiFile();
        const handler: AlphaSynthMidiFileHandler = new AlphaSynthMidiFileHandler(file);
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        let timeSignature: MidiEvent | null = null;
        for (const evt of file.events) {
            if (evt.type === MidiEventType.TimeSignature) {
                timeSignature = evt;
                break;
            }
        }

        expect(timeSignature).toBeTruthy();
        const meta: TimeSignatureEvent = timeSignature as TimeSignatureEvent;
        const timeSignatureNumerator: number = meta.numerator;
        const timeSignatureDenominator: number = Math.pow(2, meta.denominatorIndex);
        expect(timeSignatureNumerator).toBe(3);
        expect(timeSignatureDenominator).toBe(4);
    });

    it('first-bar-tempo', () => {
        const tex: string = '\\tempo 120 . \\tempo 60 3.3*4 | \\tempo 80 3.3*4';
        const score: Score = parseTex(tex);

        expect(score.tempo).toBe(60);
        expect(score.masterBars[0].tempoAutomations.length).toBe(1);
        expect(score.masterBars[0].tempoAutomations[0]!.value).toBe(60);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        const tempoChanges: FlatTempoEvent[] = [];
        for (const evt of handler.midiEvents) {
            if (evt instanceof FlatTempoEvent) {
                tempoChanges.push(evt as FlatTempoEvent);
            }
        }

        expect(tempoChanges.map(t => t.tick).join(',')).toBe('0,3840');
        expect(tempoChanges.map(t => t.tempo).join(',')).toBe('60,80');
    });

    function noteEvents(tex: string): FlatNoteEvent[] {
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(parseTex(tex), null, handler).generate();
        const notes: FlatNoteEvent[] = [];
        for (const evt of handler.midiEvents) {
            if (evt instanceof FlatNoteEvent) {
                notes.push(evt as FlatNoteEvent);
            }
        }
        return notes;
    }

    it('staccato-durations', () => {
        const events = noteEvents(':4 3.3 3.3{st} 3.3{sti} 3.3{st ac}');
        expect(events.map(e => e.length)).toEqual([960, 480, 320, 480]);

        const velocity = events[0].velocity;
        expect(events.map(e => e.velocity)).toEqual([
            velocity,
            velocity,
            velocity,
            velocity + MidiUtils.VelocityIncrement
        ]);
    });

    it('staccatissimo-cuts-tie', () => {
        expect(noteEvents(':4 3.3 -.3').map(e => e.length)).toEqual([1920]);
        expect(noteEvents(':4 3.3{sti} -.3').map(e => e.length)).toEqual([320]);
    });

    it('palm-mute-precedes-staccatissimo', () => {
        const events = noteEvents(':4 3.3{pm} 3.3{pm sti}');
        expect(events[1].length).toBe(events[0].length);
        expect(events[0].length).toBeLessThan(320);
    });

    it('has-valid-dynamics', () => {
        const tex: string = ':2 1.1{dy fff ac} 1.1{dy ppp g}';
        const score: Score = parseTex(tex);

        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const note1: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const note2: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0];
        // First note has already highest dynamics which is increased due to accentuation
        expect(note1.dynamics).toBe(DynamicValue.FFF);
        expect(note1.accentuated).toBe(AccentuationType.Normal);

        // Second note has lowest dynamics which is decreased due to ghost note
        expect(note2.dynamics).toBe(DynamicValue.PPP);
        expect(note2.isGhost).toBe(true);

        const expectedEvents: FlatMidiEvent[] = [
            // channel init
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.primaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.primaryChannel, info.program),

            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.VolumeCoarse, 120),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.PanCoarse, 64),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, 127),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.RegisteredParameterCourse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryFine, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.DataEntryCoarse, 16),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectCoarse, 0),
            new FlatControlChangeEvent(0, 0, info.secondaryChannel, ControllerType.BankSelectFine, 0),
            new FlatProgramChangeEvent(0, 0, info.secondaryChannel, info.program),

            new FlatTimeSignatureEvent(0, 4, 4),
            new FlatTempoEvent(0, 120),

            new FlatNoteBendEvent(0, 0, info.primaryChannel, note1.realValue, 8192),
            new FlatNoteEvent(
                0,
                0,
                info.primaryChannel,
                1920,
                note1.realValue,
                MidiUtils.dynamicToVelocity(note1.dynamics, 1)
            ),

            new FlatNoteBendEvent(1920, 0, info.primaryChannel, note2.realValue, 8192),
            new FlatNoteEvent(
                1920,
                0,
                info.primaryChannel,
                1920,
                note2.realValue,
                MidiUtils.dynamicToVelocity(note2.dynamics, -1)
            ),

            // end of track
            new FlatTrackEndEvent(3840, 0) // 3840 = end of bar
        ];

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        assertEvents(handler.midiEvents, expectedEvents);
    });

    function expectBeat(
        tickLookup: MidiTickLookup,
        tick: number,
        fret: number,
        tickDuration: number,
        millisDuration: number
    ) {
        const res = tickLookup.findBeat(new Set<number>([0]), tick);
        expect(res).toBeTruthy();
        expect(res!.beat.notes[0].fret).toBe(fret);
        expect(res!.tickDuration).toBe(tickDuration);
        expect(res!.duration).toBe(millisDuration);
    }

    it('beat-tempo-change', async () => {
        /**
         * ![image](../../test-data/visual-tests/effects-and-annotations/beat-tempo-change.png)
         */
        const buffer = await TestPlatform.loadFile(
            'test-data/visual-tests/effects-and-annotations/beat-tempo-change.gp'
        );
        const score = ScoreLoader.loadScoreFromBytes(buffer);

        // rewrite frets for easier assertions
        let fret = 0;
        for (const bars of score.tracks[0].staves[0].bars) {
            for (const b of bars.voices[0].beats) {
                b.notes[0].fret = fret++;
            }
        }

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        const tempoChanges: FlatTempoEvent[] = [];
        for (const evt of handler.midiEvents) {
            if (evt instanceof FlatTempoEvent) {
                tempoChanges.push(evt as FlatTempoEvent);
            }
        }

        expect(tempoChanges.map(t => t.tick).join(',')).toBe('0,1920,3840,6288,7680,9120,11520,12960,15120');
        expect(tempoChanges.map(t => t.tempo).join(',')).toBe('120,60,100,120,121,120,121,120,121');

        const tickLookup = generator.tickLookup;

        // two quarter notes at 120
        expectBeat(tickLookup, MidiUtils.QuarterTime * 0, 0, MidiUtils.QuarterTime, 500);
        expectBeat(tickLookup, MidiUtils.QuarterTime * 1, 1, MidiUtils.QuarterTime, 500);
        // then two quarter notes at 60
        expectBeat(tickLookup, MidiUtils.QuarterTime * 2, 2, MidiUtils.QuarterTime, 1000);
        expectBeat(tickLookup, MidiUtils.QuarterTime * 3, 3, MidiUtils.QuarterTime, 1000);

        // two quarter notes at 100
        expectBeat(tickLookup, MidiUtils.QuarterTime * 4, 4, MidiUtils.QuarterTime, 600);
        expectBeat(tickLookup, MidiUtils.QuarterTime * 5, 5, MidiUtils.QuarterTime, 600);
        // one quarter note partially at 100 then, switching to 120
        // - The beat starts at 5760
        // - The change is at ratio 0.6375, that's midi tick 6288
        // - Hence from tick 5760 to 6288 it plays with 100 BPM
        // - From tick 6288 to 6720 it plays with 120 BPM
        // - Thats 330ms + 224ms = 555ms

        const beatStart = MidiUtils.QuarterTime * 6;
        const beatEnd = MidiUtils.QuarterTime * 7;
        const tempoChangeTick =
            score.masterBars[1].start +
            score.masterBars[1].calculateDuration() * score.masterBars[1].tempoAutomations[1].ratioPosition;
        expect(tempoChangeTick - beatStart).toBe(528);
        expect(beatEnd - tempoChangeTick).toBe(432);

        const firstPartMillis = MidiUtils.ticksToMillis(tempoChangeTick - beatStart, 100);
        const secondPartMillis = MidiUtils.ticksToMillis(beatEnd - tempoChangeTick, 120);

        expectBeat(tickLookup, beatStart, 6, MidiUtils.QuarterTime, firstPartMillis + secondPartMillis);
    });

    it('dead-slap', () => {
        const tex: string = 'r.4 { ds } r.2 { ds } r.4 { ds }';
        const score: Score = parseTex(tex);

        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const sixtyFourth = MidiUtils.toTicks(Duration.SixtyFourth);
        const forte = MidiUtils.dynamicToVelocity(DynamicValue.F);
        const expectedEvents: FlatMidiEvent[] = [
            new FlatNoteEvent(0, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[0], forte),
            new FlatNoteEvent(0, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[1], forte),
            new FlatNoteEvent(0, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[2], forte),
            new FlatNoteEvent(0, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[3], forte),
            new FlatNoteEvent(0, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[4], forte),
            new FlatNoteEvent(0, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[5], forte),

            new FlatNoteEvent(960, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[0], forte),
            new FlatNoteEvent(960, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[1], forte),
            new FlatNoteEvent(960, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[2], forte),
            new FlatNoteEvent(960, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[3], forte),
            new FlatNoteEvent(960, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[4], forte),
            new FlatNoteEvent(960, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[5], forte),

            new FlatNoteEvent(2880, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[0], forte),
            new FlatNoteEvent(2880, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[1], forte),
            new FlatNoteEvent(2880, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[2], forte),
            new FlatNoteEvent(2880, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[3], forte),
            new FlatNoteEvent(2880, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[4], forte),
            new FlatNoteEvent(2880, 0, info.primaryChannel, sixtyFourth, score.tracks[0].staves[0].tuning[5], forte)
        ];

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const actualNoteEvents: FlatMidiEvent[] = handler.midiEvents.filter(e => e instanceof FlatNoteEvent);

        assertEvents(actualNoteEvents, expectedEvents);
    });

    const expressionEvents = (score: Score): FlatMidiEvent[] => {
        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        return handler.midiEvents.filter(
            e =>
                e instanceof FlatControlChangeEvent &&
                (e as FlatControlChangeEvent).controller === ControllerType.ExpressionControllerCoarse &&
                e.tick >= MidiUtils.QuarterTime
        );
    };

    const expressionOnBothChannels = (info: PlaybackInformation, tick: number, value: number): FlatMidiEvent[] => {
        return [
            new FlatControlChangeEvent(tick, 0, info.primaryChannel, ControllerType.ExpressionControllerCoarse, value),
            new FlatControlChangeEvent(tick, 0, info.secondaryChannel, ControllerType.ExpressionControllerCoarse, value)
        ];
    };

    const generateMidiFile = (score: Score): MidiFile => {
        const midiFile = new MidiFile();
        const generator = new MidiFileGenerator(score, null, new AlphaSynthMidiFileHandler(midiFile));
        generator.generate();
        return midiFile;
    };

    // expression values ("tick:value") and note-ons ("tick:on") of the primary channel in playback order
    const expressionTimeline = (score: Score, fromTick: number, toTick: number): string[] => {
        const channel = score.tracks[0].playbackInfo.primaryChannel;
        const timeline: string[] = [];
        for (const e of generateMidiFile(score).events) {
            if (e.tick < fromTick || e.tick > toTick) {
                continue;
            }
            if (e.type === MidiEventType.NoteOn && (e as NoteOnEvent).channel === channel) {
                timeline.push(`${e.tick}:on`);
            } else if (
                e.type === MidiEventType.ControlChange &&
                (e as ControlChangeEvent).channel === channel &&
                (e as ControlChangeEvent).controller === ControllerType.ExpressionControllerCoarse
            ) {
                timeline.push(`${e.tick}:${(e as ControlChangeEvent).value}`);
            }
        }
        return timeline;
    };

    it('fade-in', () => {
        const score: Score = parseTex('3.3.4 3.3.4 { f } 3.3.4');
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const expectedEvents: FlatMidiEvent[] = [
            ...expressionOnBothChannels(info, 960, 0),
            ...expressionOnBothChannels(info, 1080, 20),
            ...expressionOnBothChannels(info, 1200, 40),
            ...expressionOnBothChannels(info, 1320, 60),
            ...expressionOnBothChannels(info, 1440, 79),
            ...expressionOnBothChannels(info, 1560, 99),
            ...expressionOnBothChannels(info, 1728, 127)
        ];

        assertEvents(expressionEvents(score), expectedEvents);
    });

    it('fade-out', () => {
        const score: Score = parseTex('3.3.4 3.3.4 { fo } 3.3.4');
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const expectedEvents: FlatMidiEvent[] = [
            ...expressionOnBothChannels(info, 960, 127),
            ...expressionOnBothChannels(info, 1080, 107),
            ...expressionOnBothChannels(info, 1200, 87),
            ...expressionOnBothChannels(info, 1320, 67),
            ...expressionOnBothChannels(info, 1440, 48),
            ...expressionOnBothChannels(info, 1560, 28),
            ...expressionOnBothChannels(info, 1728, 0),
            // restore before the next note
            ...expressionOnBothChannels(info, 1920, 127)
        ];

        assertEvents(expressionEvents(score), expectedEvents);
    });

    it('volume-swell', () => {
        const score: Score = parseTex('3.3.4 3.3.4 { vs } 3.3.4');
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const expectedEvents: FlatMidiEvent[] = [
            // fade-in
            ...expressionOnBothChannels(info, 960, 0),
            ...expressionOnBothChannels(info, 1080, 40),
            ...expressionOnBothChannels(info, 1200, 79),
            ...expressionOnBothChannels(info, 1344, 127),
            // fade-out
            ...expressionOnBothChannels(info, 1440, 127),
            ...expressionOnBothChannels(info, 1560, 87),
            ...expressionOnBothChannels(info, 1680, 48),
            ...expressionOnBothChannels(info, 1824, 0),
            // restore before the next note
            ...expressionOnBothChannels(info, 1920, 127)
        ];

        assertEvents(expressionEvents(score), expectedEvents);
    });

    it('fade-out-into-fade-in', () => {
        const score: Score = parseTex('3.3.4 { fo } 3.3.4 { f }');
        expect(expressionTimeline(score, 768, 1080)).toEqual(['768:0', '960:on', '960:0', '1080:20']);
    });

    it('fade-keeps-volume-automation', () => {
        const score: Score = parseTex('3.3.4 { volume 8 } 3.3.4 { fo } 3.3.4 { f } 3.3.4 { vs } 3.3.4');
        const info: PlaybackInformation = score.tracks[0].playbackInfo;
        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();

        const volumeEvents = handler.midiEvents
            .filter(
                e =>
                    e instanceof FlatControlChangeEvent &&
                    (e as FlatControlChangeEvent).controller === ControllerType.VolumeCoarse
            )
            .map(e => e as FlatControlChangeEvent);

        for (const channel of [info.primaryChannel, info.secondaryChannel]) {
            const channelVolume = volumeEvents.filter(e => e.channel === channel);
            expect(channelVolume.every(e => e.tick === 0)).toBe(true);
            expect(channelVolume[channelVolume.length - 1].value).toBe(64);
        }
    });

    it('fade-out-restores-after-rest', () => {
        const score: Score = parseTex('3.3.4 3.3.4 { fo } r.4 3.3.4 | r.1 | 3.3.4 { fo } r.4 r.2 | r.1 | 3.3.4');
        expect(expressionTimeline(score, 1728, 2880)).toEqual(['1728:0', '2880:127', '2880:on']);
        expect(expressionTimeline(score, 8448, 15360)).toEqual(['8448:0', '15360:127', '15360:on']);
    });

    it('fade-out-restores-on-repeat', () => {
        const score: Score = parseTex('\\ro \\rc 2 3.3.2 3.3.2 { fo } | 5.3.1');
        expect(expressionTimeline(score, 3456, 3840)).toEqual(['3456:0', '3840:127', '3840:on']);
        expect(expressionTimeline(score, 7296, 7680)).toEqual(['7296:0', '7680:127', '7680:on']);
    });

    it('fade-out-restores-on-scottish-triplet-feel', () => {
        const score: Score = parseTex('\\tf scottish8th 3.3.8 { fo } 3.3.8 3.3.4 3.3.2');
        expect(expressionTimeline(score, 192, 480)).toEqual(['192:0', '240:127', '240:on']);
    });

    it('fade-out-audio-after-fade', async () => {
        const score: Score = parseTex('\\tempo 120 . 3.3.4 { fo } r.4 3.3.4 3.3.4');
        const midiFile = generateMidiFile(score);

        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        options.masterVolume = 1;
        options.metronomeVolume = 0;
        options.soundFonts = [await TestPlatform.loadFile('test-data/audio/default.sf2')];
        const exporter = SynthPlayerFactory.createAudioExporter(new InProcessSynthOutputFactory(), null);
        await exporter.initialize(options, midiFile, [], new Map<number, number>());

        const samplesPerMillisecond = (options.sampleRate / 1000) * 2;
        const samples: number[] = [];
        while (samples.length < samplesPerMillisecond * 2000) {
            const chunk = await exporter.render(100);
            if (chunk === undefined) {
                break;
            }
            for (let i = 0; i < chunk.samples.length; i++) {
                samples.push(chunk.samples[i]);
            }
        }
        exporter.destroy();
        const peak = (startMillis: number, endMillis: number) => {
            let max = 0;
            for (let i = startMillis * samplesPerMillisecond; i < endMillis * samplesPerMillisecond; i++) {
                max = Math.max(max, Math.abs(samples[i]));
            }
            return max;
        };

        // at 120bpm one quarter note is 500ms
        const fadedNote = peak(0, 100);
        expect(fadedNote).toBeGreaterThan(0.01);
        // the release of the faded note stays silent during the rest, only the reverb tail remains
        // (about 2% of the note, 36% when the expression is restored at the start of the rest)
        expect(peak(500, 990)).toBeLessThan(fadedNote * 0.05);
        expect(peak(1000, 1500)).toBeGreaterThan(fadedNote * 0.5);
        expect(peak(1500, 2000)).toBeGreaterThan(fadedNote * 0.5);
    });

    it('ornaments', async () => {
        const buffer = await TestPlatform.loadFile('test-data/audio/ornaments.gp');
        const score = ScoreLoader.loadScoreFromBytes(buffer);

        const note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const noteKey = note.realValue;
        const noteVelocity = MidiUtils.dynamicToVelocity(note.dynamics, -1);
        const expectedEvents: FlatMidiEvent[] = [
            // Upper Mordent (shortened)
            new FlatNoteEvent(0, 0, 0, 60, noteKey, noteVelocity),
            new FlatNoteEvent(60, 0, 0, 60, noteKey + 2, noteVelocity),
            new FlatNoteEvent(120, 0, 0, 360, noteKey, noteVelocity),

            // Upper Mordent (quarter)
            new FlatNoteEvent(3840, 0, 0, 120, noteKey, noteVelocity),
            new FlatNoteEvent(3960, 0, 0, 120, noteKey + 2, noteVelocity),
            new FlatNoteEvent(4080, 0, 0, 720, noteKey, noteVelocity),

            // Upper Mordent (longer)
            new FlatNoteEvent(7680, 0, 0, 120, noteKey, noteVelocity),
            new FlatNoteEvent(7800, 0, 0, 120, noteKey + 2, noteVelocity),
            new FlatNoteEvent(7920, 0, 0, 1680, noteKey, noteVelocity),

            // Lower Mordent (shortened)
            new FlatNoteEvent(11520, 0, 0, 60, noteKey, noteVelocity),
            new FlatNoteEvent(11580, 0, 0, 60, noteKey - 1, noteVelocity),
            new FlatNoteEvent(11640, 0, 0, 360, noteKey, noteVelocity),

            // Lower Mordent (quarter)
            new FlatNoteEvent(15360, 0, 0, 120, noteKey, noteVelocity),
            new FlatNoteEvent(15480, 0, 0, 120, noteKey - 1, noteVelocity),
            new FlatNoteEvent(15600, 0, 0, 720, noteKey, noteVelocity),

            // Lower Mordent (longer)
            new FlatNoteEvent(19200, 0, 0, 120, noteKey, noteVelocity),
            new FlatNoteEvent(19320, 0, 0, 120, noteKey - 1, noteVelocity),
            new FlatNoteEvent(19440, 0, 0, 1680, noteKey, noteVelocity),

            // Turn (shortened)
            new FlatNoteEvent(23040, 0, 0, 40, noteKey - 1, noteVelocity),
            new FlatNoteEvent(23080, 0, 0, 40, noteKey, noteVelocity),
            new FlatNoteEvent(23120, 0, 0, 40, noteKey + 2, noteVelocity),
            new FlatNoteEvent(23160, 0, 0, 360, noteKey, noteVelocity),

            // Turn (quarter)
            new FlatNoteEvent(26880, 0, 0, 80, noteKey - 1, noteVelocity),
            new FlatNoteEvent(26960, 0, 0, 80, noteKey, noteVelocity),
            new FlatNoteEvent(27040, 0, 0, 80, noteKey + 2, noteVelocity),
            new FlatNoteEvent(27120, 0, 0, 720, noteKey, noteVelocity),

            // Turn (longer)
            new FlatNoteEvent(30720, 0, 0, 80, noteKey - 1, noteVelocity),
            new FlatNoteEvent(30800, 0, 0, 80, noteKey, noteVelocity),
            new FlatNoteEvent(30880, 0, 0, 80, noteKey + 2, noteVelocity),
            new FlatNoteEvent(30960, 0, 0, 1680, noteKey, noteVelocity),

            // Inverted Turn (shortened)
            new FlatNoteEvent(34560, 0, 0, 40, noteKey + 2, noteVelocity),
            new FlatNoteEvent(34600, 0, 0, 40, noteKey, noteVelocity),
            new FlatNoteEvent(34640, 0, 0, 40, noteKey - 1, noteVelocity),
            new FlatNoteEvent(34680, 0, 0, 360, noteKey, noteVelocity),

            // Inverted Turn (quarter)
            new FlatNoteEvent(38400, 0, 0, 80, noteKey + 2, noteVelocity),
            new FlatNoteEvent(38480, 0, 0, 80, noteKey, noteVelocity),
            new FlatNoteEvent(38560, 0, 0, 80, noteKey - 1, noteVelocity),
            new FlatNoteEvent(38640, 0, 0, 720, noteKey, noteVelocity),

            // Inverted Turn (longer)
            new FlatNoteEvent(42240, 0, 0, 80, noteKey + 2, noteVelocity),
            new FlatNoteEvent(42320, 0, 0, 80, noteKey, noteVelocity),
            new FlatNoteEvent(42400, 0, 0, 80, noteKey - 1, noteVelocity),
            new FlatNoteEvent(42480, 0, 0, 1680, noteKey, noteVelocity)
        ];

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const actualNoteEvents: FlatMidiEvent[] = handler.midiEvents.filter(e => e instanceof FlatNoteEvent);

        assertEvents(actualNoteEvents, expectedEvents);
    });

    it('rasgueado', async () => {
        const buffer = await TestPlatform.loadFile('test-data/audio/rasgueado.gp');
        const score = ScoreLoader.loadScoreFromBytes(buffer);

        const note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        const noteVelocity = MidiUtils.dynamicToVelocity(note.dynamics);
        const expectedEvents: FlatMidiEvent[] = [
            // ii - A string
            new FlatNoteEvent(0, 0, 0, 480, 48, noteVelocity), // down - no brush offset
            new FlatNoteEvent(600, 0, 0, 360, 48, noteVelocity), // up - with brush offset

            // ii - D string
            new FlatNoteEvent(30, 0, 0, 450, 52, noteVelocity),
            new FlatNoteEvent(570, 0, 0, 390, 52, noteVelocity),

            // ii - G string
            new FlatNoteEvent(60, 0, 0, 420, 55, noteVelocity),
            new FlatNoteEvent(540, 0, 0, 420, 55, noteVelocity),

            // ii - B string
            new FlatNoteEvent(90, 0, 0, 390, 60, noteVelocity),
            new FlatNoteEvent(510, 0, 0, 450, 60, noteVelocity),

            // ii - E string
            new FlatNoteEvent(120, 0, 0, 360, 64, noteVelocity),
            new FlatNoteEvent(480, 0, 0, 480, 64, noteVelocity),

            // pmp (anapaest) - A string
            new FlatNoteEvent(1980, 0, 0, 180, 48, noteVelocity),
            new FlatNoteEvent(2160, 0, 0, 240, 48, noteVelocity),
            new FlatNoteEvent(2400, 0, 0, 480, 48, noteVelocity),

            // pmp (anapaest) - D string
            new FlatNoteEvent(1965, 0, 0, 195, 52, noteVelocity),
            new FlatNoteEvent(2175, 0, 0, 225, 52, noteVelocity),
            new FlatNoteEvent(2430, 0, 0, 450, 52, noteVelocity),

            // pmp (anapaest) - G string
            new FlatNoteEvent(1950, 0, 0, 210, 55, noteVelocity),
            new FlatNoteEvent(2190, 0, 0, 210, 55, noteVelocity),
            new FlatNoteEvent(2460, 0, 0, 420, 55, noteVelocity),

            // pmp (anapaest) - B string
            new FlatNoteEvent(1935, 0, 0, 225, 60, noteVelocity),
            new FlatNoteEvent(2205, 0, 0, 195, 60, noteVelocity),
            new FlatNoteEvent(2490, 0, 0, 390, 60, noteVelocity),

            // pmp (anapaest) - E string
            new FlatNoteEvent(1920, 0, 0, 240, 64, noteVelocity),
            new FlatNoteEvent(2220, 0, 0, 180, 64, noteVelocity),
            new FlatNoteEvent(2520, 0, 0, 360, 64, noteVelocity)
        ];

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const actualNoteEvents: FlatMidiEvent[] = handler.midiEvents.filter(e => e instanceof FlatNoteEvent);

        assertEvents(actualNoteEvents, expectedEvents);
    });

    it('beat-timer-repeats-jumps', () => {
        const score: Score = parseTex(`
            \\tempo 120
            .
                3.3.4 { timer } 3.3.4*3 |
                \\ro 3.3.4 { timer } 3.3.4*3 |
                3.3.4 { timer } 3.3.4*3 |
                \\jump fine 3.3.4 { timer } 3.3.4*3 |
                \\ae (1) 3.3.4 { timer } 3.3.4*3 |
                \\ae (2 3) \\rc 3 3.3.4 { timer } 3.3.4*3 |
                3.3.4 { timer } 3.3.4*3 |
                \\jump DaCapoAlFine 3.3.4 { timer } 3.3.4*3 |
                3.3.4 { timer } 3.3.4*3
        `);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        const actualTimers: number[] = [];
        let b: Beat | null = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        while (b !== null) {
            if (b.showTimer) {
                actualTimers.push(b.timer ?? -1);
            }
            b = b.nextBeat;
        }

        const expectedTimers: number[] = [0, 2000, 4000, 6000, 8000, 16000, 26000, 28000, -1];

        expect(actualTimers.join(',')).toBe(expectedTimers.join(','));
    });

    it('beat-timer-multiple-tracks', () => {
        const score: Score = parseTex(`
            \\tempo 120
            .
            \\track "T1"
                3.3.4 { timer } 3.3.4*3 |
                3.3.4 { timer } 3.3.4*3 |
                3.3.4 { timer } 3.3.4*3
            \\track "T2"
                3.3.4 { timer } 3.3.4*3 |
                3.3.4 { timer } 3.3.4*3 |
                3.3.4 { timer } 3.3.4*3
        `);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        for (const track of score.tracks) {
            const actualTimers = track.staves[0].bars.map(b => b.voices[0].beats[0].timer ?? -1);
            expect(actualTimers.join(','), track.name).toBe('0,2000,4000');
        }
    });

    it('beat-timer-tempo-change-mid-bar', () => {
        const score: Score = parseTex(`
            \\tempo 120
            .
                3.3.4 { timer } 3.3.4*3 |
                3.3.4 { timer } 3.3.4 3.3.4 { tempo 60 } 3.3.4 |
                3.3.4 { timer } 3.3.4*3
        `);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        const actualTimers = score.tracks[0].staves[0].bars.map(b => b.voices[0].beats[0].timer ?? -1);
        // 2 beats at 120bpm (1000ms) + 2 beats at 60bpm (2000ms)
        expect(actualTimers.join(',')).toBe('0,2000,5000');
    });

    it('beat-timer-tempo-changes', () => {
        const score: Score = parseTex(`
            \\tempo 120
            .
                3.3.4 { timer }
                3.3.8 { timer }
                3.3.8 { timer }
                3.3.4 { timer }
                3.3.4 { timer } |

                3.3.4 { timer tempo 60 }
                3.3.8 { timer }
                3.3.8 { timer tempo 240 }
                3.3.4 { timer }
                3.3.4 { timer }
        `);

        // no timers at start
        let b: Beat | null = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        while (b !== null) {
            expect(b.showTimer).toBe(true);
            expect(b.timer).toBe(null);
            b = b.nextBeat;
        }

        // generate audio
        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        const actualTimers: number[] = [];
        b = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        while (b !== null) {
            actualTimers.push(b.timer ?? -1);
            b = b.nextBeat;
        }

        const expectedTimers: number[] = [
            // first bar
            0, 500, 750, 1000, 1500,
            // second bar
            2000, 3000, 3500, 3625, 3875
        ];

        expect(actualTimers.join(',')).toBe(expectedTimers.join(','));
    });

    /**
     * See #2952
     */
    it('beat-timer-non-integer-bar-duration', () => {
        // a 4/4 bar at 148 BPM lasts 1621.6216...ms
        const barCount = 200;
        const barTex: string[] = [];
        for (let i = 0; i < barCount; i++) {
            barTex.push('C4.4 { timer } C4.4 * 3');
        }
        const score: Score = parseTex(`
            \\tempo 148
            .
            ${barTex.join(' | ')}
        `);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        const bars = score.tracks[0].staves[0].bars;
        for (let i = 0; i < barCount; i++) {
            expect(bars[i].voices[0].beats[0].timer, `bar ${i}`).toBeCloseTo((i * 4 * 60000) / 148, 6);
        }
    });

    describe('metronome', () => {
        function testMetronome(tex: string, expectedClicks: string) {
            const score: Score = parseTex(tex);
            const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
            const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
            generator.generate();
            const actualClicks = handler.metronomeEvents.map(e => `${e.tick}:${e.counter}`).join(' ');
            expect(actualClicks).toBe(expectedClicks);
        }

        it('regular', () => {
            testMetronome('\\ts 3 4 3.3.4*3 | 3.3.4*3', '0:0 960:1 1920:2 2880:0 3840:1 4800:2');
        });

        it('time-signature-change', () => {
            testMetronome(
                '\\ts 7 8 3.3.8*7 | \\ts 4 4 3.3.1',
                '0:0 480:1 960:2 1440:3 1920:4 2400:5 2880:6 3360:0 4320:1 5280:2 6240:3'
            );
        });

        it('anacrusis', () => {
            // 3/8 pick-up in 2/4: the pick-up starts on the offbeat of beat 1
            testMetronome('\\ts 2 4 \\ac 3.3.8*3 | 3.3.2 | 3.3.2', '480:1 1440:0 2400:1 3360:0 4320:1');
        });

        it('anacrusis-full-beats', () => {
            testMetronome('\\ts 4 4 \\ac 3.3.4 | 3.3.1', '0:3 960:0 1920:1 2880:2 3840:3');
        });

        it('anacrusis-repeat', () => {
            testMetronome(
                '\\ts 2 4 \\ac 3.3.8*3 | \\ro 3.3.2 | \\rc 2 3.3.2',
                '480:1 1440:0 2400:1 3360:0 4320:1 5280:0 6240:1 7200:0 8160:1'
            );
        });
    });

    it('anacrusis-tempo-automation', () => {
        // automation positions are relative to the full time signature (like in Guitar Pro)
        const score: Score = parseTex('\\ts 2 4 \\ac 3.3.8 3.3.8 3.3.8 { tempo 60 } | 3.3.2');
        expect(score.masterBars[0].tempoAutomations.map(a => a.ratioPosition).join(',')).toBe('0,0.5');

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        const tempoChanges: string[] = [];
        for (const e of handler.midiEvents) {
            if (e instanceof FlatTempoEvent) {
                tempoChanges.push(`${e.tick}:${e.tempo}`);
            }
        }
        expect(tempoChanges.join(' ')).toBe('0:120 960:60');
    });

    it('multi-track-format-events', () => {
        const score: Score = parseTex('\\track "T1" 3.3.4*4 | 3.3.1 \\track "T2" 3.4.2*2 | 3.4.1');
        const midi = new MidiFile();
        midi.format = MidiFileFormat.MultiTrack;
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, new AlphaSynthMidiFileHandler(midi));
        generator.generate();

        expect(midi.tracks.length).toBe(2);
        const events = midi.events;
        expect(events.length).toBe(midi.tracks[0].events.length + midi.tracks[1].events.length);

        // sorted by tick and keeping the order within each track
        const positions: number[] = [0, 0];
        let previousTick = 0;
        for (const e of events) {
            expect(e.tick).toBeGreaterThanOrEqual(previousTick);
            previousTick = e.tick;
            const track =
                positions[0] < midi.tracks[0].events.length && midi.tracks[0].events[positions[0]] === e ? 0 : 1;
            expect(midi.tracks[track].events[positions[track]]).toBe(e);
            positions[track]++;
        }
    });

    it('transpose', () => {
        const score = parseTex(`
            \\track \\staff \\instrument piano
                    C4.4| r.1
            \\track \\staff \\instrument piano
                \\displayTranspose 12
                    r.1 | C4.4 | r.1
            \\track \\staff \\instrument piano
                \\transpose 12
                    r.1 | r.1 | C4.4
        `);
        expect(score.tracks[0].staves[0].displayTranspositionPitch).toBe(0);
        expect(score.tracks[0].staves[0].transpositionPitch).toBe(0);

        expect(score.tracks[1].staves[0].displayTranspositionPitch).toBe(-12);
        expect(score.tracks[1].staves[0].transpositionPitch).toBe(0);

        expect(score.tracks[2].staves[0].displayTranspositionPitch).toBe(0);
        expect(score.tracks[2].staves[0].transpositionPitch).toBe(-12);

        const handler: FlatMidiEventGenerator = new FlatMidiEventGenerator();
        const generator: MidiFileGenerator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        expect(generator.transpositionPitches.has(0)).toBe(true);
        expect(generator.transpositionPitches.get(0)!).toBeCloseTo(0);

        expect(generator.transpositionPitches.has(1)).toBe(true);
        expect(generator.transpositionPitches.get(1)!).toBeCloseTo(0);

        expect(generator.transpositionPitches.has(2)).toBe(true);
        expect(generator.transpositionPitches.get(2)!).toBeCloseTo(0);

        expect(generator.transpositionPitches.has(3)).toBe(true);
        expect(generator.transpositionPitches.get(3)!).toBeCloseTo(0);

        expect(generator.transpositionPitches.has(4)).toBe(true);
        expect(generator.transpositionPitches.get(4)!).toBe(12);

        expect(generator.transpositionPitches.has(5)).toBe(true);
        expect(generator.transpositionPitches.get(5)!).toBe(12);
    });

    it('tickshift-flat', () => {
        const score = parseTex(`
            C4 {gr bb} C4 C4 C4 C4  
        `);

        const handler = new FlatMidiEventGenerator();
        const generator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        expect(handler.tickShift).toBe(120);
        const firstNote = handler.midiEvents.find(e => e instanceof FlatNoteEvent) as FlatNoteEvent;
        expect(firstNote.tick).toBe(-120);
    });

    it('tickshift-synth', () => {
        const score = parseTex(`
            C4 {gr bb} C4 C4 C4 C4  
        `);

        const file = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(file);
        const generator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        expect(handler.tickShift).toBe(120);
        const firstNote = file.events.find(e => e instanceof NoteOnEvent) as NoteOnEvent;
        expect(firstNote.tick).toBe(0);
    });

    it('tickshift-tempo-changes', () => {
        const score = parseTex(`
            \\tempo 120 C4 {gr bb} C4 C4 C4 {tempo 60} C4 | C4 {tempo 90} C4 C4 C4
        `);

        const file = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(file);
        const generator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        expect(handler.tickShift).toBe(120);
        const tempoChanges: string[] = [];
        for (const e of file.events) {
            if (e instanceof TempoChangeEvent) {
                tempoChanges.push(`${e.tick}:${(e as TempoChangeEvent).beatsPerMinute}`);
            }
        }
        // the initial tempo covers the lead-in, the changes move with the notes
        expect(tempoChanges.join(',')).toBe('0:120,2040:60,3960:90');
    });

    it('synthwrapper-mapping', () => {
        const wrapper = new AlphaSynthWrapper();
        const outputs = new InProcessSynthOutputFactory();
        outputs.startMode = InProcessStart.Manual;
        const settings = new Settings();
        settings.player.bufferTimeInMilliseconds = 100;
        const synth = SynthPlayerFactory.createPlayer(outputs, settings);
        outputs.last.start();
        wrapper.instance = synth;

        const score = parseTex(`
            C4 {gr bb} C4 C4 C4 C4  
        `);

        const file = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(file);
        const generator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        wrapper.midiTickShift = handler.tickShift;
        wrapper.loadMidiFile(file);

        const tickImprecision = 0;

        // check API -> Player mappings
        wrapper.tickPosition = -120;
        expect(synth.tickPosition).toBe(tickImprecision);

        wrapper.tickPosition = 0;
        expect(synth.tickPosition).toBe(120 + tickImprecision);

        const range = new PlaybackRange();
        range.startTick = 960;
        range.endTick = 1920;
        wrapper.playbackRange = range;
        expect(synth.playbackRange!.startTick).toBe(range.startTick + handler.tickShift);
        expect(synth.playbackRange!.endTick).toBe(range.endTick + handler.tickShift);

        // check API <- Player mappings
        wrapper.stop();
        expect(wrapper.tickPosition).toBe(range.startTick + tickImprecision);
        expect(wrapper.loadedMidiInfo!.endTick).toBe(3840);
        expect(wrapper.playbackRange!.startTick).toBe(range.startTick);
        expect(wrapper.playbackRange!.endTick).toBe(range.endTick);

        wrapper.playbackRange = null;
        let lastArgs: PositionChangedEventArgs | null = null;
        wrapper.positionChanged.on(e => {
            lastArgs = e;
        });
        wrapper.tickPosition = 0;
        expect(lastArgs!.currentTick).toBe(tickImprecision);
        expect(synth.tickPosition).toBe(handler.tickShift + tickImprecision);
    });

    it('synthwrapper-time-mapping', () => {
        const wrapper = new AlphaSynthWrapper();
        const outputs = new InProcessSynthOutputFactory();
        outputs.startMode = InProcessStart.Manual;
        const settings = new Settings();
        settings.player.bufferTimeInMilliseconds = 100;
        const synth = SynthPlayerFactory.createPlayer(outputs, settings);
        outputs.last.start();
        wrapper.instance = synth;

        const score = parseTex(`
            \\tempo 90 C4 {gr bb} C4 C4 C4 {tempo 60} C4 | C4 C4 {tempo 150} C4 C4
        `);

        const file = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(file);
        const generator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const lookup = generator.tickLookup;

        expect(handler.tickShift).toBe(120);
        wrapper.midiTickShift = handler.tickShift;
        wrapper.midiTimeShift = lookup.tickToTime(0) - lookup.tickToTime(-handler.tickShift);
        expect(wrapper.midiTimeShift).toBeCloseTo(MidiUtils.ticksToMillis(120, 90), 9);
        wrapper.loadMidiFile(file);

        let lastArgs: PositionChangedEventArgs | null = null;
        wrapper.positionChanged.on(e => {
            lastArgs = e;
        });

        // the song time of the score ticks is the reported time times the playback speed
        for (const speed of [1, 0.5]) {
            wrapper.playbackSpeed = speed;
            for (const tick of [-120, 0, 960, 2880, 3840, 5760, 7000]) {
                wrapper.tickPosition = tick;
                expect(wrapper.tickPosition).toBe(tick);
                expect(
                    Math.abs(lookup.tickToTime(tick) - wrapper.timePosition * speed),
                    `${speed} ${tick}`
                ).toBeLessThan(1);
                expect(
                    Math.abs(lookup.tickToTime(tick) - lastArgs!.currentTime * speed),
                    `${speed} ${tick}`
                ).toBeLessThan(1);
            }

            wrapper.timePosition = lookup.tickToTime(5760) / speed;
            expect(Math.abs(wrapper.tickPosition - 5760), `${speed}`).toBeLessThanOrEqual(1);
            expect(Math.abs(lookup.tickToTime(7680) - wrapper.currentPosition.endTime * speed)).toBeLessThan(1);
        }
    });

    describe('effect-note-durations', () => {
        function test(tex: string, applyEffect: (beat: Beat) => void) {
            const score = ScoreLoader.loadAlphaTex(tex);
            let beat: Beat | null = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
            while (beat) {
                applyEffect(beat);
                beat = beat.nextBeat;
            }

            const settings = new Settings();
            settings.player.playTripletFeel = true;

            score.finish(settings);

            const flat = new FlatMidiEventGenerator();
            const generator: MidiFileGenerator = new MidiFileGenerator(score, settings, flat);
            generator.generate();

            const noteEvents = flat.midiEvents
                .filter<FlatMidiEvent>(e => e instanceof FlatNoteEvent)
                .map(
                    e =>
                        `Note: ${SpelledPitch.formatValue((e as FlatNoteEvent).key, true, true)} ${(e as FlatNoteEvent).length}`
                );

            expect(noteEvents).toMatchSnapshot();
        }

        function addTrill(b: Beat) {
            if (b.graceType !== GraceType.None) {
                return;
            }
            b.notes[0].trillValue = b.notes[0].realValue + 12;
            b.notes[0].trillSpeed = Duration.ThirtySecond;
        }

        function addTremolo(b: Beat, marks: number) {
            if (b.graceType !== GraceType.None) {
                return;
            }
            b.tremoloPicking = new TremoloPickingEffect();
            b.tremoloPicking.marks = marks;
            b.tremoloPicking.style = TremoloPickingStyle.Default;
        }

        // as reference to check snapshots
        describe('plain', () => {
            const tex = `
                :8
                5.3
                7.3
                9.3
                10.3
            `;

            it('tripletfeel', () => test(`\\tf triplet8th ${tex}`, _b => {}));
            it('tuplet', () =>
                test(tex, b => {
                    b.tupletNumerator = 3;
                    b.tupletDenominator = 2;
                }));
            it('dot', () =>
                test(tex, b => {
                    b.dots = 1;
                }));

            it('trill', () => test(tex, b => addTrill(b)));
            it('tremolo-2', () => test(tex, b => addTremolo(b, 2)));
            it('tremolo-3', () => test(tex, b => addTremolo(b, 3)));
        });

        describe('tuplet', () => {
            const tex = `
                :8
                5.3 {tu 3}
                7.3 {tu 3}
                9.3 {tu 3}
            `;

            it('trill', () => test(tex, b => addTrill(b)));
            it('tremolo-2', () => test(tex, b => addTremolo(b, 2)));
            it('tremolo-3', () => test(tex, b => addTremolo(b, 3)));
        });

        describe('dots', () => {
            const tex = `
                :8
                5.3 {d}
                7.3 {d}
                9.3 {d}
            `;

            it('trill', () => test(tex, b => addTrill(b)));
            it('tremolo-2', () => test(tex, b => addTremolo(b, 2)));
            it('tremolo-3', () => test(tex, b => addTremolo(b, 3)));
        });

        describe('triplet-feel', () => {
            const tex = `
                \\tf triplet8th 
                :8
                5.3
                7.3
                9.3
                10.3
            `;

            it('trill', () => test(tex, b => addTrill(b)));
            it('tremolo-2', () => test(tex, b => addTremolo(b, 2)));
            it('tremolo-3', () => test(tex, b => addTremolo(b, 3)));
        });

        describe('grace-notes-on-beat', () => {
            const tex = `
                :8
                3.5 {gr ob}
                5.3
                5.5 {gr ob}
                7.3
                7.5 {gr ob}
                9.3
                9.5 {gr ob}
                10.3
            `;

            it('trill', () => test(tex, b => addTrill(b)));
            it('tremolo-2', () => test(tex, b => addTremolo(b, 2)));
            it('tremolo-3', () => test(tex, b => addTremolo(b, 3)));
        });

        describe('grace-notes-before-beat', () => {
            const tex = `
                :8            
                5.3 {gr bb}
                5.3
                7.3 {gr bb}
                7.3
                9.3 {gr bb}
                9.3
                10.3 {gr bb}
                10.3
            `;

            it('trill', () => test(tex, b => addTrill(b)));
            it('tremolo-2', () => test(tex, b => addTremolo(b, 2)));
            it('tremolo-3', () => test(tex, b => addTremolo(b, 3)));
        });

        it('tremolo-speed', () => {
            const speed = (tex: string) => {
                const handler = new FlatMidiEventGenerator();
                new MidiFileGenerator(ScoreLoader.loadAlphaTex(tex), null, handler).generate();
                const notes = handler.midiEvents.filter(e => e instanceof FlatNoteEvent).map(e => e as FlatNoteEvent);
                return `${notes.length} x ${notes[0].length}`;
            };
            expect(speed('\\ts 8 4 5.3.-2{tp 3}')).toBe('64 x 120');
            expect(speed('5.3.1{tp 1}')).toBe('8 x 480');
            expect(speed('5.3.1{tp 3}')).toBe('32 x 120');
            expect(speed('5.3.2{tp 2}')).toBe('8 x 240');
            expect(speed('5.3.2{d tp 3}')).toBe('24 x 120');
            expect(speed('5.3.4{tp 3}')).toBe('8 x 120');
            expect(speed('5.3.8{tp 3}')).toBe('8 x 60');
            // tremolos between two notes, the last one in a triplet
            expect(speed('5.3.2{tu (2 1) tp 3} 7.3.2{tu (2 1) tp 3}')).toBe('16 x 120');
            expect(speed('5.3.4{tu (2 1) tp 3} 7.3.4{tu (2 1) tp 3}')).toBe('8 x 120');
            expect(speed('5.3.2{tu (12 4) tp 3} 7.3.2{tu (12 4) tp 3}')).toBe('16 x 80');
        });

        // NOTE: there might be more affected effects which we assume are "good enough" with the
        // current behavior. combining these effects are rather unlikely like:
        // * brush-strokes combined with trills or tremolos
        // * rasgueados combined with trills or tremolos
    });
});

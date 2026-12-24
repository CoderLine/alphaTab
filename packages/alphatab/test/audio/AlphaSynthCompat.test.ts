import type { EventEmitter } from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import {
    MidiEventType,
    NoteOffEvent,
    NoteOnEvent,
    ProgramChangeEvent,
    TempoChangeEvent
} from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile, MidiFileFormat, MidiTrack } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';
import {
    AlphaSynth,
    AlphaSynthAudioExporter,
    type IAlphaSynthAudioExporter
} from '@coderline/alphatab/synth/AlphaSynth';
import { AlphaSynthWrapper } from '@coderline/alphatab/synth/AlphaSynthWrapper';
import { type AudioExportChunk, AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import type { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestOutput } from 'test/audio/TestOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * A {@link TestOutput} counting the calls of the synthesizer.
 * @internal
 */
class CompatCountingOutput extends TestOutput {
    public resetCalls: number = 0;
    public playCalls: number = 0;
    public pauseCalls: number = 0;
    public activateCalls: number = 0;
    public destroyCalls: number = 0;
    public emptyChunks: number = 0;

    public constructor() {
        super(false);
    }

    public override resetSamples(): void {
        this.resetCalls++;
    }

    public override play(): void {
        this.playCalls++;
    }

    public override pause(): void {
        this.pauseCalls++;
    }

    public override activate(): void {
        this.activateCalls++;
    }

    public override destroy(): void {
        this.destroyCalls++;
    }

    public override addSamples(f: Float32Array): void {
        if (f.length === 0) {
            this.emptyChunks++;
        }
        super.addSamples(f);
    }
}

/**
 * A {@link TestOutput} which becomes ready only when the test says so.
 * @internal
 */
class CompatDeferredReadyOutput extends TestOutput {
    public override open(_bufferTimeInMilliseconds: number): void {}

    public makeReady(): void {
        (this.ready as EventEmitter).trigger();
    }
}

/**
 * The chunks of an export joined.
 * @internal
 */
class CompatExportedAudio {
    public readonly chunks: AudioExportChunk[] = [];
    public samples: Float32Array = new Float32Array(0);

    public static renderAll(exporter: IAlphaSynthAudioExporter, milliseconds: number): CompatExportedAudio {
        const audio = new CompatExportedAudio();
        for (let i = 0; i < 10000; i++) {
            const chunk = exporter.render(milliseconds);
            if (chunk === undefined) {
                break;
            }
            audio.chunks.push(chunk);
        }
        let length = 0;
        for (const chunk of audio.chunks) {
            length += chunk.samples.length;
        }
        audio.samples = new Float32Array(length);
        let offset = 0;
        for (const chunk of audio.chunks) {
            audio.samples.set(chunk.samples, offset);
            offset += chunk.samples.length;
        }
        return audio;
    }

    public get frames(): number {
        return this.samples.length / 2;
    }

    /** The largest absolute sample value in the given time range at 44100 Hz. */
    public peak(startMillis: number, endMillis: number): number {
        return CompatExportedAudio.peakOf(this.samples, startMillis, endMillis);
    }

    public static peakOf(samples: Float32Array, startMillis: number, endMillis: number): number {
        const start = Math.max(0, Math.floor((startMillis * 44100) / 1000) * 2);
        const end = Math.min(samples.length, Math.floor((endMillis * 44100) / 1000) * 2);
        let max = 0;
        for (let i = start; i < end; i++) {
            max = Math.max(max, Math.abs(samples[i]));
        }
        return max;
    }

    public rms(): number {
        let sum = 0;
        for (let i = 0; i < this.samples.length; i++) {
            sum += this.samples[i] * this.samples[i];
        }
        return Math.sqrt(sum / this.samples.length);
    }

    /**
     * Semitones between the pitch of the left channel in frames `from..to` and 441 Hz.
     */
    public static semitonesAbove441(samples: Float32Array, from: number, to: number): number {
        let first = -1;
        let last = -1;
        let count = 0;
        for (let i = from + 1; i < to; i++) {
            const a = samples[(i - 1) * 2];
            const b = samples[i * 2];
            if (a < 0 && b >= 0) {
                const pos = i - 1 + -a / (b - a);
                if (first < 0) {
                    first = pos;
                }
                last = pos;
                count++;
            }
        }
        const hz = ((count - 1) * 44100) / (last - first);
        return (12 * Math.log(hz / 441)) / Math.log(2);
    }
}

/**
 * The 1.9 low-level synthesizer API: {@link AlphaSynth} on a user's {@link TestOutput},
 * its synchronous audio exporters and their use without the alphaTab API.
 */
describe('AlphaSynthCompatTests', () => {
    /** One 4/4 bar of eighths at 120 bpm: 2000ms, 3840 ticks. */
    const eighthsTex = `
        \\tempo 120
        .
        \\ts 4 4
        :8 C4 * 8
    `;

    function generate(score: Score): MidiFile {
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, null, new AlphaSynthMidiFileHandler(midi));
        generator.generate();
        return midi;
    }

    function singleNoteMidi(): MidiFile {
        const midi = new MidiFile();
        midi.format = MidiFileFormat.MultiTrack;
        midi.division = 960;
        const track = new MidiTrack();
        track.addEvent(new ProgramChangeEvent(0, 0, 0, 24));
        track.addEvent(new TempoChangeEvent(0, 500000));
        track.addEvent(new NoteOnEvent(0, 0, 0, 60, 100));
        track.addEvent(new NoteOffEvent(0, 960, 0, 60, 64));
        midi.tracks.push(track);
        return midi;
    }

    async function exportScore(
        score: Score,
        prepareOptions: (options: AudioExportOptions) => void
    ): Promise<CompatExportedAudio> {
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
        generator.applyTranspositionPitches = false;
        generator.generate();

        const options = new AudioExportOptions();
        options.masterVolume = 1;
        options.metronomeVolume = 0;
        options.sampleRate = 44100;
        options.soundFonts = [await TestPlatform.loadFile('test-data/audio/default.sf2')];
        prepareOptions(options);

        const synth = new AlphaSynth(new TestOutput(), 500);
        const exporter = synth.exportAudio(options, midi, generator.syncPoints, generator.transpositionPitches);
        const audio = CompatExportedAudio.renderAll(exporter, 300);
        synth.destroy();
        return audio;
    }

    function expectContiguousChunks(audio: CompatExportedAudio, endTick: number, endTime: number) {
        let time = 0;
        let previousTick = 0;
        for (const chunk of audio.chunks) {
            expect(chunk.currentTime).toBeCloseTo(time, 6);
            expect(chunk.currentTick).toBeGreaterThan(previousTick);
            expect(chunk.endTick).toBe(endTick);
            expect(chunk.endTime).toBeCloseTo(endTime, 6);
            time += (chunk.samples.length / 2 / 44100) * 1000;
            previousTick = chunk.currentTick;
        }
        const last = audio.chunks[audio.chunks.length - 1];
        expect(last.currentTick).toBeGreaterThanOrEqual(endTick);
        expect(audio.frames).toBeGreaterThanOrEqual((endTime * 44100) / 1000);
        expect(audio.frames).toBeLessThan((endTime * 44100) / 1000 + 64);
    }

    it('pcm-generation', async () => {
        const data = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const tex: string =
            '\\tempo 102 \\tuning E4 B3 G3 D3 A2 E2 \\instrument 25 . r.8 (0.4 0.3 ).8 ' +
            '(-.3 -.4 ).2 {d } | (0.4 0.3 ).8 r.8 (3.3 3.4 ).8 r.8 (5.4 5.3 ).4 r.8 (0.4 0.3 ).8 |' +
            ' r.8 (3.4 3.3 ).8 r.8 (6.3 6.4 ).8 (5.4 5.3 ).4 {d }r.8 |' +
            ' (0.4 0.3).8 r.8(3.4 3.3).8 r.8(5.4 5.3).4 r.8(3.4 3.3).8 | ' +
            'r.8(0.4 0.3).8(-.3 - .4).2 { d } | ';
        const midi = generate(ScoreLoader.loadAlphaTex(tex));
        const testOutput = new TestOutput();
        const synth = new AlphaSynth(testOutput, 500);
        synth.midiEventsPlayedFilter = [MidiEventType.NoteOn];
        synth.loadSoundFont(data, false);
        synth.loadMidiFile(midi);

        const states: string[] = [];
        synth.stateChanged.on((e: PlayerStateChangedEventArgs) => {
            states.push(`${e.state === PlayerState.Playing ? 'playing' : 'paused'}${e.stopped ? ':stopped' : ''}`);
        });
        let lastPosition = 0;
        let positionChanges = 0;
        synth.positionChanged.on((e: PositionChangedEventArgs) => {
            if (!e.isSeek) {
                expect(e.currentTime).toBeGreaterThanOrEqual(lastPosition);
                lastPosition = e.currentTime;
                positionChanges++;
            }
        });
        let playedNotes = 0;
        synth.midiEventsPlayed.on((e: MidiEventsPlayedEventArgs) => {
            playedNotes += e.events.length;
        });
        expect(synth.play()).toBe(true);
        let finished: boolean = false;
        synth.finished.on(() => {
            finished = true;
        });
        let requests = 0;
        while (!finished && requests < 10000) {
            testOutput.next();
            requests++;
        }

        expect(finished).toBe(true);
        const endTime = synth.loadedMidiInfo!.endTime;
        // the song plus the 80ms fade, in chunks of 2048 frames
        expect(requests).toBeGreaterThan((endTime * 44100) / 1000 / 2048);
        expect(requests).toBeLessThan(((endTime + 500) * 44100) / 1000 / 2048);
        expect(lastPosition).toBeGreaterThan(endTime * 0.9);
        expect(positionChanges).toBeGreaterThan(10);
        expect(playedNotes).toBeGreaterThan(10);
        expect(states).toEqual(['paused', 'playing', 'paused:stopped']);
        expect(synth.state).toBe(PlayerState.Paused);

        let peak = 0;
        let samples = 0;
        for (const chunk of testOutput.samples) {
            samples += chunk.length;
            for (let i = 0; i < chunk.length; i++) {
                peak = Math.max(peak, Math.abs(chunk[i]));
            }
        }
        expect(peak).toBeGreaterThan(0.025);
        expect(samples / 2).toBeGreaterThan((endTime * 44100) / 1000);
    });

    it('notes-start-within-64-samples', async () => {
        const synthOutput = new TestOutput();
        const synth = new AlphaSynth(synthOutput, 500);
        synth.loadSoundFont(await TestPlatform.loadFile('test-data/audio/bank-select.sf2'), false);
        synth.loadMidiFile(
            generate(
                ScoreLoader.loadAlphaTex(`
                    \\tempo 125
                    .
                    \\track "T1" { instrument 0 }
                        \\staff { score }
                        \\ts 4 4
                        :16 A4 r A4 r A4 r A4 r A4 r A4 r A4 r A4 r |
                        A4 r A4 r A4 r A4 r A4 r A4 r A4 r A4 r
                `)
            )
        );
        synth.play();
        // 16 notes, one every 240 ms
        const noteFrames = 10584;
        while (synthOutput.sampleCount < noteFrames * 16 * 2) {
            synthOutput.next();
        }
        synth.destroy();
        const samples = new Float32Array(synthOutput.sampleCount);
        let offset = 0;
        for (const chunk of synthOutput.samples) {
            samples.set(chunk, offset);
            offset += chunk.length;
        }
        let peak = 0;
        for (let i = 0; i < noteFrames * 2; i++) {
            peak = Math.max(peak, Math.abs(samples[i]));
        }

        // the first note starts exactly at frame 0, the others are measured against it
        let firstOnset = 0;
        for (let note = 0; note < 16; note++) {
            let frame = Math.max(0, note * noteFrames - 500);
            while (Math.abs(samples[frame * 2]) < peak * 0.2) {
                frame++;
            }
            const onset = frame - note * noteFrames;
            if (note === 0) {
                firstOnset = onset;
            }
            expect(Math.abs(onset - firstOnset), `note ${note}`).toBeLessThan(64);
        }
    });

    async function expectReadyRightAfterLoading(soundFont: string) {
        const data = await TestPlatform.loadFile(soundFont);
        const tex: string = `
            \\tempo 120
            .
            \\track "T01"
            \\ts 1 4
            \\instrument 24
            4.4.4*4
            \\track "T02"
            \\instrument 30
            4.4.4*4`;
        const midi = generate(ScoreLoader.loadAlphaTex(tex));
        const synth = new AlphaSynth(new TestOutput(), 500);
        let readyForPlayback = 0;
        synth.readyForPlayback.on(() => {
            readyForPlayback++;
        });
        expect(synth.isReady).toBe(true);
        synth.loadSoundFont(data, false);
        expect(synth.isReadyForPlayback).toBe(false);
        synth.loadMidiFile(midi);

        expect(synth.isReadyForPlayback).toBe(true);
        expect(readyForPlayback).toBe(1);
        synth.destroy();
    }

    it('only-used-instruments-decoded-sf2', async () => {
        await expectReadyRightAfterLoading('test-data/audio/default.sf2');
    });

    it('only-used-instruments-decoded-sf3', async () => {
        await expectReadyRightAfterLoading('test-data/audio/default.sf3');
    });

    it('export-test', async () => {
        const audio = await exportScore(ScoreLoader.loadAlphaTex(eighthsTex), (_options: AudioExportOptions) => {});

        // 300ms chunks: 13248 frames (rounded up to whole 64-frame blocks)
        expect(audio.chunks.length).toBe(7);
        expect(audio.chunks[0].samples.length).toBe(13248 * 2);
        expectContiguousChunks(audio, 3840, 2000);

        // every eighth (250ms) is attacked again
        for (let i = 0; i < 8; i++) {
            const onset = audio.peak(i * 250, i * 250 + 50);
            expect(onset, `eighth ${i}`).toBeGreaterThan(0.025);
            expect(onset, `eighth ${i}`).toBeLessThan(1);
            if (i > 0) {
                expect(onset, `eighth ${i}`).toBeGreaterThan(audio.peak(i * 250 - 30, i * 250) * 1.3);
            }
        }
    });

    it('export-with-presets-of-loaded-soundfont', async () => {
        const synth = new AlphaSynth(new TestOutput(), 50);
        synth.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);

        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        options.masterVolume = 1;
        const exporter = synth.exportAudio(options, singleNoteMidi(), [], new Map<number, number>());

        const chunk = exporter.render(250);
        expect(chunk).toBeTruthy();
        let peak = 0;
        for (let i = 0; i < chunk!.samples.length; i++) {
            peak = Math.max(peak, Math.abs(chunk!.samples[i]));
        }
        expect(peak).toBeGreaterThan(0.025);

        // without loaded sound fonts the export is silent
        synth.resetSoundFonts();
        const silent = synth.exportAudio(options, singleNoteMidi(), [], new Map<number, number>()).render(250);
        expect(silent).toBeTruthy();
        expect(CompatExportedAudio.peakOf(silent!.samples, 0, 250)).toBe(0);
        synth.destroy();
    });

    it('export-silent-with-metronome', async () => {
        const score = ScoreLoader.loadAlphaTex(eighthsTex);
        const halfVolume = (options: AudioExportOptions) => {
            for (const t of score.tracks) {
                options.trackVolume.set(t.index, 0.5);
            }
        };
        const full = await exportScore(score, (_options: AudioExportOptions) => {});
        const half = await exportScore(score, halfVolume);
        const withMetronome = await exportScore(score, (options: AudioExportOptions) => {
            halfVolume(options);
            options.metronomeVolume = 1;
        });

        expectContiguousChunks(withMetronome, 3840, 2000);
        expect(half.rms() / full.rms()).toBeCloseTo(0.5, 2);

        // the metronome adds a click on every quarter, the first one accented
        expect(withMetronome.frames).toBe(half.frames);
        const difference = new Float32Array(withMetronome.samples.length);
        for (let i = 0; i < difference.length; i++) {
            difference[i] = withMetronome.samples[i] - half.samples[i];
        }
        const accent = CompatExportedAudio.peakOf(difference, 0, 50);
        expect(accent).toBeGreaterThan(0.025);
        for (let beat = 1; beat < 4; beat++) {
            const onset = CompatExportedAudio.peakOf(difference, beat * 500, beat * 500 + 50);
            expect(onset, `beat ${beat}`).toBeGreaterThan(0.0125);
            expect(onset, `beat ${beat}`).toBeLessThan(accent);
        }
        for (let beat = 0; beat < 4; beat++) {
            expect(
                CompatExportedAudio.peakOf(difference, beat * 500 + 100, beat * 500 + 500),
                `after beat ${beat}`
            ).toBeLessThan(0.005);
        }
    });

    it('export-sync-points', async () => {
        const data = await TestPlatform.loadFile('test-data/audio/syncpoints-testfile.gp');
        const score = ScoreLoader.loadScoreFromBytes(data, new Settings());

        // the sheet plays 48000ms, the backing track ends with the last sync point at 42005.44ms
        const sheet = await exportScore(score, (_options: AudioExportOptions) => {});
        const synced = await exportScore(score, (options: AudioExportOptions) => {
            options.useSyncPoints = true;
        });
        expectContiguousChunks(sheet, 61440, 48000);
        expectContiguousChunks(synced, 61440, 42005.44217687073);
        expect(synced.peak(0, 42000)).toBeGreaterThan(0.0125);
        expect(synced.rms()).toBeGreaterThan(sheet.rms() * 0.9);
    });

    async function bankSemitones(bank: number, exported: boolean): Promise<number> {
        const soundFont = await TestPlatform.loadFile('test-data/audio/bank-select.sf2');
        const midi = generate(
            ScoreLoader.loadAlphaTex(`
                \\track "T1" { instrument 0 bank ${bank} }
                    \\staff { score }
                    A4.1
            `)
        );
        const output = new TestOutput();
        const synth = new AlphaSynth(output, 500);
        synth.loadSoundFont(soundFont, false);
        let samples: Float32Array;
        if (exported) {
            const options = new AudioExportOptions();
            options.sampleRate = 44100;
            samples = synth.exportAudio(options, midi, [], new Map<number, number>()).render(400)!.samples;
        } else {
            synth.loadMidiFile(midi);
            synth.play();
            for (let i = 0; i < 9; i++) {
                output.next();
            }
            samples = new Float32Array(output.sampleCount);
            let offset = 0;
            for (const chunk of output.samples) {
                samples.set(chunk, offset);
                offset += chunk.length;
            }
        }
        synth.destroy();
        return CompatExportedAudio.semitonesAbove441(samples, 4410, samples.length / 2);
    }

    it('midi-bank', async () => {
        // test-data/audio/bank-select.sf2 plays key 69 at 441 Hz transposed by 3, 7 and 12
        // semitones for the 14-bit banks 1, 77 and 1000; bank 50 falls back to bank 0
        const banks: number[] = [1, 77, 1000, 50];
        const semitones: number[] = [3, 7, 12, 0];
        for (let i = 0; i < banks.length; i++) {
            expect(await bankSemitones(banks[i], false), `play bank ${banks[i]}`).toBeCloseTo(semitones[i], 0);
            expect(await bankSemitones(banks[i], true), `export bank ${banks[i]}`).toBeCloseTo(semitones[i], 0);
        }
    });

    it('fade-out-audio-after-fade', async () => {
        const midiFile = generate(ScoreLoader.loadAlphaTex('\\tempo 120 . 3.3.4 { fo } r.4 3.3.4 3.3.4'));

        const synth = new AlphaSynth(new TestOutput(), 500);
        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        options.masterVolume = 1;
        options.metronomeVolume = 0;
        options.soundFonts = [await TestPlatform.loadFile('test-data/audio/default.sf2')];
        const exporter = synth.exportAudio(options, midiFile, [], new Map<number, number>());

        const samplesPerMillisecond = (options.sampleRate / 1000) * 2;
        const samples: number[] = [];
        while (samples.length < samplesPerMillisecond * 2000) {
            const chunk = exporter.render(100);
            if (chunk === undefined) {
                break;
            }
            for (let i = 0; i < chunk.samples.length; i++) {
                samples.push(chunk.samples[i]);
            }
        }
        const peak = (startMillis: number, endMillis: number) => {
            let max = 0;
            for (let i = startMillis * samplesPerMillisecond; i < endMillis * samplesPerMillisecond; i++) {
                max = Math.max(max, Math.abs(samples[i]));
            }
            return max;
        };

        // at 120bpm one quarter note is 500ms
        const fadedNote = peak(0, 100);
        expect(fadedNote).toBeGreaterThan(0.0025);
        // the release of the faded note stays silent during the rest, only the reverb tail remains
        expect(peak(500, 990)).toBeLessThan(fadedNote * 0.05);
        expect(peak(1000, 1500)).toBeGreaterThan(fadedNote * 0.5);
        expect(peak(1500, 2000)).toBeGreaterThan(fadedNote * 0.5);
        synth.destroy();
    });

    it('synthwrapper-mapping', () => {
        const wrapper = new AlphaSynthWrapper();
        const output = new TestOutput();
        const synth = new AlphaSynth(output, 100);
        wrapper.instance = synth;

        const score = ScoreLoader.loadAlphaTex(`
            C4 {gr bb} C4 C4 C4 C4
        `);

        const file = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(file);
        const generator = new MidiFileGenerator(score, null, handler);
        generator.generate();

        wrapper.midiTickShift = handler.tickShift;
        wrapper.loadMidiFile(file);

        // check API -> Player mappings
        wrapper.tickPosition = -120;
        expect(synth.tickPosition).toBe(0);

        wrapper.tickPosition = 0;
        expect(synth.tickPosition).toBe(120);

        const range = new PlaybackRange();
        range.startTick = 960;
        range.endTick = 1920;
        wrapper.playbackRange = range;
        expect(synth.playbackRange!.startTick).toBe(range.startTick + handler.tickShift);
        expect(synth.playbackRange!.endTick).toBe(range.endTick + handler.tickShift);

        // check API <- Player mappings
        wrapper.stop();
        expect(wrapper.tickPosition).toBe(range.startTick);
        expect(wrapper.loadedMidiInfo!.endTick).toBe(3840);
        expect(wrapper.playbackRange!.startTick).toBe(range.startTick);
        expect(wrapper.playbackRange!.endTick).toBe(range.endTick);

        wrapper.playbackRange = null;
        let lastArgs: PositionChangedEventArgs | null = null;
        wrapper.positionChanged.on((e: PositionChangedEventArgs) => {
            lastArgs = e;
        });
        wrapper.tickPosition = 0;
        expect(lastArgs!.currentTick).toBe(0);
        expect(synth.tickPosition).toBe(handler.tickShift);
        synth.destroy();
    });

    it('load-midi-direct', async () => {
        const settings = new Settings();
        const score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/audio/full-song.gp5'),
            settings
        );
        const midi = new MidiFile();
        new MidiFileGenerator(score, settings, new AlphaSynthMidiFileHandler(midi)).generate();

        const player = SynthPlayerFactory.createPlayer(new InProcessSynthOutputFactory(), settings);
        player.loadMidiFile(midi);
        const direct = new AlphaSynth(new TestOutput(), 500);
        const loaded: PositionChangedEventArgs[] = [];
        direct.midiLoaded.on((e: PositionChangedEventArgs) => {
            loaded.push(e);
        });
        direct.loadMidiFile(midi);

        expect(loaded.length).toBe(1);
        expect(direct.loadedMidiInfo!.endTick).toBeGreaterThan(0);
        expect(direct.loadedMidiInfo!.endTick).toBe(player.loadedMidiInfo!.endTick);
        expect(direct.loadedMidiInfo!.endTime).toBe(player.loadedMidiInfo!.endTime);
        expect(loaded[0].endTick).toBe(direct.loadedMidiInfo!.endTick);
        player.destroy();
        direct.destroy();
    });

    it('ready-follows-output', async () => {
        const output = new CompatDeferredReadyOutput();
        const synth = new AlphaSynth(output, 500);
        let ready = 0;
        synth.ready.on(() => {
            ready++;
        });
        let readyForPlayback = 0;
        synth.readyForPlayback.on(() => {
            readyForPlayback++;
        });
        synth.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        synth.loadMidiFile(generate(ScoreLoader.loadAlphaTex(eighthsTex)));
        expect(synth.isReady).toBe(false);
        expect(synth.isReadyForPlayback).toBe(false);
        expect(synth.loadedMidiInfo).toBe(undefined);
        expect(ready).toBe(0);

        output.makeReady();
        expect(synth.isReady).toBe(true);
        expect(synth.isReadyForPlayback).toBe(true);
        expect(synth.loadedMidiInfo!.endTick).toBe(3840);
        expect(ready).toBe(1);
        expect(readyForPlayback).toBe(1);
        synth.destroy();
    });

    it('output-calls-and-seek-resets-samples', async () => {
        const output = new CompatCountingOutput();
        const synth = new AlphaSynth(output, 500);
        synth.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        synth.loadMidiFile(generate(ScoreLoader.loadAlphaTex(eighthsTex)));

        // nothing plays: empty chunks
        output.next();
        expect(output.emptyChunks).toBe(1);

        expect(synth.play()).toBe(true);
        expect(output.activateCalls).toBe(1);
        expect(output.playCalls).toBe(1);
        for (let i = 0; i < 5; i++) {
            output.next();
        }
        expect(output.emptyChunks).toBe(1);
        expect(synth.timePosition).toBeGreaterThan(150);

        const resets = output.resetCalls;
        synth.timePosition = 1500;
        expect(output.resetCalls).toBe(resets + 1);
        expect(synth.timePosition).toBe(1500);
        output.next();
        output.next();
        expect(synth.timePosition).toBeGreaterThan(1500);
        expect(synth.timePosition).toBeLessThan(1700);

        synth.pause();
        expect(output.pauseCalls).toBe(1);
        expect(synth.state).toBe(PlayerState.Paused);
        const paused = synth.timePosition;
        output.next();
        expect(output.emptyChunks).toBe(2);
        expect(synth.timePosition).toBe(paused);

        // a second play is refused while playing
        expect(synth.play()).toBe(true);
        expect(synth.play()).toBe(false);
        expect(output.playCalls).toBe(2);
        synth.stop();
        expect(output.pauseCalls).toBe(2);
        expect(synth.tickPosition).toBe(0);

        synth.destroy();
        expect(output.destroyCalls).toBe(1);
        // the output is no longer served
        const empty = output.emptyChunks;
        const sampleCount = output.sampleCount;
        output.next();
        expect(output.emptyChunks).toBe(empty);
        expect(output.sampleCount).toBe(sampleCount);
    });

    it('one-time-midi-mixes-on-top-and-never-moves-the-position', async () => {
        const output = new CompatCountingOutput();
        const synth = new AlphaSynth(output, 500);
        synth.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        synth.loadMidiFile(generate(ScoreLoader.loadAlphaTex(eighthsTex)));
        synth.timePosition = 500;
        const states: PlayerState[] = [];
        synth.stateChanged.on(e => {
            states.push(e.state);
        });
        // the player replays its state to new subscribers
        states.splice(0, states.length);

        // paused song: the one-shot frames go out alone, the position stays
        synth.playOneTimeMidiFile(singleNoteMidi());
        expect(output.playCalls).toBe(1);
        const before = output.sampleCount;
        for (let i = 0; i < 10; i++) {
            output.next();
        }
        expect(output.sampleCount).toBeGreaterThan(before);
        expect(synth.timePosition).toBe(500);
        expect(synth.state).toBe(PlayerState.Paused);
        expect(states.length).toBe(0);

        // playing song: it keeps playing while a one-shot is mixed in
        expect(synth.play()).toBe(true);
        output.next();
        const playing = synth.timePosition;
        synth.playOneTimeMidiFile(singleNoteMidi());
        for (let i = 0; i < 4; i++) {
            output.next();
        }
        expect(synth.state).toBe(PlayerState.Playing);
        expect(synth.timePosition).toBeGreaterThan(playing);
        expect(states).toEqual([PlayerState.Playing]);
        synth.destroy();
    });

    it('replays-state-position-and-range', () => {
        const synth = new AlphaSynth(new TestOutput(), 500);
        synth.loadMidiFile(generate(ScoreLoader.loadAlphaTex(eighthsTex)));
        synth.tickPosition = 960;

        const states: PlayerStateChangedEventArgs[] = [];
        synth.stateChanged.on((e: PlayerStateChangedEventArgs) => {
            states.push(e);
        });
        const positions: PositionChangedEventArgs[] = [];
        synth.positionChanged.on((e: PositionChangedEventArgs) => {
            positions.push(e);
        });
        const ranges: PlaybackRangeChangedEventArgs[] = [];
        synth.playbackRangeChanged.on((e: PlaybackRangeChangedEventArgs) => {
            ranges.push(e);
        });
        expect(states.length).toBe(1);
        expect(states[0].state).toBe(PlayerState.Paused);
        expect(states[0].stopped).toBe(false);
        expect(positions.length).toBe(1);
        expect(positions[0].currentTick).toBe(960);
        // no range set: nothing replayed
        expect(ranges.length).toBe(0);

        const range = new PlaybackRange();
        range.startTick = 1920;
        range.endTick = 3840;
        synth.playbackRange = range;
        const late: PlaybackRangeChangedEventArgs[] = [];
        synth.playbackRangeChanged.on((e: PlaybackRangeChangedEventArgs) => {
            late.push(e);
        });
        expect(late.length).toBe(1);
        expect(late[0].playbackRange!.startTick).toBe(1920);
        expect(late[0].playbackRange!.endTick).toBe(3840);
        synth.destroy();
    });

    it('audio-exporter-direct', async () => {
        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        options.masterVolume = 1;
        const midi = generate(ScoreLoader.loadAlphaTex(eighthsTex));
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');

        options.trackBalance.set(0, 0);
        const left = new AlphaSynthAudioExporter(options);
        left.loadMidiFile(midi);
        left.loadSoundFont(soundFont);
        const leftSamples = left.render(500)!.samples;
        let leftPeak = 0;
        let rightPeak = 0;
        for (let i = 0; i < leftSamples.length; i += 2) {
            leftPeak = Math.max(leftPeak, Math.abs(leftSamples[i]));
            rightPeak = Math.max(rightPeak, Math.abs(leftSamples[i + 1]));
        }
        expect(rightPeak).toBeLessThan(leftPeak * 0.3);
        options.trackBalance.clear();

        const full = new AlphaSynthAudioExporter(options);
        full.loadMidiFile(midi);
        full.loadSoundFont(soundFont);
        full.setup();
        const fullAudio = CompatExportedAudio.renderAll(full, 500);
        expectContiguousChunks(fullAudio, 3840, 2000);
        expect(fullAudio.chunks.length).toBe(4);
        expect(fullAudio.peak(0, 2000)).toBeGreaterThan(0.025);

        // the second half at half volume
        const limited = new AlphaSynthAudioExporter(options);
        limited.loadSoundFont(soundFont);
        limited.loadMidiFile(midi);
        limited.channelSetMixVolume(0, 0.5);
        limited.channelSetMixVolume(1, 0.5);
        const range = new PlaybackRange();
        range.startTick = 1920;
        range.endTick = 3840;
        limited.limitExport(range);
        limited.setup();
        const limitedAudio = CompatExportedAudio.renderAll(limited, 500);
        expect(limitedAudio.chunks[0].currentTime).toBeCloseTo(1000, 6);
        expect(limitedAudio.frames).toBeGreaterThanOrEqual(44100);
        expect(limitedAudio.frames).toBeLessThan(44100 + 64);
        const fullSecondHalf = CompatExportedAudio.peakOf(fullAudio.samples, 1000, 1050);
        expect(limitedAudio.peak(0, 50) / fullSecondHalf).toBeCloseTo(0.5, 1);

        // the options passed to the constructor give the same audio
        const limitedOptions = new AudioExportOptions();
        limitedOptions.sampleRate = 44100;
        limitedOptions.masterVolume = 1;
        limitedOptions.soundFonts = [soundFont];
        limitedOptions.trackVolume.set(0, 0.5);
        limitedOptions.trackVolume.set(1, 0.5);
        limitedOptions.trackTranspositionPitches.set(0, 0);
        limitedOptions.playbackRange = range;
        const fromOptions = new AlphaSynthAudioExporter(limitedOptions);
        fromOptions.loadMidiFile(midi);
        const optionsAudio = CompatExportedAudio.renderAll(fromOptions, 500);
        expect(optionsAudio.frames).toBe(limitedAudio.frames);
        expect(optionsAudio.peak(0, 50)).toBe(limitedAudio.peak(0, 50));

        // transposed by an octave: the chunk differs from the untransposed one
        const transposed = new AlphaSynthAudioExporter(options);
        transposed.loadMidiFile(midi);
        transposed.loadSoundFont(soundFont);
        transposed.applyTranspositionPitches(new Map<number, number>([[0, 6]]));
        transposed.setChannelTranspositionPitch(0, 6);
        transposed.setChannelTranspositionPitch(1, 12);
        const transposedAudio = CompatExportedAudio.renderAll(transposed, 500);
        expect(transposedAudio.frames).toBe(fullAudio.frames);
        let differences = 0;
        for (let i = 0; i < fullAudio.samples.length; i++) {
            if (fullAudio.samples[i] !== transposedAudio.samples[i]) {
                differences++;
            }
        }
        expect(differences).toBeGreaterThan(fullAudio.samples.length / 2);
        expect(transposed.render(500)).toBe(undefined);
    });

    it('headless-export', async () => {
        // an output that never becomes ready: no audio device, worker or alphaTab API
        const synth = new AlphaSynth(new CompatDeferredReadyOutput(), 500);
        expect(synth.isReady).toBe(false);
        const options = new AudioExportOptions();
        options.sampleRate = 22050;
        options.soundFonts = [await TestPlatform.loadFile('test-data/audio/default.sf2')];
        const audio = CompatExportedAudio.renderAll(
            synth.exportAudio(options, singleNoteMidi(), [], new Map<number, number>()),
            100
        );
        // one quarter at 120 bpm: 500ms at 22050 Hz
        expect(audio.frames).toBeGreaterThanOrEqual(11025);
        expect(audio.frames).toBeLessThan(11025 + 64);
        expect(audio.chunks[audio.chunks.length - 1].endTime).toBeCloseTo(500, 6);
        let peak = 0;
        for (let i = 0; i < audio.samples.length; i++) {
            peak = Math.max(peak, Math.abs(audio.samples[i]));
        }
        expect(peak).toBeGreaterThan(0.025);
        synth.destroy();
    });
});

import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { ControllerType } from '@coderline/alphatab/midi/ControllerType';
import {
    AlphaTabMetronomeEvent,
    AlphaTabRestEvent,
    type ControlChangeEvent,
    type MidiEvent,
    MidiEventType,
    NoteOnEvent,
    TempoChangeEvent
} from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';
import {
    ExternalMediaSynthOutput,
    type IExternalMediaHandler
} from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import { type AudioExportChunk, AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import type { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import { SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerAudioExporter } from '@coderline/alphatab/synth/player/SynthPlayerAudioExporter';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import {
    InProcessStart,
    InProcessSynthOutput,
    InProcessSynthOutputFactory,
    ManualSynthTime
} from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * Backing-track output whose media time the test sets.
 * @internal
 */
class SynthAdapterTestBackingTrackOutput implements IBackingTrackSynthOutput {
    public seekTimes: number[] = [];
    public playCalls: number = 0;
    public pauseCalls: number = 0;
    public loadedBackingTrack: BackingTrack | null = null;
    public readonly timeUpdate: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public backingTrackDuration: number = 0;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    public readonly sampleRate: number = 44100;
    public readonly ready: IEventEmitter = new EventEmitter();
    public readonly samplesPlayed: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public readonly sampleRequest: IEventEmitter = new EventEmitter();

    public simulateTime(time: number): void {
        (this.timeUpdate as EventEmitterOfT<number>).trigger(time);
    }

    public seekTo(time: number): void {
        this.seekTimes.push(time);
    }
    public loadBackingTrack(backingTrack: BackingTrack): void {
        this.loadedBackingTrack = backingTrack;
    }
    public open(_bufferTimeInMilliseconds: number): void {
        (this.ready as EventEmitter).trigger();
    }
    public play(): void {
        this.playCalls++;
    }
    public destroy(): void {}
    public pause(): void {
        this.pauseCalls++;
    }
    public addSamples(_samples: Float32Array): void {}
    public resetSamples(): void {}
    public activate(): void {}
    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        const empty: ISynthOutputDevice[] = [];
        return empty;
    }
    public async setOutputDevice(_device: ISynthOutputDevice | null): Promise<void> {}
    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return null;
    }
}

/**
 * External media handler recording the calls of the player.
 * @internal
 */
class SynthAdapterTestMediaHandler implements IExternalMediaHandler {
    public seekTimes: number[] = [];
    public playCalls: number = 0;
    public pauseCalls: number = 0;
    public backingTrackDuration: number = 0;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    public seekTo(time: number): void {
        this.seekTimes.push(time);
    }
    public play(): void {
        this.playCalls++;
    }
    public pause(): void {
        this.pauseCalls++;
    }
}

/**
 * A score with the MIDI generated for it.
 * @internal
 */
class SynthAdapterTestSong {
    public readonly score: Score;
    public readonly midi: MidiFile;
    public readonly syncPoints: BackingTrackSyncPoint[];
    public readonly transpositionPitches: Map<number, number>;

    public constructor(score: Score) {
        this.score = score;
        this.midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(this.midi));
        generator.applyTranspositionPitches = false;
        generator.generate();
        this.syncPoints = generator.syncPoints;
        this.transpositionPitches = generator.transpositionPitches;
    }

    public static fromTex(tex: string): SynthAdapterTestSong {
        return new SynthAdapterTestSong(ScoreLoader.loadAlphaTex(tex));
    }

    /** 120 bpm 4/4: one bar = 2000 ms = 3840 ticks. */
    public static readonly fourBars: string = `
        \\tempo 120
        .
        \\track "T1"
        \\instrument 25
        :4 C4 D4 E4 F4 | G4 A4 B4 C5 | r C4 r C4 | C4 C4 C4 C4
    `;

    /** The sheet plays 48 s, its backing track 42 s (sync points). */
    public static async syncPointScore(): Promise<Score> {
        const data = await TestPlatform.loadFile('test-data/audio/syncpoints-testfile.gp');
        return ScoreLoader.loadScoreFromBytes(data, new Settings());
    }
}

/**
 * A {@link SynthPlayerAdapter} of synthesized playback ({@link SynthPlayerFactory.createPlayer})
 * whose renderer is an {@link InProcessSynthOutput}, or with a backing-track output on the
 * timeline host of the media players (its clock stands still), recording its events.
 * @internal
 */
class SynthAdapterRig {
    public readonly outputs: InProcessSynthOutputFactory = new InProcessSynthOutputFactory();
    public readonly output: InProcessSynthOutput;
    public readonly adapter: SynthPlayerAdapter;
    public readonly states: PlayerStateChangedEventArgs[] = [];
    public readonly positions: PositionChangedEventArgs[] = [];
    public readonly played: MidiEventsPlayedEventArgs[] = [];
    public finished: number = 0;

    public constructor(backingTrackOutput: IBackingTrackSynthOutput | null = null) {
        this.outputs.startMode = InProcessStart.Manual;
        if (backingTrackOutput) {
            this.output = new InProcessSynthOutput();
            this.adapter = new SynthPlayerAdapter(
                new TimelinePlayerOutput(true, 44100, new ManualSynthTime().createClock(), null, false),
                backingTrackOutput,
                500
            );
        } else {
            const settings = new Settings();
            settings.player.bufferTimeInMilliseconds = 500;
            this.adapter = SynthPlayerFactory.createPlayer(this.outputs, settings);
            this.output = this.outputs.last;
        }
        this.adapter.stateChanged.on(e => {
            this.states.push(e);
        });
        this.adapter.positionChanged.on(e => {
            this.positions.push(e);
        });
        this.adapter.midiEventsPlayed.on(e => {
            this.played.push(e);
        });
        this.adapter.finished.on(() => {
            this.finished++;
        });
        this.output.start();
    }

    public async loadSoundFont(file: string = 'test-data/audio/default.sf2'): Promise<void> {
        const data = await TestPlatform.loadFile(file);
        this.adapter.loadSoundFont(data, false);
        this.output.runPending();
    }

    public load(song: SynthAdapterTestSong): void {
        this.adapter.loadMidiFile(song.midi);
        this.adapter.applyTranspositionPitches(song.transpositionPitches);
        this.output.runPending();
    }

    public playedEvents(): MidiEvent[] {
        const all: MidiEvent[] = [];
        for (const batch of this.played) {
            for (const e of batch.events) {
                all.push(e);
            }
        }
        return all;
    }
}

describe('SynthPlayerAdapterTests', () => {
    async function readyRig(tex: string = SynthAdapterTestSong.fourBars): Promise<SynthAdapterRig> {
        const rig = new SynthAdapterRig(null);
        await rig.loadSoundFont();
        rig.load(SynthAdapterTestSong.fromTex(tex));
        return rig;
    }

    async function renderTransposed(semitones: number): Promise<number[]> {
        const rig = await readyRig();
        rig.adapter.setChannelTranspositionPitch(0, semitones);
        rig.output.sink.captureLimit = 44100;
        rig.adapter.play();
        rig.output.play(600);
        return rig.output.sink.captured;
    }

    async function exportFirstChunk(
        rig: SynthAdapterRig,
        song: SynthAdapterTestSong,
        useSyncPoints: boolean
    ): Promise<AudioExportChunk> {
        const exporter = new SynthPlayerAudioExporter(rig.adapter.player, null);
        const options = new AudioExportOptions();
        options.useSyncPoints = useSyncPoints;
        await exporter.initialize(options, song.midi, song.syncPoints, song.transpositionPitches);
        const first = await exporter.render(100);
        exporter.destroy();
        return first!;
    }

    it('ready-and-loading', async () => {
        const rig = new SynthAdapterRig(null);
        let ready = 0;
        let soundFontLoaded = 0;
        let readyForPlayback = 0;
        const midiLoaded: PositionChangedEventArgs[] = [];
        rig.adapter.ready.on(() => {
            ready++;
        });
        rig.adapter.soundFontLoaded.on(() => {
            soundFontLoaded++;
        });
        rig.adapter.readyForPlayback.on(() => {
            readyForPlayback++;
        });
        rig.adapter.midiLoaded.on(e => {
            midiLoaded.push(e);
        });
        expect(ready).toBe(1);
        expect(rig.adapter.isReady).toBe(true);

        await rig.loadSoundFont();
        expect(soundFontLoaded).toBe(1);
        expect(rig.adapter.isReadyForPlayback).toBe(false);

        rig.load(SynthAdapterTestSong.fromTex(SynthAdapterTestSong.fourBars));
        expect(rig.adapter.isReadyForPlayback).toBe(true);
        expect(readyForPlayback).toBe(1);
        expect(midiLoaded.length).toBe(1);
        expect(midiLoaded[0].endTick).toBe(rig.adapter.loadedMidiInfo!.endTick);
        expect(midiLoaded[0].endTime).toBeCloseTo(8000, -2);
        expect(midiLoaded[0].originalTempo).toBe(120);
        // a late subscriber receives the loaded info too
        const late: PositionChangedEventArgs[] = [];
        rig.adapter.midiLoaded.on(e => {
            late.push(e);
        });
        expect(late.length).toBe(1);
    });

    it('sf3-loads', async () => {
        const rig = new SynthAdapterRig(null);
        const failed: Error[] = [];
        rig.adapter.soundFontLoadFailed.on(e => {
            failed.push(e);
        });
        await rig.loadSoundFont('test-data/audio/default.sf3');
        for (let i = 0; i < 200 && rig.adapter.player.numberOfSoundFontsLoaded === 0; i++) {
            rig.output.runPending();
        }
        expect(failed.length).toBe(0);
        expect(rig.adapter.player.numberOfSoundFontsLoaded).toBe(1);
        rig.load(SynthAdapterTestSong.fromTex(SynthAdapterTestSong.fourBars));
        rig.adapter.play();
        rig.output.play(1000);
        expect(rig.output.sink.peak).toBeGreaterThan(0.01);
    });

    it('play-pause-stop', async () => {
        const rig = await readyRig();
        expect(rig.adapter.state).toBe(PlayerState.Paused);
        expect(rig.adapter.play()).toBe(true);
        expect(rig.states.length).toBe(1);
        expect(rig.states[0].state).toBe(PlayerState.Playing);
        expect(rig.adapter.state).toBe(PlayerState.Playing);

        rig.output.play(1000);
        expect(rig.output.sink.peak).toBeGreaterThan(0.01);
        expect(rig.positions.length).toBeGreaterThan(0);
        // the position follows the played output (1000 ms = 1920 ticks at 120 bpm)
        expect(rig.adapter.timePosition).toBeGreaterThan(700);
        expect(rig.adapter.timePosition).toBeLessThanOrEqual(1000);
        expect(rig.adapter.tickPosition).toBeCloseTo((rig.adapter.timePosition * 960) / 500, -1);
        expect(rig.adapter.currentPosition.currentTick).toBe(rig.adapter.tickPosition);

        rig.adapter.pause();
        rig.output.play(200);
        expect(rig.adapter.state).toBe(PlayerState.Paused);
        expect(rig.states[rig.states.length - 1].state).toBe(PlayerState.Paused);
        expect(rig.states[rig.states.length - 1].stopped).toBe(false);
        const pausedTick = rig.adapter.tickPosition;
        rig.output.play(500);
        expect(rig.adapter.tickPosition).toBe(pausedTick);

        rig.adapter.playPause();
        expect(rig.adapter.state).toBe(PlayerState.Playing);
        rig.output.play(500);
        expect(rig.adapter.tickPosition).toBeGreaterThan(pausedTick);

        rig.adapter.stop();
        rig.output.play(200);
        expect(rig.adapter.state).toBe(PlayerState.Paused);
        const last = rig.states[rig.states.length - 1];
        expect(last.state).toBe(PlayerState.Paused);
        expect(last.stopped).toBe(true);
        expect(rig.adapter.tickPosition).toBe(0);
    });

    it('seek-and-seek-time', async () => {
        const rig = await readyRig();
        rig.adapter.tickPosition = 3840;
        expect(rig.adapter.tickPosition).toBe(3840);
        rig.output.runPending();
        expect(rig.adapter.timePosition).toBeCloseTo(2000, 0);
        expect(rig.positions[rig.positions.length - 1].isSeek).toBe(true);

        rig.adapter.timePosition = 4000;
        rig.output.runPending();
        expect(rig.adapter.tickPosition).toBe(7680);
        expect(rig.adapter.timePosition).toBeCloseTo(4000, 0);

        // seeking while playing continues from the target
        rig.adapter.play();
        rig.output.play(300);
        rig.adapter.tickPosition = 960;
        rig.output.play(500);
        expect(rig.adapter.tickPosition).toBeGreaterThan(960);
        expect(rig.adapter.tickPosition).toBeLessThan(960 + 1920);

        // the time is listened time at the playback speed
        rig.adapter.pause();
        rig.adapter.playbackSpeed = 2;
        rig.adapter.timePosition = 1000;
        rig.output.runPending();
        expect(rig.adapter.tickPosition).toBe(3840);
    });

    it('playback-range-and-loop', async () => {
        const rig = await readyRig();
        const ranges: (PlaybackRange | null)[] = [];
        rig.adapter.playbackRangeChanged.on(e => {
            ranges.push(e.playbackRange);
        });
        const range = new PlaybackRange();
        range.startTick = 3840;
        range.endTick = 7680;
        rig.adapter.playbackRange = range;
        rig.adapter.isLooping = true;
        rig.output.runPending();
        expect(ranges.length).toBe(1);
        expect(ranges[0]!.startTick).toBe(3840);
        expect(ranges[0]!.endTick).toBe(7680);
        expect(rig.adapter.playbackRange!.startTick).toBe(3840);
        expect(rig.adapter.tickPosition).toBe(3840);

        rig.adapter.play();
        let minTick = 1000000000;
        let maxTick = 0;
        rig.adapter.positionChanged.on(e => {
            minTick = Math.min(minTick, e.currentTick);
            maxTick = Math.max(maxTick, e.currentTick);
        });
        // the range is 2000 ms long: play it about twice
        rig.output.play(4500);
        expect(rig.finished).toBeGreaterThanOrEqual(1);
        expect(minTick).toBeGreaterThanOrEqual(3840);
        // A report can fall into the last two 128-frame render blocks before the wrap, which
        // play past the range end: 256 frames at 44.1 kHz and 1920 ticks/s are < 12 ticks.
        expect(maxTick).toBeLessThanOrEqual(7680 + 12);
        expect(rig.adapter.state).toBe(PlayerState.Playing);

        // without looping the range end stops at the range start
        rig.adapter.isLooping = false;
        rig.output.play(2500);
        expect(rig.adapter.state).toBe(PlayerState.Paused);
        expect(rig.states[rig.states.length - 1].stopped).toBe(true);
        expect(rig.adapter.tickPosition).toBe(3840);

        rig.adapter.playbackRange = null;
        rig.output.runPending();
        expect(ranges[ranges.length - 1]).toBeNull();
        expect(rig.adapter.playbackRange).toBeNull();
    });

    it('finish-at-song-end', async () => {
        const rig = await readyRig();
        rig.adapter.tickPosition = 3 * 3840;
        rig.adapter.play();
        rig.output.play(3000);
        expect(rig.finished).toBe(1);
        expect(rig.adapter.state).toBe(PlayerState.Paused);
        expect(rig.adapter.tickPosition).toBe(0);
    });

    it('count-in', async () => {
        const rig = await readyRig();
        rig.adapter.countInVolume = 1;
        rig.adapter.midiEventsPlayedFilter = [MidiEventType.AlphaTabMetronome];
        rig.adapter.play();
        expect(rig.states.length).toBe(1);
        expect(rig.states[0].state).toBe(PlayerState.Playing);
        // one bar of count-in at 120 bpm = 2000 ms, no song positions meanwhile
        rig.output.play(1500);
        expect(rig.states.length).toBe(1);
        expect(rig.adapter.tickPosition).toBe(0);
        rig.output.play(1500);
        // alphaTab re-emits Playing at the end of the count-in
        expect(rig.states.length).toBe(2);
        expect(rig.states[1].state).toBe(PlayerState.Playing);
        expect(rig.states[1].stopped).toBe(false);
        expect(rig.adapter.tickPosition).toBeGreaterThan(0);
        expect(rig.adapter.tickPosition).toBeLessThan(1920);
        // the count-in clicks are reported like alphaTab's metronome events
        let clicks = 0;
        for (const e of rig.playedEvents()) {
            if (e instanceof AlphaTabMetronomeEvent) {
                clicks++;
            }
        }
        expect(clicks).toBeGreaterThanOrEqual(4);
    });

    it('one-time-while-paused', async () => {
        const rig = await readyRig();
        rig.adapter.tickPosition = 1920;
        rig.output.runPending();
        const positionsBefore = rig.positions.length;
        const preview = SynthAdapterTestSong.fromTex('\\tempo 120 . :4 C4 D4').midi;
        rig.adapter.playOneTimeMidiFile(preview);
        rig.output.runPending();
        rig.output.play(400);
        // the one-shot neither starts the song nor reports a state or a position
        expect(rig.adapter.state).toBe(PlayerState.Paused);
        expect(rig.states.length).toBe(0);
        expect(rig.positions.length).toBe(positionsBefore);
        expect(rig.adapter.tickPosition).toBe(1920);
        expect(rig.output.sink.oneShots.length).toBe(1);
        const oneShot = rig.output.sink.oneShots[0];
        let peak = 0;
        for (let i = 0; i < oneShot.length; i++) {
            peak = Math.max(peak, Math.abs(oneShot[i]));
        }
        expect(peak).toBeGreaterThan(0.01);
    });

    it('one-time-while-playing', async () => {
        const rig = await readyRig();
        rig.adapter.play();
        rig.output.play(500);
        expect(rig.adapter.state).toBe(PlayerState.Playing);
        const statesBefore = rig.states.length;
        const tickBefore = rig.adapter.tickPosition;
        const preview = SynthAdapterTestSong.fromTex('\\tempo 120 . :4 C4 D4').midi;
        rig.adapter.playOneTimeMidiFile(preview);
        rig.output.runPending();
        rig.output.play(500);
        // the song keeps playing: no state event, the position advances
        expect(rig.states.length).toBe(statesBefore);
        expect(rig.adapter.state).toBe(PlayerState.Playing);
        expect(rig.adapter.tickPosition).toBeGreaterThan(tickBefore);
        expect(rig.output.sink.oneShots.length).toBe(1);
    });

    it('transposition', async () => {
        const rig = await readyRig();
        rig.adapter.applyTranspositionPitches(new Map<number, number>([[0, 2]]));
        rig.adapter.setChannelTranspositionPitch(0, 12);
        const song = rig.output.sentOf('alphasynth.applyTranspositionPitches');
        const live = rig.output.sentOf('alphasynth.setChannelTranspositionPitch');
        expect(song.length).toBe(2);
        const last = song[1];
        expect(last.cmd).toBe('alphasynth.applyTranspositionPitches');
        if (last.cmd === 'alphasynth.applyTranspositionPitches') {
            expect(last.pitches.get(0)).toBe(2);
        }
        expect(live.length).toBe(1);
        const l = live[0];
        expect(l.cmd).toBe('alphasynth.setChannelTranspositionPitch');
        if (l.cmd === 'alphasynth.setChannelTranspositionPitch') {
            expect(l.channel).toBe(0);
            expect(l.semitones).toBe(12);
        }

        // the transposed song sounds different from the original
        const plain = await renderTransposed(0);
        const shifted = await renderTransposed(12);
        expect(plain.length).toBe(44100);
        expect(shifted.length).toBe(44100);
        let diff = 0;
        for (let i = 0; i < plain.length; i++) {
            diff += Math.abs(plain[i] - shifted[i]);
        }
        expect(diff).toBeGreaterThan(1);

        rig.adapter.resetChannelStates();
        expect(rig.output.sentOf('alphasynth.resetChannelStates').length).toBe(1);
    });

    it('midi-events-played-metronome-and-rest', async () => {
        const rig = await readyRig();
        rig.adapter.metronomeVolume = 1;
        rig.adapter.midiEventsPlayedFilter = [
            MidiEventType.AlphaTabMetronome,
            MidiEventType.AlphaTabRest,
            MidiEventType.NoteOn
        ];
        rig.adapter.tickPosition = 2 * 3840;
        rig.adapter.play();
        rig.output.play(2100);
        expect(rig.played.length).toBeGreaterThan(0);
        // alphaTab reverses each batch: descending ticks within a batch
        for (const batch of rig.played) {
            for (let i = 1; i < batch.events.length; i++) {
                expect(batch.events[i - 1].tick).toBeGreaterThanOrEqual(batch.events[i].tick);
            }
        }
        // bar 3 only: the output played a bit beyond it
        const clicks: AlphaTabMetronomeEvent[] = [];
        const rests: AlphaTabRestEvent[] = [];
        const notes: NoteOnEvent[] = [];
        let others = 0;
        for (const e of rig.playedEvents()) {
            if (e.tick >= 3 * 3840) {
                continue;
            }
            if (e instanceof AlphaTabMetronomeEvent) {
                clicks.push(e);
            } else if (e instanceof AlphaTabRestEvent) {
                rests.push(e);
            } else if (e instanceof NoteOnEvent) {
                notes.push(e);
            } else {
                others++;
            }
        }
        // no event types beyond the filter
        expect(others).toBe(0);

        clicks.sort((a, b) => a.tick - b.tick);
        expect(clicks.map(c => c.tick)).toEqual([7680, 8640, 9600, 10560]);
        expect(clicks.map(c => c.metronomeNumerator)).toEqual([0, 1, 2, 3]);
        expect(clicks[0].metronomeDurationInTicks).toBe(960);
        expect(clicks[0].metronomeDurationInMilliseconds).toBeCloseTo(500, 6);
        expect(clicks[0].isMetronome).toBe(true);

        // bar 3: r C4 r C4 → rests at beats 1 and 3 of track 0, channel 0
        rests.sort((a, b) => a.tick - b.tick);
        expect(rests.map(r => r.tick)).toEqual([7680, 9600]);
        expect(rests[0].track).toBe(0);
        expect(rests[0].channel).toBe(0);
        expect(rests[0].type).toBe(MidiEventType.AlphaTabRest);

        notes.sort((a, b) => a.tick - b.tick);
        expect(notes.map(n => n.tick)).toEqual([8640, 10560]);
        expect(notes[0].noteKey).toBe(60);
        expect(notes[0].track).toBe(0);
    });

    it('midi-events-played-batch-order', async () => {
        const rig = await readyRig('\\tempo 120 . :16 C4 D4 E4 F4 G4 A4 B4 C5 C4 D4 E4 F4 G4 A4 B4 C5');
        rig.adapter.midiEventsPlayedFilter = [MidiEventType.NoteOn];
        rig.adapter.play();
        // 200 ms per output report: batches of one or two sixteenths (125 ms apart)
        rig.output.play(2000, 8820);
        let multi = 0;
        for (const batch of rig.played) {
            if (batch.events.length > 1) {
                multi++;
                for (let i = 1; i < batch.events.length; i++) {
                    expect(batch.events[i - 1].tick).toBeGreaterThan(batch.events[i].tick);
                }
            }
        }
        expect(multi).toBeGreaterThan(0);
        expect(rig.playedEvents().length).toBe(16);
    });

    it('volumes-and-speed', async () => {
        const rig = await readyRig();
        rig.adapter.masterVolume = 0.5;
        rig.adapter.metronomeVolume = 0.25;
        rig.adapter.playbackSpeed = 20;
        rig.adapter.setChannelVolume(0, 0.3);
        rig.adapter.setChannelMute(0, true);
        rig.adapter.setChannelSolo(1, true);
        expect(rig.adapter.masterVolume).toBe(0.5);
        expect(rig.adapter.playbackSpeed).toBe(8);
        rig.adapter.playbackSpeed = 0.1;
        expect(rig.adapter.playbackSpeed).toBe(0.1);
        const speeds = rig.output.sentOf('alphasynth.setPlaybackSpeed');
        const slowest = speeds[speeds.length - 1];
        if (slowest.cmd === 'alphasynth.setPlaybackSpeed') {
            expect(slowest.speed).toBe(0.1);
        }
        rig.adapter.playbackSpeed = 0.05;
        expect(rig.adapter.playbackSpeed).toBe(0.1);
        const master = rig.output.sentOf('alphasynth.setMasterVolume')[0];
        expect(master.cmd).toBe('alphasynth.setMasterVolume');
        if (master.cmd === 'alphasynth.setMasterVolume') {
            expect(master.volume).toBeCloseTo(16383 / 2, 6);
        }
        const metronome = rig.output.sentOf('alphasynth.setMetronome')[0];
        expect(metronome.cmd).toBe('alphasynth.setMetronome');
        if (metronome.cmd === 'alphasynth.setMetronome') {
            expect(metronome.volume).toBe(0.25);
        }
        expect(rig.output.sentOf('alphasynth.setMute').length).toBe(1);
        expect(rig.output.sentOf('alphasynth.setSolo').length).toBe(1);
        expect(rig.output.sentOf('alphasynth.setVolume').length).toBe(1);
    });

    it('reset-sound-fonts-and-destroy', async () => {
        const rig = await readyRig();
        let loaded = 0;
        rig.adapter.soundFontLoaded.on(() => {
            loaded++;
        });
        rig.adapter.resetSoundFonts();
        rig.output.runPending();
        expect(loaded).toBe(1);
        expect(rig.adapter.player.numberOfSoundFontsLoaded).toBe(0);
        expect(rig.adapter.isReadyForPlayback).toBe(false);
        rig.adapter.destroy();
        expect(rig.output.destroyed).toBe(true);
        expect(rig.adapter.isReady).toBe(false);
    });

    it('audio-export-chunks', async () => {
        const rig = await readyRig();
        const song = SynthAdapterTestSong.fromTex(SynthAdapterTestSong.fourBars);
        const exporter = new SynthPlayerAudioExporter(rig.adapter.player, null);
        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        await exporter.initialize(options, song.midi, song.syncPoints, song.transpositionPitches);
        const chunks: AudioExportChunk[] = [];
        let peak = 0;
        for (let i = 0; i < 100; i++) {
            const chunk = await exporter.render(500);
            if (!chunk) {
                break;
            }
            chunks.push(chunk);
            const samples = chunk.samples;
            for (let s = 0; s < samples.length; s++) {
                peak = Math.max(peak, Math.abs(samples[s]));
            }
        }
        exporter.destroy();
        expect(peak).toBeGreaterThan(0.01);
        expect(chunks.length).toBeGreaterThanOrEqual(16);
        expect(chunks[0].currentTime).toBe(0);
        // alphaTab's currentTick is the tick after the chunk: 500 ms = 960 ticks
        expect(chunks[0].currentTick).toBeCloseTo(960, -1);
        expect(Math.abs(chunks[1].currentTime - 500)).toBeLessThan(2);
        expect(chunks[0].endTime).toBeCloseTo(8000, -2);
        expect(chunks[0].endTick).toBe(rig.adapter.loadedMidiInfo!.endTick);
        for (let i = 1; i < chunks.length; i++) {
            expect(chunks[i].currentTick).toBeGreaterThanOrEqual(chunks[i - 1].currentTick);
        }
    });

    it('audio-export-sync-points', async () => {
        const rig = new SynthAdapterRig(null);
        await rig.loadSoundFont();
        const song = new SynthAdapterTestSong(await SynthAdapterTestSong.syncPointScore());
        rig.load(song);
        expect(song.syncPoints.length).toBeGreaterThan(0);

        const sheet = await exportFirstChunk(rig, song, false);
        const synced = await exportFirstChunk(rig, song, true);
        expect(Math.abs(sheet.endTime - 48000)).toBeLessThan(1500);
        expect(Math.abs(synced.endTime - 42000)).toBeLessThan(1500);
        expect(synced.endTick).toBe(sheet.endTick);
    });

    it('midi-bank', () => {
        const song = SynthAdapterTestSong.fromTex(`
            \\track "T1" { instrument 25 bank 77 }
                C4 D4 E4 F4 | C4 { instrument 27 bank 1000 } D4 E4 F4

            \\track "T1" { instrument 25 bank 50 }
                C4 D4 E4 F4 | C4 D4 E4 { instrument 27 bank 4000 } F4
        `);

        // alphaTab banks are 14 bit: MSB (CC 0) and LSB (CC 32) on both channels of a track
        const generated: string[] = [];
        for (const e of song.midi.events) {
            if (e.type === MidiEventType.ControlChange) {
                const cc = e as ControlChangeEvent;
                if (
                    cc.controller === ControllerType.BankSelectCoarse ||
                    cc.controller === ControllerType.BankSelectFine
                ) {
                    generated.push(`${cc.tick}:${cc.channel}:${cc.controller}:${cc.value}`);
                }
            }
        }
        const expected = [
            '0:0:0:0',
            '0:0:32:77',
            '0:1:0:0',
            '0:1:32:77',
            '0:2:0:0',
            '0:2:32:50',
            '0:3:0:0',
            '0:3:32:50',
            '3840:0:0:7',
            '3840:0:32:104',
            '3840:1:0:7',
            '3840:1:32:104',
            '5760:2:0:31',
            '5760:2:32:32',
            '5760:3:0:31',
            '5760:3:32:32'
        ];
        expect(generated).toEqual(expected);

        // the player receives both bytes of every bank select
        const converted: string[] = [];
        for (const e of SynthMidiConverter.fromMidiFile(song.midi).events) {
            if (e.type === 'controlChange' && (e.cc === 0 || e.cc === 32)) {
                converted.push(`${e.ticks}:${e.channel}:${e.cc}:${e.value}`);
            }
        }
        expect(converted).toEqual(expected);
    });

    /**
     * Semitones (fractional) between the pitch of `samples` (interleaved stereo, left channel of
     * frames `from..to`) and 441 Hz: the presets of test-data/audio/bank-select.sf2
     * (program 0) play key 69 at 441 Hz transposed by 0, 3, 5, 7, 10, 12 semitones
     * for the banks 0, 1, 7, 77, 128, 1000.
     */
    function semitonesAbove441(samples: Float32Array, from: number, to: number): number {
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

    async function bankSemitones(bank: number, exported: boolean): Promise<number> {
        const rig = new SynthAdapterRig(null);
        await rig.loadSoundFont('test-data/audio/bank-select.sf2');
        const song = SynthAdapterTestSong.fromTex(`
            \\track "T1" { instrument 0 bank ${bank} }
                \\staff { score }
                A4.1
        `);
        rig.load(song);
        if (exported) {
            const chunk = await exportFirstChunk(rig, song, false);
            return semitonesAbove441(chunk.samples, 1000, chunk.samples.length / 2);
        }
        rig.output.sink.captureLimit = 44100;
        rig.adapter.play();
        rig.output.play(400);
        const captured = rig.output.sink.captured;
        const samples = new Float32Array(captured.length);
        for (let i = 0; i < captured.length; i++) {
            samples[i] = captured[i];
        }
        return semitonesAbove441(samples, 4410, samples.length / 2);
    }

    it('midi-bank-selects-14-bit-preset', async () => {
        // bank -> semitones of the preset that sounds; GS (CC 0 only) would give
        // 1 -> 0, 77 -> 0, 128 -> 3 (bank 1), 1000 -> 5 (bank 7)
        // bank 50 is not in the sound font: bank 0, same program
        const banks: number[] = [0, 1, 77, 128, 1000, 50];
        const semitones: number[] = [0, 3, 7, 10, 12, 0];
        for (let i = 0; i < banks.length; i++) {
            expect(await bankSemitones(banks[i], false), `play bank ${banks[i]}`).toBeCloseTo(semitones[i], 0);
            expect(await bankSemitones(banks[i], true), `export bank ${banks[i]}`).toBeCloseTo(semitones[i], 0);
        }
    });

    async function tempoRig(tempo: number): Promise<SynthAdapterRig> {
        const score = ScoreLoader.loadScoreFromBytes(await TestPlatform.loadFile('test-data/audio/small-tempo.xml'));
        expect(score.masterBars[0].tempoAutomations[0].value).toBe(0.111);
        score.masterBars[0].tempoAutomations[0].value = tempo;
        const song = new SynthAdapterTestSong(score);
        const tempoChanges = song.midi.events.filter(e => e instanceof TempoChangeEvent);
        expect(tempoChanges.length).toBe(1);
        expect((tempoChanges[0] as TempoChangeEvent).beatsPerMinute).toBe(tempo);

        const rig = new SynthAdapterRig(null);
        await rig.loadSoundFont();
        rig.load(song);
        return rig;
    }

    async function expectPlaythrough(tempo: number) {
        const rig = await tempoRig(tempo);
        // tempos below 1 bpm play at 1 bpm: 12 quarters = 720000ms
        const info = rig.adapter.loadedMidiInfo!;
        expect(info.endTick).toBe(11520);
        expect(info.endTime).toBeCloseTo(720000, 6);
        expect(info.originalTempo).toBe(1);

        // three bars of rests; 16 ticks are 1000ms
        rig.adapter.play();
        rig.output.play(1000);
        expect(rig.adapter.tickPosition).toBeGreaterThan(0);
        expect(rig.adapter.tickPosition).toBeLessThanOrEqual(16);

        rig.adapter.tickPosition = info.endTick - 16;
        rig.output.play(3000);
        expect(rig.finished).toBe(1);
        expect(rig.adapter.state).toBe(PlayerState.Paused);
    }

    it('small-tempos', async () => {
        await expectPlaythrough(0.111);
    });

    it('zero-tempo', async () => {
        await expectPlaythrough(0);
    });
});

describe('SynthPlayerAdapterExternalClockTests', () => {
    async function prepare(output: IBackingTrackSynthOutput): Promise<SynthAdapterRig> {
        const song = new SynthAdapterTestSong(await SynthAdapterTestSong.syncPointScore());
        const rig = new SynthAdapterRig(output);
        let soundFontLoaded = 0;
        rig.adapter.soundFontLoaded.on(() => {
            soundFontLoaded++;
        });
        rig.adapter.loadMidiFile(song.midi);
        rig.adapter.loadBackingTrack(song.score);
        rig.adapter.updateSyncPoints(song.syncPoints);
        rig.output.runPending();
        // no sound font is needed for a backing track
        expect(soundFontLoaded).toBe(1);
        expect(rig.adapter.isReadyForPlayback).toBe(true);
        return rig;
    }

    it('backing-track-follows-media-time', async () => {
        const output = new SynthAdapterTestBackingTrackOutput();
        output.backingTrackDuration = 42000;
        const rig = await prepare(output);
        expect(output.loadedBackingTrack).toBeTruthy();
        // the timeline host follows the media; no synthesis thread is switched to a media mode
        expect(rig.adapter.hasMedia).toBe(true);
        expect(rig.output.sent.length).toBe(0);

        expect(rig.adapter.play()).toBe(true);
        expect(output.playCalls).toBe(1);

        // media time → synced song position (ticks, modified tempo) of syncpoints-testfile.gp
        const mediaTimes = [500, 4000, 10000, 21000, 30000];
        const expectedTicks = [960, 7680, 19198, 29751, 46067];
        const expectedTempos = [120, 240, 59.96, 59.96, 120.05];
        for (let i = 0; i < mediaTimes.length; i++) {
            output.simulateTime(mediaTimes[i]);
            rig.output.runPending();
            expect(Math.abs(rig.adapter.tickPosition - expectedTicks[i])).toBeLessThan(40);
            expect(rig.adapter.currentPosition.modifiedTempo).toBeCloseTo(expectedTempos[i], 0);
        }

        // seeking the player moves the media to the synced time of the target
        output.seekTimes = [];
        rig.adapter.tickPosition = 3840 * 4;
        rig.output.runPending();
        expect(output.seekTimes.length).toBe(1);
        expect(output.seekTimes[0]).toBeCloseTo(6000, -1);

        rig.adapter.pause();
        rig.output.runPending();
        expect(output.pauseCalls).toBeGreaterThanOrEqual(1);
        expect(rig.adapter.state).toBe(PlayerState.Paused);

        // the media ended: the sync points map its duration to the song end, the song finishes
        rig.adapter.play();
        rig.output.runPending();
        rig.adapter.onExternalMediaEnded();
        rig.output.runPending();
        expect(rig.adapter.state).toBe(PlayerState.Paused);
        expect(rig.states[rig.states.length - 1].stopped).toBe(true);
        expect(rig.finished).toBe(1);

        rig.adapter.playbackSpeed = 2;
        rig.adapter.masterVolume = 0.5;
        expect(output.playbackRate).toBe(2);
        expect(output.masterVolume).toBe(0.5);
    });

    it('external-media-handler', async () => {
        const output = new ExternalMediaSynthOutput();
        const rig = await prepare(output);
        // seeks before the handler is attached are applied when it is attached
        rig.adapter.tickPosition = 3840;
        rig.output.runPending();
        const handler = new SynthAdapterTestMediaHandler();
        handler.backingTrackDuration = 42000;
        output.handler = handler;
        expect(handler.seekTimes.length).toBe(1);
        expect(rig.adapter.output).toBe(output);

        rig.adapter.play();
        expect(handler.playCalls).toBe(1);
        output.updatePosition(5000);
        rig.output.runPending();
        expect(rig.adapter.timePosition).toBeGreaterThan(4000);
        expect(rig.positions.length).toBeGreaterThan(0);

        rig.adapter.stop();
        rig.output.runPending();
        expect(handler.pauseCalls).toBeGreaterThanOrEqual(1);
        expect(handler.seekTimes[handler.seekTimes.length - 1]).toBe(0);
        expect(rig.adapter.tickPosition).toBe(0);
    });
});

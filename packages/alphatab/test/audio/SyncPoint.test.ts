import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { type AlphaTabMetronomeEvent, MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';
import {
    ExternalMediaSynthOutput,
    type IExternalMediaHandler,
    type IExternalMediaSynthOutput
} from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import { SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { FlatMidiEventGenerator } from 'test/audio/FlatMidiEventGenerator';
import {
    InProcessStart,
    InProcessSynthOutput,
    InProcessSynthOutputFactory,
    ManualSynthTime
} from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

describe('SyncPointTests', () => {
    it('sync-point-update', async () => {
        const rig = await prepareBackingTrackPlayer();
        rig.player.play();
        rig.output.runPending();

        // the player maps the backing track time of every sync point to the song time and tempo of the sheet;
        // the last one is the end of the song: the player finishes and returns to the start
        const mapped: string[] = [];
        for (const p of rig.syncPoints) {
            rig.seekMedia(p.syncTime);
            const position = rig.player.currentPosition;
            mapped.push(
                `${p.masterBarIndex},${p.masterBarOccurence},${position.originalTempo},${position.modifiedTempo},${position.currentTime},${p.syncTime}`
            );
        }
        expect(mapped).toMatchSnapshot();
    });

    /**
     * See #2158
     */
    it('no-syncpoints-modified-tempo-', async () => {
        const score = ScoreLoader.loadAlphaTex(`
            .
            \\tempo 90
            C4 * 4 |
            \\tempo 120
            C4 * 4 
        `);

        const midi = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(midi);
        const generator = new MidiFileGenerator(score, new Settings(), handler);
        generator.generate();

        const rig = new SyncPointTestRig(null);
        rig.player.loadMidiFile(midi);
        rig.output.runPending();

        // one 4/4 bar at 90 bpm lasts 2666.67ms; MIDI tempos are whole microseconds per beat (666667 for 90 bpm)
        const times = [0, 1000, 2000, 3000, 4000];
        const tempos = [90, 90, 90, 120, 120];
        for (let i = 0; i < times.length; i++) {
            rig.player.timePosition = times[i];
            rig.output.runPending();
            const position = rig.player.currentPosition;
            expect(position.originalTempo).toBeCloseTo(tempos[i], 3);
            expect(position.modifiedTempo).toBe(position.originalTempo);
        }
    });

    async function syncPointTestScore() {
        // the testfile is built like this:
        // we have the "expected" music sheet in syncpoints-testfile.gp
        // this file is synchronized with an "actual" audio having completely different tempos.
        // the file with wrong tempos used as backing track is in syncpoints-testfile-backingtrack.gp

        // the backing track takes 42secs while the original sound would take 48secs

        const data = await TestPlatform.loadFile('test-data/audio/syncpoints-testfile.gp');
        const score = ScoreLoader.loadScoreFromBytes(data, new Settings());
        return score;
    }

    it('sync-point-generation', async () => {
        const score = await syncPointTestScore();

        const handler = new FlatMidiEventGenerator();
        const generator = new MidiFileGenerator(score, new Settings(), handler);
        generator.generate();

        expect(
            generator.syncPoints.map(
                p =>
                    `${p.masterBarIndex},${p.masterBarOccurence},${p.synthBpm},${p.syncBpm},${p.synthTime},${p.syncTime}`
            )
        ).toMatchSnapshot();

        const update = MidiFileGenerator.generateSyncPoints(score);

        expect(generator.syncPoints.length).toBe(update.length);
        for (let i = 0; i < generator.syncPoints.length; i++) {
            expect(update[i].masterBarIndex).toBe(generator.syncPoints[i].masterBarIndex);
            expect(update[i].masterBarOccurence).toBe(generator.syncPoints[i].masterBarOccurence);
            expect(update[i].syncBpm).toBe(generator.syncPoints[i].syncBpm);
            expect(update[i].syncTime).toBe(generator.syncPoints[i].syncTime);
            expect(update[i].synthBpm).toBe(generator.syncPoints[i].synthBpm);
            expect(update[i].synthTick).toBe(generator.syncPoints[i].synthTick);
            expect(update[i].synthTime).toBe(generator.syncPoints[i].synthTime);
        }
    });

    it('end-sync-point-after-tempo-change', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\tempo 120
            .
            C4.4*4 | C4.4*4 | C4.4 C4.4 {tempo 60} C4.4*2 | C4.4*4
            .
            \\sync 0 0 0
            \\sync 1 0 3000
        `);
        const generator = new MidiFileGenerator(score, new Settings(), new FlatMidiEventGenerator());
        generator.generate();

        // bars 0 and 1 at 120 BPM (4000 ms), bar 2 one quarter at 120 and three at 60 BPM (3500 ms), bar 3 at 60 BPM (4000 ms)
        const end = generator.syncPoints[generator.syncPoints.length - 1];
        expect(end.synthTick).toBe(4 * 3840);
        expect(end.synthTime).toBeCloseTo(11500, 6);
        expect(generator.tickLookup.tickToTime(end.synthTick)).toBeCloseTo(11500, 6);
        // the media plays bar 0 in 1.5 times the song time and keeps that ratio after the last sync point
        expect(end.syncTime).toBeCloseTo(3000 + 9500 * 1.5, 6);
    });

    it('sync-point-generation-new', async () => {
        const score = await syncPointTestScore();

        const update = MidiFileGenerator.generateSyncPoints(score, true);
        expect(
            update.map(
                p =>
                    `${p.masterBarIndex},${p.masterBarOccurence},${p.synthBpm},${p.syncBpm},${p.synthTime},${p.syncTime}`
            )
        ).toMatchSnapshot();
    });

    it('modified-tempo-lookup', async () => {
        const score = await syncPointTestScore();

        const entries = Array.from(MidiFileGenerator.buildModifiedTempoLookup(score)).map(
            e => `${e[0].syncPointValue?.millisecondOffset} => ${e[1].syncBpm}`
        );

        expect(entries).toMatchSnapshot();
    });

    async function prepareBackingTrackPlayer(): Promise<SyncPointTestRig> {
        const score = await syncPointTestScore();

        const midi = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(midi);
        const generator = new MidiFileGenerator(score, new Settings(), handler);
        generator.generate();

        const output = new TestBackingTrackOutput();
        output.backingTrackDuration = 42000;

        const rig = new SyncPointTestRig(output);
        rig.seekMedia = (time: number) => {
            output.simulateSeek(time);
            rig.output.runPending();
        };
        rig.player.loadMidiFile(midi);
        rig.player.loadBackingTrack(score);
        rig.player.updateSyncPoints(generator.syncPoints);
        rig.output.runPending();
        rig.seekTimes = output.seekTimes;
        rig.syncPoints = generator.syncPoints;

        return rig;
    }

    async function prepareExternalMediaPlayer(): Promise<SyncPointTestRig> {
        const score = await syncPointTestScore();

        const midi = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(midi);
        const generator = new MidiFileGenerator(score, new Settings(), handler);
        generator.generate();

        const output = new ExternalMediaSynthOutput();
        const mediaHandler = new TestExternalMediaHandler(output);
        mediaHandler.backingTrackDuration = 42000;
        output.handler = mediaHandler;

        const rig = new SyncPointTestRig(output);
        rig.seekMedia = (time: number) => {
            mediaHandler.simulateSeek(time);
            rig.output.runPending();
        };
        rig.player.loadMidiFile(midi);
        rig.player.loadBackingTrack(score);
        rig.player.updateSyncPoints(generator.syncPoints);
        rig.output.runPending();
        rig.seekTimes = mediaHandler.seekTimes;
        rig.syncPoints = generator.syncPoints;

        return rig;
    }

    function recordPositions(rig: SyncPointTestRig): string[] {
        const events: string[] = [];
        rig.player.positionChanged.on(e => {
            events.push(`${e.currentTime},${e.originalTempo},${e.modifiedTempo}`);
        });
        return events;
    }

    function playThroughSong(rig: SyncPointTestRig, endTime: number, step: number) {
        rig.player.play();
        rig.output.runPending();
        let time = 0;
        while (time <= endTime) {
            rig.seekMedia(time);
            time += step;
        }
    }

    function seekPlayer(rig: SyncPointTestRig, times: number[]) {
        for (const time of times) {
            rig.player.timePosition = time;
            rig.output.runPending();
        }
    }

    function seekMedia(rig: SyncPointTestRig, times: number[]) {
        for (const time of times) {
            rig.seekMedia(time);
        }
    }

    it('playback-normal-backing-track', async () => {
        const rig = await prepareBackingTrackPlayer();
        const events = recordPositions(rig);
        playThroughSong(rig, 42000, 500);
        expect(events).toMatchSnapshot();
    });

    it('playback-fast-backing-track', async () => {
        const rig = await prepareBackingTrackPlayer();
        rig.player.playbackSpeed = 2;
        const events = recordPositions(rig);
        playThroughSong(rig, 42000, 1000);
        expect(events).toMatchSnapshot();
    });

    it('seek-normal-backing-track', async () => {
        const rig = await prepareBackingTrackPlayer();
        const events = recordPositions(rig);
        seekPlayer(rig, [2000, 5000, 13000, 21000]);
        seekMedia(rig, [8000, 16000, 32000]);
        expect(events).toMatchSnapshot();
        expect(rig.seekTimes).toMatchSnapshot();
    });

    it('seek-fast-backing-track', async () => {
        const rig = await prepareBackingTrackPlayer();
        rig.player.playbackSpeed = 2;
        const events = recordPositions(rig);
        seekPlayer(rig, [4000 / 2, 10000 / 2, 26000 / 2, 42000 / 2]);
        seekMedia(rig, [8000, 16000, 32000]);
        expect(events).toMatchSnapshot();
        expect(rig.seekTimes).toMatchSnapshot();
    });

    it('playback-normal-external-media', async () => {
        const rig = await prepareExternalMediaPlayer();
        const events = recordPositions(rig);
        playThroughSong(rig, 42000, 500);
        expect(events).toMatchSnapshot();
    });

    it('playback-fast-external-media', async () => {
        const rig = await prepareExternalMediaPlayer();
        rig.player.playbackSpeed = 2;
        const events = recordPositions(rig);
        playThroughSong(rig, 42000, 1000);
        expect(events).toMatchSnapshot();
    });

    it('seek-normal-external-media', async () => {
        const rig = await prepareExternalMediaPlayer();
        const events = recordPositions(rig);
        seekPlayer(rig, [2000, 5000, 13000, 21000]);
        seekMedia(rig, [8000, 16000, 32000]);
        expect(events).toMatchSnapshot();
        expect(rig.seekTimes).toMatchSnapshot();
    });

    it('seek-fast-external-media', async () => {
        const rig = await prepareExternalMediaPlayer();
        rig.player.playbackSpeed = 2;
        const events = recordPositions(rig);
        seekPlayer(rig, [4000 / 2, 10000 / 2, 26000 / 2, 42000 / 2]);
        seekMedia(rig, [8000, 16000, 32000]);
        expect(events).toMatchSnapshot();
        expect(rig.seekTimes).toMatchSnapshot();
    });

    /**
     * See #2952
     */
    describe('non-integer-bar-duration', () => {
        // a 4/4 bar at 148 BPM lasts 1621.6216...ms
        const tempo = 148;
        const barCount = 201;
        const ticksPerBar = 3840;
        const barMillis = (4 * 60000) / tempo;
        const lastSyncTime = (barCount - 1) * barMillis;

        function createScore(): Score {
            const barTex: string[] = [];
            for (let i = 0; i < barCount; i++) {
                barTex.push('C4.4 * 4');
            }
            return ScoreLoader.loadAlphaTex(`
                \\tempo ${tempo}
                .
                ${barTex.join(' | ')}
                .
                \\sync 0 0 0
                \\sync ${barCount - 1} 0 ${lastSyncTime}
            `);
        }

        function createGenerator(score: Score, midi: MidiFile): MidiFileGenerator {
            const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
            generator.generate();
            return generator;
        }

        function expectPlayerInSync(rig: SyncPointTestRig) {
            const score = createScore();
            const midi = new MidiFile();
            const generator = createGenerator(score, midi);

            const player = rig.player;
            player.loadMidiFile(midi);
            player.loadBackingTrack(score);
            player.updateSyncPoints(generator.syncPoints);
            rig.output.runPending();

            let tick = -1;
            player.positionChanged.on(e => {
                tick = e.currentTick;
            });
            player.play();
            rig.output.runPending();

            for (let bar = 0; bar < barCount; bar++) {
                rig.seekMedia(bar * barMillis);
                const expectedTick = bar * ticksPerBar;
                expect(Math.abs(tick - expectedTick), `bar ${bar}: tick ${tick}`).toBeLessThanOrEqual(1);
            }
        }

        it('sync-point-times', () => {
            const generator = createGenerator(createScore(), new MidiFile());

            const syncPoints = generator.syncPoints;
            expect(syncPoints[1].synthTick).toBe((barCount - 1) * ticksPerBar);
            expect(syncPoints[1].syncTime).toBe(lastSyncTime);
            expect(syncPoints[1].synthTime).toBeCloseTo(lastSyncTime, 6);
            expect(syncPoints[0].syncBpm).toBeCloseTo(tempo, 6);
        });

        it('external-media-position', () => {
            const output = new ExternalMediaSynthOutput();
            const mediaHandler = new TestExternalMediaHandler(output);
            mediaHandler.backingTrackDuration = lastSyncTime + barMillis;
            output.handler = mediaHandler;
            const rig = new SyncPointTestRig(output);
            rig.seekMedia = (time: number) => {
                mediaHandler.simulateSeek(time);
                rig.output.runPending();
            };

            expectPlayerInSync(rig);
        });

        it('backing-track-position', () => {
            const output = new TestBackingTrackOutput();
            output.backingTrackDuration = lastSyncTime + barMillis;
            const rig = new SyncPointTestRig(output);
            rig.seekMedia = (time: number) => {
                output.simulateSeek(time);
                rig.output.runPending();
            };

            expectPlayerInSync(rig);
        });
    });
});

/**
 * A {@link SynthPlayerAdapter} on an in-process synthesis worker, or following a backing track
 * or external media on the timeline host of the media players. The timeline's clock stands
 * still: every media time arrives at the same moment and places the position exactly there.
 * @internal
 */
class SyncPointTestRig {
    public readonly output: InProcessSynthOutput;
    public readonly player: SynthPlayerAdapter;
    /** The media times the player asked the media to seek to. */
    public seekTimes: number[] = [];
    /** The sync points of the loaded song. */
    public syncPoints: BackingTrackSyncPoint[] = [];
    /** Moves the media to the given time and lets the player handle it. */
    public seekMedia: (time: number) => void;

    public constructor(media: IBackingTrackSynthOutput | null) {
        if (media) {
            this.output = new InProcessSynthOutput();
            this.player = new SynthPlayerAdapter(
                new TimelinePlayerOutput(true, 44100, new ManualSynthTime().createClock(), null, false),
                media,
                500
            );
        } else {
            const outputs = new InProcessSynthOutputFactory();
            outputs.startMode = InProcessStart.Manual;
            const settings = new Settings();
            settings.player.bufferTimeInMilliseconds = 500;
            this.player = SynthPlayerFactory.createPlayer(outputs, settings);
            this.output = outputs.last;
        }
        this.output.start();
        this.seekMedia = (_time: number) => {};
    }
}

describe('CountInTests', () => {
    /**
     * Plays the count-in from `startTime` and the beginning of the song, and checks the metronome
     * clicks reported: `{played milliseconds}:{numerator}`, the count-in clicks and the first click of the song.
     */
    async function testCountIn(tex: string, startTime: number, expectedClicks: string) {
        const score = ScoreLoader.loadAlphaTex(tex);
        const midi = new MidiFile();
        new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi)).generate();

        const rig = new SyncPointTestRig(null);
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        rig.player.loadMidiFile(midi);
        rig.player.timePosition = startTime;
        rig.output.runPending();
        rig.player.countInVolume = 1;
        rig.player.midiEventsPlayedFilter = [MidiEventType.AlphaTabMetronome];

        const clicks: string[] = [];
        let playedMillis = 0;
        rig.player.midiEventsPlayed.on(e => {
            for (const click of e.events) {
                // reported while the 10ms step containing the click plays
                const millis = Math.round(playedMillis / 50) * 50;
                clicks.push(`${millis}:${(click as AlphaTabMetronomeEvent).metronomeNumerator}`);
            }
        });
        rig.player.play();
        while (playedMillis < 4000) {
            rig.output.play(10);
            playedMillis += 10;
        }

        const expected = expectedClicks.split(' ');
        expect(clicks.slice(0, expected.length).join(' ')).toBe(expectedClicks);
    }

    it('bar-start', async () => {
        await testCountIn('\\tempo 120 . \\ts 4 4 C4.4*4 | C4.1', 0, '0:0 500:1 1000:2 1500:3 2000:0');
    });

    it('anacrusis', async () => {
        // one full bar, then the counting continues until the pick-up enters on the offbeat of beat 1 (1250ms)
        await testCountIn('\\tempo 120 . \\ts 2 4 \\ac C4.8*3 | C4.2', 0, '0:0 500:1 1000:0 1500:1');
    });

    it('mid-bar', async () => {
        // start on beat 3: one full bar, then beats 1 and 2
        await testCountIn('\\tempo 120 . \\ts 4 4 C4.4*4 | C4.1', 1000, '0:0 500:1 1000:2 1500:3 2000:0 2500:1 3000:2');
    });
});

/**
 * @internal
 */
class TestBackingTrackOutput implements IBackingTrackSynthOutput {
    public seekTimes: number[] = [];

    public simulateSeek(time: number) {
        (this.timeUpdate as EventEmitterOfT<number>).trigger(time);
    }

    public timeUpdate: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public backingTrackDuration: number = 0;
    public playbackRate: number = 1;
    public masterVolume: number = 1;

    public seekTo(time: number): void {
        this.seekTimes.push(time);
    }
    public loadBackingTrack(_backingTrack: BackingTrack): void {}
    public sampleRate: number = 44100;

    public open(_bufferTimeInMilliseconds: number): void {
        (this.ready as EventEmitter).trigger();
    }
    public play(): void {}
    public destroy(): void {}
    public pause(): void {}
    public addSamples(_samples: Float32Array): void {}
    public resetSamples(): void {}
    public activate(): void {}

    public ready: IEventEmitter = new EventEmitter();
    public samplesPlayed: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public sampleRequest: IEventEmitter = new EventEmitter();

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        return [] as ISynthOutputDevice[];
    }
    public async setOutputDevice(_device: ISynthOutputDevice | null): Promise<void> {}
    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return null;
    }
}

/**
 * @internal
 */
class TestExternalMediaHandler implements IExternalMediaHandler {
    private _output: IExternalMediaSynthOutput;

    public seekTimes: number[] = [];

    public simulateSeek(time: number) {
        this._output.updatePosition(time);
    }

    public constructor(output: IExternalMediaSynthOutput) {
        this._output = output;
    }

    public backingTrackDuration: number = 0;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    seekTo(time: number): void {
        this.seekTimes.push(time);
    }
    play(): void {}
    pause(): void {}
}

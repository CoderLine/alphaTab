import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import {
    ExternalMediaSynthOutput,
    type IExternalMediaHandler,
    type IExternalMediaSynthOutput
} from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import type { ISynthPlayerOutput, SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import {
    type ISynthPlayerOutputFactory,
    SynthPlayerFactory
} from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { InProcessStart, InProcessSynthOutput, InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { WarningCollectingLogger } from 'test/WarningCollectingLogger';
import { describe, expect, it } from 'vitest';

/**
 * Players built by {@link SynthPlayerFactory} for external-clock playback (backing track,
 * external media): the media time drives the position synchronously.
 */
describe('ExternalClockPlayerTests', () => {
    /** 8 bars of quarter notes at 120 BPM: 2000 ms and 3840 ticks per bar. */
    const tex = '\\tempo 120 . C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4';

    function createRig(externalMedia: boolean): ExternalClockTestRig {
        const score = ScoreLoader.loadAlphaTex(tex);
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
        generator.generate();

        const rig = new ExternalClockTestRig(externalMedia);
        rig.player.loadMidiFile(midi);
        rig.player.loadBackingTrack(score);
        rig.player.updateSyncPoints(generator.syncPoints);
        rig.outputs.deliver();
        rig.player.positionChanged.on(e => {
            rig.positions.push(`${Math.round(e.currentTime)}${e.isSeek ? 's' : ''}`);
        });
        rig.player.play();
        rig.outputs.deliver();
        return rig;
    }

    function expectCurrentAfterEveryUpdate(rig: ExternalClockTestRig) {
        for (let i = 0; i < 20; i++) {
            const before = rig.positions.length;
            rig.advanceMedia(50);
            // read without delivering messages in between: the values must already be current
            const time = rig.player.timePosition;
            const tick = rig.player.tickPosition;
            const reported = rig.positions.slice(before);

            expect(Math.round(time)).toBe(rig.mediaTime);
            expect(tick).toBe((rig.mediaTime * 1920) / 1000);
            expect(reported).toEqual([`${rig.mediaTime}`]);
        }
    }

    it('backing-track-time-update-moves-position-before-returning', () => {
        expectCurrentAfterEveryUpdate(createRig(false));
    });

    it('external-media-update-position-moves-position-before-returning', () => {
        expectCurrentAfterEveryUpdate(createRig(true));
    });

    function testSeekWhileMediaPlays(externalMedia: boolean) {
        const rig = createRig(externalMedia);
        for (let i = 0; i < 20; i++) {
            rig.advanceMedia(50);
            rig.outputs.deliver();
        }
        expect(rig.mediaTime).toBe(1000);
        rig.positions.splice(0, rig.positions.length);
        rig.seekTimes.splice(0, rig.seekTimes.length);

        // the media fires its next update right after the seek: it reports the new
        // position, as the seek reached the media before the seek call returned
        rig.player.timePosition = 8000;
        rig.advanceMedia(50);
        rig.outputs.deliver();
        rig.advanceMedia(50);
        rig.outputs.deliver();

        expect(rig.seekTimes).toEqual([8000]);
        expect(rig.positions).toEqual(['8000s', '8050', '8100']);
        expect(rig.player.timePosition).toBe(8100);
    }

    it('backing-track-seek-while-media-plays-never-moves-back', () => {
        testSeekWhileMediaPlays(false);
    });

    it('external-media-seek-while-media-plays-never-moves-back', () => {
        testSeekWhileMediaPlays(true);
    });

    it('media-update-sent-while-seeking-is-handled-before-the-seek-returns', () => {
        const rig = createRig(false);
        rig.advanceMedia(50);
        rig.positions.splice(0, rig.positions.length);
        // the media reports its new time from within the seek the player requests,
        // while the synthesis worker is still handling the seek
        rig.media!.reportOnSeek = true;

        rig.player.timePosition = 8000;

        expect(rig.positions).toEqual(['8000s', '8000']);
        expect(rig.player.timePosition).toBe(8000);
        rig.advanceMedia(50);
        expect(rig.positions).toEqual(['8000s', '8000', '8050']);
    });

    it('backing-track-player-loads-sf3', async () => {
        const rig = new ExternalClockTestRig(false);
        const failed: Error[] = [];
        rig.player.soundFontLoadFailed.on(e => {
            failed.push(e);
        });
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf3'), false);
        expect(failed.length).toBe(0);
        expect(rig.player.player.numberOfSoundFontsLoaded).toBe(1);
    });

    function beatMidi(): MidiFile {
        const score = ScoreLoader.loadAlphaTex(tex);
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
        generator.applyTranspositionPitches = false;
        generator.generateSingleBeat(score.tracks[0].staves[0].bars[0].voices[0].beats[0]);
        return midi;
    }

    function testOneTimeWithoutSoundFont(externalMedia: boolean) {
        const previous = Logger.log;
        const logger = new WarningCollectingLogger();
        Logger.log = logger;
        try {
            const rig = createRig(externalMedia);
            rig.advanceMedia(500);
            rig.player.playOneTimeMidiFile(beatMidi());
            rig.outputs.deliver();
            expect(rig.outputs.outputs.length).toBe(0);
            expect(logger.warnings.length).toBe(1);
            // the media keeps driving the position, and playback control keeps working
            rig.advanceMedia(500);
            expect(rig.player.timePosition).toBe(1000);
            rig.player.pause();
            rig.outputs.deliver();
            expect(rig.player.play()).toBe(true);
            rig.player.destroy();
        } finally {
            Logger.log = previous;
        }
    }

    it('backing-track-one-time-without-sound-font', () => {
        testOneTimeWithoutSoundFont(false);
    });

    it('external-media-one-time-without-sound-font', () => {
        testOneTimeWithoutSoundFont(true);
    });

    async function testOneTimeWithSoundFont(externalMedia: boolean) {
        const rig = createRig(externalMedia);
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        rig.outputs.deliver();
        rig.player.play();
        rig.outputs.deliver();
        rig.advanceMedia(500);
        rig.positions.splice(0, rig.positions.length);
        rig.seekTimes.splice(0, rig.seekTimes.length);
        const states: number[] = [];
        rig.player.stateChanged.on(e => {
            states.push(e.state as number);
        });
        // external players replay the current state to new subscribers
        states.splice(0, states.length);

        rig.player.playOneTimeMidiFile(beatMidi());
        rig.outputs.deliver();
        expect(rig.outputs.outputs.length).toBe(1);
        const preview = rig.outputs.outputs[0].worker;
        const commands = preview.sent.map(m => m.cmd);
        expect(commands.indexOf('alphasynth.loadBank')).toBeGreaterThanOrEqual(0);
        expect(commands.indexOf('alphasynth.loadBank')).toBeLessThan(commands.indexOf('alphasynth.playOneShot'));
        expect(preview.sink.oneShots.length).toBe(1);

        // the media and the position are untouched while the beat sounds
        rig.advanceMedia(50);
        expect(rig.positions).toEqual(['550']);
        expect(rig.seekTimes.length).toBe(0);
        expect(states.length).toBe(0);

        rig.player.playOneTimeMidiFile(beatMidi());
        rig.outputs.deliver();
        expect(rig.outputs.outputs.length).toBe(1);
        expect(preview.sink.oneShots.length).toBe(2);

        rig.player.releaseOneTimeSynthesizer();
        expect(preview.destroyed).toBe(true);
        rig.player.playOneTimeMidiFile(beatMidi());
        rig.outputs.deliver();
        expect(rig.outputs.outputs.length).toBe(2);
        expect(rig.outputs.outputs[1].worker.sink.oneShots.length).toBe(1);
        rig.player.destroy();
        expect(rig.outputs.outputs[1].worker.destroyed).toBe(true);
    }

    it('backing-track-one-time-with-sound-font', async () => {
        await testOneTimeWithSoundFont(false);
    });

    it('external-media-one-time-with-sound-font', async () => {
        await testOneTimeWithSoundFont(true);
    });

    it('external-players-request-no-synthesis-thread', () => {
        const outputs = new ExternalClockTestOutputFactory();
        const backingTrack = SynthPlayerFactory.createExternalPlayer(
            outputs,
            new ExternalClockTestMedia(),
            new Settings()
        );
        const externalMedia = SynthPlayerFactory.createExternalPlayer(
            outputs,
            new ExternalMediaSynthOutput(),
            new Settings()
        );
        expect(backingTrack.isReady).toBe(true);
        expect(externalMedia.isReady).toBe(true);
        expect(outputs.outputs.length).toBe(0);
        backingTrack.destroy();
        externalMedia.destroy();

        // audio exports keep their synthesis thread
        const exporter = SynthPlayerFactory.createAudioExporter(outputs, null);
        expect(outputs.outputs.length).toBe(1);
        exporter.destroy();
    });

    /** Subscribes to the state, position and range events and records the calls. */
    function record(player: IAlphaSynth, log: string[]): void {
        player.stateChanged.on((e: PlayerStateChangedEventArgs) => {
            log.push(`state:${e.state as number}${e.stopped ? ':stopped' : ''}`);
        });
        player.positionChanged.on((e: PositionChangedEventArgs) => {
            log.push(`position:${Math.round(e.currentTime)}${e.isSeek ? 's' : ''}`);
        });
        player.playbackRangeChanged.on((e: PlaybackRangeChangedEventArgs) => {
            log.push(e.playbackRange ? `range:${e.playbackRange.startTick}-${e.playbackRange.endTick}` : 'range:none');
        });
    }

    function recordApi(api: AlphaTabApiBase<unknown>, log: string[]): void {
        api.playerStateChanged.on((e: PlayerStateChangedEventArgs) => {
            log.push(`state:${e.state as number}${e.stopped ? ':stopped' : ''}`);
        });
        api.playerPositionChanged.on((e: PositionChangedEventArgs) => {
            log.push(`position:${Math.round(e.currentTime)}${e.isSeek ? 's' : ''}`);
        });
        api.playbackRangeChanged.on((e: PlaybackRangeChangedEventArgs) => {
            log.push(e.playbackRange ? `range:${e.playbackRange.startTick}-${e.playbackRange.endTick}` : 'range:none');
        });
    }

    function testReplayOnSubscribe(externalMedia: boolean) {
        const rig = createRig(externalMedia);
        rig.advanceMedia(500);
        rig.player.pause();
        rig.player.timePosition = 3000;

        // no range set: the state and the position are replayed
        const log: string[] = [];
        record(rig.player, log);
        expect(log).toEqual(['state:0', 'position:3000s']);

        const range = new PlaybackRange();
        range.startTick = 3840;
        range.endTick = 7680;
        rig.player.playbackRange = range;
        const withRange: string[] = [];
        record(rig.player, withRange);
        expect(withRange).toEqual(['state:0', 'position:2000s', 'range:3840-7680']);

        rig.player.play();
        rig.outputs.deliver();
        const playing: string[] = [];
        record(rig.player, playing);
        expect(playing[0]).toBe('state:1');
        rig.player.destroy();
    }

    it('backing-track-player-replays-state-position-and-range', () => {
        testReplayOnSubscribe(false);
    });

    it('external-media-player-replays-state-position-and-range', () => {
        testReplayOnSubscribe(true);
    });

    it('synthesized-player-does-not-replay', () => {
        const player = SynthPlayerFactory.createPlayer(new InProcessSynthOutputFactory(), new Settings());
        const range = new PlaybackRange();
        range.startTick = 0;
        range.endTick = 960;
        player.playbackRange = range;
        const log: string[] = [];
        record(player, log);
        expect(log.length).toBe(0);
        player.destroy();
    });

    it('api-player-replays-backing-track-once-when-attached', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        const facade = new TestUiFacade();
        const media = new ExternalClockTestMedia();
        facade.backingTrackOutput = media;
        facade.rootContainer.width = 1300;
        const api = new AlphaTabApiBase<unknown>(facade, settings);

        // the API replays its own state to subscribers, also without a player
        const log: string[] = [];
        recordApi(api, log);
        expect(log).toEqual(['state:0', 'position:0']);
        log.splice(0, log.length);

        const score = ScoreLoader.loadAlphaTex(tex, settings);
        const rendered = Promise.withResolvers<Score>();
        api.postRenderFinished.on(() => {
            rendered.resolve(score);
        });
        api.error.on(e => rendered.reject(e));
        api.renderScore(score);
        await rendered.promise;
        expect(log.length).toBe(0);

        settings.player.playerMode = PlayerMode.EnabledBackingTrack;
        api.updateSettings();
        // one replay of the attached player's state and position, then the seeks of
        // loading the song, backing track and sync points
        expect(log).toEqual(['state:0', 'position:0s', 'position:0s', 'position:0s', 'position:0s']);
        log.splice(0, log.length);

        api.timePosition = 4000;
        media.advance(50);
        media.advance(50);
        expect(log).toEqual(['position:4000s', 'position:4050', 'position:4100']);

        const late: string[] = [];
        recordApi(api, late);
        expect(late).toEqual(['state:0', 'position:4100']);
        api.destroy();
    });
});

/**
 * A backing track whose time advances when the test says so; seeks move it at once.
 * @internal
 */
class ExternalClockTestMedia implements IBackingTrackSynthOutput {
    public time: number = 0;
    public seekTimes: number[] = [];

    public advance(ms: number): void {
        this.time += ms;
        (this.timeUpdate as EventEmitterOfT<number>).trigger(this.time);
    }

    public timeUpdate: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public backingTrackDuration: number = 16000;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    public sampleRate: number = 44100;

    /** Whether a seek fires a time update, as media elements reporting their new time at once do. */
    public reportOnSeek: boolean = false;

    public seekTo(time: number): void {
        this.time = time;
        this.seekTimes.push(time);
        if (this.reportOnSeek) {
            (this.timeUpdate as EventEmitterOfT<number>).trigger(this.time);
        }
    }
    public loadBackingTrack(_backingTrack: BackingTrack): void {}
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
 * An external media player whose time advances when the test says so; seeks move it at once.
 * @internal
 */
class ExternalClockTestHandler implements IExternalMediaHandler {
    private readonly _output: IExternalMediaSynthOutput;
    public time: number = 0;
    public seekTimes: number[] = [];

    public constructor(output: IExternalMediaSynthOutput) {
        this._output = output;
    }

    public advance(ms: number): void {
        this.time += ms;
        this._output.updatePosition(this.time);
    }

    public backingTrackDuration: number = 16000;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    public seekTo(time: number): void {
        this.time = time;
        this.seekTimes.push(time);
    }
    public play(): void {}
    public pause(): void {}
}

/**
 * A synthesis thread reached over a message hop: the messages of the player reach the
 * handler only when the test delivers them, as with a worker.
 * @internal
 */
class ExternalClockTestHopOutput implements ISynthPlayerOutput {
    private readonly _worker: InProcessSynthOutput = new InProcessSynthOutput();
    private readonly _inFlight: AlphaSynthWorkerMessage[] = [];

    public constructor() {
        this._worker.startMode = InProcessStart.OnConnect;
    }

    /** The synthesis thread behind the hop. */
    public get worker(): InProcessSynthOutput {
        return this._worker;
    }

    public get sampleRate(): number {
        return this._worker.sampleRate;
    }

    public get onMessage(): ((msg: AlphaSynthWorkerMessage) => void) | null {
        return this._worker.onMessage;
    }

    public set onMessage(value: ((msg: AlphaSynthWorkerMessage) => void) | null) {
        this._worker.onMessage = value;
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: ArrayBuffer[]): void {
        this._inFlight.push(msg);
    }

    /** Hands the messages in flight to the handler, in order. */
    public deliver(): void {
        while (this._inFlight.length > 0) {
            this._worker.sendMessage(this._inFlight.shift()!, []);
        }
    }

    public activate(): void {}

    public async enumerateOutputDevices(): Promise<SynthOutputDevice[]> {
        const empty: SynthOutputDevice[] = [];
        return empty;
    }

    public async setOutputDevice(_device: SynthOutputDevice | null): Promise<void> {}

    public async getOutputDevice(): Promise<SynthOutputDevice | null> {
        return null;
    }

    public destroy(): void {
        this._worker.destroy();
    }
}

/**
 * Creates synthesis threads reached over a message hop ({@link ExternalClockTestHopOutput}).
 * @internal
 */
class ExternalClockTestOutputFactory implements ISynthPlayerOutputFactory {
    /** Every output created, in order. */
    public readonly outputs: ExternalClockTestHopOutput[] = [];

    public createAudioOutput(_settings: Settings): ISynthPlayerOutput {
        return this._create();
    }

    public createSilentOutput(_sampleRate: number): ISynthPlayerOutput {
        return this._create();
    }

    /** Hands the messages in flight to the handlers of all outputs created. */
    public deliver(): void {
        for (const output of this.outputs) {
            output.deliver();
        }
    }

    private _create(): ExternalClockTestHopOutput {
        const output = new ExternalClockTestHopOutput();
        this.outputs.push(output);
        return output;
    }
}

/**
 * An external-clock player built by {@link SynthPlayerFactory} on a backing track or an
 * external media handler, recording the reported positions.
 * @internal
 */
class ExternalClockTestRig {
    public readonly outputs: ExternalClockTestOutputFactory = new ExternalClockTestOutputFactory();
    public readonly player: SynthPlayerAdapter;
    /** Reported positions: `{currentTime}` plus `s` for seeks. */
    public readonly positions: string[] = [];
    /** The backing track, `null` for external media. */
    public readonly media: ExternalClockTestMedia | null;
    private readonly _handler: ExternalClockTestHandler | null;

    public constructor(externalMedia: boolean) {
        if (externalMedia) {
            const output = new ExternalMediaSynthOutput();
            const handler = new ExternalClockTestHandler(output);
            output.handler = handler;
            this.media = null;
            this._handler = handler;
            this.player = SynthPlayerFactory.createExternalPlayer(this.outputs, output, new Settings());
        } else {
            const media = new ExternalClockTestMedia();
            this.media = media;
            this._handler = null;
            this.player = SynthPlayerFactory.createExternalPlayer(this.outputs, media, new Settings());
        }
    }

    public get mediaTime(): number {
        return this.media !== null ? this.media.time : this._handler!.time;
    }

    public get seekTimes(): number[] {
        return this.media !== null ? this.media.seekTimes : this._handler!.seekTimes;
    }

    /** Lets the media play `ms` milliseconds and report its new time. */
    public advanceMedia(ms: number): void {
        if (this.media !== null) {
            this.media.advance(ms);
        } else {
            this._handler!.advance(ms);
        }
    }
}

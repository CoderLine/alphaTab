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
import { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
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
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import type { ISynthPlayerOutput, SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import {
    type IPlayerClock,
    type ISynthPlayerOutputFactory,
    SynthPlayerFactory
} from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import {
    InProcessStart,
    InProcessSynthOutput,
    InProcessSynthOutputFactory,
    ManualSynthTime
} from 'test/audio/InProcessSynthOutput';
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

    /*
     * The media times below follow a synthetic media that plays from 0 at rate 1 from the moment
     * of play (clock time 0), with one quarter note every 500 ms (960 ticks, 1920 ticks per second):
     * beat k sounds at media time and clock time 500 k.
     */

    /** The note-on ticks of the beats in `[fromMs, toMs)` media time. */
    function beatTicks(fromMs: number, toMs: number): number[] {
        const ticks: number[] = [];
        for (let ms = Math.ceil(fromMs / 500) * 500; ms < toMs; ms += 500) {
            ticks.push((ms * 1920) / 1000);
        }
        return ticks;
    }

    /** The values of `list` from index `start` on. */
    function numbersFrom(list: number[], start: number): number[] {
        const result: number[] = [];
        for (let i = start; i < list.length; i++) {
            result.push(list[i]);
        }
        return result;
    }

    function joinNumbers(first: number[], second: number[]): number[] {
        const result: number[] = [];
        for (const v of first) {
            result.push(v);
        }
        for (const v of second) {
            result.push(v);
        }
        return result;
    }

    /** A playing rig recording from the moment of play on. */
    function createRecordingRig(externalMedia: boolean): ExternalClockTestRig {
        const rig = createRig(externalMedia);
        rig.player.pause();
        rig.record();
        rig.player.play();
        return rig;
    }

    /** The largest interval between two reports from index `from` on, in clock milliseconds. */
    function largestGap(reports: ExternalClockTestReport[], from: number): number {
        let gap = 0;
        for (let i = from + 1; i < reports.length; i++) {
            gap = Math.max(gap, reports[i].moment - reports[i - 1].moment);
        }
        return gap;
    }

    /**
     * For each beat in `[fromMs, toMs)` of media time: the clock time of the first report showing
     * it, minus the clock time the beat sounds (`beatMoment(ms)`).
     */
    function beatLateness(
        rig: ExternalClockTestRig,
        fromMs: number,
        toMs: number,
        beatMoment: (ms: number) => number
    ): number[] {
        const lateness: number[] = [];
        for (let ms = Math.ceil(fromMs / 500) * 500; ms < toMs; ms += 500) {
            const tick = (ms * 1920) / 1000;
            const first = rig.reports.find(r => r.tick >= tick);
            lateness.push(first ? first.moment - beatMoment(ms) : 99999);
        }
        return lateness;
    }

    function expectPlayThrough(externalMedia: boolean, interval: number) {
        const rig = createRecordingRig(externalMedia);
        while (rig.mediaTime + interval <= 8000) {
            rig.advanceMedia(interval);
            // after an on-time update the position is exactly the media time
            expect(rig.player.timePosition).toBe(rig.mediaTime);
        }
        expect(rig.reports.filter(r => r.isSeek).length).toBe(0);
        expect(rig.noteOnTicks).toEqual(beatTicks(0, rig.mediaTime));
        // from the first update on: a position at least every 50 ms, each beat seen within 50 ms
        expect(largestGap(rig.reports, 0)).toBeLessThanOrEqual(50);
        for (const late of beatLateness(rig, interval, rig.mediaTime, ms => ms)) {
            expect(late).toBeGreaterThanOrEqual(0);
            expect(late).toBeLessThanOrEqual(50);
        }
        rig.player.destroy();
    }

    it('media-updates-every-50-ms-play-through', () => {
        expectPlayThrough(false, 50);
    });

    it('media-updates-every-100-ms-play-through', () => {
        expectPlayThrough(false, 100);
    });

    it('media-updates-every-101-ms-play-through', () => {
        expectPlayThrough(false, 101);
    });

    it('media-updates-every-250-ms-play-through', () => {
        expectPlayThrough(false, 250);
    });

    it('media-updates-every-500-ms-play-through', () => {
        expectPlayThrough(false, 500);
    });

    it('external-media-updates-every-250-ms-play-through', () => {
        expectPlayThrough(true, 250);
    });

    it('media-polled-every-50-ms-changing-every-250-ms-plays-through', () => {
        const rig = createRecordingRig(false);
        for (let wall = 50; wall <= 8000; wall += 50) {
            rig.stepMedia(50, Math.floor(wall / 250) * 250 - rig.mediaTime);
        }
        expect(rig.reports.filter(r => r.isSeek).length).toBe(0);
        expect(rig.noteOnTicks).toEqual(beatTicks(0, 8000));
        expect(largestGap(rig.reports, 0)).toBeLessThanOrEqual(50);
        for (const late of beatLateness(rig, 250, 8000, ms => ms)) {
            expect(late).toBeGreaterThanOrEqual(0);
            expect(late).toBeLessThanOrEqual(50);
        }
        rig.player.destroy();
    });

    it('media-updates-after-stalls-play-through', () => {
        const rig = createRecordingRig(false);
        for (let n = 0; rig.mediaTime < 8000; n++) {
            if (n === 40) {
                rig.stallMedia(150);
            } else if (n === 80) {
                rig.stallMedia(400);
            } else {
                rig.advanceMedia(50);
            }
        }
        expect(rig.reports.filter(r => r.isSeek).length).toBe(0);
        expect(rig.noteOnTicks).toEqual(beatTicks(0, rig.mediaTime));
        rig.player.destroy();
    });

    it('user-seek-during-250-ms-updates-continues-with-events', () => {
        const rig = createRecordingRig(false);
        while (rig.mediaTime < 4000) {
            rig.advanceMedia(250);
        }
        const before = rig.reports.length;
        const seeksBefore = rig.seekTimes.length;
        const notesBefore = rig.noteOnTicks.length;

        rig.player.timePosition = 10000;
        expect(numbersFrom(rig.seekTimes, seeksBefore)).toEqual([10000]);
        for (let i = 0; i < 8; i++) {
            rig.advanceMedia(250);
        }

        const after = rig.reports.slice(before);
        expect(after.filter(r => r.isSeek).map(r => r.time)).toEqual([10000]);
        expect(after[0].isSeek).toBe(true);
        expect(numbersFrom(rig.seekTimes, seeksBefore)).toEqual([10000]);
        expect(numbersFrom(rig.noteOnTicks, notesBefore)).toEqual(beatTicks(10000, 12000));
        // continuous from the first update after the seek
        expect(largestGap(after, 1)).toBeLessThanOrEqual(50);
        rig.player.destroy();
    });

    it('media-jumping-back-on-its-own-is-one-seek', () => {
        const rig = createRecordingRig(false);
        while (rig.mediaTime < 6000) {
            rig.advanceMedia(250);
        }
        const before = rig.reports.length;
        const seeksBefore = rig.seekTimes.length;
        const notesBefore = rig.noteOnTicks.length;

        rig.stepMedia(250, -3000);
        for (let i = 0; i < 6; i++) {
            rig.advanceMedia(250);
        }

        const after = rig.reports.slice(before);
        expect(after.filter(r => r.isSeek).map(r => r.time)).toEqual([3000]);
        expect(rig.seekTimes.length).toBe(seeksBefore);
        // until the jump arrives the position plays on from 6000 ms, then from 3000 ms
        expect(numbersFrom(rig.noteOnTicks, notesBefore)).toEqual(
            joinNumbers(beatTicks(6000, 6250), beatTicks(3000, 4500))
        );
        rig.player.destroy();
    });

    it('pause-holds-and-scrubbing-while-paused-places-the-position', () => {
        const rig = createRecordingRig(false);
        while (rig.mediaTime < 2000) {
            rig.advanceMedia(250);
        }
        rig.player.pause();
        const before = rig.reports.length;
        const notesBefore = rig.noteOnTicks.length;
        rig.outputs.time.advance(500);
        expect(rig.reports.length).toBe(before);

        // scrubbing the paused media: each time is placed exactly, without events
        rig.reportMedia(5000);
        rig.reportMedia(4000);
        rig.reportMedia(4100);
        expect(rig.reports.slice(before).map(r => `${r.time}${r.isSeek ? 's' : ''}`)).toEqual([
            '5000s',
            '4000s',
            '4100'
        ]);
        expect(rig.player.timePosition).toBe(4100);
        expect(rig.noteOnTicks.length).toBe(notesBefore);

        // playing on from the scrubbed position
        const resumed = rig.reports.length;
        rig.player.play();
        for (let i = 0; i < 4; i++) {
            rig.advanceMedia(250);
        }
        expect(rig.reports.slice(resumed).filter(r => r.isSeek).length).toBe(0);
        expect(numbersFrom(rig.noteOnTicks, notesBefore)).toEqual(beatTicks(4100, 5100));
        rig.player.destroy();
    });

    it('ticks-run-only-while-playing', () => {
        const rig = createRecordingRig(false);
        expect(rig.outputs.time.isTicking).toBe(false);
        rig.advanceMedia(250);
        expect(rig.outputs.time.isTicking).toBe(true);
        rig.player.pause();
        expect(rig.outputs.time.isTicking).toBe(false);
        rig.player.play();
        rig.advanceMedia(250);
        expect(rig.outputs.time.isTicking).toBe(true);
        rig.player.destroy();
        expect(rig.outputs.time.isTicking).toBe(false);
    });

    /** A rig playing the range of bars 2 and 3 (2000 to 4000 ms) with 300 ms media updates. */
    function createRangeRig(loop: boolean): ExternalClockTestRig {
        const rig = createRig(false);
        rig.player.pause();
        rig.player.isLooping = loop;
        const range = new PlaybackRange();
        range.startTick = 3840;
        range.endTick = 7680;
        rig.player.playbackRange = range;
        expect(rig.mediaTime).toBe(2000);
        rig.record();
        rig.player.play();
        return rig;
    }

    it('loop-restarts-within-50-ms-of-the-range-end', () => {
        const rig = createRangeRig(true);
        const start = rig.now;
        const seeksBefore = rig.seekTimes.length;
        while (rig.finishMoments.length === 0 && rig.now < start + 3000) {
            rig.advanceMedia(300);
        }
        // the media reaches the range end 2000 ms after play
        expect(rig.finishMoments.length).toBe(1);
        expect(rig.finishMoments[0] - (start + 2000)).toBeGreaterThanOrEqual(0);
        expect(rig.finishMoments[0] - (start + 2000)).toBeLessThanOrEqual(50);
        expect(numbersFrom(rig.seekTimes, seeksBefore)).toEqual([2000]);
        expect(rig.reports.filter(r => r.isSeek).map(r => r.time)).toEqual([2000]);
        expect(rig.player.state).toBe(PlayerState.Playing);
        rig.player.destroy();
    });

    it('range-end-stops-within-50-ms', () => {
        const rig = createRangeRig(false);
        const start = rig.now;
        const seeksBefore = rig.seekTimes.length;
        while (rig.finishMoments.length === 0 && rig.now < start + 3000) {
            rig.advanceMedia(300);
        }
        expect(rig.finishMoments.length).toBe(1);
        expect(rig.finishMoments[0] - (start + 2000)).toBeGreaterThanOrEqual(0);
        expect(rig.finishMoments[0] - (start + 2000)).toBeLessThanOrEqual(50);
        expect(numbersFrom(rig.seekTimes, seeksBefore)).toEqual([2000]);
        expect(rig.reports.filter(r => r.isSeek).map(r => r.time)).toEqual([2000]);
        expect(rig.player.state).toBe(PlayerState.Paused);
        rig.player.destroy();
    });

    it('speed-2-follows-the-media', () => {
        const rig = createRig(false);
        rig.player.pause();
        rig.player.playbackSpeed = 2;
        rig.record();
        rig.player.play();
        // the media plays 200 ms per 100 ms of clock time
        while (rig.mediaTime + 200 <= 8000) {
            rig.stepMedia(100, 200);
        }
        expect(rig.reports.filter(r => r.isSeek).length).toBe(0);
        expect(rig.noteOnTicks).toEqual(beatTicks(0, rig.mediaTime));
        expect(largestGap(rig.reports, 0)).toBeLessThanOrEqual(50);
        // the reported time is the song time divided by the speed: the clock time since play
        for (const r of rig.reports) {
            expect(r.time).toBeCloseTo(r.moment, 6);
            expect(r.tick).toBeCloseTo(r.moment * 2 * 1.92, 0);
        }
        for (const late of beatLateness(rig, 500, rig.mediaTime, ms => ms / 2)) {
            expect(late).toBeGreaterThanOrEqual(0);
            expect(late).toBeLessThanOrEqual(50);
        }
        rig.player.destroy();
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
        this.report(this.time + ms);
    }

    /** Sets the media time and reports it. */
    public report(time: number): void {
        this.time = time;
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
        this.report(this.time + ms);
    }

    /** Sets the media time and reports it. */
    public report(time: number): void {
        this.time = time;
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
    /** The time of the clocks created. */
    public readonly time: ManualSynthTime = new ManualSynthTime();

    public createClock(): IPlayerClock {
        return this.time.createClock();
    }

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

    /** Lets the media play `ms` milliseconds, as long as the clock advances, and report its new time. */
    public advanceMedia(ms: number): void {
        this.outputs.time.advance(ms);
        if (this.media !== null) {
            this.media.advance(ms);
        } else {
            this._handler!.advance(ms);
        }
    }

    /** Advances the clock `wallMs` milliseconds, then lets the media report `mediaMs` milliseconds more. */
    public stepMedia(wallMs: number, mediaMs: number): void {
        this.outputs.time.advance(wallMs);
        this.reportMedia(this.mediaTime + mediaMs);
    }

    /**
     * Blocks the thread receiving the media times for `ms` milliseconds (no tick runs), then
     * delivers the media time the media reached meanwhile.
     */
    public stallMedia(ms: number): void {
        this.outputs.time.stall(ms);
        this.reportMedia(this.mediaTime + ms);
    }

    /** Lets the media report `time`. */
    public reportMedia(time: number): void {
        if (this.media !== null) {
            this.media.report(time);
        } else {
            this._handler!.report(time);
        }
    }

    /** The clock time in milliseconds. */
    public get now(): number {
        return this.outputs.time.now;
    }

    /** Records every position with the clock time of its report, the note-ons and the finishes from now on. */
    public record(): void {
        this.player.midiEventsPlayedFilter = [MidiEventType.NoteOn];
        this.player.positionChanged.on(e => {
            this.reports.push({ moment: this.now, time: e.currentTime, tick: e.currentTick, isSeek: e.isSeek });
        });
        this.player.midiEventsPlayed.on(e => {
            for (const ev of e.events) {
                this.noteOnTicks.push(ev.tick);
            }
        });
        this.player.finished.on(() => {
            this.finishMoments.push(this.now);
        });
        // external players replay the current position to new subscribers
        this.reports.splice(0, this.reports.length);
    }

    /** The positions recorded by {@link record}. */
    public readonly reports: ExternalClockTestReport[] = [];
    /** The ticks of the note-ons reported since {@link record}. */
    public readonly noteOnTicks: number[] = [];
    /** The clock times of the finishes reported since {@link record}. */
    public readonly finishMoments: number[] = [];
}

/**
 * A reported position with the clock time of its report.
 * @record
 * @internal
 */
interface ExternalClockTestReport {
    moment: number;
    time: number;
    tick: number;
    isSeek: boolean;
}

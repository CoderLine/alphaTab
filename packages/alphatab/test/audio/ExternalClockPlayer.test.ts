import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import type { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import {
    ExternalMediaSynthOutput,
    type IExternalMediaHandler,
    type IExternalMediaSynthOutput
} from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import { BackingTrackSyncPoint, type IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import { AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutput, ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import {
    type ISynthPlayerOutput,
    type SynthPlayerAdapter,
    SynthPlayerOutputDevice,
    SynthPlayerOutputView
} from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import {
    type IPlayerClock,
    type ISynthPlayerOutputFactory,
    SynthPlayerFactory
} from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { Completion } from 'test/Completion';
import {
    InProcessStart,
    InProcessSynthOutput,
    InProcessSynthOutputFactory,
    ManualSynthTime
} from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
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

    function createRig(externalMedia: boolean, withSynthesizer: boolean = false): ExternalClockTestRig {
        const score = ScoreLoader.loadAlphaTex(tex);
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
        generator.generate();

        if (!externalMedia) {
            ExternalClockTestHelpers.addBackingTrack(score);
        }
        const rig = new ExternalClockTestRig(externalMedia, withSynthesizer);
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
        const previousLevel = Logger.logLevel;
        const logger = new WarningCollectingLogger();
        Logger.log = logger;
        // the level is global: test files that ran before in the same worker may have lowered it
        Logger.logLevel = LogLevel.Info;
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
            Logger.logLevel = previousLevel;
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
        const facade = new TestPlatformFacade();
        const media = new ExternalClockTestMedia();
        facade.backingTrackOutput = media;
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);

        // the API replays its own state to subscribers, also without a player
        const log: string[] = [];
        recordApi(api, log);
        expect(log).toEqual(['state:0', 'position:0']);
        log.splice(0, log.length);

        const score = ScoreLoader.loadAlphaTex(tex, settings);
        const rendered = new Completion<Score>();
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
        expect(log).toEqual(['state:0', 'position:0s', 'position:0s', 'position:0s']);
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

    /** An API in `mode` on a backing track, with a rendered two-bar song. */
    async function createExportApi(mode: PlayerMode): Promise<AlphaTabApiBase<unknown>> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = mode;
        const facade = new TestPlatformFacade();
        facade.backingTrackOutput = new ExternalClockTestMedia();
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4 D4.4 E4.4 F4.4 | G4.4 A4.4 B4.4 C5.4', settings);
        const rendered = new Completion<Score>();
        api.postRenderFinished.on(() => {
            rendered.resolve(score);
        });
        api.error.on(e => rendered.reject(e));
        api.renderScore(score);
        await rendered.promise;
        return api;
    }

    /** The samples of a complete export of the API's song. */
    async function exportSamples(api: AlphaTabApiBase<unknown>, soundFonts: Uint8Array[] | null): Promise<number[]> {
        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        if (soundFonts !== null) {
            options.soundFonts = soundFonts;
        }
        const exporter = await api.exportAudio(options);
        const samples: number[] = [];
        for (let i = 0; i < 100; i++) {
            const chunk = await exporter.render(500);
            if (!chunk) {
                break;
            }
            for (let j = 0; j < chunk.samples.length; j++) {
                samples.push(chunk.samples[j]);
            }
        }
        exporter.destroy();
        return samples;
    }

    function peakOf(samples: number[]): number {
        let peak = 0;
        for (const sample of samples) {
            peak = Math.max(peak, Math.abs(sample));
        }
        return peak;
    }

    async function testExportUsesLoadedSoundFonts(mode: PlayerMode) {
        const api = await createExportApi(mode);
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        api.player!.loadSoundFont(soundFont, false);
        const loaded = await exportSamples(api, null);
        const explicit = await exportSamples(api, [soundFont]);
        expect(peakOf(loaded)).toBeGreaterThan(0.05);
        expect(loaded.length).toBe(explicit.length);
        let differing = 0;
        for (let i = 0; i < loaded.length; i++) {
            if (loaded[i] !== explicit[i]) {
                differing++;
            }
        }
        expect(differing).toBe(0);
        api.destroy();
    }

    it('backing-track-export-uses-the-loaded-sound-fonts', async () => {
        await testExportUsesLoadedSoundFonts(PlayerMode.EnabledBackingTrack);
    });

    it('backing-track-with-synthesizer-export-uses-the-loaded-sound-fonts', async () => {
        await testExportUsesLoadedSoundFonts(PlayerMode.EnabledBackingTrackWithSynthesizer);
    });

    async function testExportWithoutSoundFontWarns(mode: PlayerMode) {
        const api = await createExportApi(mode);
        const previous = Logger.log;
        const logger = new WarningCollectingLogger();
        Logger.log = logger;
        try {
            const samples = await exportSamples(api, null);
            expect(samples.length).toBeGreaterThan(0);
            expect(peakOf(samples)).toBe(0);
            expect(logger.warnings.filter(w => w.startsWith('AudioExport'))).toEqual([
                'AudioExport: The audio export is silent: no sound font is loaded'
            ]);
        } finally {
            Logger.log = previous;
        }
        api.destroy();
    }

    it('backing-track-export-without-sound-font-warns', async () => {
        await testExportWithoutSoundFontWarns(PlayerMode.EnabledBackingTrack);
    });

    it('backing-track-with-synthesizer-export-without-sound-font-warns', async () => {
        await testExportWithoutSoundFontWarns(PlayerMode.EnabledBackingTrackWithSynthesizer);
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

    /**
     * Plays the song (16000 ms) along a backing track of `durationMs` with media updates every
     * 250 ms. The clock runs on to 20 ms before the end of the media, whose final time is never
     * reported, and the media ends.
     */
    function playToMediaEnd(rig: ExternalClockTestRig, durationMs: number, loop: boolean): void {
        const media = rig.media!;
        rig.player.pause();
        rig.player.isLooping = loop;
        media.backingTrackDuration = durationMs;
        rig.record();
        rig.player.play();
        while (rig.mediaTime + 250 < durationMs) {
            rig.advanceMedia(250);
        }
        rig.outputs.time.advance(durationMs - 20 - rig.mediaTime);
        expect(rig.player.timePosition).toBeLessThan(durationMs - 10);
        expect(rig.finishMoments.length).toBe(0);
        media.end();
    }

    function expectFinishedAtMediaEnd(rig: ExternalClockTestRig) {
        expect(rig.finishMoments.length).toBe(1);
        expect(rig.states).toEqual(['1', '0:stopped']);
        expect(rig.player.state).toBe(PlayerState.Paused);
        expect(rig.player.tickPosition).toBe(0);
        expect(rig.seekTimes[rig.seekTimes.length - 1]).toBe(0);
        // the events up to the song end are reported before the finish
        expect(rig.noteOnTicks).toEqual(beatTicks(0, 16000));
    }

    it('backing-track-end-with-sparse-updates-finishes-the-song', () => {
        const rig = createRig(false);
        playToMediaEnd(rig, 16000, false);
        expectFinishedAtMediaEnd(rig);
        rig.player.destroy();
    });

    it('backing-track-with-synthesizer-end-with-sparse-updates-finishes-the-song', async () => {
        const rig = createRig(false, true);
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        rig.outputs.deliver();
        expect(rig.outputs.outputs.length).toBe(1);
        playToMediaEnd(rig, 16000, false);
        expectFinishedAtMediaEnd(rig);
        rig.player.destroy();
    });

    it('backing-track-ending-within-the-tolerance-before-the-song-end-finishes-the-song', () => {
        const rig = createRig(false);
        playToMediaEnd(rig, 16000 - 30, false);
        expectFinishedAtMediaEnd(rig);
        rig.player.destroy();
    });

    /** A media of 20000 ms plays on past the song end at 16000 ms. */
    function testTimeEndsWithTheSong(externalMedia: boolean, speed: number) {
        const rig = createRig(externalMedia);
        rig.player.playbackSpeed = speed;
        const endTime = 16000 / speed;
        rig.reportMedia(15900);
        rig.record();
        rig.reportMedia(16300);
        expect(rig.finishMoments.length).toBe(1);
        expect(rig.reports[0].time).toBeCloseTo(endTime, 6);
        expect(rig.reports[0].tick).toBe(8 * 3840);

        // paused, the media is moved past the end
        rig.reportMedia(18000);
        const last = rig.reports[rig.reports.length - 1];
        expect(last.time).toBeCloseTo(endTime, 6);
        expect(last.tick).toBe(8 * 3840);
        expect(rig.player.timePosition).toBeCloseTo(endTime, 6);
        rig.player.destroy();
    }

    it('backing-track-longer-than-the-song-reports-no-time-past-the-end', () => {
        testTimeEndsWithTheSong(false, 1);
    });

    it('external-media-longer-than-the-song-reports-no-time-past-the-end', () => {
        testTimeEndsWithTheSong(true, 1);
    });

    it('external-media-longer-than-the-song-reports-no-time-past-the-end-at-half-speed', () => {
        testTimeEndsWithTheSong(true, 0.5);
    });

    it('seek-past-the-end-reports-the-end', () => {
        const rig = createRig(true);
        rig.player.pause();
        rig.player.timePosition = 20000;
        expect(rig.player.timePosition).toBeCloseTo(16000, 6);
        expect(rig.player.tickPosition).toBe(8 * 3840);
        rig.player.tickPosition = 9 * 3840;
        expect(rig.player.timePosition).toBeCloseTo(16000, 6);
        expect(rig.player.tickPosition).toBe(8 * 3840);
        rig.player.destroy();
    });

    /** `updatePosition` and `seekTo` use the media's own time at every speed. */
    function testMediaTimeAtHalfSpeed(withSyncPoints: boolean) {
        const rig = createRig(true);
        rig.player.updateSyncPoints(withSyncPoints ? ExternalClockTestHelpers.halfTempo() : []);
        rig.player.playbackSpeed = 0.5;
        rig.player.pause();
        rig.reportMedia(4000);
        const tick = withSyncPoints ? 3840 : 7680;
        expect(rig.player.tickPosition).toBe(tick);
        rig.player.tickPosition = 0;
        rig.player.tickPosition = tick;
        expect(rig.seekTimes[rig.seekTimes.length - 1]).toBeCloseTo(4000, 6);
        rig.player.destroy();
    }

    it('external-media-time-is-unscaled-at-half-speed-without-sync-points', () => {
        testMediaTimeAtHalfSpeed(false);
    });

    it('external-media-time-is-unscaled-at-half-speed-with-sync-points', () => {
        testMediaTimeAtHalfSpeed(true);
    });

    it('backing-track-shorter-than-the-song-stops-without-finish', () => {
        const rig = createRig(false);
        playToMediaEnd(rig, 12000, false);
        expect(rig.finishMoments.length).toBe(0);
        expect(rig.states).toEqual(['1', '0:stopped']);
        expect(rig.player.state).toBe(PlayerState.Paused);
        expect(rig.player.tickPosition).toBe(0);
        expect(rig.seekTimes[rig.seekTimes.length - 1]).toBe(0);
        rig.player.destroy();
    });

    it('backing-track-end-with-sparse-updates-loops-and-restarts-the-media', () => {
        const rig = createRig(false);
        const media = rig.media!;
        const playCalls = media.playCalls;
        playToMediaEnd(rig, 16000, true);
        expect(rig.finishMoments.length).toBe(1);
        expect(rig.states).toEqual(['1']);
        expect(rig.player.state).toBe(PlayerState.Playing);
        expect(rig.seekTimes[rig.seekTimes.length - 1]).toBe(0);
        // the ended media plays again from the loop start
        expect(media.playCalls).toBe(playCalls + 2);
        rig.advanceMedia(250);
        expect(rig.player.timePosition).toBeGreaterThan(0);
        expect(rig.player.timePosition).toBeLessThanOrEqual(250);
        expect(rig.finishMoments.length).toBe(1);
        rig.player.destroy();
    });

    it('backing-track-end-signal-after-the-final-time-loops-once', () => {
        const rig = createRig(false);
        const media = rig.media!;
        rig.player.pause();
        rig.player.isLooping = true;
        rig.record();
        rig.player.play();
        while (rig.finishMoments.length === 0 && rig.now < 20000) {
            rig.advanceMedia(250);
        }
        // the final time finished the song and the loop seeked the media back to the start
        expect(rig.finishMoments.length).toBe(1);
        expect(rig.seekTimes[rig.seekTimes.length - 1]).toBe(0);
        const playCalls = media.playCalls;
        const seeks = rig.seekTimes.length;
        media.signalEnd();
        expect(rig.finishMoments.length).toBe(1);
        expect(rig.seekTimes.length).toBe(seeks);
        expect(rig.player.state).toBe(PlayerState.Playing);
        expect(rig.player.tickPosition).toBe(0);
        // a media that stopped at its end plays again from the loop start
        expect(media.playCalls).toBe(playCalls + 1);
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

    // ─── the renderer of the media players ───────────────────────────

    /** The commands the renderer received, in order. */
    function rendererCommands(rig: ExternalClockTestRig, index: number): string[] {
        return rig.outputs.outputs[index].worker.sent.map(m => m.cmd);
    }

    it('silent-renderer-gets-the-mixer-state-and-sound-fonts-before-the-first-one-shot', async () => {
        const rig = createRig(false);
        rig.player.setChannelVolume(0, 0.25);
        rig.player.setChannelVolume(0, 0.5);
        rig.player.setChannelMute(1, true);
        rig.player.setChannelSolo(2, true);
        rig.player.metronomeVolume = 0.7;
        rig.player.masterVolume = 0.8;
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        expect(rig.outputs.outputs.length).toBe(0);

        rig.player.playOneTimeMidiFile(beatMidi());
        rig.outputs.deliver();
        expect(rig.outputs.outputs.length).toBe(1);
        const sent = rig.outputs.outputs[0].worker.sent;
        const commands = rendererCommands(rig, 0);
        const bank = commands.indexOf('alphasynth.loadBank');
        const oneShot = commands.indexOf('alphasynth.playOneShot');
        for (const cmd of [
            'alphasynth.setVolume',
            'alphasynth.setMute',
            'alphasynth.setSolo',
            'alphasynth.setMetronome',
            'alphasynth.setMasterVolume'
        ]) {
            expect(commands.indexOf(cmd)).toBeGreaterThanOrEqual(0);
            expect(commands.indexOf(cmd)).toBeLessThan(bank);
        }
        expect(bank).toBeLessThan(oneShot);
        // only the last value of a channel's volume is replayed
        const volumes = sent.filter(m => m.cmd === 'alphasynth.setVolume');
        expect(volumes.length).toBe(1);
        if (volumes[0].cmd === 'alphasynth.setVolume') {
            expect(volumes[0].channel).toBe(0);
            expect(volumes[0].volume).toBe(0.5);
        }
        // the renderer of one-shots never gets the song
        expect(commands.indexOf('alphasynth.loadMidi')).toBe(-1);
        expect(commands.indexOf('alphasynth.mediaLine')).toBe(-1);
        rig.player.destroy();
    });

    it('silent-renderer-takes-the-mixer-changes-and-sound-fonts-while-it-exists', async () => {
        const rig = createRig(false);
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        rig.player.playOneTimeMidiFile(beatMidi());
        rig.outputs.deliver();
        const worker = rig.outputs.outputs[0].worker;
        rig.player.setChannelMute(3, true);
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        rig.outputs.deliver();
        rig.outputs.deliver();
        const commands = rendererCommands(rig, 0);
        expect(commands.indexOf('alphasynth.setMute')).toBeGreaterThanOrEqual(0);
        // the replaced sound font is removed under the renderer's own bank id
        expect(worker.handler.loadedBankBuffers.length).toBe(1);
        rig.player.destroy();
    });

    it('mixed-renderer-starts-with-the-first-sound-font-and-follows-the-media', async () => {
        const rig = createRig(false, true);
        // the media plays without a sound font: no renderer
        rig.advanceMedia(500);
        expect(rig.outputs.outputs.length).toBe(0);
        expect(rig.player.isReadyForPlayback).toBe(true);

        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        expect(rig.outputs.outputs.length).toBe(1);
        rig.outputs.deliver();
        const worker = rig.outputs.outputs[0].worker;
        const commands = rendererCommands(rig, 0);
        // the media's line comes first: the renderer follows lines from then on
        expect(commands[0]).toBe('alphasynth.mediaLine');
        const bank = commands.indexOf('alphasynth.loadBank');
        const song = commands.indexOf('alphasynth.loadMidi');
        const sync = commands.indexOf('alphasynth.updateSyncPoints');
        let line = -1;
        for (let i = 0; i < commands.length; i++) {
            if (commands[i] === 'alphasynth.mediaLine') {
                line = i;
            }
        }
        expect(commands.indexOf('alphasynth.setBankSelectMode')).toBeLessThan(bank);
        expect(bank).toBeLessThan(song);
        expect(song).toBeLessThan(sync);
        expect(sync).toBeLessThan(line);
        expect(worker.handler.followsMediaLine).toBe(true);
        expect(worker.handler.loadedBankBuffers.length).toBe(1);

        // every change of the media's line reaches the renderer
        rig.player.play();
        const lines = worker.sentOf('alphasynth.mediaLine').length;
        rig.advanceMedia(50);
        rig.advanceMedia(50);
        rig.outputs.deliver();
        expect(worker.sentOf('alphasynth.mediaLine').length).toBeGreaterThan(lines);
        const last = worker.sentOf('alphasynth.mediaLine');
        const latest = last[last.length - 1];
        if (latest.cmd === 'alphasynth.mediaLine') {
            expect(latest.line.moving).toBe(true);
            expect(latest.line.mediaTimeMs).toBeCloseTo(rig.mediaTime, 6);
        }
        // the renderer plays the song: audio and voices
        worker.play(500);
        expect(worker.sink.peak).toBeGreaterThan(0);
        rig.player.destroy();
        expect(rig.outputs.outputs[0].worker.destroyed).toBe(true);
    });

    it('mixed-one-shots-play-on-the-renderer-and-a-release-keeps-it', async () => {
        const rig = createRig(true, true);
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        rig.outputs.deliver();
        rig.player.playOneTimeMidiFile(beatMidi());
        rig.outputs.deliver();
        const worker = rig.outputs.outputs[0].worker;
        expect(worker.sink.oneShots.length).toBe(1);
        rig.player.releaseOneTimeSynthesizer();
        rig.outputs.deliver();
        expect(worker.destroyed).toBe(false);
        expect(worker.sentOf('alphasynth.releaseOneShot').length).toBe(1);
        rig.player.playOneTimeMidiFile(beatMidi());
        rig.outputs.deliver();
        expect(rig.outputs.outputs.length).toBe(1);
        expect(worker.sink.oneShots.length).toBe(2);
        rig.player.destroy();
    });

    it('mixed-sound-font-removals-use-the-renderer-bank-ids', async () => {
        const rig = createRig(false, true);
        const sf2 = await TestPlatform.loadFile('test-data/audio/default.sf2');
        rig.player.loadSoundFont(sf2, false);
        rig.outputs.deliver();
        const worker = rig.outputs.outputs[0].worker;
        expect(worker.sentOf('alphasynth.loadBank').length).toBe(1);
        // replacing the sound font removes the first one from the renderer as well; the
        // renderer numbers its banks from a counter of its own, so the timeline's id would miss
        rig.player.loadSoundFont(sf2, false);
        rig.outputs.deliver();
        rig.outputs.deliver();
        expect(worker.sentOf('alphasynth.removeBank').length).toBe(1);
        expect(worker.handler.loadedBankBuffers.length).toBe(1);
        // appending keeps both
        rig.player.loadSoundFont(sf2, true);
        rig.outputs.deliver();
        expect(worker.handler.loadedBankBuffers.length).toBe(2);
        rig.player.resetSoundFonts();
        rig.outputs.deliver();
        expect(worker.handler.loadedBankBuffers.length).toBe(0);
        rig.player.destroy();
    });

    it('mixed-activation-and-device-reach-the-renderer', async () => {
        const rig = createRig(false, true);
        // play() activated the player's audio before any renderer exists
        expect(rig.outputs.outputs.length).toBe(0);
        await rig.player.setSynthesizerOutputDevice(
            new SynthPlayerOutputDevice({ deviceId: 'speakers', label: 'Speakers', isDefault: false })
        );
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        const renderer = rig.outputs.outputs[0];
        expect(renderer.activations).toBe(1);
        rig.player.play();
        expect(renderer.activations).toBe(2);
        // the device chosen before the renderer existed is applied in the background, on Android
        // on another thread: wait for it before the next request
        await renderer.deviceApplied(0);
        expect(renderer.devices).toEqual(['speakers']);
        await rig.player.setSynthesizerOutputDevice(
            new SynthPlayerOutputDevice({ deviceId: 'headphones', label: 'Headphones', isDefault: false })
        );
        expect(renderer.devices).toEqual(['speakers', 'headphones']);
        rig.player.destroy();
    });

    it('mixed-device-requests-end-on-the-latest-device-whichever-finishes-last', async () => {
        const rig = createRig(false, true);
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        const renderer = rig.outputs.outputs[0];
        renderer.heldDeviceCalls = 2;
        const first = rig.player.setSynthesizerOutputDevice(
            new SynthPlayerOutputDevice({ deviceId: 'speakers', label: 'Speakers', isDefault: false })
        );
        await renderer.deviceRequested(0);
        const second = rig.player.setSynthesizerOutputDevice(
            new SynthPlayerOutputDevice({ deviceId: 'headphones', label: 'Headphones', isDefault: false })
        );
        await renderer.deviceRequested(1);
        // the later request finishes first, the earlier one last
        renderer.releaseDevice(1);
        await second;
        renderer.releaseDevice(0);
        await first;
        expect(renderer.devices[renderer.devices.length - 1]).toBe('headphones');
        rig.player.destroy();
    });

    /**
     * Plays one media script and records what the user observes: positions, note-ons, states,
     * finishes and media seeks. With `drive` the renderer gets its messages and plays its audio
     * at every step.
     */
    function observeScript(rig: ExternalClockTestRig, drive: boolean): string[] {
        const log: string[] = [];
        rig.player.midiEventsPlayedFilter = [MidiEventType.NoteOn];
        rig.player.positionChanged.on(e => {
            log.push(`p:${Math.round(e.currentTime * 1000)}:${e.currentTick}:${e.isSeek}:${e.modifiedTempo}`);
        });
        rig.player.midiEventsPlayed.on(e => {
            for (const ev of e.events) {
                log.push(`e:${ev.tick}`);
            }
        });
        rig.player.stateChanged.on(e => {
            log.push(`s:${e.state as number}:${e.stopped}`);
        });
        rig.player.finished.on(() => {
            log.push('f');
        });
        const step = (wallMs: number, mediaMs: number) => {
            rig.stepMedia(wallMs, mediaMs);
            if (drive) {
                rig.outputs.deliver();
                for (const output of rig.outputs.outputs) {
                    output.worker.play(wallMs);
                }
                rig.outputs.deliver();
            }
            log.push(`t:${rig.player.timePosition}`);
        };
        rig.player.play();
        for (let i = 0; i < 20; i++) {
            step(50, 50);
        }
        rig.player.playOneTimeMidiFile(beatMidi());
        for (let i = 0; i < 8; i++) {
            step(250, 250);
        }
        rig.player.timePosition = 6000;
        for (let i = 0; i < 6; i++) {
            step(50, 50);
        }
        // the media jumps back on its own
        step(50, -3000);
        for (let i = 0; i < 6; i++) {
            step(100, 100);
        }
        rig.player.pause();
        step(100, 0);
        rig.reportMedia(4500);
        rig.player.play();
        rig.player.playbackSpeed = 2;
        for (let i = 0; i < 10; i++) {
            step(100, 200);
        }
        rig.player.playbackSpeed = 1;
        rig.player.isLooping = true;
        const range = new PlaybackRange();
        range.startTick = 3840;
        range.endTick = 7680;
        rig.player.playbackRange = range;
        for (let i = 0; i < 30; i++) {
            step(100, 100);
        }
        rig.player.stop();
        step(50, 0);
        for (const t of rig.seekTimes) {
            log.push(`seek:${t}`);
        }
        return log;
    }

    async function testIdenticalReports(externalMedia: boolean) {
        const sf2 = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const silent = createRig(externalMedia, false);
        silent.player.loadSoundFont(sf2, false);
        const mixed = createRig(externalMedia, true);
        mixed.player.loadSoundFont(sf2, false);
        mixed.outputs.deliver();
        expect(mixed.outputs.outputs.length).toBe(1);

        const expected = observeScript(silent, true);
        const actual = observeScript(mixed, true);
        expect(actual.length).toBeGreaterThan(200);
        expect(actual).toEqual(expected);
        // the renderer did play the song meanwhile
        expect(mixed.outputs.outputs[0].worker.handler.mediaLineFollower.starts).toBeGreaterThan(1);
        expect(mixed.outputs.outputs[0].worker.sink.peak).toBeGreaterThan(0);
        silent.player.destroy();
        mixed.player.destroy();
    }

    it('backing-track-reports-the-same-with-and-without-the-synthesizer', async () => {
        await testIdenticalReports(false);
    });

    it('external-media-reports-the-same-with-and-without-the-synthesizer', async () => {
        await testIdenticalReports(true);
    });

    /**
     * A player playing the song with the synthesizer, without media (a song without backing
     * track, or no media handler), at half the song's tempo by its sync points.
     */
    function createMediaLessRig(externalMedia: boolean): ExternalClockTestRig {
        const score = ScoreLoader.loadAlphaTex(tex);
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
        generator.generate();
        const rig = new ExternalClockTestRig(externalMedia, true, false);
        rig.player.loadMidiFile(midi);
        rig.player.loadBackingTrack(score);
        rig.player.updateSyncPoints(ExternalClockTestHelpers.halfTempo());
        rig.outputs.deliver();
        rig.record();
        return rig;
    }

    function testMediaLessPlaysBySyncPoints(externalMedia: boolean) {
        const rig = createMediaLessRig(externalMedia);
        expect(rig.player.play()).toBe(true);
        // 1500 ms on the clock are 750 ms of the song at half tempo: 1440 ticks at 120 BPM
        rig.outputs.time.advance(1510);
        expect(rig.player.tickPosition).toBeGreaterThan(1440 - 2 * 48);
        expect(rig.player.tickPosition).toBeLessThanOrEqual(1440 + 48);
        expect(rig.noteOnTicks).toEqual([0, 960]);
        for (let i = 1; i < rig.reports.length; i++) {
            expect(rig.reports[i].tick).toBeGreaterThanOrEqual(rig.reports[i - 1].tick);
        }
        rig.player.pause();
        const paused = rig.player.tickPosition;
        rig.outputs.time.advance(1000);
        expect(rig.player.tickPosition).toBe(paused);
    }

    it('backing-track-with-synthesizer-without-backing-track-plays-by-sync-points', () => {
        testMediaLessPlaysBySyncPoints(false);
    });

    it('external-media-with-synthesizer-without-handler-plays-by-sync-points', () => {
        testMediaLessPlaysBySyncPoints(true);
    });

    it('external-media-with-synthesizer-without-handler-sounds', async () => {
        const rig = createMediaLessRig(true);
        rig.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        rig.outputs.deliver();
        expect(rig.outputs.outputs.length).toBe(1);
        rig.player.play();
        for (let i = 0; i < 20; i++) {
            rig.outputs.time.advance(50);
            rig.outputs.deliver();
            rig.outputs.outputs[0].worker.play(50);
            rig.outputs.deliver();
        }
        const worker = rig.outputs.outputs[0].worker;
        // without a handler the synthesizer plays on its own transport
        expect(worker.handler.followsMediaLine).toBe(false);
        expect(worker.handler.mediaLineFollower.starts).toBe(0);
        expect(worker.sink.peak).toBeGreaterThan(0);
        rig.player.destroy();
    });

    it('external-media-with-synthesizer-follows-a-handler-attached-while-playing-without-a-jump', () => {
        const rig = createMediaLessRig(true);
        rig.player.play();
        rig.outputs.time.advance(2010);
        const tick = rig.player.tickPosition;
        expect(tick).toBeGreaterThan(1700);
        const from = rig.reports.length;
        rig.attachHandler();
        // the media is sent to the position, which stays where it was
        expect(rig.player.tickPosition).toBe(tick);
        expect(rig.reports.slice(from).filter((r: ExternalClockTestReport) => r.isSeek).length).toBe(0);
        // the media time of the position: 2000 ms at half tempo
        const mediaStart = rig.seekTimes[rig.seekTimes.length - 1];
        expect(mediaStart).toBeGreaterThan(1900);
        expect(mediaStart).toBeLessThanOrEqual(2010);
        // from now on the media's times move the position: half tempo, 1 media ms = 0.96 ticks
        rig.reportMedia(mediaStart + 1000);
        expect(rig.player.tickPosition).toBeCloseTo(tick + 960, -1);
        // a media standing still (paused, buffering) holds the position
        const held = rig.player.tickPosition;
        for (let i = 0; i < 20; i++) {
            rig.outputs.time.advance(100);
            rig.reportMedia(mediaStart + 1000);
        }
        expect(rig.player.tickPosition).toBe(held);
        expect(rig.player.state).toBe(PlayerState.Playing);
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
    /** Fired when the media played to its end ({@link end}). */
    public readonly ended: IEventEmitter = new EventEmitter();
    public playCalls: number = 0;
    public pauseCalls: number = 0;

    /**
     * Plays the media to its end and fires {@link ended}, without reporting the final time, as a
     * throttled update timer misses it.
     */
    public end(): void {
        this.time = this.backingTrackDuration;
        this.signalEnd();
    }

    /** Fires {@link ended} only, as the end signal of a media that reported its final time before. */
    public signalEnd(): void {
        (this.ended as EventEmitter).trigger();
    }

    public loadBackingTrack(_backingTrack: BackingTrack): void {}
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
        for (let i = 0; i < 4; i++) {
            const requested = new Completion<boolean>();
            this._deviceRequested.push(requested.promise);
            this._resolveDeviceRequested.push(() => requested.resolve(true));
            const applied = new Completion<boolean>();
            this._deviceApplied.push(applied.promise);
            this._resolveDeviceApplied.push(() => applied.resolve(true));
            const released = new Completion<boolean>();
            this._deviceReleased.push(released.promise);
            this._releaseDevice.push(() => released.resolve(true));
        }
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

    /** The calls of {@link activate}. */
    public activations: number = 0;
    /** The ids of the devices set, `''` for the default device, in the order the applications finished. */
    public readonly devices: string[] = [];
    /** The first this many device applications finish only on {@link releaseDevice}. */
    public heldDeviceCalls: number = 0;
    private _deviceCalls: number = 0;
    // Filled once in the constructor: on Android a device application of the player may run on
    // another thread than the test, so these lists must not grow while it runs.
    private readonly _deviceRequested: Promise<boolean>[] = [];
    private readonly _resolveDeviceRequested: (() => void)[] = [];
    private readonly _deviceApplied: Promise<boolean>[] = [];
    private readonly _resolveDeviceApplied: (() => void)[] = [];
    private readonly _deviceReleased: Promise<boolean>[] = [];
    private readonly _releaseDevice: (() => void)[] = [];

    /** Resolves once the device application `index` (from 0) has started. */
    public deviceRequested(index: number): Promise<boolean> {
        return this._deviceRequested[index];
    }

    /** Resolves once the device application `index` (from 0) has finished and is in {@link devices}. */
    public deviceApplied(index: number): Promise<boolean> {
        return this._deviceApplied[index];
    }

    /** Finishes the held device application `index`. */
    public releaseDevice(index: number): void {
        this._releaseDevice[index]();
    }

    public activate(): void {
        this.activations++;
    }

    public async enumerateOutputDevices(): Promise<SynthOutputDevice[]> {
        const empty: SynthOutputDevice[] = [];
        return empty;
    }

    public async setOutputDevice(device: SynthOutputDevice | null): Promise<void> {
        const index = this._deviceCalls;
        this._deviceCalls++;
        this._resolveDeviceRequested[index]();
        if (index < this.heldDeviceCalls) {
            await this._deviceReleased[index];
        }
        this.devices.push(device ? device.deviceId : '');
        this._resolveDeviceApplied[index]();
    }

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

    public createOutputView(host: TimelinePlayerOutput): ISynthOutput {
        return new SynthPlayerOutputView(host);
    }

    /** Hands the messages in flight to the handlers of all outputs created. */
    public deliver(): void {
        for (const output of this.outputs) {
            output.deliver();
        }
    }

    private _create(): ExternalClockTestHopOutput {
        const output = new ExternalClockTestHopOutput();
        // the synthesis thread reads the time the media times are observed on
        output.worker.handler.clock = this.time.createClock();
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

    /**
     * @param withSynthesizer Whether the synthesizer plays the song with the media
     * (`EnabledBackingTrackWithSynthesizer`, `EnabledExternalMediaWithSynthesizer`).
     */
    /** The external media output, `null` for a backing track. */
    public readonly externalOutput: ExternalMediaSynthOutput | null;

    /** @param withHandler Whether the external media handler is attached at once. */
    public constructor(externalMedia: boolean, withSynthesizer: boolean = false, withHandler: boolean = true) {
        const settings = new Settings();
        if (externalMedia) {
            settings.player.playerMode = withSynthesizer
                ? PlayerMode.EnabledExternalMediaWithSynthesizer
                : PlayerMode.EnabledExternalMedia;
            const output = new ExternalMediaSynthOutput();
            const handler = new ExternalClockTestHandler(output);
            if (withHandler) {
                output.handler = handler;
            }
            this.externalOutput = output;
            this.media = null;
            this._handler = handler;
            this.player = SynthPlayerFactory.createExternalPlayer(this.outputs, output, settings);
        } else {
            settings.player.playerMode = withSynthesizer
                ? PlayerMode.EnabledBackingTrackWithSynthesizer
                : PlayerMode.EnabledBackingTrack;
            const media = new ExternalClockTestMedia();
            this.media = media;
            this.externalOutput = null;
            this._handler = null;
            this.player = SynthPlayerFactory.createExternalPlayer(this.outputs, media, settings, media.ended);
        }
    }

    public get mediaTime(): number {
        return this.media !== null ? this.media.time : this._handler!.time;
    }

    /** The external media handler, attached or not. */
    public get handler(): ExternalClockTestHandler {
        return this._handler!;
    }

    /** Attaches the external media handler. */
    public attachHandler(): void {
        this.externalOutput!.handler = this._handler!;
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
        this.player.stateChanged.on(e => {
            this.states.push(`${e.state as number}${e.stopped ? ':stopped' : ''}`);
        });
        // external players replay the current state and position to new subscribers
        this.reports.splice(0, this.reports.length);
        this.states.splice(0, this.states.length);
    }

    /** The states recorded by {@link record}: `{state}` plus `:stopped` for stops. */
    public readonly states: string[] = [];

    /** The positions recorded by {@link record}. */
    public readonly reports: ExternalClockTestReport[] = [];
    /** The ticks of the note-ons reported since {@link record}. */
    public readonly noteOnTicks: number[] = [];
    /** The clock times of the finishes reported since {@link record}. */
    public readonly finishMoments: number[] = [];
}

/**
 * Shared helpers of the external-clock player tests.
 * @internal
 */
class ExternalClockTestHelpers {
    /** Gives `score` a backing track, so a player in `EnabledBackingTrackWithSynthesizer` follows its media. */
    public static addBackingTrack(score: Score): void {
        const backingTrack = new BackingTrack();
        backingTrack.rawAudioFile = new Uint8Array(4);
        score.backingTrack = backingTrack;
    }

    /**
     * Sync points of the 8 bars at 120 BPM (3840 ticks and 2000 ms per bar) placing every bar at
     * twice its song time: the song plays at half its tempo.
     */
    public static halfTempo(): BackingTrackSyncPoint[] {
        const result: BackingTrackSyncPoint[] = [];
        for (let bar = 0; bar <= 8; bar++) {
            const point = new BackingTrackSyncPoint();
            point.masterBarIndex = bar;
            point.synthBpm = 120;
            point.synthTick = bar * 3840;
            point.synthTime = bar * 2000;
            point.syncTime = bar * 4000;
            point.syncBpm = 60;
            result.push(point);
        }
        return result;
    }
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

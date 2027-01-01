import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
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
import { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { type InProcessSynthOutput, InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * Seeks from both sides on a time axis that differs from the score tempo: the API seeks by song
 * tick or song time (score tempo) and the media is sent the media time the sync points map it to;
 * a media seeking on its own moves the song to the tick its media time maps to. Every expected
 * value comes from {@link SeekAxesTestMap}, an independent piecewise-linear reading of the sync
 * points.
 */
describe('SeekTimeAxesTests', () => {
    function expectMediaAt(rig: SeekAxesTestRig, mediaMs: number) {
        expect(rig.seekTimes.length).toBeGreaterThan(0);
        expect(rig.seekTimes[rig.seekTimes.length - 1]).toBeCloseTo(mediaMs, 6);
    }

    /** The renderer playing the song follows the media at the same media time, or sits at the tick on its own transport. */
    function expectSynthesizerAt(rig: SeekAxesTestRig, tick: number) {
        const renderer = rig.renderer;
        if (renderer === null) {
            return;
        }
        const lines = renderer.sentOf('alphasynth.mediaLine');
        const seeks = renderer.sentOf('alphasynth.transport');
        if (rig.hasMedia && rig.isMediaEnabled) {
            expect(lines.length).toBeGreaterThan(0);
            const last = lines[lines.length - 1];
            if (last.cmd === 'alphasynth.mediaLine') {
                expect(last.line.mediaTimeMs).toBeCloseTo(SeekAxesTestMap.mediaOfTick(tick), 6);
            }
        } else {
            expect(seeks.length).toBeGreaterThan(0);
            const last = seeks[seeks.length - 1];
            if (last.cmd === 'alphasynth.transport') {
                expect(last.tick).toBe(tick);
            }
        }
    }

    function testApiSeekByTick(mode: PlayerMode): Promise<void> {
        return SeekAxesTestRig.create(mode).then(rig => {
            rig.player.play();
            // bar 1.5: song time 3000 ms, media 3000 + 0.5 * 4000 (bar 1 at half tempo)
            rig.player.tickPosition = 5760;
            expect(rig.player.tickPosition).toBe(5760);
            expect(rig.player.timePosition).toBeCloseTo(SeekAxesTestMap.songTimeOfTick(5760), 6);
            expect(SeekAxesTestMap.mediaOfTick(5760)).toBe(5000);
            if (rig.hasMedia) {
                expectMediaAt(rig, 5000);
            }
            expectSynthesizerAt(rig, 5760);
            rig.player.destroy();
        });
    }

    function testApiSeekByTime(mode: PlayerMode): Promise<void> {
        return SeekAxesTestRig.create(mode).then(rig => {
            rig.player.play();
            // song time 9000 ms at 120 BPM is bar 4.5 (tick 17280), media 7000 + 2.5 * 2000
            rig.player.timePosition = 9000;
            expect(rig.player.tickPosition).toBe(17280);
            expect(rig.player.timePosition).toBeCloseTo(9000, 6);
            expect(SeekAxesTestMap.mediaOfTick(17280)).toBe(12000);
            if (rig.hasMedia) {
                expectMediaAt(rig, 12000);
            }
            expectSynthesizerAt(rig, 17280);
            rig.player.destroy();
        });
    }

    function testMediaSeek(mode: PlayerMode): Promise<void> {
        return SeekAxesTestRig.create(mode).then(rig => {
            rig.player.play();
            rig.advanceMedia(500);
            const from = rig.reports.length;
            // media 6000 ms lies in bar 1 at half tempo: 0.75 of the bar, tick 6720
            rig.reportMedia(6000);
            const tick = SeekAxesTestMap.tickOfMedia(6000);
            expect(tick).toBe(6720);
            expect(rig.player.tickPosition).toBeCloseTo(tick, 6);
            expect(rig.player.timePosition).toBeCloseTo(SeekAxesTestMap.songTimeOfTick(6720), 6);
            const seeks = rig.reports.slice(from).filter((r: SeekAxesTestReport) => r.isSeek);
            expect(seeks.length).toBe(1);
            expect(seeks[0].tick).toBeCloseTo(6720, 6);
            expectSynthesizerAt(rig, 6720);
            // and back: media 1500 ms is bar 0.25 at the song tempo after the 1000 ms lead-in
            rig.reportMedia(1500);
            expect(rig.player.tickPosition).toBeCloseTo(SeekAxesTestMap.tickOfMedia(1500), 6);
            expect(SeekAxesTestMap.tickOfMedia(1500)).toBe(960);
            expectSynthesizerAt(rig, 960);
            rig.player.destroy();
        });
    }

    function testSeekWhileDetached(mode: PlayerMode): Promise<void> {
        return SeekAxesTestRig.create(mode).then(rig => {
            rig.player.play();
            rig.advanceMedia(500);
            const pauses = rig.mediaPauses;
            rig.switchMedia(false);
            expect(rig.mediaPauses).toBe(pauses + 1);
            const seeksBefore = rig.seekTimes.length;
            rig.player.tickPosition = 5760;
            // a detached media is not sent anywhere, and its times are ignored
            expect(rig.seekTimes.length).toBe(seeksBefore);
            rig.reportMedia(14000);
            expect(rig.player.tickPosition).toBe(5760);
            const from = rig.reports.length;
            const plays = rig.mediaPlays;
            rig.switchMedia(true);
            // attaching sends the media to the mapped time of the position, which stays
            expectMediaAt(rig, SeekAxesTestMap.mediaOfTick(5760));
            expect(rig.player.tickPosition).toBe(5760);
            expect(rig.reports.slice(from).filter((r: SeekAxesTestReport) => r.isSeek).length).toBe(0);
            expect(rig.mediaPlays).toBe(plays + 1);
            // the media moves the position again from there: 1000 media ms at half tempo
            rig.reportMedia(6000);
            expect(rig.player.tickPosition).toBeCloseTo(6720, 6);
            rig.player.destroy();
        });
    }

    function testLoopAndRangeStart(mode: PlayerMode): Promise<void> {
        return SeekAxesTestRig.create(mode).then(rig => {
            const range = new PlaybackRange();
            range.startTick = 5760;
            range.endTick = 11520;
            rig.player.playbackRange = range;
            rig.player.isLooping = true;
            rig.player.play();
            // the range start, bar 1.5
            expect(rig.player.tickPosition).toBe(5760);
            expectMediaAt(rig, 5000);
            // the range end, bar 3: media 9000; past it the loop restarts at the range start
            expect(SeekAxesTestMap.mediaOfTick(11520)).toBe(9000);
            const seeks = rig.seekTimes.length;
            rig.reportMedia(8000);
            rig.reportMedia(9020);
            expect(rig.seekTimes.length).toBe(seeks + 1);
            expectMediaAt(rig, 5000);
            expect(rig.player.tickPosition).toBe(5760);
            rig.player.destroy();
        });
    }

    /** A position set in `midiLoaded` of a reload survives the backing track and sync points loaded after it. */
    function testMidiLoadedPositionSurvivesReload(mode: PlayerMode): Promise<void> {
        return SeekAxesTestRig.create(mode).then(rig => {
            let reloading = false;
            rig.player.midiLoaded.on(() => {
                if (reloading) {
                    rig.player.tickPosition = 5760;
                }
            });
            reloading = true;
            rig.reload();
            reloading = false;
            expect(rig.player.tickPosition).toBe(5760);
            if (rig.hasMedia) {
                expectMediaAt(rig, 5000);
            }
            expectSynthesizerAt(rig, 5760);
            rig.player.destroy();
        });
    }

    /**
     * Sync points changed while the media plays: the media keeps its time and the position moves to
     * the tick of that time on the new axis; a synthesizer playing with the media keeps its line.
     */
    function testSyncPointChangeWhilePlaying(mode: PlayerMode): Promise<void> {
        return SeekAxesTestRig.create(mode).then(rig => {
            rig.player.play();
            rig.advanceMedia(500);
            expect(rig.mediaTime).toBe(1500);
            expect(rig.player.tickPosition).toBeCloseTo(960, 6);
            const seeks = rig.seekTimes.length;
            const lines = rig.renderer !== null ? rig.renderer.sentOf('alphasynth.mediaLine').length : 0;
            rig.player.updateSyncPoints(SeekAxesTestMap.syncPoints(-500));
            expect(rig.seekTimes.length).toBe(seeks);
            // media 1500 ms is 1000 ms after the shifted bar 0 at 500 ms: half a bar
            expect(rig.player.tickPosition).toBeCloseTo(1920, 6);
            if (rig.renderer !== null) {
                expect(rig.renderer.sentOf('alphasynth.mediaLine').length).toBe(lines);
                const sent = rig.renderer.sentOf('alphasynth.updateSyncPoints');
                const last = sent[sent.length - 1];
                if (last.cmd === 'alphasynth.updateSyncPoints') {
                    expect(last.syncPoints[0].syncTime).toBe(500);
                }
            }
            rig.advanceMedia(500);
            expect(rig.player.tickPosition).toBeCloseTo(2880, 6);
            rig.player.destroy();
        });
    }

    /** Sync points changed while paused: the tick stays and the media is sent to its new media time. */
    function testSyncPointChangeWhilePaused(mode: PlayerMode): Promise<void> {
        return SeekAxesTestRig.create(mode).then(rig => {
            rig.player.tickPosition = 5760;
            rig.player.updateSyncPoints(SeekAxesTestMap.syncPoints(-500));
            expect(rig.player.tickPosition).toBe(5760);
            if (rig.hasMedia) {
                expectMediaAt(rig, SeekAxesTestMap.mediaOfTick(5760) - 500);
            }
            rig.player.destroy();
        });
    }

    it('mode-3-sync-point-change-while-playing-keeps-the-media-time', () =>
        testSyncPointChangeWhilePlaying(PlayerMode.EnabledBackingTrack));
    it('mode-4-sync-point-change-while-playing-keeps-the-media-time', () =>
        testSyncPointChangeWhilePlaying(PlayerMode.EnabledExternalMedia));
    it('mode-5-sync-point-change-while-playing-keeps-the-media-time', () =>
        testSyncPointChangeWhilePlaying(PlayerMode.EnabledBackingTrackWithSynthesizer));
    it('mode-6-sync-point-change-while-playing-keeps-the-media-time', () =>
        testSyncPointChangeWhilePlaying(PlayerMode.EnabledExternalMediaWithSynthesizer));

    it('mode-2-sync-point-change-while-paused-keeps-the-tick', () =>
        testSyncPointChangeWhilePaused(PlayerMode.EnabledSynthesizer));
    it('mode-3-sync-point-change-while-paused-keeps-the-tick', () =>
        testSyncPointChangeWhilePaused(PlayerMode.EnabledBackingTrack));
    it('mode-4-sync-point-change-while-paused-keeps-the-tick', () =>
        testSyncPointChangeWhilePaused(PlayerMode.EnabledExternalMedia));
    it('mode-5-sync-point-change-while-paused-keeps-the-tick', () =>
        testSyncPointChangeWhilePaused(PlayerMode.EnabledBackingTrackWithSynthesizer));
    it('mode-6-sync-point-change-while-paused-keeps-the-tick', () =>
        testSyncPointChangeWhilePaused(PlayerMode.EnabledExternalMediaWithSynthesizer));

    it('mode-2-midi-loaded-position-survives-reload', () =>
        testMidiLoadedPositionSurvivesReload(PlayerMode.EnabledSynthesizer));
    it('mode-3-midi-loaded-position-survives-reload', () =>
        testMidiLoadedPositionSurvivesReload(PlayerMode.EnabledBackingTrack));
    it('mode-4-midi-loaded-position-survives-reload', () =>
        testMidiLoadedPositionSurvivesReload(PlayerMode.EnabledExternalMedia));
    it('mode-5-midi-loaded-position-survives-reload', () =>
        testMidiLoadedPositionSurvivesReload(PlayerMode.EnabledBackingTrackWithSynthesizer));
    it('mode-6-midi-loaded-position-survives-reload', () =>
        testMidiLoadedPositionSurvivesReload(PlayerMode.EnabledExternalMediaWithSynthesizer));

    it('mode-2-api-seek-by-tick', () => testApiSeekByTick(PlayerMode.EnabledSynthesizer));
    it('mode-2-api-seek-by-time', () => testApiSeekByTime(PlayerMode.EnabledSynthesizer));
    it('mode-2-plays-along-the-sync-points-after-a-seek', () => {
        return SeekAxesTestRig.create(PlayerMode.EnabledSynthesizer).then(rig => {
            rig.player.tickPosition = 5760;
            rig.player.play();
            rig.renderer!.play(1000);
            // 1000 ms of time axis from media 5000 reach media 6000: tick 6720 at half tempo (score
            // tempo: 7680), within the 50 ms report window of 0.96 ticks per axis millisecond
            expect(rig.player.tickPosition).toBeGreaterThanOrEqual(6720 - 48);
            expect(rig.player.tickPosition).toBeLessThanOrEqual(6720 + 1);
            const syncPoints = rig.renderer!.sentOf('alphasynth.updateSyncPoints');
            expect(syncPoints.length).toBeGreaterThan(0);
            rig.player.destroy();
        });
    });

    it('mode-3-seeks-on-the-tick-cache-with-tempo-change-after-the-last-sync-point', () => {
        // the backing track plays the whole song 1000 ms later and is longer than the song
        const score = ScoreLoader.loadAlphaTex(
            '\\tempo 120 . C4.4*4 | C4.4*4 | \\tempo 60 C4.4*4 | C4.4*4 . \\sync 0 0 1000'
        );
        const backingTrack = new BackingTrack();
        backingTrack.rawAudioFile = new Uint8Array(4);
        score.backingTrack = backingTrack;
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
        generator.generate();
        const tickCache = generator.tickLookup;

        const media = new SeekAxesTestMedia();
        const settings = new Settings();
        settings.player.playerMode = PlayerMode.EnabledBackingTrack;
        const player = SynthPlayerFactory.createExternalPlayer(new InProcessSynthOutputFactory(), media, settings);
        player.loadMidiFile(midi);
        player.loadBackingTrack(score);
        player.updateSyncPoints(generator.syncPoints);
        // the known media length lets the player continue after the last sync point towards the media end
        media.report(0);

        for (const speed of [1, 0.5]) {
            player.playbackSpeed = speed;
            for (let tick = 0; tick < 15360; tick += 960) {
                player.tickPosition = tick;
                const seekTime = media.seekTimes[media.seekTimes.length - 1];
                expect(Math.abs(seekTime - tickCache.tickToTime(tick, true)), `${speed} ${tick}`).toBeLessThan(1);
            }
        }
        player.destroy();
    });

    it('mode-3-api-seek-by-tick', () => testApiSeekByTick(PlayerMode.EnabledBackingTrack));
    it('mode-4-api-seek-by-tick', () => testApiSeekByTick(PlayerMode.EnabledExternalMedia));
    it('mode-5-api-seek-by-tick', () => testApiSeekByTick(PlayerMode.EnabledBackingTrackWithSynthesizer));
    it('mode-6-api-seek-by-tick', () => testApiSeekByTick(PlayerMode.EnabledExternalMediaWithSynthesizer));

    it('mode-3-api-seek-by-time', () => testApiSeekByTime(PlayerMode.EnabledBackingTrack));
    it('mode-4-api-seek-by-time', () => testApiSeekByTime(PlayerMode.EnabledExternalMedia));
    it('mode-5-api-seek-by-time', () => testApiSeekByTime(PlayerMode.EnabledBackingTrackWithSynthesizer));
    it('mode-6-api-seek-by-time', () => testApiSeekByTime(PlayerMode.EnabledExternalMediaWithSynthesizer));

    it('mode-3-media-seek', () => testMediaSeek(PlayerMode.EnabledBackingTrack));
    it('mode-4-media-seek', () => testMediaSeek(PlayerMode.EnabledExternalMedia));
    it('mode-5-media-seek', () => testMediaSeek(PlayerMode.EnabledBackingTrackWithSynthesizer));
    it('mode-6-media-seek', () => testMediaSeek(PlayerMode.EnabledExternalMediaWithSynthesizer));

    it('mode-3-seek-while-detached', () => testSeekWhileDetached(PlayerMode.EnabledBackingTrack));
    it('mode-4-seek-while-detached', () => testSeekWhileDetached(PlayerMode.EnabledExternalMedia));
    it('mode-5-seek-while-detached', () => testSeekWhileDetached(PlayerMode.EnabledBackingTrackWithSynthesizer));
    it('mode-6-seek-while-detached', () => testSeekWhileDetached(PlayerMode.EnabledExternalMediaWithSynthesizer));

    it('mode-3-loop-and-range-start', () => testLoopAndRangeStart(PlayerMode.EnabledBackingTrack));
    it('mode-4-loop-and-range-start', () => testLoopAndRangeStart(PlayerMode.EnabledExternalMedia));
    it('mode-5-loop-and-range-start', () => testLoopAndRangeStart(PlayerMode.EnabledBackingTrackWithSynthesizer));
    it('mode-6-loop-and-range-start', () => testLoopAndRangeStart(PlayerMode.EnabledExternalMediaWithSynthesizer));
});

/**
 * The sync points of the seek tests and their reading. The song: 8 bars at 120 BPM, 3840 ticks
 * and 2000 ms per bar. The media: 1000 ms before bar 0, bar 1 at half tempo (4000 ms), every
 * other bar at the song tempo.
 * @internal
 */
class SeekAxesTestMap {
    public static readonly TicksPerBar: number = 3840;
    public static readonly SongMsPerBar: number = 2000;

    /** The media time of each bar start, bar 0 to 8. */
    public static barMedia(bar: number): number {
        if (bar <= 0) {
            return 1000;
        }
        if (bar === 1) {
            return 3000;
        }
        return 7000 + (bar - 2) * 2000;
    }

    /** The sync points of the map, with every media time moved by `shiftMs`. */
    public static syncPoints(shiftMs: number = 0): BackingTrackSyncPoint[] {
        const result: BackingTrackSyncPoint[] = [];
        for (let bar = 0; bar <= 8; bar++) {
            const point = new BackingTrackSyncPoint();
            point.masterBarIndex = bar;
            point.synthBpm = 120;
            point.synthTick = bar * SeekAxesTestMap.TicksPerBar;
            point.synthTime = bar * SeekAxesTestMap.SongMsPerBar;
            point.syncTime = SeekAxesTestMap.barMedia(bar) + shiftMs;
            point.syncBpm = bar === 1 ? 60 : 120;
            result.push(point);
        }
        return result;
    }

    public static songTimeOfTick(tick: number): number {
        return (tick / SeekAxesTestMap.TicksPerBar) * SeekAxesTestMap.SongMsPerBar;
    }

    public static mediaOfTick(tick: number): number {
        const bar = Math.min(7, Math.floor(tick / SeekAxesTestMap.TicksPerBar));
        const fraction = (tick - bar * SeekAxesTestMap.TicksPerBar) / SeekAxesTestMap.TicksPerBar;
        const start = SeekAxesTestMap.barMedia(bar);
        return start + fraction * (SeekAxesTestMap.barMedia(bar + 1) - start);
    }

    public static tickOfMedia(media: number): number {
        let bar = 0;
        while (bar < 7 && SeekAxesTestMap.barMedia(bar + 1) <= media) {
            bar++;
        }
        const start = SeekAxesTestMap.barMedia(bar);
        const fraction = Math.max(0, (media - start) / (SeekAxesTestMap.barMedia(bar + 1) - start));
        return (bar + fraction) * SeekAxesTestMap.TicksPerBar;
    }
}

/**
 * A reported position.
 * @record
 * @internal
 */
interface SeekAxesTestReport {
    tick: number;
    isSeek: boolean;
}

/**
 * A backing track whose time moves only when the test reports one.
 * @internal
 */
class SeekAxesTestMedia implements IBackingTrackSynthOutput {
    public time: number = 0;
    public seekTimes: number[] = [];
    public plays: number = 0;
    public pauses: number = 0;

    public report(time: number): void {
        this.time = time;
        (this.timeUpdate as EventEmitterOfT<number>).trigger(time);
    }

    public timeUpdate: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public backingTrackDuration: number = 20000;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    public sampleRate: number = 44100;

    public seekTo(time: number): void {
        this.time = time;
        this.seekTimes.push(time);
    }
    public loadBackingTrack(_backingTrack: BackingTrack): void {}
    public open(_bufferTimeInMilliseconds: number): void {
        (this.ready as EventEmitter).trigger();
    }
    public play(): void {
        this.plays++;
    }
    public pause(): void {
        this.pauses++;
    }
    public destroy(): void {}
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
 * An external media whose time moves only when the test reports one.
 * @internal
 */
class SeekAxesTestHandler implements IExternalMediaHandler {
    private readonly _output: IExternalMediaSynthOutput;
    public time: number = 0;
    public seekTimes: number[] = [];
    public plays: number = 0;
    public pauses: number = 0;

    public constructor(output: IExternalMediaSynthOutput) {
        this._output = output;
    }

    public report(time: number): void {
        this.time = time;
        this._output.updatePosition(time);
    }

    public backingTrackDuration: number = 20000;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    public seekTo(time: number): void {
        this.time = time;
        this.seekTimes.push(time);
    }
    public play(): void {
        this.plays++;
    }
    public pause(): void {
        this.pauses++;
    }
}

/**
 * A player of one mode built by {@link SynthPlayerFactory} with the song, the sync points of
 * {@link SeekAxesTestMap} and, for the modes with the synthesizer, a sound font.
 * @internal
 */
class SeekAxesTestRig {
    public readonly outputs: InProcessSynthOutputFactory = new InProcessSynthOutputFactory();
    public readonly player: SynthPlayerAdapter;
    public readonly hasMedia: boolean;
    public readonly reports: SeekAxesTestReport[] = [];
    public isMediaEnabled: boolean = true;
    public midi: MidiFile | null = null;
    public score: Score | null = null;
    private readonly _media: SeekAxesTestMedia | null = null;
    private readonly _handler: SeekAxesTestHandler | null = null;

    public constructor(mode: PlayerMode) {
        const settings = new Settings();
        settings.player.playerMode = mode;
        if (mode === PlayerMode.EnabledSynthesizer) {
            this.hasMedia = false;
            this.player = SynthPlayerFactory.createPlayer(this.outputs, settings);
        } else if (mode === PlayerMode.EnabledBackingTrack || mode === PlayerMode.EnabledBackingTrackWithSynthesizer) {
            this.hasMedia = true;
            const media = new SeekAxesTestMedia();
            this._media = media;
            this.player = SynthPlayerFactory.createExternalPlayer(this.outputs, media, settings);
        } else {
            this.hasMedia = true;
            const output = new ExternalMediaSynthOutput();
            const handler = new SeekAxesTestHandler(output);
            output.handler = handler;
            this._handler = handler;
            this.player = SynthPlayerFactory.createExternalPlayer(this.outputs, output, settings);
        }
    }

    public static create(mode: PlayerMode): Promise<SeekAxesTestRig> {
        const rig = new SeekAxesTestRig(mode);
        const score = ScoreLoader.loadAlphaTex(
            '\\tempo 120 . C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4'
        );
        const backingTrack = new BackingTrack();
        backingTrack.rawAudioFile = new Uint8Array(4);
        score.backingTrack = backingTrack;
        const midi = new MidiFile();
        new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi)).generate();
        rig.midi = midi;
        rig.score = score;
        rig.reload();
        rig.player.positionChanged.on(e => {
            rig.reports.push({ tick: e.currentTick, isSeek: e.isSeek });
        });
        const withSynthesizer =
            mode === PlayerMode.EnabledSynthesizer ||
            mode === PlayerMode.EnabledBackingTrackWithSynthesizer ||
            mode === PlayerMode.EnabledExternalMediaWithSynthesizer;
        if (!withSynthesizer) {
            return Promise.resolve(rig);
        }
        return TestPlatform.loadFile('test-data/audio/default.sf2').then(data => {
            rig.player.loadSoundFont(data, false);
            rig.renderer!.runPending();
            rig.reports.splice(0, rig.reports.length);
            return rig;
        });
    }

    /** Loads the song, the backing track and the sync points in the order of the API's MIDI generation. */
    public reload(): void {
        this.player.loadMidiFile(this.midi!);
        this.player.loadBackingTrack(this.score!);
        this.player.updateSyncPoints(SeekAxesTestMap.syncPoints());
    }

    /** The synthesizer playing the song, once created. */
    public get renderer(): InProcessSynthOutput | null {
        return this.outputs.outputs.length > 0 ? this.outputs.last : null;
    }

    public get seekTimes(): number[] {
        return this._media !== null ? this._media.seekTimes : this._handler!.seekTimes;
    }

    public get mediaPlays(): number {
        return this._media !== null ? this._media.plays : this._handler!.plays;
    }

    public get mediaPauses(): number {
        return this._media !== null ? this._media.pauses : this._handler!.pauses;
    }

    public get mediaTime(): number {
        return this._media !== null ? this._media.time : this._handler!.time;
    }

    public reportMedia(time: number): void {
        if (this._media !== null) {
            this._media.report(time);
        } else {
            this._handler!.report(time);
        }
    }

    public advanceMedia(ms: number): void {
        this.outputs.time.advance(ms);
        this.reportMedia(this.mediaTime + ms);
    }

    public switchMedia(enabled: boolean): void {
        this.isMediaEnabled = enabled;
        this.player.isMediaEnabled = enabled;
    }
}

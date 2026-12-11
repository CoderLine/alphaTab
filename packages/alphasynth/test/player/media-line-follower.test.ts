import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import { MediaClock } from '@coderline/alphasynth/player/MediaClock';
import { MediaLineAction, MediaLineFollower } from '@coderline/alphasynth/player/MediaLineFollower';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import { describe, expect, it } from 'vitest';

/**
 * A deterministic random source (Park-Miller), exact in doubles on every platform.
 *
 * @internal
 */
class FollowerSimRandom {
    private _state: number;

    public constructor(seed: number) {
        this._state = seed;
    }

    /** A value in [0, 1). */
    public next(): number {
        this._state = (this._state * 16807) % 2147483647;
        return (this._state - 1) / 2147483646;
    }
}

/**
 * One scenario of the playback-sync model: a media reporting its time, a device playing the
 * synthesizer's audio, both on their own clocks.
 *
 * @internal
 */
class FollowerSimCase {
    /** Clock milliseconds simulated. */
    public durationMs: number = 30000;
    /** Errors are measured from this clock time on. */
    public settleMs: number = 5000;
    /** Interval of the media's time reports. */
    public intervalMs: number = 50;
    /** Largest delivery delay of a report; uniformly distributed. */
    public jitterMs: number = 10;
    /** Reports show the media time floored to multiples of this (0: exact). */
    public staircaseMs: number = 0;
    /** The speed requested from the media. */
    public speed: number = 1;
    /** The rate the media actually plays at. */
    public mediaRate: number = 1;
    /** Relative deviation of the media's clock. */
    public mediaDrift: number = 0;
    /** Relative deviation of the device's clock. */
    public deviceDrift: number = 0;
    /** The media stands still from {@link stallAt} for {@link stallMs} (0: never). */
    public stallAt: number = 0;
    public stallMs: number = 0;
    /** The media jumps to {@link seekTo} at {@link seekAt} (0: never). */
    public seekAt: number = 0;
    public seekTo: number = 0;
    /** The requested speed and the media's rate change to {@link speedChangeTo} at {@link speedChangeAt} (0: never). */
    public speedChangeAt: number = 0;
    public speedChangeTo: number = 1;
    /** The media plays on at its old rate for this many milliseconds after the speed change. */
    public speedLagMs: number = 0;
    /** Errors within this many milliseconds after a stall, seek or speed change are not measured. */
    public excludeMs: number = 1500;
    /** Song milliseconds per media millisecond, through two sync points (1: no sync points). */
    public songPerMedia: number = 1;
    /** The media stands still after play until this clock time, then plays at its rate. */
    public startDelayMs: number = 0;
    /** Moments of the media's first reports after play; the regular reports follow one interval after the last. */
    public startMoments: Array<number> = [];
    /** The media times of {@link startMoments}. */
    public startValues: Array<number> = [];
}

/**
 * What a {@link FollowerSimulation} measured.
 *
 * @internal
 */
class FollowerSimResult {
    /** RMS and maximum of the audible song time minus the song time of the media, in media ms. */
    public rmsMs: number = 0;
    public maxMs: number = 0;
    /** Largest absolute correction applied to a block. */
    public maxCorrection: number = 0;
    public starts: number = 0;
    public restarts: number = 0;
    public waits: number = 0;
    /** Clock time of the last wait. */
    public lastWaitMs: number = 0;
    /** The song time of the restart at the speed change minus the song time of the media heard after the latency, in ms. */
    public speedChangeJumpMs: number = 0;
    /** Starts during the speed change. */
    public speedChangeStarts: number = 0;
}

/**
 * Simulates a renderer following a media line, as the playback sync design's model does
 * (`out/I7-SYNC-DESIGN/sync-model.sim.mjs`): 48 kHz in blocks of 128 frames, a target buffer of
 * 500 ms, 40 ms of output latency and position reports in steps of 1024 frames. The media's
 * reports go through a {@link MediaClock}; its line is published at every report and at a
 * 50 ms tick, as the timeline does. The audible error compares the song time the listener hears
 * with the song time of the true media position at the same moment.
 *
 * @internal
 */
class FollowerSimulation {
    public static readonly sampleRate: number = 48000;
    public static readonly block: number = 128;
    public static readonly bufferMs: number = 500;
    public static readonly latencyMs: number = 40;
    public static readonly reportFrames: number = 1024;

    public static run(sc: FollowerSimCase): FollowerSimResult {
        const sr = FollowerSimulation.sampleRate;
        const block = FollowerSimulation.block;
        const dt = (block / sr) * 1000;
        const lagSteps = Math.round(FollowerSimulation.latencyMs / dt);
        const rng = new FollowerSimRandom(7);
        const clock = new MediaClock();
        clock.setSpeed(sc.speed, 0);
        clock.play(0);

        const sequencer = new MidiSequencer();
        sequencer.load(
            {
                format: 0,
                ticksPerBeat: 960,
                tempoMap: [{ ticks: 0, microsecondsPerBeat: 500000 }],
                timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
                events: [],
                durationTicks: 1920 * 200,
                portCount: 1
            },
            sr
        );
        if (sc.songPerMedia !== 1) {
            sequencer.setSyncPoints([
                FollowerSimulation._syncPoint(0, 0, 0),
                FollowerSimulation._syncPoint(100000, 100000 * sc.songPerMedia, 1920 * 100 * sc.songPerMedia)
            ]);
            sequencer.setBackingTrackDurationMs(200000);
        }
        sequencer.play();

        const follower = new MediaLineFollower(sr);
        follower.outputLatencyMs = FollowerSimulation.latencyMs;
        follower.setLine(clock.line(0));

        // rendered blocks not yet played: song start and song length of each
        const queueStart: Array<number> = [];
        const queueLength: Array<number> = [];
        let consumed = 0;
        let generated = 0;
        let playing = false;
        const heard: Array<number> = [];

        const pendingAt: Array<number> = [];
        const pendingValue: Array<number> = [];
        let media = 0;
        let mediaRate = sc.mediaRate * (1 + sc.mediaDrift);
        const scripted = sc.startMoments.length;
        let scriptedIndex = 0;
        let nextReport = scripted > 0 ? sc.startMoments[scripted - 1] + sc.intervalMs : 0;
        let nextTick = 0;
        let speedChanged = false;
        let rateChanged = false;
        let seeked = false;

        const result = new FollowerSimResult();
        let squares = 0;
        let count = 0;
        let startsBeforeChange = -1;

        let step = 0;
        for (let t = 0; t < sc.durationMs; t += dt) {
            // the true media
            const stalled = sc.stallMs > 0 && t >= sc.stallAt && t < sc.stallAt + sc.stallMs;
            if (sc.speedChangeAt > 0 && !speedChanged && t >= sc.speedChangeAt) {
                speedChanged = true;
                startsBeforeChange = follower.starts;
                clock.setSpeed(sc.speedChangeTo, t);
                follower.setLine(clock.line(t));
            }
            if (speedChanged && !rateChanged && t >= sc.speedChangeAt + sc.speedLagMs) {
                rateChanged = true;
                mediaRate = sc.speedChangeTo * (1 + sc.mediaDrift);
            }
            if (!stalled) {
                media += mediaRate * Math.min(dt, Math.max(0, t + dt - sc.startDelayMs));
            }
            if (sc.seekAt > 0 && !seeked && t >= sc.seekAt) {
                seeked = true;
                media = sc.seekTo;
            }
            // reports, delivered after a random delay
            while (scriptedIndex < scripted && sc.startMoments[scriptedIndex] <= t) {
                pendingAt.push(t);
                pendingValue.push(sc.startValues[scriptedIndex]);
                scriptedIndex++;
            }
            if (t >= nextReport) {
                const value = sc.staircaseMs > 0 ? Math.floor(media / sc.staircaseMs) * sc.staircaseMs : media;
                pendingAt.push(t + rng.next() * sc.jitterMs);
                pendingValue.push(value);
                nextReport += sc.intervalMs;
            }
            while (pendingAt.length > 0 && pendingAt[0] <= t) {
                pendingAt.shift();
                clock.observe(pendingValue.shift()!, t);
                follower.setLine(clock.line(t));
            }
            if (t >= nextTick) {
                follower.setLine(clock.line(t));
                nextTick += 50;
            }

            // the device plays what is buffered at its own rate
            if (playing && generated > 0) {
                consumed += block * (1 + sc.deviceDrift);
                if (consumed > generated) {
                    consumed = generated;
                }
                const index = Math.min(Math.floor(consumed / block), queueStart.length - 1);
                const frac = consumed / block - Math.floor(consumed / block);
                heard.push(queueStart[index] + frac * queueLength[index]);
            } else {
                heard.push(Number.NaN);
            }

            // the renderer fills the buffer
            while ((generated - consumed) / sr < FollowerSimulation.bufferMs / 1000) {
                const reported =
                    Math.floor(consumed / FollowerSimulation.reportFrames) * FollowerSimulation.reportFrames;
                follower.nowMs = t;
                let action = follower.next(generated - reported, block, sequencer);
                if (action === MediaLineAction.Restart) {
                    if (rateChanged && startsBeforeChange >= 0 && follower.starts === startsBeforeChange + 1) {
                        // the media the listener hears after the output latency
                        const heardMedia = media + mediaRate * FollowerSimulation.latencyMs;
                        result.speedChangeJumpMs = follower.restartSongMs - heardMedia * sc.songPerMedia;
                    }
                    queueStart.splice(0, queueStart.length);
                    queueLength.splice(0, queueLength.length);
                    consumed = 0;
                    generated = 0;
                    const converter = sequencer.converter!;
                    sequencer.seek(converter.samplesToTicks(Math.round((follower.restartSongMs / 1000) * sr)));
                    action = follower.next(0, block, sequencer);
                }
                if (action !== MediaLineAction.Render) {
                    if (playing) {
                        result.waits++;
                        result.lastWaitMs = t;
                    }
                    playing = false;
                    queueStart.splice(0, queueStart.length);
                    queueLength.splice(0, queueLength.length);
                    consumed = 0;
                    generated = 0;
                    break;
                }
                playing = true;
                result.maxCorrection = Math.max(result.maxCorrection, Math.abs(follower.correction));
                const before = (sequencer.currentSample / sr) * 1000;
                sequencer.setPlaybackSpeed(follower.speed);
                sequencer.advance(null, block);
                queueStart.push(before);
                queueLength.push((sequencer.currentSample / sr) * 1000 - before);
                generated += block;
            }

            // what the listener hears now left the device the output latency ago
            const audible = FollowerSimulation._audible(heard, step, lagSteps);
            const excluded =
                FollowerSimulation._near(t, sc.stallAt, sc.stallMs + sc.excludeMs, sc.stallMs > 0) ||
                FollowerSimulation._near(t, sc.seekAt, sc.excludeMs, sc.seekAt > 0) ||
                FollowerSimulation._near(t, sc.speedChangeAt, sc.excludeMs, sc.speedChangeAt > 0);
            if (t > sc.settleMs && !stalled && !excluded && !Number.isNaN(audible)) {
                const e = (audible - media * sc.songPerMedia) / sc.songPerMedia;
                squares += e * e;
                count++;
                result.maxMs = Math.max(result.maxMs, Math.abs(e));
            }
            step++;
        }
        result.rmsMs = Math.sqrt(squares / Math.max(1, count));
        result.starts = follower.starts;
        result.restarts = follower.restarts;
        if (startsBeforeChange >= 0) {
            result.speedChangeStarts = follower.starts - startsBeforeChange;
        }
        return result;
    }

    /** The song time the device played `lagSteps` steps before step `step`. */
    private static _audible(heard: Array<number>, step: number, lagSteps: number): number {
        const index = step - lagSteps;
        return index >= 0 && index < heard.length ? heard[index] : Number.NaN;
    }

    private static _near(t: number, from: number, ms: number, active: boolean): boolean {
        return active && t >= from && t < from + ms;
    }

    private static _syncPoint(syncTime: number, synthTime: number, synthTick: number): BackingTrackSyncPoint {
        return {
            synthTick: synthTick,
            synthTime: synthTime,
            synthBpm: 120,
            syncTime: syncTime,
            syncBpm: 120,
            masterBarIndex: 0,
            masterBarOccurence: 0
        };
    }
}

describe('MediaLineFollowerTests', () => {
    function expectInSync(result: FollowerSimResult) {
        expect(result.rmsMs).toBeLessThanOrEqual(6);
        expect(result.maxMs).toBeLessThan(20);
        expect(result.maxCorrection).toBeLessThanOrEqual(MediaLineFollower.MaxCorrection);
    }

    function steady(intervalMs: number): FollowerSimCase {
        const sc = new FollowerSimCase();
        sc.intervalMs = intervalMs;
        return sc;
    }

    it('steady-playback-with-50-ms-updates-stays-in-sync', () => {
        const result = FollowerSimulation.run(steady(50));
        expectInSync(result);
        expect(result.starts).toBe(1);
        expect(result.restarts).toBe(0);
    });

    it('steady-playback-with-250-ms-updates-stays-in-sync', () => {
        const result = FollowerSimulation.run(steady(250));
        expectInSync(result);
        expect(result.starts).toBe(1);
        expect(result.restarts).toBe(0);
    });

    it('steady-playback-with-500-ms-updates-stays-in-sync', () => {
        const result = FollowerSimulation.run(steady(500));
        expectInSync(result);
        // until the media clock has seen two 500 ms intervals, the media counts as moving for 250 ms only
        expect(result.lastWaitMs).toBeLessThan(1500);
        expect(result.restarts).toBe(0);
    });

    it('a-50-ms-poll-of-a-250-ms-staircase-stays-in-sync', () => {
        const sc = steady(50);
        sc.staircaseMs = 250;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.restarts).toBe(0);
    });

    it('30-ms-delivery-jitter-stays-in-sync', () => {
        const sc = steady(50);
        sc.jitterMs = 30;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.restarts).toBe(0);
    });

    it('media-and-device-clocks-100-ppm-apart-stay-in-sync', () => {
        const sc = steady(250);
        sc.mediaDrift = 1e-4;
        sc.deviceDrift = -1e-4;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.restarts).toBe(0);
    });

    it('a-device-half-a-percent-slow-stays-in-sync', () => {
        const sc = steady(250);
        sc.deviceDrift = -5e-3;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.restarts).toBe(0);
    });

    it('sync-points-set-the-block-tempo', () => {
        const sc = steady(50);
        sc.songPerMedia = 2;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.restarts).toBe(0);
    });

    it('a-media-ignoring-the-requested-speed-is-followed-with-at-most-one-restart', () => {
        const sc = steady(50);
        sc.speed = 0.5;
        sc.mediaRate = 1;
        sc.settleMs = 3000;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.restarts).toBeLessThanOrEqual(1);
    });

    it('a-speed-change-restarts-once-at-the-same-song-position', () => {
        const sc = steady(50);
        sc.speedChangeAt = 15000;
        sc.speedChangeTo = 0.75;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.speedChangeStarts).toBe(1);
        expect(result.restarts).toBe(0);
        // the restart continues where the listener is: the buffered audio of the old tempo is dropped
        expect(Math.abs(result.speedChangeJumpMs)).toBeLessThan(20);
    });

    it('a-media-seek-restarts-in-sync-once-the-media-moves', () => {
        const sc = steady(50);
        sc.seekAt = 15000;
        sc.seekTo = 25000;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.starts).toBe(2);
        expect(result.restarts).toBe(0);
    });

    it('a-stall-waits-and-restarts-in-sync-once-the-media-moves', () => {
        const sc = steady(50);
        sc.stallAt = 15000;
        sc.stallMs = 400;
        const result = FollowerSimulation.run(sc);
        expectInSync(result);
        expect(result.waits).toBe(1);
        expect(result.starts).toBe(2);
    });

    it('a-media-starting-its-output-restarts-at-most-once', () => {
        const sc = steady(50);
        // an audio element in headless Chromium after play (recorded): 17.5 ms in the first 100 ms,
        // then standing still until it plays from 167 ms on
        sc.startMoments = [50.9, 100.7, 200.6, 250.7, 260.5, 300.7];
        sc.startValues = [7.8, 17.5, 46.9, 84.2, 95.8, 128.2];
        sc.startDelayMs = 167.35;
        sc.settleMs = 1000;
        const result = FollowerSimulation.run(sc);
        expect(result.restarts).toBeLessThanOrEqual(1);
        expect(result.starts).toBe(1);
        expectInSync(result);
    });

    it('a-media-creeping-at-half-its-rate-after-play-starts-without-restarts', () => {
        const sc = steady(50);
        // an audio element in headless Chromium after a seek (recorded): 4 ms within 8 ms, then
        // 16.5 ms in 200 ms, playing from 147 ms on
        sc.startMoments = [7.7, 51.8, 107.5, 151.9, 207.6];
        sc.startValues = [4, 5.8, 20.2, 20.5, 53.8];
        sc.startDelayMs = 147.4;
        sc.settleMs = 1000;
        const result = FollowerSimulation.run(sc);
        expect(result.restarts).toBe(0);
        expect(result.starts).toBe(1);
        expectInSync(result);
    });

    it('a-media-playing-on-at-its-old-rate-after-a-speed-change-is-in-sync-after-half-a-second', () => {
        const from = [0.75, 1];
        const to = [1, 0.75];
        for (let i = 0; i < from.length; i++) {
            const sc = steady(50);
            sc.speed = from[i];
            sc.mediaRate = from[i];
            sc.speedChangeAt = 15000;
            sc.speedChangeTo = to[i];
            // an audio element in headless Chromium plays on at the old rate for 150 to 250 ms (recorded)
            sc.speedLagMs = 200;
            sc.excludeMs = 500;
            const result = FollowerSimulation.run(sc);
            expect(result.restarts).toBe(0);
            // the speed change, and a new line where the media settled away from it
            expect(result.speedChangeStarts).toBeLessThanOrEqual(2);
            expect(result.maxMs).toBeLessThan(30);
            expect(result.rmsMs).toBeLessThanOrEqual(6);
        }
    });

    it('a-paused-line-waits', () => {
        const sequencer = new MidiSequencer();
        const follower = new MediaLineFollower(48000);
        expect(follower.next(0, 128, sequencer)).toBe(MediaLineAction.Wait);
        follower.setLine({ lineId: 1, mediaTimeMs: 1000, observedAtMs: 0, rate: 1, moving: true, playing: false });
        follower.nowMs = 10;
        expect(follower.next(0, 128, sequencer)).toBe(MediaLineAction.Wait);
        follower.setLine({ lineId: 1, mediaTimeMs: 1000, observedAtMs: 0, rate: 1, moving: false, playing: true });
        expect(follower.next(0, 128, sequencer)).toBe(MediaLineAction.Wait);
        follower.outputLatencyMs = 40;
        follower.setLine({ lineId: 1, mediaTimeMs: 1000, observedAtMs: 0, rate: 1, moving: true, playing: true });
        expect(follower.next(0, 128, sequencer)).toBe(MediaLineAction.Restart);
        // heard after the latency: 1000 + (10 + 40) ms of media
        expect(follower.restartSongMs).toBeCloseTo(1050, 6);
    });

    it('the-head-holds-while-the-media-plays-before-the-song-start', () => {
        // the song starts 400 ms into the media; 128 frames at 48 kHz are 8/3 ms
        const sequencer = new MidiSequencer();
        sequencer.load(
            {
                format: 0,
                ticksPerBeat: 960,
                tempoMap: [{ ticks: 0, microsecondsPerBeat: 500000 }],
                timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
                events: [],
                durationTicks: 1920 * 4,
                portCount: 1
            },
            48000
        );
        const first: BackingTrackSyncPoint = {
            synthTick: 0,
            synthTime: 0,
            synthBpm: 120,
            syncTime: 400,
            syncBpm: 120,
            masterBarIndex: 0,
            masterBarOccurence: 0
        };
        const second: BackingTrackSyncPoint = {
            synthTick: 1920,
            synthTime: 1000,
            synthBpm: 120,
            syncTime: 1400,
            syncBpm: 120,
            masterBarIndex: 1,
            masterBarOccurence: 0
        };
        sequencer.setSyncPoints([first, second]);
        sequencer.play();
        const follower = new MediaLineFollower(48000);
        follower.setLine({ lineId: 1, mediaTimeMs: 96, observedAtMs: 0, rate: 1, moving: true, playing: true });
        expect(follower.next(0, 128, sequencer)).toBe(MediaLineAction.Restart);
        expect(follower.restartSongMs).toBe(0);
        // the blocks heard from media 96 ms to 400 ms hold the head; the next starts the song
        for (let block = 0; block < 114; block++) {
            expect(follower.next(block * 128, 128, sequencer)).toBe(MediaLineAction.Hold);
            expect(follower.speed).toBe(0);
        }
        expect(follower.next(114 * 128, 128, sequencer)).toBe(MediaLineAction.Render);
        expect(follower.speed).toBeCloseTo(1, 6);
        expect(follower.restarts).toBe(0);
    });
});

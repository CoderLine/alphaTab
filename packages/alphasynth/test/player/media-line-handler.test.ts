import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * A handler following a media line on a scripted sink, with a clock that moves only when the
 * test plays audio. The song: quarter notes every 500 ms (960 ticks per beat at 120 BPM), each
 * 250 ms long, for 8 s.
 *
 * @internal
 */
class MediaLineHandlerHarness implements SynthWorkerOutput, ISynthClock {
    public static readonly sampleRate: number = 44100;
    public readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    public readonly sink: ScriptedAudioSink;
    public readonly messages: Array<AlphaSynthWorkerMessage> = [];
    public moment: number = 1000;
    /** The largest absolute sample played since {@link resetPeak}. */
    public peak: number = 0;
    private readonly _tasks: Array<() => void> = [];
    private readonly _block: Float32Array = new Float32Array(441 * 2);

    public constructor(notes: boolean, withClock: boolean) {
        const sr = MediaLineHandlerHarness.sampleRate;
        this.sink = new ScriptedAudioSink(Math.floor((0.5 * sr) / 128) * 128, 0, true);
        this.handler.init(this.sink, sr, this);
        this.sink.attach(this.handler, this);
        if (withClock) {
            this.handler.clock = this;
        }
        this.send({ cmd: 'alphasynth.loadBank', buffer: TestData.loadArrayBuffer('test-data/core/sonivox.sf2') });
        const events: Array<MidiEvent> = [];
        if (notes) {
            for (let b = 0; b < 16; b++) {
                const tick: number = b * 960;
                events.push({ ticks: tick, type: 'noteOn', channel: 0, key: 60, velocity: 100 });
                events.push({ ticks: tick + 480, type: 'noteOff', channel: 0, key: 60 });
            }
        }
        this.send({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 500000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 960,
            durationTicks: 16 * 960
        });
        this.messages.splice(0, this.messages.length);
    }

    public now(): number {
        return this.moment;
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }

    public scheduleMicrotask(callback: () => void): void {
        this._tasks.push(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._tasks.push(callback);
    }

    public send(msg: AlphaSynthWorkerMessage): void {
        this.handler.handleMessage(msg);
        this.runAll();
    }

    public runAll(): void {
        let guard = 0;
        while (this._tasks.length > 0 && guard < 100000) {
            this._tasks.shift()!();
            guard++;
        }
    }

    /** Sends a line anchored now at `mediaTimeMs` with rate 1. */
    public line(lineId: number, mediaTimeMs: number, playing: boolean, moving: boolean): void {
        this.send({
            cmd: 'alphasynth.mediaLine',
            line: {
                lineId: lineId,
                mediaTimeMs: mediaTimeMs,
                observedAtMs: this.moment,
                rate: 1,
                moving: moving,
                playing: playing
            }
        });
    }

    /** Plays `ms` milliseconds of audio in steps of 10 ms, the clock moving with it. */
    public play(ms: number): void {
        for (let done = 0; done < ms; done += 10) {
            this.moment += 10;
            this.runAll();
            this.sink.consume(441, this._block);
            for (let i = 0; i < this._block.length; i++) {
                const a = Math.abs(this._block[i]);
                if (a > this.peak) {
                    this.peak = a;
                }
            }
            this.runAll();
        }
    }

    public resetPeak(): void {
        this.peak = 0;
    }

    public count(cmd: string): number {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }

    /** The `isPlaying` values of the `stateChanged` messages, in order. */
    public states(): Array<boolean> {
        const states: Array<boolean> = [];
        for (const m of this.messages) {
            if (m.cmd === 'alphasynth.stateChanged') {
                states.push(m.isPlaying);
            }
        }
        return states;
    }

    public expectNoReports(): void {
        expect(this.count('alphasynth.positionUpdate')).toBe(0);
        expect(this.count('alphasynth.midiEventsPlayed')).toBe(0);
        expect(this.count('alphasynth.finished')).toBe(0);
        expect(this.count('alphasynth.externalSeek')).toBe(0);
        expect(this.count('alphasynth.countInFinished')).toBe(0);
    }

    public followMedia(): void {
        this.send({ cmd: 'alphasynth.setPlaybackMode', mode: PlaybackMode.ExternalClockMixed });
    }
}

describe('MediaLineHandlerTests', () => {
    it('a-moving-line-plays-the-song-and-reports-only-its-state', () => {
        const h = new MediaLineHandlerHarness(true, true);
        const mask = new Int32Array(32);
        mask.fill(1);
        h.send({ cmd: 'alphasynth.setMidiEventsFilter', mask: mask });
        h.send({ cmd: 'alphasynth.setCountIn', volume: 1 });
        h.followMedia();
        h.line(1, 0, true, true);
        h.play(3000);
        expect(h.peak).toBeGreaterThan(0.01);
        expect(h.handler.mediaLineFollower.starts).toBe(1);
        expect(h.handler.mediaLineFollower.restarts).toBe(0);
        // the render head follows the line: 3 s of media in 3 s
        expect(Math.abs(h.handler.mediaLineFollower.errorMs)).toBeLessThan(15);
        expect(h.states()).toEqual([true]);
        h.expectNoReports();
    });

    it('the-metronome-is-heard-and-the-count-in-skipped', () => {
        const h = new MediaLineHandlerHarness(false, true);
        h.send({ cmd: 'alphasynth.setCountIn', volume: 1 });
        h.followMedia();
        h.line(1, 0, true, true);
        h.play(1500);
        expect(h.peak).toBe(0);

        const m = new MediaLineHandlerHarness(false, true);
        m.send({ cmd: 'alphasynth.setMetronome', volume: 1 });
        m.followMedia();
        m.line(1, 0, true, true);
        m.play(1500);
        expect(m.peak).toBeGreaterThan(0.01);
        m.expectNoReports();
    });

    it('a-new-line-drops-the-buffer-and-restarts-at-its-position', () => {
        const h = new MediaLineHandlerHarness(true, true);
        h.followMedia();
        h.line(1, 0, true, true);
        h.play(1000);
        const flushes = h.sink.flushFades.length;
        h.line(2, 5000, true, true);
        expect(h.sink.flushFades.length).toBe(flushes + 1);
        // a 3 ms fade of what is heard
        expect(h.sink.flushFades[flushes]).toBe(132);
        expect(h.handler.mediaLineFollower.starts).toBe(2);
        expect(h.handler.mediaLineFollower.restartSongMs).toBeCloseTo(5000, 6);
        h.play(1000);
        expect(h.handler.mediaLineFollower.restarts).toBe(0);
        expect(h.states()).toEqual([true]);
        h.expectNoReports();
    });

    it('the-output-latency-moves-the-rendered-position', () => {
        const h = new MediaLineHandlerHarness(true, true);
        h.send({ cmd: 'alphasynth.setOutputLatency', latencyMs: 40 });
        h.followMedia();
        h.line(1, 2000, true, true);
        // the first block is heard 40 ms from now
        expect(h.handler.mediaLineFollower.restartSongMs).toBeCloseTo(2040, 6);
    });

    it('notes-begun-shortly-before-a-restart-sound-from-where-they-are', () => {
        const h = new MediaLineHandlerHarness(true, true);
        h.followMedia();
        // the note at 1000 ms lasts until 1250 ms; the next one starts at 1500 ms
        h.line(1, 1100, true, true);
        h.play(100);
        expect(h.peak).toBeGreaterThan(0.01);
    });

    it('a-paused-line-fades-out-and-waits', () => {
        const h = new MediaLineHandlerHarness(true, true);
        h.followMedia();
        h.line(1, 0, true, true);
        h.play(1000);
        const flushes = h.sink.flushFades.length;
        h.line(1, 1000, false, false);
        // the 80 ms fade of a pause
        expect(h.sink.flushFades.length).toBe(flushes + 1);
        expect(h.sink.flushFades[flushes]).toBe(3528);
        expect(h.states()).toEqual([true, false]);
        h.play(200);
        h.resetPeak();
        h.play(500);
        expect(h.peak).toBe(0);
        h.expectNoReports();
    });

    it('a-line-standing-still-fades-out-and-stays-playing', () => {
        const h = new MediaLineHandlerHarness(true, true);
        h.followMedia();
        h.line(1, 0, true, true);
        h.play(1000);
        h.line(1, 1000, true, false);
        h.play(200);
        h.resetPeak();
        h.play(300);
        expect(h.peak).toBe(0);
        expect(h.states()).toEqual([true]);
        // moving again restarts at the line's position
        h.line(1, 1500, true, true);
        expect(h.handler.mediaLineFollower.starts).toBe(2);
        expect(h.handler.mediaLineFollower.restartSongMs).toBeCloseTo(1500, 6);
    });

    it('the-song-end-reports-no-finish', () => {
        const h = new MediaLineHandlerHarness(true, true);
        h.followMedia();
        h.line(1, 7000, true, true);
        h.play(3000);
        expect(h.handler.mediaLineFollower.restarts).toBe(0);
        expect(h.states()).toEqual([true]);
        h.expectNoReports();
    });

    it('transport-messages-are-ignored-while-following', () => {
        const h = new MediaLineHandlerHarness(true, true);
        h.followMedia();
        h.line(1, 0, true, true);
        h.play(500);
        h.send({ cmd: 'alphasynth.pause' });
        h.send({ cmd: 'alphasynth.seek', tick: 7680 });
        h.send({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2 });
        h.send({ cmd: 'alphasynth.setPlaybackRange', startTick: 960, endTick: 1920 });
        h.send({ cmd: 'alphasynth.play' });
        h.send({ cmd: 'alphasynth.stop' });
        h.play(500);
        expect(h.handler.mediaLineFollower.starts).toBe(1);
        expect(h.handler.mediaLineFollower.restarts).toBe(0);
        expect(Math.abs(h.handler.mediaLineFollower.errorMs)).toBeLessThan(15);
        expect(h.states()).toEqual([true]);
        expect(h.count('alphasynth.playbackRangeChanged')).toBe(0);
        h.expectNoReports();
    });

    it('without-a-clock-nothing-is-rendered', () => {
        const h = new MediaLineHandlerHarness(true, false);
        h.followMedia();
        h.line(1, 0, true, true);
        h.play(500);
        expect(h.peak).toBe(0);
        expect(h.sink.queuedFrames).toBe(0);
    });

    it('synthesized-playback-is-restored-when-the-mode-switches-back', () => {
        const h = new MediaLineHandlerHarness(true, true);
        h.followMedia();
        h.line(1, 0, true, true);
        h.play(500);
        h.send({ cmd: 'alphasynth.setPlaybackMode', mode: PlaybackMode.Synthesized });
        expect(h.states()).toEqual([true, false]);
        h.messages.splice(0, h.messages.length);
        h.send({ cmd: 'alphasynth.play' });
        h.play(500);
        expect(h.count('alphasynth.positionUpdate')).toBeGreaterThan(0);
        expect(h.handler.playbackMode).toBe(PlaybackMode.Synthesized);
    });
});

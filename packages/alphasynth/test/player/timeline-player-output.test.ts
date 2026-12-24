import type { PlayerStateChangedEventArgs } from '@coderline/alphasynth/player/events/PlayerStateChangedEventArgs';
import type { ISynthRendererOutput } from '@coderline/alphasynth/player/ISynthRendererOutput';
import type { ITickingClock } from '@coderline/alphasynth/player/ITickingClock';
import { MediaClockInput } from '@coderline/alphasynth/player/MediaClockInput';
import { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlayedFramesClockInput } from '@coderline/alphasynth/player/PlayedFramesClockInput';
import { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
import { PlayerState } from '@coderline/alphasynth/player/PlayerState';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { PlaybackPosition } from '@coderline/alphasynth/player/SynthPlayer';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import { WallClockInput } from '@coderline/alphasynth/player/WallClockInput';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * A renderer in the calling thread: a {@link SynthWorkerHandler} on a scripted sink that starts
 * (and reports `ready`) only when the test calls {@link start}; messages arriving earlier wait.
 * The handler's microtasks and timeouts run when the test drains them, so its replies arrive
 * after the call that caused them returned, as from a worker.
 *
 * @internal
 */
class TimelineHostTestRenderer implements ISynthRendererOutput, SynthWorkerOutput {
    public readonly sampleRate: number;
    public onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    public readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    public readonly sink: ScriptedAudioSink;
    public readonly received: Array<string> = [];
    public destroyed: boolean = false;
    private _started: boolean = false;
    private readonly _waiting: Array<AlphaSynthWorkerMessage> = [];
    private readonly _pending: Array<() => void> = [];
    private readonly _replies: Array<AlphaSynthWorkerMessage> = [];

    public constructor(sampleRate: number) {
        this.sampleRate = sampleRate;
        this.sink = ScriptedAudioSink.forMilliseconds(500, sampleRate);
    }

    public start(): void {
        this._started = true;
        this.handler.init(this.sink, this.sampleRate, this);
        this.sink.attach(this.handler, this);
        while (this._waiting.length > 0) {
            this.handler.handleMessage(this._waiting.shift()!);
        }
        this.deliver();
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.received.push(msg.cmd);
        if (this._started) {
            this.handler.handleMessage(msg);
        } else {
            this._waiting.push(msg);
        }
    }

    public activate(): void {}

    public async enumerateOutputDevices(): Promise<Array<SynthOutputDevice>> {
        const none: Array<SynthOutputDevice> = [];
        return none;
    }

    public async setOutputDevice(_device: SynthOutputDevice | null): Promise<void> {}

    public async getOutputDevice(): Promise<SynthOutputDevice | null> {
        return null;
    }

    public destroy(): void {
        this.destroyed = true;
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        this._replies.push(msg);
    }

    public scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }

    /** Runs the handler's scheduled work and delivers its replies, until nothing is left. */
    public deliver(): void {
        let iterations = 0;
        while ((this._pending.length > 0 || this._replies.length > 0) && iterations < 10000) {
            iterations++;
            if (this._replies.length > 0) {
                const reply = this._replies.shift()!;
                const onMessage = this.onMessage;
                if (onMessage !== null) {
                    onMessage(reply);
                }
            } else {
                this._pending.shift()!();
            }
        }
    }

    /** The replies the handler sent that were not delivered yet. */
    public get undelivered(): Array<AlphaSynthWorkerMessage> {
        return this._replies;
    }

    /** Lets the consumer play `frames` in 128-frame quanta without delivering the handler's replies. */
    public playUndelivered(frames: number): void {
        for (let done = 0; done < frames; done += 128) {
            let iterations = 0;
            while (this._pending.length > 0 && iterations < 10000) {
                iterations++;
                this._pending.shift()!();
            }
            this.sink.consume(128, null);
        }
        while (this._pending.length > 0) {
            this._pending.shift()!();
        }
    }

    /** Reports an output latency to the host, as an output counting frames before they are heard does. */
    public reportLatency(latencyMs: number): void {
        const onMessage = this.onMessage;
        if (onMessage !== null) {
            onMessage({ cmd: 'alphasynth.setOutputLatency', latencyMs: latencyMs });
        }
    }

    /** Lets the consumer play `frames` in 128-frame quanta, delivering after each. */
    public play(frames: number): void {
        for (let done = 0; done < frames; done += 128) {
            this.deliver();
            this.sink.consume(128, null);
        }
        this.deliver();
    }
}

/**
 * A platform clock whose time the test moves; ticks due on the way run at their due time.
 *
 * @internal
 */
class TimelineHostTestClock implements ITickingClock {
    public time: number = 1000;
    private _onTick: (() => void) | null = null;
    private _interval: number = 0;
    private _nextTick: number = 0;

    public now(): number {
        return this.time;
    }

    public startTicking(intervalMs: number, onTick: () => void): void {
        this._interval = intervalMs;
        this._onTick = onTick;
        this._nextTick = this.time + intervalMs;
    }

    public stopTicking(): void {
        this._onTick = null;
    }

    public advance(ms: number): void {
        const target = this.time + ms;
        while (this._onTick !== null && this._nextTick <= target) {
            this.time = this._nextTick;
            this._nextTick += this._interval;
            this._onTick!();
        }
        this.time = target;
    }
}

/**
 * A {@link SynthPlayer} on a {@link TimelinePlayerOutput} with the renderer as clock.
 *
 * @internal
 */
class TimelineHostRig {
    public readonly renderer: TimelineHostTestRenderer;
    public readonly host: TimelinePlayerOutput;
    public readonly player: SynthPlayer = new SynthPlayer();
    public readonly positions: Array<PlaybackPosition> = [];
    public readonly states: Array<string> = [];
    public readonly noteTicks: Array<number> = [];
    public finished: number = 0;
    public ready: number = 0;
    public banks: number = 0;

    public readonly clock: TimelineHostTestClock | null;
    /** The clock moments of the finishes. */
    public readonly finishMoments: Array<number> = [];

    /**
     * @param withClock Whether the host gets a platform clock, as alphaTab's players do.
     * @param hostRate The sample rate given to the host; 0 for the renderer's.
     */
    public constructor(sampleRate: number, withClock: boolean = false, hostRate: number = 0) {
        const renderer = new TimelineHostTestRenderer(sampleRate);
        this.renderer = renderer;
        const clock = withClock ? new TimelineHostTestClock() : null;
        this.clock = clock;
        this.host = new TimelinePlayerOutput(false, hostRate > 0 ? hostRate : sampleRate, clock, () => renderer, true);
        this.player.ready.on(() => {
            this.ready++;
        });
        this.player.soundFontCountChanged.on((count: number) => {
            this.banks = count;
        });
        this.player.positionChanged.on((p: PlaybackPosition) => {
            this.positions.push(p);
        });
        this.player.stateChanged.on((e: PlayerStateChangedEventArgs) => {
            this.states.push(e.state === PlayerState.Playing ? 'playing' : e.stopped ? 'stopped' : 'paused');
        });
        this.player.playbackEnded.on(() => {
            this.finished++;
            this.finishMoments.push(this.clock !== null ? this.clock.time : 0);
        });
        this.player.midiEventsPlayed.on((events: Array<MidiEvent>) => {
            for (const ev of events) {
                if (ev.type === 'noteOn') {
                    this.noteTicks.push(ev.ticks);
                }
            }
        });
        this.player.connect(this.host);
        // the subscription replays the initial paused state
        this.states.splice(0, this.states.length);
    }

    /** A note-on every 4800 ticks, 1 tick = 1 sample at 48 kHz (48000 ticks per beat at 60 BPM). */
    public loadSong(durationTicks: number): void {
        const events: Array<MidiEvent> = [];
        for (let tick = 0; tick < durationTicks; tick += 4800) {
            const at: number = tick;
            events.push({ ticks: at, type: 'noteOn', channel: 0, key: 60, velocity: 100 });
        }
        this.player.loadMidi(
            events,
            [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            48000,
            durationTicks
        );
    }

    /**
     * Lets the consumer play `frames` in 128-frame quanta while the clock moves with them,
     * delivering the renderer's replies after each quantum.
     */
    public playFor(frames: number): void {
        const quantumMs = (128 / this.renderer.sampleRate) * 1000;
        for (let done = 0; done < frames; done += 128) {
            this.renderer.deliver();
            this.renderer.sink.consume(128, null);
            this.clock!.advance(quantumMs);
        }
        this.renderer.deliver();
    }

    /** The clock time in milliseconds since the start of the song's playback at `start`. */
    public elapsedSince(start: number): number {
        return this.clock!.time - start;
    }

    /** A rig with a platform clock and a sound font in the renderer, so its played frames move the timeline. */
    public static withSound(latencyMs: number): TimelineHostRig {
        const rig = new TimelineHostRig(48000, true);
        rig.renderer.start();
        rig.player.loadSoundFont(AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 }));
        rig.renderer.deliver();
        if (latencyMs > 0) {
            rig.renderer.reportLatency(latencyMs);
        }
        return rig;
    }

    public lastTick(): number {
        return this.positions.length > 0 ? this.positions[this.positions.length - 1].currentTick : -1;
    }
}

describe('TimelinePlayerOutput with the renderer as clock', () => {
    it('reports ready only when the renderer is ready, at the renderer sample rate', () => {
        const rig = new TimelineHostRig(48000, false, 44100);
        rig.loadSong(480000);
        rig.player.loadSoundFont(AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 }));
        expect(rig.ready).toBe(0);
        expect(rig.player.isMidiLoaded).toBe(false);
        expect(rig.host.sampleRate).toBe(48000);
        rig.renderer.start();
        expect(rig.ready).toBe(1);
        expect(rig.player.isMidiLoaded).toBe(true);
        expect(rig.banks).toBe(1);
        // the song loaded before the renderer was ready ends at 10 s: 480000 samples at 48 kHz
        const info = rig.player.loadedMidiInfo;
        expect(info !== null ? info.endTime : -1).toBeCloseTo(10000, 6);
        rig.player.play();
        rig.renderer.play(48000);
        // 1 tick = 1 sample at 48 kHz: one second of played frames is one beat of 48000 ticks
        expect(rig.lastTick()).toBeGreaterThan(48000 - 2400 - 128);
        expect(rig.lastTick()).toBeLessThanOrEqual(48000);
    });

    it('changes state and seeks before the call returns, ahead of the renderer replies', () => {
        const rig = new TimelineHostRig(48000);
        rig.renderer.start();
        rig.loadSong(480000);
        rig.renderer.deliver();
        rig.player.play();
        expect(rig.player.state).toBe(PlayerState.Playing);
        expect(rig.states).toEqual(['playing']);
        rig.player.seek(96000);
        expect(rig.player.tickPosition).toBe(96000);
        const seek = rig.positions[rig.positions.length - 1];
        expect(seek.isSeek).toBe(true);
        expect(seek.currentTime).toBeCloseTo(2000, 6);
        rig.renderer.play(4800);
        expect(rig.lastTick()).toBeGreaterThan(96000);
        expect(rig.lastTick()).toBeLessThanOrEqual(96000 + 4800);
        rig.player.pause();
        expect(rig.player.state).toBe(PlayerState.Paused);
    });

    it('moves positions and played events by the frames the output played', () => {
        const rig = new TimelineHostRig(48000);
        rig.renderer.start();
        rig.loadSong(480000);
        const mask = new Int32Array(MidiEventTypeCodes.Count);
        mask[MidiEventTypeCode.NoteOn] = 1;
        rig.player.setMidiEventsFilter(mask);
        rig.player.play();
        // played in 128-frame quanta: 24064 frames, past the end of the block of the note at 24000
        rig.renderer.play(24000);
        expect(rig.noteTicks).toEqual([0, 4800, 9600, 14400, 19200, 24000]);
        for (let i = 1; i < rig.positions.length; i++) {
            expect(rig.positions[i].currentTick).toBeGreaterThanOrEqual(rig.positions[i - 1].currentTick);
        }
        expect(rig.lastTick()).toBeGreaterThan(24000 - 2400 - 128);
    });

    it('finishes after the renderer played the end and stops at the start', () => {
        const rig = new TimelineHostRig(48000);
        rig.renderer.start();
        rig.loadSong(24000);
        rig.player.play();
        rig.renderer.play(48000);
        expect(rig.finished).toBe(1);
        expect(rig.states).toEqual(['playing', 'stopped']);
        expect(rig.player.tickPosition).toBe(0);
        expect(rig.renderer.received.indexOf('alphasynth.transport')).toBeGreaterThanOrEqual(0);
    });

    it('keeps playing from a seek made while the report of the renderer stopping on its own is under way', () => {
        const rig = new TimelineHostRig(48000);
        rig.renderer.start();
        rig.loadSong(24000);
        rig.player.play();
        rig.renderer.play(12000);
        // the renderer plays the end and its 80 ms ramp, reports the end and stops on its own;
        // the report has not reached the host
        rig.renderer.playUndelivered(24000);
        const ends = rig.renderer.undelivered.filter(
            (m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.played' && m.part === PlayedPart.End
        );
        expect(ends.length).toBe(1);
        expect(rig.finished).toBe(0);
        rig.player.seek(4800);
        expect(rig.player.tickPosition).toBe(4800);
        const from = rig.positions.length;
        // the seek follows a play command: the renderer starts again at the seek target, and the
        // end report of the older command is dropped
        rig.renderer.play(9600);
        expect(rig.finished).toBe(0);
        expect(rig.player.state).toBe(PlayerState.Playing);
        expect(rig.states).toEqual(['playing']);
        const ticks = rig.positions.slice(from).map((p: PlaybackPosition) => p.currentTick);
        expect(ticks.length).toBeGreaterThan(1);
        expect(ticks[ticks.length - 1]).toBeGreaterThan(4800 + 9600 - 2400 - 128);
        expect(ticks[ticks.length - 1]).toBeLessThanOrEqual(4800 + 9600 + 128);
        for (let i = 1; i < ticks.length; i++) {
            expect(ticks[i]).toBeGreaterThanOrEqual(ticks[i - 1]);
        }
    });

    it('reports the frames the output played, each once, from each transport command on', () => {
        const rig = new TimelineHostRig(48000);
        rig.renderer.start();
        rig.player.loadSoundFont(AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 }));
        rig.loadSong(96000);
        let total = 0;
        rig.host.onFramesPlayed = (frames: number) => {
            expect(frames).toBeGreaterThan(0);
            total += frames;
        };

        rig.player.play();
        rig.renderer.play(24064);
        // reports come with the note events and every 50 ms, so the last one is at most 2400 + 128 frames old
        const first = total;
        expect(first).toBeLessThanOrEqual(24064);
        expect(first).toBeGreaterThan(24064 - 2400 - 128);

        rig.player.pause();
        rig.renderer.play(4800);
        expect(total).toBe(first);

        rig.player.play();
        rig.renderer.play(4864);
        expect(total - first).toBeLessThanOrEqual(4864);
        expect(total - first).toBeGreaterThan(4864 - 2400 - 128);

        rig.player.seek(72000);
        const beforeEnd = total;
        rig.renderer.play(48000);
        expect(rig.finished).toBe(1);
        // the song from the seek on, plus the ramp that ends it
        expect(total - beforeEnd).toBeGreaterThanOrEqual(24000);
        expect(total - beforeEnd).toBeLessThan(24000 + 0.2 * 48000);
    });

    it('forwards sound-font replies and keeps transport messages from the renderer', () => {
        const rig = new TimelineHostRig(48000);
        rig.renderer.start();
        rig.player.loadSoundFont(AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 }));
        rig.renderer.deliver();
        expect(rig.banks).toBe(1);
        rig.loadSong(48000);
        rig.player.play();
        rig.player.pause();
        rig.player.stop();
        expect(rig.renderer.received.indexOf('alphasynth.play')).toBe(-1);
        expect(rig.renderer.received.indexOf('alphasynth.pause')).toBe(-1);
        expect(rig.renderer.received.indexOf('alphasynth.stop')).toBe(-1);
        // play, pause, stop: one command per transport change
        expect(rig.renderer.received.filter((c: string) => c === 'alphasynth.transport').length).toBe(3);
        rig.player.destroy();
        expect(rig.renderer.destroyed).toBe(true);
    });
});

describe('TimelinePlayerOutput with a renderer reporting an output latency', () => {
    // 1 tick = 1 sample at 48 kHz: 100 ms of latency are 4800 ticks

    it('reports the position of the frames heard', () => {
        const rig = TimelineHostRig.withSound(100);
        rig.loadSong(480000);
        rig.player.play();
        rig.playFor(48000);
        // played: about 48000 frames; heard: 4800 fewer, within one periodic report of 50 ms
        expect(rig.lastTick()).toBeGreaterThan(48000 - 4800 - 2400 - 256);
        expect(rig.lastTick()).toBeLessThanOrEqual(48000 - 4800 + 128);
    });

    it('reports the first position after play once the latency has passed', () => {
        const rig = TimelineHostRig.withSound(100);
        rig.loadSong(480000);
        const mask = new Int32Array(MidiEventTypeCodes.Count);
        mask[MidiEventTypeCode.NoteOn] = 1;
        rig.player.setMidiEventsFilter(mask);
        const start = rig.clock!.time;
        rig.player.play();
        // the start reports its position at once, as without a latency
        expect(rig.player.tickPosition).toBe(0);
        const from = rig.positions.length;
        rig.playFor(4800 - 256);
        expect(rig.positions.length).toBe(from);
        expect(rig.noteTicks.length).toBe(0);
        rig.playFor(4800);
        expect(rig.positions.length).toBeGreaterThan(from);
        expect(rig.noteTicks[0]).toBe(0);
        expect(rig.elapsedSince(start)).toBeGreaterThan(100);
    });

    it('reports a loop seam when it is heard', () => {
        const rig = TimelineHostRig.withSound(100);
        rig.loadSong(24000);
        rig.player.isLooping = true;
        const start = rig.clock!.time;
        rig.player.play();
        // the seam is played after 500 ms and heard 100 ms later
        rig.playFor(28800 - 256);
        expect(rig.finished).toBe(0);
        rig.playFor(4800);
        expect(rig.finished).toBe(1);
        expect(rig.finishMoments[0] - start).toBeGreaterThanOrEqual(600);
        expect(rig.player.state).toBe(PlayerState.Playing);
    });

    it('reports the song end when it is heard', () => {
        const rig = TimelineHostRig.withSound(100);
        rig.loadSong(24000);
        const start = rig.clock!.time;
        rig.player.play();
        // the end and its 80 ms ramp are played after 580 ms and heard 100 ms later
        rig.playFor(32640 - 512);
        expect(rig.finished).toBe(0);
        expect(rig.player.state).toBe(PlayerState.Playing);
        rig.playFor(9600);
        expect(rig.finished).toBe(1);
        expect(rig.finishMoments[0] - start).toBeGreaterThanOrEqual(680);
        expect(rig.states).toEqual(['playing', 'stopped']);
        expect(rig.player.tickPosition).toBe(0);
    });

    it('holds the position while a grown latency catches up and never moves it backward', () => {
        const rig = TimelineHostRig.withSound(50);
        rig.loadSong(480000);
        rig.player.play();
        rig.playFor(48000);
        const before = rig.lastTick();
        const from = rig.positions.length;
        rig.renderer.reportLatency(200);
        // the next 150 ms of reports describe audio heard only after what was reported
        rig.playFor(4800);
        expect(rig.lastTick()).toBeLessThanOrEqual(before + 2400 + 128);
        rig.playFor(48000);
        const ticks = rig.positions.slice(from).map((p: PlaybackPosition) => p.currentTick);
        for (let i = 1; i < ticks.length; i++) {
            expect(ticks[i]).toBeGreaterThanOrEqual(ticks[i - 1]);
        }
        // 2.1 s played, 200 ms not heard yet
        expect(rig.lastTick()).toBeGreaterThan(100800 - 9600 - 2400 - 256);
        expect(rig.lastTick()).toBeLessThanOrEqual(100800 - 9600 + 128);
    });

    it('reports the seek target at once and drops the reports not heard yet', () => {
        const rig = TimelineHostRig.withSound(100);
        rig.loadSong(480000);
        rig.player.play();
        rig.playFor(24000);
        rig.player.seek(240000);
        expect(rig.player.tickPosition).toBe(240000);
        rig.playFor(4800 - 256);
        expect(rig.lastTick()).toBe(240000);
        rig.playFor(4800);
        expect(rig.lastTick()).toBeGreaterThan(240000);
        expect(rig.lastTick()).toBeLessThan(240000 + 4800);
    });

    it('reports the played frames where the output reports no latency', () => {
        // the .NET and Android sinks count the frames heard and report no latency
        const rig = TimelineHostRig.withSound(0);
        rig.loadSong(480000);
        rig.player.play();
        rig.playFor(48000);
        expect(rig.lastTick()).toBeGreaterThan(48000 - 2400 - 256);
        expect(rig.lastTick()).toBeLessThanOrEqual(48000 + 128);
    });
});

/**
 * A {@link SynthPlayer} on a {@link TimelinePlayerOutput} with a platform clock, optionally a media,
 * and renderers created by the host when it needs one. The song: a note-on every 4800 ticks,
 * 1 tick = 1 sample at 48 kHz.
 *
 * @internal
 */
class TimelineRuleRig {
    public readonly clock: TimelineHostTestClock = new TimelineHostTestClock();
    public readonly renderers: Array<TimelineHostTestRenderer> = [];
    public readonly host: TimelinePlayerOutput;
    public readonly player: SynthPlayer = new SynthPlayer();
    public readonly positions: Array<PlaybackPosition> = [];
    public readonly states: Array<string> = [];
    public externalSeeks: number = 0;
    public readonly rendererSampleRate: number;

    public constructor(hasMedia: boolean, synthesizerEnabled: boolean, timelineRate: number, rendererRate: number) {
        this.rendererSampleRate = rendererRate;
        this.host = new TimelinePlayerOutput(
            hasMedia,
            timelineRate,
            this.clock,
            () => this._createRenderer(),
            synthesizerEnabled
        );
        this.player.positionChanged.on((p: PlaybackPosition) => {
            this.positions.push(p);
        });
        this.player.stateChanged.on((e: PlayerStateChangedEventArgs) => {
            this.states.push(e.state === PlayerState.Playing ? 'playing' : e.stopped ? 'stopped' : 'paused');
        });
        this.player.externalSeekRequested.on(() => {
            this.externalSeeks++;
        });
        this.player.connect(this.host);
        this.states.splice(0, this.states.length);
        const events: Array<MidiEvent> = [];
        for (let tick = 0; tick < 480000; tick += 4800) {
            const at: number = tick;
            events.push({ ticks: at, type: 'noteOn', channel: 0, key: 60, velocity: 100 });
        }
        this.player.loadMidi(
            events,
            [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            48000,
            480000
        );
        this.player.loadSoundFont(AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 }));
        this.deliver();
    }

    private readonly _started: Array<boolean> = [];

    /** A renderer that starts at the next {@link deliver}, once the host listens to it. */
    private _createRenderer(): ISynthRendererOutput {
        const renderer = new TimelineHostTestRenderer(this.rendererSampleRate);
        this.renderers.push(renderer);
        this._started.push(false);
        return renderer;
    }

    /** The last renderer created; it may be destroyed. */
    public get renderer(): TimelineHostTestRenderer {
        return this.renderers[this.renderers.length - 1];
    }

    public deliver(): void {
        for (let i = 0; i < this.renderers.length; i++) {
            const renderer = this.renderers[i];
            if (renderer.destroyed) {
                continue;
            }
            if (!this._started[i]) {
                this._started[i] = true;
                renderer.start();
            }
            renderer.deliver();
        }
    }

    /** Plays `frames` of the live renderer's device (or only moves the clock without one), 128 frames at a time. */
    public playFor(frames: number): void {
        const quantumMs = (128 / this.rendererSampleRate) * 1000;
        for (let done = 0; done < frames; done += 128) {
            this.deliver();
            if (this.renderers.length > 0 && !this.renderer.destroyed) {
                this.renderer.sink.consume(128, null);
            }
            this.clock.advance(quantumMs);
        }
        this.deliver();
    }

    public get input(): string {
        const input = this.host.timeline.clockInput;
        if (input instanceof MediaClockInput) {
            return 'media';
        }
        if (input instanceof PlayedFramesClockInput) {
            return 'played';
        }
        if (input instanceof WallClockInput) {
            return 'wall';
        }
        return 'none';
    }

    public lastTick(): number {
        return this.positions.length > 0 ? this.positions[this.positions.length - 1].currentTick : -1;
    }

    /** Whether the positions since index `from` never moved back and none was a seek. */
    public movedForwardSince(from: number): boolean {
        for (let i = from; i < this.positions.length; i++) {
            if (this.positions[i].isSeek) {
                return false;
            }
            if (i > 0 && this.positions[i].currentTick < this.positions[i - 1].currentTick) {
                return false;
            }
        }
        return true;
    }

    public count(renderer: TimelineHostTestRenderer, cmd: string): number {
        return renderer.received.filter((c: string) => c === cmd).length;
    }
}

describe('TimelinePlayerOutput clock rule', () => {
    it('a present media drives the time and the synthesizer follows its line', () => {
        const rig = new TimelineRuleRig(true, true, 48000, 48000);
        expect(rig.input).toBe('media');
        expect(rig.renderers.length).toBe(1);
        expect(rig.count(rig.renderer, 'alphasynth.mediaLine')).toBeGreaterThan(0);
        expect(rig.count(rig.renderer, 'alphasynth.transport')).toBe(0);
    });

    it('an attached media without time drives it while the synthesizer is disabled', () => {
        const rig = new TimelineRuleRig(true, false, 48000, 48000);
        rig.host.setMediaPresent(false);
        expect(rig.input).toBe('media');
        expect(rig.renderers.length).toBe(0);
        rig.player.play();
        rig.playFor(48000);
        // the position moves only with media times
        expect(rig.lastTick()).toBe(0);
    });

    it('a detached media and no synthesizer leave the platform clock', () => {
        const rig = new TimelineRuleRig(true, false, 48000, 48000);
        rig.host.setMediaAttached(false);
        expect(rig.input).toBe('wall');
        rig.player.play();
        rig.playFor(48000);
        // one second on the platform clock: 48000 ticks, reported every 50 ms
        expect(rig.lastTick()).toBeGreaterThan(48000 - 2400 - 128);
        expect(rig.lastTick()).toBeLessThanOrEqual(48000);
    });

    it('an enabled synthesizer drives it with its sound font, the platform clock before', () => {
        const rig = new TimelineRuleRig(false, true, 48000, 48000);
        expect(rig.input).toBe('played');
        const late = new TimelineRuleRig(true, true, 48000, 48000);
        late.player.removeSoundBank(0);
        late.deliver();
        late.host.setMediaPresent(false);
        late.deliver();
        expect(late.input).toBe('wall');
        late.player.loadSoundFont(AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 }));
        late.deliver();
        expect(late.input).toBe('played');
    });
});

describe('TimelinePlayerOutput switching during playback', () => {
    it('detaching the media hands over to the synthesizer at the position, after one fade', () => {
        const rig = new TimelineRuleRig(true, true, 48000, 48000);
        rig.player.play();
        rig.player.updateExternalTime(0);
        rig.clock.advance(500);
        rig.player.updateExternalTime(500);
        rig.deliver();
        const tick = rig.lastTick();
        expect(tick).toBe(24000);
        const renderer = rig.renderer;
        const flushes = renderer.sink.flushFades.length;
        const from = rig.positions.length;
        rig.host.setMediaAttached(false);
        expect(rig.input).toBe('played');
        expect(rig.count(renderer, 'alphasynth.followTransport')).toBe(1);
        expect(rig.states).toEqual(['playing']);
        rig.playFor(24000);
        // half a second of played frames from tick 24000 on
        expect(rig.lastTick()).toBeGreaterThan(48000 - 2400 - 128);
        expect(rig.lastTick()).toBeLessThanOrEqual(48000);
        expect(rig.movedForwardSince(from)).toBe(true);
        // the fade of the line left; the seek and play of the own transport flush an empty buffer
        expect(renderer.sink.flushFades.length - flushes).toBeLessThanOrEqual(3);
        expect(rig.renderers.length).toBe(1);
        expect(rig.states).toEqual(['playing']);
    });

    it('attaching the media again seeks it to the position and the synthesizer follows its line', () => {
        const rig = new TimelineRuleRig(true, true, 48000, 48000);
        rig.host.setMediaAttached(false);
        rig.player.play();
        rig.playFor(48000);
        const tick = rig.lastTick();
        expect(tick).toBeGreaterThan(48000 - 2400 - 128);
        const seeks = rig.externalSeeks;
        const from = rig.positions.length;
        rig.host.setMediaAttached(true);
        expect(rig.input).toBe('media');
        // the media is sent to the timeline's position; the timeline itself reports no seek
        expect(rig.externalSeeks).toBe(seeks + 1);
        expect(rig.movedForwardSince(from)).toBe(true);
        expect(rig.count(rig.renderer, 'alphasynth.mediaLine')).toBeGreaterThan(1);
        expect(rig.states).toEqual(['playing']);
    });

    it('disabling the synthesizer releases it and the platform clock continues', () => {
        const rig = new TimelineRuleRig(false, true, 48000, 48000);
        rig.player.play();
        rig.playFor(24000);
        const tick = rig.lastTick();
        const from = rig.positions.length;
        rig.host.setSynthesizerEnabled(false);
        expect(rig.renderer.destroyed).toBe(true);
        expect(rig.input).toBe('wall');
        rig.playFor(24000);
        expect(rig.lastTick()).toBeGreaterThan(tick);
        expect(rig.movedForwardSince(from)).toBe(true);
        expect(rig.states).toEqual(['playing']);

        rig.host.setSynthesizerEnabled(true);
        expect(rig.renderers.length).toBe(2);
        rig.deliver();
        // the new renderer got the kept sound font and takes over at the position
        expect(rig.input).toBe('played');
        const at = rig.lastTick();
        rig.playFor(24000);
        expect(rig.lastTick()).toBeGreaterThan(at);
        expect(rig.movedForwardSince(from)).toBe(true);
        expect(rig.count(rig.renderer, 'alphasynth.loadMidi')).toBe(1);
        expect(rig.states).toEqual(['playing']);
    });

    it('converts the renderer samples to the timeline sample rate', () => {
        // the timeline at the media's 44.1 kHz, the synthesizer at 48 kHz
        const rig = new TimelineRuleRig(true, true, 44100, 48000);
        rig.host.setMediaAttached(false);
        rig.player.play();
        rig.playFor(96000);
        // two seconds of played frames: 96000 ticks, reported every 50 ms
        expect(rig.lastTick()).toBeGreaterThan(96000 - 2400 - 128);
        expect(rig.lastTick()).toBeLessThanOrEqual(96000);
        const last = rig.positions[rig.positions.length - 1];
        expect(Math.abs(last.currentTime - (last.currentTick / 48000) * 1000)).toBeLessThan(0.05);
    });
});

describe('TimelinePlayerOutput mixer of channels beyond the first port', () => {
    /**
     * The peak of a note on `channel` in a song with two ports, with `mix` applied before the song loads.
     * @param restart Whether the song plays on a second renderer, created after it loaded.
     */
    function peakOf(channel: number, mix: (player: SynthPlayer) => void, restart: boolean): number {
        const rig = new TimelineRuleRig(false, true, 48000, 48000);
        mix(rig.player);
        rig.player.setPortCount(2);
        const events: Array<MidiEvent> = [];
        events.push({ ticks: 0, type: 'noteOn', channel: channel, key: 60, velocity: 100 });
        rig.player.loadMidi(
            events,
            [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            48000,
            480000
        );
        if (restart) {
            rig.host.setSynthesizerEnabled(false);
            rig.host.setSynthesizerEnabled(true);
            expect(rig.renderers.length).toBe(2);
        }
        rig.deliver();
        rig.player.play();
        const samples = new Float32Array(256);
        let peak = 0;
        for (let done = 0; done < 9600; done += 128) {
            rig.deliver();
            rig.renderer.sink.consume(128, samples);
            for (let i = 0; i < samples.length; i++) {
                peak = Math.max(peak, Math.abs(samples[i]));
            }
        }
        return peak;
    }

    function testMixer(restart: boolean): void {
        const reference = peakOf(20, () => {}, restart);
        expect(reference).toBeGreaterThan(0.001);
        expect(
            peakOf(20, p => p.setMute(20, true), restart),
            'mute'
        ).toBe(0);
        expect(peakOf(20, p => p.setVolume(20, 0.25), restart) / reference, 'volume').toBeCloseTo(0.25, 2);
        // the center has both sides at a lower level than one side alone
        expect(
            peakOf(20, p => p.setPan(20, 127), restart),
            'pan'
        ).toBeGreaterThan(reference * 1.2);
        expect(
            peakOf(4, p => p.setSolo(20, true), restart),
            'solo of another channel'
        ).toBe(0);
        expect(
            peakOf(20, p => p.setSolo(20, true), restart),
            'solo'
        ).toBeCloseTo(reference, 5);
    }

    it('applies mute, solo, volume and pan set before the song adds the channel', () => testMixer(false));

    it('applies them on a renderer created after the song loaded', () => testMixer(true));
});

import type { PlayerStateChangedEventArgs } from '@coderline/alphasynth/player/events/PlayerStateChangedEventArgs';
import type { ISynthRendererOutput } from '@coderline/alphasynth/player/ISynthRendererOutput';
import type { ITickingClock } from '@coderline/alphasynth/player/ITickingClock';
import { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
import { PlayerState } from '@coderline/alphasynth/player/PlayerState';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { PlaybackPosition } from '@coderline/alphasynth/player/SynthPlayer';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TimelineClockSource } from '@coderline/alphasynth/player/TimelineClockSource';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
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

    /** @param withClock Whether the host gets a platform clock, as alphaTab's players do. */
    public constructor(sampleRate: number, withClock: boolean = false) {
        const renderer = new TimelineHostTestRenderer(sampleRate);
        this.renderer = renderer;
        const clock = withClock ? new TimelineHostTestClock() : null;
        this.clock = clock;
        this.host = new TimelinePlayerOutput(TimelineClockSource.Renderer, 44100, clock, () => renderer, true);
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
        const rig = new TimelineHostRig(48000);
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

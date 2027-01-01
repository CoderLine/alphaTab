import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import type { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import type { Settings } from '@coderline/alphatab/Settings';
import type { ISynthOutput } from '@coderline/alphatab/synth/ISynthOutput';
import { type ISynthPlayerOutput, SynthPlayerOutputView } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import type { IPlayerClock, ISynthPlayerOutputFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { TestPlatform } from 'test/TestPlatform';

/**
 * When an {@link InProcessSynthOutput} starts its synthesis worker.
 * @internal
 */
export enum InProcessStart {
    /** When the test calls {@link InProcessSynthOutput.start}. */
    Manual = 0,
    /** When the player connects: the player is ready when its constructor returns. */
    OnConnect = 1,
    /** In a macrotask after the player connected, like a worker or audio context starting asynchronously. */
    Deferred = 2
}

/**
 * The audio device of an {@link InProcessSynthOutput}: written frames count as played only
 * when the test consumes them, flushes report back to the handler on the next pending run.
 * @internal
 */
export class InProcessSink implements ISynthAudioSink {
    public handler: SynthWorkerHandler | null = null;
    /** The largest absolute sample value consumed so far. */
    public peak: number = 0;
    /** All frames consumed so far, across flushes. */
    public playedFrames: number = 0;
    /** Interleaved samples as written by the handler, up to {@link captureLimit} values. */
    public readonly captured: number[] = [];
    public captureLimit: number = 0;
    /** The one-shots handed to the sink, `2 * frames` interleaved samples each. */
    public readonly oneShots: Float32Array[] = [];
    /** Whether {@link consume} records what the device plays into {@link played}. */
    public recordPlayed: boolean = false;
    /**
     * The interleaved samples the device played while {@link recordPlayed} was set, one frame per
     * frame consumed, silence where it ran out of queued frames.
     */
    public readonly played: number[] = [];

    private readonly _capacity: number;
    private readonly _scheduler: InProcessSynthOutput;
    private _queue: Float32Array[] = [];
    private _queued: number = 0;
    private _headPos: number = 0;
    private _epoch: number = 0;
    private _played: number = 0;

    public constructor(capacity: number, scheduler: InProcessSynthOutput) {
        this._capacity = capacity;
        this._scheduler = scheduler;
    }

    public get writableFrames(): number {
        return this._capacity - this._queued;
    }

    public write(samples: Float32Array, frames: number): void {
        const count = frames * 2;
        for (let i = 0; i < count && this.captured.length < this.captureLimit; i++) {
            this.captured.push(samples[i]);
        }
        this._queue.push(samples.slice(0, count));
        this._queued += frames;
    }

    public commit(): void {}

    public playOneShot(samples: Float32Array, frames: number, _fadeFrames: number): void {
        this.oneShots.push(samples.slice(0, frames * 2));
    }

    public flush(_fadeFrames: number): number {
        const oldEpoch = this._epoch;
        const oldPlayed = this._played;
        this._epoch++;
        const epoch = this._epoch;
        this._queue = [];
        this._queued = 0;
        this._headPos = 0;
        this._played = 0;
        this._scheduler.scheduleMicrotask(() => {
            this._report(oldEpoch, oldPlayed);
            this._report(epoch, 0);
        });
        return epoch;
    }

    /**
     * Plays up to `frames` queued frames, then reports the position and requests more audio.
     */
    public consume(frames: number): void {
        let left = frames;
        while (left > 0 && this._queue.length > 0) {
            const head = this._queue[0];
            const headFrames = head.length / 2;
            const n = Math.min(left, headFrames - this._headPos);
            const end = (this._headPos + n) * 2;
            for (let i = this._headPos * 2; i < end; i++) {
                const a = Math.abs(head[i]);
                if (a > this.peak) {
                    this.peak = a;
                }
                if (this.recordPlayed) {
                    this.played.push(head[i]);
                }
            }
            this._headPos += n;
            left -= n;
            this._played += n;
            this._queued -= n;
            this.playedFrames += n;
            if (this._headPos >= headFrames) {
                this._queue.shift();
                this._headPos = 0;
            }
        }
        if (this.recordPlayed) {
            for (let i = 0; i < left * 2; i++) {
                this.played.push(0);
            }
        }
        this._report(this._epoch, this._played);
        const handler = this.handler;
        if (handler) {
            handler.requestRender();
        }
    }

    private _report(epoch: number, played: number): void {
        const handler = this.handler;
        if (handler) {
            handler.onSamplesPlayed(epoch, played);
        }
    }
}

/**
 * A {@link ISynthPlayerOutput} running alphasynth's synthesis worker handler synchronously in
 * the calling thread. Messages pass by reference in both directions; the handler's microtasks
 * and timeouts run when the test calls {@link runPending} or plays audio with {@link play}.
 * Messages sent before {@link start} are kept and delivered when the worker starts. With
 * {@link deferReplies} the handler's replies wait for the test's next {@link runPending} or
 * {@link play}, as a worker's arrive after the call that caused them returned.
 * @internal
 */
export class InProcessSynthOutput implements ISynthPlayerOutput, SynthWorkerOutput {
    public readonly sampleRate: number;
    public readonly handler: SynthWorkerHandler;
    public readonly sink: InProcessSink;
    /** Every message the player sent, in order. */
    public readonly sent: AlphaSynthWorkerMessage[] = [];
    public destroyed: boolean = false;
    /** Applies when the player connects, see {@link InProcessStart}. */
    public startMode: InProcessStart = InProcessStart.Manual;
    /** Whether the handler's replies are delivered only by {@link runPending}. */
    public deferReplies: boolean = false;

    private readonly _pending: (() => void)[] = [];
    private readonly _replies: AlphaSynthWorkerMessage[] = [];
    private readonly _queued: AlphaSynthWorkerMessage[] = [];
    private _started: boolean = false;
    private _startScheduled: boolean = false;
    private _onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;

    public constructor(sampleRate: number = 44100) {
        this.sampleRate = sampleRate;
        this.handler = new SynthWorkerHandler(new VorbisDecoder());
        this.sink = new InProcessSink(Math.floor((0.25 * this.sampleRate) / 128) * 128, this);
        this.sink.handler = this.handler;
    }

    public get onMessage(): ((msg: AlphaSynthWorkerMessage) => void) | null {
        return this._onMessage;
    }

    public set onMessage(value: ((msg: AlphaSynthWorkerMessage) => void) | null) {
        this._onMessage = value;
        if (!value || this._started || this._startScheduled) {
            return;
        }
        if (this.startMode === InProcessStart.OnConnect) {
            this.start();
        } else if (this.startMode === InProcessStart.Deferred) {
            this._startScheduled = true;
            TestPlatform.runLater(() => {
                if (!this.destroyed) {
                    this.start();
                }
            });
        }
    }

    /**
     * Starts the synthesis worker: it reports `ready` and handles the messages sent so far.
     */
    public start(): void {
        if (this._started) {
            return;
        }
        this._started = true;
        this.handler.init(this.sink, this.sampleRate, this);
        for (const msg of this._queued) {
            this.handler.handleMessage(msg);
        }
        this._queued.splice(0, this._queued.length);
        this._runScheduled();
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: ArrayBuffer[]): void {
        this.sent.push(msg);
        if (!this._started) {
            this._queued.push(msg);
            return;
        }
        this.handler.handleMessage(msg);
        this._runScheduled();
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
        this.destroyed = true;
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        if (this.deferReplies) {
            this._replies.push(msg);
            return;
        }
        this._deliver(msg);
    }

    private _deliver(msg: AlphaSynthWorkerMessage): void {
        const onMessage = this._onMessage;
        if (onMessage) {
            onMessage(msg);
        }
    }

    public scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }

    /**
     * Runs the scheduled microtasks and timeouts, including those they schedule, and delivers the
     * deferred replies.
     */
    public runPending(): void {
        this._runScheduled();
        let guard = 0;
        while (this._replies.length > 0 && guard < 100000) {
            this._deliver(this._replies.shift()!);
            this._runScheduled();
            guard++;
        }
    }

    private _runScheduled(): void {
        let guard = 0;
        while (this._pending.length > 0 && guard < 100000) {
            const callback = this._pending.shift()!;
            callback();
            guard++;
        }
    }

    /**
     * Plays `ms` milliseconds of output in steps of `stepFrames` frames (441 = 10 ms).
     */
    public play(ms: number, stepFrames: number = 441): void {
        let frames = Math.round((ms * this.sampleRate) / 1000);
        while (frames > 0) {
            const n = Math.min(frames, stepFrames);
            this.runPending();
            this.sink.consume(n);
            this.runPending();
            frames -= n;
        }
    }

    /**
     * The messages the player sent with the given command.
     */
    public sentOf(cmd: string): AlphaSynthWorkerMessage[] {
        return this.sent.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }
}

/**
 * The time of the {@link ManualSynthClock}s of a test: it moves only when the test advances it,
 * and the ticks due on the way run at their due moments, in order.
 * @internal
 */
export class ManualSynthTime {
    private _now: number = 0;
    private readonly _clocks: ManualSynthClock[] = [];

    /** The current time in milliseconds. */
    public get now(): number {
        return this._now;
    }

    /** Whether any clock on this time ticks. */
    public get isTicking(): boolean {
        return this._clocks.some((c: ManualSynthClock) => c.isTicking);
    }

    /** A clock on this time. */
    public createClock(): ManualSynthClock {
        const clock = new ManualSynthClock(this);
        this._clocks.push(clock);
        return clock;
    }

    /**
     * Moves the time `ms` milliseconds forward. Ticks due before the new time run at their due
     * time; a tick due exactly at the new time runs with the next advance, so a media update
     * delivered right after this call comes first.
     */
    public advance(ms: number): void {
        const target = this._now + ms;
        while (true) {
            let next: ManualSynthClock | null = null;
            for (const clock of this._clocks) {
                if (clock.isTicking && clock.nextTick < target && (next === null || clock.nextTick < next.nextTick)) {
                    next = clock;
                }
            }
            if (next === null) {
                break;
            }
            this._now = next.nextTick;
            next.runTick();
        }
        this._now = target;
    }

    /**
     * Moves the time `ms` milliseconds forward without running the ticks due on the way, as when
     * the thread receiving the ticks is blocked; the clocks tick again from the new time.
     */
    public stall(ms: number): void {
        this._now += ms;
        for (const clock of this._clocks) {
            clock.skipTo(this._now);
        }
    }
}

/**
 * An {@link IPlayerClock} on a {@link ManualSynthTime}.
 * @internal
 */
export class ManualSynthClock implements IPlayerClock {
    private readonly _time: ManualSynthTime;
    private _onTick: (() => void) | null = null;
    private _interval: number = 0;
    /** The moment of the next tick while ticking. */
    public nextTick: number = 0;
    /** The number of ticks run so far. */
    public ticks: number = 0;

    public constructor(time: ManualSynthTime) {
        this._time = time;
    }

    public get isTicking(): boolean {
        return this._onTick !== null;
    }

    public now(): number {
        return this._time.now;
    }

    public startTicking(intervalMs: number, onTick: () => void): void {
        this._interval = intervalMs;
        this._onTick = onTick;
        this.nextTick = this._time.now + intervalMs;
    }

    public stopTicking(): void {
        this._onTick = null;
    }

    /** Runs the tick due now and schedules the next one. */
    public runTick(): void {
        const onTick = this._onTick;
        this.nextTick += this._interval;
        this.ticks++;
        if (onTick !== null) {
            onTick();
        }
    }

    /** Moves the next tick past `moment` without running the ones skipped. */
    public skipTo(moment: number): void {
        while (this._onTick !== null && this.nextTick < moment) {
            this.nextTick += this._interval;
        }
    }
}

/**
 * Creates the synthesis workers of the players and exporters built by {@link SynthPlayerFactory}
 * as {@link InProcessSynthOutput}s, and their clocks on one {@link ManualSynthTime}.
 * @internal
 */
export class InProcessSynthOutputFactory implements ISynthPlayerOutputFactory {
    /** Every output created, in order. */
    public readonly outputs: InProcessSynthOutput[] = [];
    /** The start mode of the outputs created next. */
    public startMode: InProcessStart = InProcessStart.OnConnect;
    /** The sample rate of the outputs created next. */
    public sampleRate: number = 44100;
    /** {@link InProcessSynthOutput.deferReplies} of the outputs created next. */
    public deferReplies: boolean = false;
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

    /** The most recently created output. */
    public get last(): InProcessSynthOutput {
        return this.outputs[this.outputs.length - 1];
    }

    private _create(): InProcessSynthOutput {
        const output = new InProcessSynthOutput(this.sampleRate);
        output.startMode = this.startMode;
        output.deferReplies = this.deferReplies;
        this.outputs.push(output);
        return output;
    }
}

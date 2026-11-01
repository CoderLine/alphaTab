import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import type { ISynthPlayerOutput } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';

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
 * Messages sent before {@link start} are kept and delivered when the worker starts.
 * @internal
 */
export class InProcessSynthOutput implements ISynthPlayerOutput, SynthWorkerOutput {
    public readonly sampleRate: number = 44100;
    public onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    public readonly handler: SynthWorkerHandler;
    public readonly sink: InProcessSink;
    /** Every message the player sent, in order. */
    public readonly sent: AlphaSynthWorkerMessage[] = [];
    public destroyed: boolean = false;

    private readonly _pending: (() => void)[] = [];
    private readonly _queued: AlphaSynthWorkerMessage[] = [];
    private _started: boolean = false;

    public constructor() {
        this.handler = new SynthWorkerHandler(new VorbisDecoder());
        this.sink = new InProcessSink(Math.floor((0.25 * this.sampleRate) / 128) * 128, this);
        this.sink.handler = this.handler;
    }

    /**
     * Starts the synthesis worker: it reports `ready` and handles the messages sent so far.
     */
    public start(): void {
        this._started = true;
        this.handler.init(this.sink, this.sampleRate, this);
        for (const msg of this._queued) {
            this.handler.handleMessage(msg);
        }
        this._queued.splice(0, this._queued.length);
        this.runPending();
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: ArrayBuffer[]): void {
        this.sent.push(msg);
        if (!this._started) {
            this._queued.push(msg);
            return;
        }
        this.handler.handleMessage(msg);
        this.runPending();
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
        const onMessage = this.onMessage;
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
     * Runs the scheduled microtasks and timeouts, including those they schedule.
     */
    public runPending(): void {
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

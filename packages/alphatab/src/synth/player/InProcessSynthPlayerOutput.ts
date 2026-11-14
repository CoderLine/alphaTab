import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import type { ISynthPlayerOutput } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';

/**
 * The audio sink of an {@link InProcessSynthPlayerOutput}: it accepts no audio and
 * nobody plays from it, so it never reports played frames and drops one-shots.
 * @internal
 */
export class InProcessNullAudioSink implements ISynthAudioSink {
    private _epoch: number = 0;

    public get writableFrames(): number {
        return 0;
    }

    public write(_samples: Float32Array, _frames: number): void {}

    public commit(): void {}

    public flush(_fadeFrames: number): number {
        this._epoch++;
        return this._epoch;
    }

    public playOneShot(_samples: Float32Array, _frames: number, _fadeFrames: number): void {}
}

/**
 * An {@link ISynthPlayerOutput} hosting alphasynth's {@link SynthWorkerHandler} in the
 * calling thread. Players following an external clock (backing track, external media)
 * use it with the default sink, which accepts no audio: the handler only keeps the song
 * position there. Given a sink taking audio, the handler renders into it whenever the
 * host calls {@link requestRender}. The OGG/Vorbis decoder is kept so that SF3 sound
 * fonts load in every mode.
 *
 * Delivery is synchronous in both directions: {@link sendMessage} hands the message to
 * the handler, the handler's replies reach {@link onMessage} at once, and the microtasks
 * and timeouts the handler schedules run before {@link sendMessage} returns. Handling
 * runs to completion: a message, render request or played-frames report arriving while
 * the handler is busy, from a callback it triggered, is queued and handled in order,
 * after the current work and its scheduled work, before the outermost call returns. The
 * handler starts and reports `ready` when a callback is first assigned to
 * {@link onMessage}, or, with `startOnConnect` off, once {@link start} was called too;
 * work arriving before is kept until then.
 * @internal
 */
export class InProcessSynthPlayerOutput implements ISynthPlayerOutput, SynthWorkerOutput {
    public readonly sampleRate: number;

    private readonly _handler: SynthWorkerHandler = new SynthWorkerHandler(new VorbisDecoder());
    private readonly _sink: ISynthAudioSink;
    private readonly _inbox: (() => void)[] = [];
    private readonly _scheduled: (() => void)[] = [];
    private _onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    private _startRequested: boolean;
    private _started: boolean = false;
    private _busy: boolean = false;
    private _destroyed: boolean = false;

    /**
     * @param sink The audio sink the handler renders into; `null` for one accepting no audio.
     * @param startOnConnect Whether the handler starts when the player connects; otherwise
     * it starts once {@link start} was called and the player connected.
     */
    public constructor(sampleRate: number, sink: ISynthAudioSink | null = null, startOnConnect: boolean = true) {
        this.sampleRate = sampleRate;
        this._sink = sink ?? new InProcessNullAudioSink();
        this._startRequested = startOnConnect;
    }

    /**
     * The bytes of the sound fonts the handler has loaded, in load order (kept for audio
     * exports). They stay owned by the handler; callers copy them before transferring.
     * @internal
     */
    public get loadedBankBuffers(): ArrayBuffer[] {
        return this._handler.loadedBankBuffers;
    }

    public get onMessage(): ((msg: AlphaSynthWorkerMessage) => void) | null {
        return this._onMessage;
    }

    public set onMessage(value: ((msg: AlphaSynthWorkerMessage) => void) | null) {
        this._onMessage = value;
        this._tryStart();
    }

    /**
     * Allows the handler to start; it starts at once when the player is connected.
     */
    public start(): void {
        this._startRequested = true;
        this._tryStart();
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: ArrayBuffer[]): void {
        this._enqueue(() => {
            this._handler.handleMessage(msg);
        });
    }

    /**
     * Lets the handler render into the sink as far as the sink accepts audio.
     */
    public requestRender(): void {
        this._enqueue(() => {
            this._handler.requestRender();
        });
    }

    /**
     * Reports to the handler that the consumer of the sink played `totalFrames` frames of `epoch`.
     */
    public onSamplesPlayed(epoch: number, totalFrames: number): void {
        this._enqueue(() => {
            this._handler.onSamplesPlayed(epoch, totalFrames);
        });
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
        this._destroyed = true;
        this._onMessage = null;
        this._inbox.splice(0, this._inbox.length);
        this._scheduled.splice(0, this._scheduled.length);
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        const onMessage = this._onMessage;
        if (onMessage !== null) {
            onMessage(msg);
        }
    }

    public scheduleMicrotask(callback: () => void): void {
        this._scheduled.push(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._scheduled.push(callback);
    }

    private _tryStart(): void {
        if (this._onMessage === null || !this._startRequested || this._started || this._destroyed) {
            return;
        }
        this._started = true;
        this._busy = true;
        try {
            this._handler.init(this._sink, this.sampleRate, this);
        } finally {
            this._busy = false;
        }
        this._drain();
    }

    private _enqueue(work: () => void): void {
        if (this._destroyed) {
            return;
        }
        this._inbox.push(work);
        if (this._started && !this._busy) {
            this._drain();
        }
    }

    /**
     * Runs the scheduled work, then the next queued work, until both are empty.
     */
    private _drain(): void {
        this._busy = true;
        try {
            while (!this._destroyed) {
                if (this._scheduled.length > 0) {
                    const callback = this._scheduled.shift()!;
                    callback();
                } else if (this._inbox.length > 0) {
                    const work = this._inbox.shift()!;
                    work();
                } else {
                    break;
                }
            }
        } finally {
            this._busy = false;
        }
    }
}

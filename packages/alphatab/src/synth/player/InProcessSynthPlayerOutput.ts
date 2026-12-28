import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { InProcessWorkQueue } from '@coderline/alphasynth/player/InProcessWorkQueue';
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
 * calling thread: the renderer of the deprecated {@link AlphaSynth}, whose
 * {@link TimelinePlayerOutput} follows the frames the caller's output reports as played.
 * The handler renders into its sink whenever the sink calls {@link requestRender}; with the
 * default sink, which accepts no audio, it renders nothing. The OGG/Vorbis decoder is kept so
 * that SF3 sound fonts load.
 *
 * Delivery is synchronous in both directions: {@link sendMessage} hands the message to
 * the handler, the handler's replies reach {@link onMessage} at once, and the microtasks
 * and timeouts the handler schedules run before {@link sendMessage} returns. Handling
 * runs to completion on an {@link InProcessWorkQueue}: a message, render request or
 * played-frames report arriving while the handler is busy is queued and handled in order
 * before the outermost call returns. The handler starts and reports `ready` when a
 * callback is first assigned to {@link onMessage}, or, with `startOnConnect` off, once
 * {@link start} was called too; work arriving before is kept until then.
 * @internal
 */
export class InProcessSynthPlayerOutput implements ISynthPlayerOutput, SynthWorkerOutput {
    public readonly sampleRate: number;

    private readonly _handler: SynthWorkerHandler = new SynthWorkerHandler(new VorbisDecoder());
    private readonly _sink: ISynthAudioSink;
    private readonly _queue: InProcessWorkQueue = new InProcessWorkQueue();
    private _onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    private _startRequested: boolean;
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
        this._queue.enqueue(() => {
            this._handler.handleMessage(msg);
        });
    }

    /**
     * Lets the handler render into the sink as far as the sink accepts audio.
     */
    public requestRender(): void {
        this._queue.enqueue(() => {
            this._handler.requestRender();
        });
    }

    /**
     * Reports to the handler that the consumer of the sink played `totalFrames` frames of `epoch`.
     */
    public onSamplesPlayed(epoch: number, totalFrames: number): void {
        this._queue.enqueue(() => {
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
        this._queue.destroy(() => {});
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        const onMessage = this._onMessage;
        if (onMessage !== null) {
            onMessage(msg);
        }
    }

    public scheduleMicrotask(callback: () => void): void {
        this._queue.schedule(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._queue.schedule(callback);
    }

    private _tryStart(): void {
        if (this._onMessage === null || !this._startRequested || this._queue.isStarted || this._destroyed) {
            return;
        }
        this._queue.start(() => {
            this._handler.init(this._sink, this.sampleRate, this);
        });
    }
}

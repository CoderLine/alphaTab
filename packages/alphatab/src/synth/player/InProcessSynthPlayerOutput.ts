import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import type { ISynthPlayerOutput } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';

/**
 * The audio sink of an {@link InProcessSynthPlayerOutput}: it accepts no audio and
 * nobody plays from it, so it never reports played frames.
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
}

/**
 * An {@link ISynthPlayerOutput} hosting alphasynth's {@link SynthWorkerHandler} in the
 * calling thread, for players following an external clock (backing track, external
 * media). The handler renders no audio there and only keeps the song position, so it
 * gets an audio sink accepting nothing; it keeps the OGG/Vorbis decoder so that SF3 sound
 * fonts load as in the other modes.
 *
 * Delivery is synchronous in both directions: {@link sendMessage} hands the message to
 * the handler, the handler's replies reach {@link onMessage} at once, and the microtasks
 * and timeouts the handler schedules run before {@link sendMessage} returns. Handling
 * runs to completion: a message sent while the handler is busy, from a callback it
 * triggered, is queued and handled in order, after the current message and its
 * scheduled work, before the outermost {@link sendMessage} returns. The handler starts
 * and reports `ready` when a callback is first assigned to {@link onMessage}.
 * @internal
 */
export class InProcessSynthPlayerOutput implements ISynthPlayerOutput, SynthWorkerOutput {
    public readonly sampleRate: number;

    private readonly _handler: SynthWorkerHandler = new SynthWorkerHandler(new VorbisDecoder());
    private readonly _inbox: AlphaSynthWorkerMessage[] = [];
    private readonly _scheduled: (() => void)[] = [];
    private _onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    private _started: boolean = false;
    private _busy: boolean = false;
    private _destroyed: boolean = false;

    public constructor(sampleRate: number) {
        this.sampleRate = sampleRate;
    }

    public get onMessage(): ((msg: AlphaSynthWorkerMessage) => void) | null {
        return this._onMessage;
    }

    public set onMessage(value: ((msg: AlphaSynthWorkerMessage) => void) | null) {
        this._onMessage = value;
        if (value === null || this._started || this._destroyed) {
            return;
        }
        this._started = true;
        this._busy = true;
        try {
            this._handler.init(new InProcessNullAudioSink(), this.sampleRate, this);
        } finally {
            this._busy = false;
        }
        this._drain();
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: ArrayBuffer[]): void {
        if (this._destroyed) {
            return;
        }
        this._inbox.push(msg);
        if (this._started && !this._busy) {
            this._drain();
        }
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

    /**
     * Runs the scheduled work, then the next queued message, until both are empty.
     */
    private _drain(): void {
        this._busy = true;
        try {
            while (!this._destroyed) {
                if (this._scheduled.length > 0) {
                    const callback = this._scheduled.shift()!;
                    callback();
                } else if (this._inbox.length > 0) {
                    this._handler.handleMessage(this._inbox.shift()!);
                } else {
                    break;
                }
            }
        } finally {
            this._busy = false;
        }
    }
}

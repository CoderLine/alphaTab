import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { WebTransportPortMessage } from '@coderline/alphasynth/webaudio/WebTransportProtocol';

/**
 * The `MessagePort` surface the sink uses (a real port, or a test double).
 *
 * @internal
 */
export interface IChunkPort {
    postMessage(message: WebTransportPortMessage, transfer: Transferable[]): void;
    onmessage: ((ev: MessageEvent<WebTransportPortMessage>) => void) | null;
}

/**
 * Worker-side {@link ISynthAudioSink} that streams rendered audio to a
 * {@link PortAudioConsumer} over a direct `MessagePort` (no SharedArrayBuffer,
 * no main-thread hop).
 *
 * The sink owns a fixed pool of `chunkCount` interleaved stereo chunks of
 * `chunkFrames` frames. A full chunk (or a partial one on {@link commit}) is
 * transferred to the consumer; the consumer transfers it back once played or
 * dropped. The pool therefore bounds the buffered audio to
 * `chunkCount * chunkFrames` frames, and each returned chunk is both a render
 * credit ({@link onCredit}) and a position report ({@link onReport}).
 * One-shot buffers are transferred on the same port, outside the pool.
 *
 * @internal
 */
export class PortAudioSink implements ISynthAudioSink {
    private readonly _port: IChunkPort;
    private readonly _chunkFrames: number;
    private readonly _free: Float32Array[] = [];
    private _current: Float32Array | null = null;
    private _currentFrames: number = 0;
    private _epoch: number = 0;

    /** Receives every consumer position report (wire to `SynthWorkerHandler.onSamplesPlayed`). */
    onReport: ((epoch: number, played: number) => void) | null = null;
    /** Called after a chunk returned to the pool (wire to `SynthWorkerHandler.requestRender`). */
    onCredit: (() => void) | null = null;

    /** Messages posted to the consumer. */
    messagesPosted: number = 0;
    /** Messages received from the consumer. */
    messagesReceived: number = 0;

    constructor(port: IChunkPort, chunkFrames: number, chunkCount: number) {
        this._port = port;
        this._chunkFrames = chunkFrames;
        for (let i = 0; i < chunkCount; i++) {
            this._free.push(new Float32Array(chunkFrames * 2));
        }
        port.onmessage = (ev: MessageEvent<WebTransportPortMessage>) => this._receive(ev.data);
    }

    /** Frames per chunk. */
    get chunkFrames(): number {
        return this._chunkFrames;
    }

    get writableFrames(): number {
        const inCurrent = this._current !== null ? this._chunkFrames - this._currentFrames : 0;
        return this._free.length * this._chunkFrames + inCurrent;
    }

    write(samples: Float32Array, frames: number): void {
        const chunkFrames = this._chunkFrames;
        let src = 0;
        let remaining = frames;
        while (remaining > 0) {
            let chunk = this._current;
            if (chunk === null) {
                chunk = this._free.pop() ?? null;
                if (chunk === null) {
                    return;
                }
                this._current = chunk;
                this._currentFrames = 0;
            }
            const n = Math.min(remaining, chunkFrames - this._currentFrames);
            let dst = this._currentFrames * 2;
            const end = src + n * 2;
            while (src < end) {
                chunk[dst++] = samples[src++];
            }
            this._currentFrames += n;
            remaining -= n;
            if (this._currentFrames === chunkFrames) {
                this._postCurrent();
            }
        }
    }

    commit(): void {
        if (this._current !== null && this._currentFrames > 0) {
            this._postCurrent();
        }
    }

    flush(fadeFrames: number): number {
        this._epoch++;
        this._currentFrames = 0;
        this._post({ t: 'flush', epoch: this._epoch, fadeFrames: fadeFrames }, []);
        return this._epoch;
    }

    playOneShot(samples: Float32Array, frames: number, fadeFrames: number): void {
        const buffer = samples.buffer as ArrayBuffer;
        this._post({ t: 'oneShot', buffer: buffer, frames: frames, fadeFrames: fadeFrames }, [buffer]);
    }

    private _postCurrent(): void {
        const chunk = this._current as Float32Array;
        const frames = this._currentFrames;
        this._current = null;
        this._currentFrames = 0;
        this._post({ t: 'chunk', epoch: this._epoch, frames: frames, buffer: chunk.buffer as ArrayBuffer }, [
            chunk.buffer as ArrayBuffer
        ]);
    }

    private _post(msg: WebTransportPortMessage, transfer: Transferable[]): void {
        this.messagesPosted++;
        this._port.postMessage(msg, transfer);
    }

    private _receive(msg: WebTransportPortMessage): void {
        this.messagesReceived++;
        if (msg.t === 'return') {
            this._free.push(new Float32Array(msg.buffer));
            this.onReport?.(msg.epoch, msg.played);
            this.onCredit?.();
        } else if (msg.t === 'flushed') {
            this.onReport?.(msg.prevEpoch, msg.prevPlayed);
            this.onReport?.(msg.epoch, msg.played);
        }
    }
}

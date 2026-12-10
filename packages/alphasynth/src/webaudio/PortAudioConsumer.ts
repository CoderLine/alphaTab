import type { WebTransportPortMessage } from '@coderline/alphasynth/webaudio/WebTransportProtocol';

/** One received chunk: interleaved stereo `data`, `frames` valid, `pos` frames already played. */
class QueuedChunk {
    readonly epoch: number;
    readonly data: Float32Array;
    readonly frames: number;
    pos: number = 0;

    constructor(epoch: number, data: Float32Array, frames: number) {
        this.epoch = epoch;
        this.data = data;
        this.frames = frames;
    }
}

/**
 * Counters for diagnostics and the transport benchmark. Times are in seconds of the consumer clock.
 *
 * @internal
 */
export interface PortAudioConsumerStats {
    /** Messages received from the sink. */
    messagesIn: number;
    /** Messages posted to the sink. */
    messagesOut: number;
    /** Chunks received (all epochs). */
    chunksIn: number;
    /** Frames of audio played (all epochs, including fades). */
    framesPlayed: number;
    /** Render calls that ran out of audio mid-epoch and were followed by more audio of that epoch. */
    underrunQuanta: number;
    /** Frames of silence output inside such gaps. */
    underrunFrames: number;
    /** Flushes received. */
    flushes: number;
    /** Clock time a flush was last received. */
    lastFlushTime: number;
    /** Clock time the last fade finished (or the flush completed without a fade). */
    lastFadeEndTime: number;
    /** Clock time the first frame of the current epoch was played (-1 = not yet). */
    epochStartTime: number;
    /** Current epoch and frames played in it. */
    epoch: number;
    played: number;
    /** Frames currently queued for the current epoch. */
    queuedFrames: number;
    /** One-shots received. */
    oneShotsIn: number;
    /** One-shot frames mixed into the output (a fading replaced one included). */
    oneShotFramesPlayed: number;
}

/**
 * Audio-thread end of the web transport: queues chunks from a `PortAudioSink`,
 * plays them into planar output buffers, and sends each chunk back (with a
 * position report) once played or dropped.
 *
 * Pure TypeScript with injected `post` and `clock`, used by the AudioWorklet
 * processor (`SynthProcessor`) and by the ScriptProcessor fallback on the main
 * thread.
 *
 * Flush: on `{t:'flush', epoch, fadeFrames}` the consumer keeps just enough
 * queued audio to fade the current playback position to silence over
 * `fadeFrames` (linear), returns everything else, and returns late chunks of
 * older epochs unplayed. When the fade ends it posts `flushed` with the final
 * frame count of the faded epoch. Underruns output silence and do not advance
 * the played count.
 *
 * One-shot: a `{t:'oneShot'}` buffer is added to the output after the song
 * frames are filled, also while no song audio plays. It is not counted as
 * played, not returned and not touched by flushes; a new one replaces it, the
 * replaced one fading out over the message's `fadeFrames`.
 *
 * @internal
 */
export class PortAudioConsumer {
    private readonly _post: (msg: WebTransportPortMessage, transfer: Transferable[]) => void;
    private readonly _clock: () => number;
    private readonly _queue: QueuedChunk[] = [];
    private readonly _fadeQueue: QueuedChunk[] = [];

    private _epoch: number = 0;
    private _played: number = 0;
    private _queuedFrames: number = 0;

    private _fading: boolean = false;
    private _fadeEpoch: number = 0;
    private _fadePlayed: number = 0;
    private _fadeRemaining: number = 0;
    private _fadeTotal: number = 0;

    private _starvedCalls: number = 0;
    private _starvedFrames: number = 0;

    private _oneShot: Float32Array | null = null;
    private _oneShotFrames: number = 0;
    private _oneShotPos: number = 0;
    private _oneShotFadeOut: Float32Array | null = null;
    private _fadeOutPos: number = 0;
    private _fadeOutRemaining: number = 0;
    private _fadeOutTotal: number = 0;

    readonly stats: PortAudioConsumerStats = {
        messagesIn: 0,
        messagesOut: 0,
        chunksIn: 0,
        framesPlayed: 0,
        underrunQuanta: 0,
        underrunFrames: 0,
        flushes: 0,
        lastFlushTime: -1,
        lastFadeEndTime: -1,
        epochStartTime: -1,
        epoch: 0,
        played: 0,
        queuedFrames: 0,
        oneShotsIn: 0,
        oneShotFramesPlayed: 0
    };

    constructor(post: (msg: WebTransportPortMessage, transfer: Transferable[]) => void, clock: () => number) {
        this._post = post;
        this._clock = clock;
    }

    /** Current epoch (the last flush received). */
    get epoch(): number {
        return this._epoch;
    }

    /** Frames of the current epoch played so far. */
    get played(): number {
        return this._played;
    }

    /** Frames of the current epoch waiting to be played. */
    get queuedFrames(): number {
        return this._queuedFrames;
    }

    /** True while a flush fade is playing. */
    get isFading(): boolean {
        return this._fading;
    }

    /** Handles a message from the sink. */
    receive(msg: WebTransportPortMessage): void {
        this.stats.messagesIn++;
        if (msg.t === 'chunk') {
            this.stats.chunksIn++;
            const chunk = new QueuedChunk(msg.epoch, new Float32Array(msg.buffer), msg.frames);
            if (msg.epoch !== this._epoch) {
                this._return(chunk);
                return;
            }
            if (this._starvedCalls > 0) {
                this.stats.underrunQuanta += this._starvedCalls;
                this.stats.underrunFrames += this._starvedFrames;
                this._starvedCalls = 0;
                this._starvedFrames = 0;
            }
            this._queue.push(chunk);
            this._queuedFrames += msg.frames;
        } else if (msg.t === 'flush') {
            this._flush(msg.epoch, msg.fadeFrames);
        } else if (msg.t === 'oneShot') {
            this._startOneShot(new Float32Array(msg.buffer), msg.frames, msg.fadeFrames);
        }
    }

    /** True while a one-shot (or a replaced one fading out) sounds. */
    get isPlayingOneShot(): boolean {
        return this._oneShot !== null || this._oneShotFadeOut !== null;
    }

    private _startOneShot(data: Float32Array, frames: number, fadeFrames: number): void {
        this.stats.oneShotsIn++;
        const current = this._oneShot;
        const left = this._oneShotFrames - this._oneShotPos;
        if (current !== null && left > 0 && fadeFrames > 0) {
            this._oneShotFadeOut = current;
            this._fadeOutPos = this._oneShotPos;
            this._fadeOutRemaining = Math.min(left, fadeFrames);
            this._fadeOutTotal = fadeFrames;
        } else {
            this._oneShotFadeOut = null;
        }
        this._oneShot = frames > 0 ? data : null;
        this._oneShotFrames = frames;
        this._oneShotPos = 0;
    }

    /** Adds the one-shot (and a replaced one fading out) to `left[0..frames)` / `right[0..frames)`. */
    private _mixOneShot(left: Float32Array, right: Float32Array, frames: number): void {
        const fading = this._oneShotFadeOut;
        if (fading !== null) {
            const n = Math.min(frames, this._fadeOutRemaining);
            const total = this._fadeOutTotal;
            let remaining = this._fadeOutRemaining;
            let src = this._fadeOutPos * 2;
            for (let k = 0; k < n; k++) {
                remaining--;
                const gain = remaining / total;
                left[k] += fading[src] * gain;
                if (right !== left) {
                    right[k] += fading[src + 1] * gain;
                }
                src += 2;
            }
            this._fadeOutPos += n;
            this._fadeOutRemaining = remaining;
            this.stats.oneShotFramesPlayed += n;
            if (remaining <= 0) {
                this._oneShotFadeOut = null;
            }
        }
        const data = this._oneShot;
        if (data !== null) {
            const n = Math.min(frames, this._oneShotFrames - this._oneShotPos);
            let src = this._oneShotPos * 2;
            for (let k = 0; k < n; k++) {
                left[k] += data[src];
                if (right !== left) {
                    right[k] += data[src + 1];
                }
                src += 2;
            }
            this._oneShotPos += n;
            this.stats.oneShotFramesPlayed += n;
            if (this._oneShotPos >= this._oneShotFrames) {
                this._oneShot = null;
            }
        }
    }

    /** Fills `left[0..frames)` / `right[0..frames)` with queued audio (silence when none). */
    render(left: Float32Array, right: Float32Array, frames: number): void {
        let i = 0;
        while (i < frames) {
            if (this._fading) {
                i = this._renderFade(left, right, i, frames);
                continue;
            }
            const head = this._queue.length > 0 ? this._queue[0] : null;
            if (head === null) {
                left.fill(0, i, frames);
                right.fill(0, i, frames);
                if (this._played > 0) {
                    this._starvedCalls++;
                    this._starvedFrames += frames - i;
                }
                break;
            }
            if (this._played === 0 && head.pos === 0) {
                this.stats.epochStartTime = this._clock();
            }
            const n = Math.min(frames - i, head.frames - head.pos);
            const data = head.data;
            let src = head.pos * 2;
            for (let k = 0; k < n; k++) {
                left[i + k] = data[src];
                right[i + k] = data[src + 1];
                src += 2;
            }
            head.pos += n;
            i += n;
            this._played += n;
            this._queuedFrames -= n;
            this.stats.framesPlayed += n;
            if (head.pos >= head.frames) {
                this._queue.shift();
                this._return(head);
            }
        }
        if (this._oneShot !== null || this._oneShotFadeOut !== null) {
            this._mixOneShot(left, right, frames);
        }
    }

    private _renderFade(left: Float32Array, right: Float32Array, start: number, frames: number): number {
        const head = this._fadeQueue.length > 0 ? this._fadeQueue[0] : null;
        if (head === null || this._fadeRemaining <= 0) {
            this._endFade();
            return start;
        }
        const n = Math.min(frames - start, head.frames - head.pos, this._fadeRemaining);
        const data = head.data;
        const total = this._fadeTotal;
        let remaining = this._fadeRemaining;
        let src = head.pos * 2;
        for (let k = 0; k < n; k++) {
            remaining--;
            const gain = remaining / total;
            left[start + k] = data[src] * gain;
            right[start + k] = data[src + 1] * gain;
            src += 2;
        }
        head.pos += n;
        this._fadeRemaining = remaining;
        this._fadePlayed += n;
        this.stats.framesPlayed += n;
        if (head.pos >= head.frames) {
            this._fadeQueue.shift();
            this._return(head);
        }
        if (this._fadeRemaining <= 0) {
            this._endFade();
        }
        return start + n;
    }

    private _flush(epoch: number, fadeFrames: number): void {
        this.stats.flushes++;
        this.stats.lastFlushTime = this._clock();
        this._starvedCalls = 0;
        this._starvedFrames = 0;

        if (this._fading) {
            // A flush during a fade keeps fading the older audio, at most `fadeFrames` longer.
            if (fadeFrames < this._fadeRemaining) {
                const gain = this._fadeRemaining / this._fadeTotal;
                this._fadeRemaining = fadeFrames;
                this._fadeTotal = gain > 0 ? fadeFrames / gain : 1;
            }
            this._returnAll(this._queue);
        } else {
            this._fadeEpoch = this._epoch;
            this._fadePlayed = this._played;
            let covered = 0;
            while (this._queue.length > 0 && covered < fadeFrames) {
                const chunk = this._queue.shift() as QueuedChunk;
                covered += chunk.frames - chunk.pos;
                this._fadeQueue.push(chunk);
            }
            this._returnAll(this._queue);
            const fade = Math.min(covered, fadeFrames);
            if (fade > 0) {
                this._fading = true;
                this._fadeRemaining = fade;
                this._fadeTotal = fade;
            }
        }

        this._epoch = epoch;
        this._played = 0;
        this._queuedFrames = 0;
        this.stats.epochStartTime = -1;
        if (!this._fading) {
            this._postFlushed();
        }
    }

    private _endFade(): void {
        // Returned while still fading so their reports belong to the faded
        // epoch and cannot overtake the final count in `flushed`.
        this._returnAll(this._fadeQueue);
        this._fading = false;
        this._fadeRemaining = 0;
        this._postFlushed();
    }

    private _postFlushed(): void {
        this.stats.lastFadeEndTime = this._clock();
        this._send(
            {
                t: 'flushed',
                prevEpoch: this._fadeEpoch,
                prevPlayed: this._fadePlayed,
                epoch: this._epoch,
                played: this._played
            },
            []
        );
        this._fadeEpoch = this._epoch;
        this._fadePlayed = this._played;
    }

    private _returnAll(chunks: QueuedChunk[]): void {
        while (chunks.length > 0) {
            this._return(chunks.shift() as QueuedChunk);
        }
    }

    private _return(chunk: QueuedChunk): void {
        const buffer = chunk.data.buffer as ArrayBuffer;
        const epoch = this._fading ? this._fadeEpoch : this._epoch;
        const played = this._fading ? this._fadePlayed : this._played;
        this._send({ t: 'return', buffer: buffer, epoch: epoch, played: played }, [buffer]);
    }

    private _send(msg: WebTransportPortMessage, transfer: Transferable[]): void {
        this.stats.messagesOut++;
        this._post(msg, transfer);
    }

    /** A copy of {@link stats} with the live fields (epoch, played, queued) filled in. */
    snapshot(): PortAudioConsumerStats {
        this.stats.epoch = this._epoch;
        this.stats.played = this._played;
        this.stats.queuedFrames = this._queuedFrames;
        return { ...this.stats };
    }
}

import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { SynthWorkerHandler, SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';

/**
 * A chunk or flush travelling from the sink to the scripted consumer, or a
 * chunk waiting in the consumer.
 *
 * @internal
 */
export class ScriptedSinkItem {
    readonly isFlush: boolean;
    readonly epoch: number;
    readonly fadeFrames: number;
    readonly data: Float32Array;
    readonly frames: number;
    pos: number = 0;

    constructor(isFlush: boolean, epoch: number, fadeFrames: number, data: Float32Array, frames: number) {
        this.isFlush = isFlush;
        this.epoch = epoch;
        this.fadeFrames = fadeFrames;
        this.data = data;
        this.frames = frames;
    }
}

/**
 * A consumer position report waiting for delivery to the handler.
 *
 * @internal
 */
export class ScriptedSinkReport {
    readonly epoch: number;
    readonly played: number;

    constructor(epoch: number, played: number) {
        this.epoch = epoch;
        this.played = played;
    }
}

/**
 * {@link ISynthAudioSink} test double with a scripted consumer, modelled on the
 * web transport: written frames are grouped into chunks of `chunkFrames`
 * (0 = every write is handed over at once), handed-over chunks and flushes
 * travel in order to the consumer (immediately, or when
 * {@link deliverToConsumer} is called while {@link deferMessages} is set), and
 * the consumer plays only when the test calls {@link consume}.
 *
 * On a flush the consumer drops queued audio; with `playFade` it first plays
 * up to `fadeFrames` of it with a linear fade. When the flush completes it
 * reports the final frame count of the old epoch and then the new epoch.
 * Reports reach the attached handler at the end of {@link consume}; reports
 * raised while the handler itself calls the sink (a flush) go through the
 * scheduler's microtask queue instead, never synchronously.
 *
 * `writableFrames` = capacity minus every frame not yet played or dropped.
 *
 * One-shots ({@link playOneShot}) reach the consumer at once and are added to
 * the output of {@link consume} like the web consumer does: after the song
 * frames, uncounted, untouched by flushes, a replaced one fading out.
 *
 * @internal
 */
export class ScriptedAudioSink implements ISynthAudioSink {
    readonly capacityFrames: number;
    readonly chunkFrames: number;
    readonly playFade: boolean;
    /** When true, chunks and flushes stay in flight until {@link deliverToConsumer}. */
    deferMessages: boolean = false;

    /** Fade lengths of every `flush` call, in call order. */
    readonly flushFades: Array<number> = [];
    /** Number of `commit` calls that handed over a partial chunk. */
    partialCommits: number = 0;
    /** Silent frames output while the consumer had nothing queued. */
    underrunFrames: number = 0;
    /** Every one-shot handed to {@link playOneShot}, in call order (exactly `2 * frames` floats each). */
    readonly oneShots: Array<Float32Array> = [];
    /** Fade lengths passed with each one-shot. */
    readonly oneShotFades: Array<number> = [];
    /** One-shot frames mixed into the output so far. */
    oneShotFramesPlayed: number = 0;
    /** Output frames of {@link consume} so far (silence included). */
    consumedFrames: number = 0;
    /** {@link consumedFrames} when each one-shot arrived: the output frame it starts at. */
    readonly oneShotStartFrames: Array<number> = [];

    private _handler: SynthWorkerHandler | null = null;
    private _scheduler: SynthWorkerOutput | null = null;
    private _producerEpoch: number = 0;
    private _pending: Float32Array;
    private _pendingFrames: number = 0;
    private readonly _inFlight: Array<ScriptedSinkItem> = [];
    private readonly _queue: Array<ScriptedSinkItem> = [];
    private readonly _fadeQueue: Array<ScriptedSinkItem> = [];
    private readonly _reports: Array<ScriptedSinkReport> = [];
    private _reportsScheduled: boolean = false;

    private _epoch: number = 0;
    private _played: number = 0;
    private _fading: boolean = false;
    private _fadeEpoch: number = 0;
    private _fadePlayed: number = 0;
    private _fadeRemaining: number = 0;
    private _fadeTotal: number = 0;

    private _oneShot: Float32Array | null = null;
    private _oneShotPos: number = 0;
    private _oneShotFadeOut: Float32Array | null = null;
    private _fadeOutPos: number = 0;
    private _fadeOutRemaining: number = 0;
    private _fadeOutTotal: number = 0;

    constructor(capacityFrames: number, chunkFrames: number, playFade: boolean) {
        this.capacityFrames = capacityFrames;
        this.chunkFrames = chunkFrames;
        this.playFade = playFade;
        this._pending = new Float32Array((chunkFrames > 0 ? chunkFrames : 128) * 2);
    }

    /** Capacity of `ms` milliseconds rounded up to whole 128-frame blocks, minus one block. */
    static forMilliseconds(ms: number, sampleRate: number): ScriptedAudioSink {
        const blocks = Math.ceil(Math.ceil((ms / 1000) * sampleRate) / 128);
        return new ScriptedAudioSink((blocks - 1) * 128, 0, false);
    }

    /** Routes reports to `handler` (via `scheduler.scheduleMicrotask`) and credits to `handler.requestRender`. */
    attach(handler: SynthWorkerHandler, scheduler: SynthWorkerOutput): void {
        this._handler = handler;
        this._scheduler = scheduler;
    }

    // ─── ISynthAudioSink ─────────────────────────────────────────────

    get writableFrames(): number {
        return this.capacityFrames - this.heldFrames;
    }

    write(samples: Float32Array, frames: number): void {
        if (this.chunkFrames === 0) {
            this._send(new ScriptedSinkItem(false, this._producerEpoch, 0, samples.slice(0, frames * 2), frames));
            return;
        }
        for (let f = 0; f < frames; f++) {
            this._pending[this._pendingFrames * 2] = samples[f * 2];
            this._pending[this._pendingFrames * 2 + 1] = samples[f * 2 + 1];
            this._pendingFrames++;
            if (this._pendingFrames === this.chunkFrames) {
                this._handOver();
            }
        }
    }

    commit(): void {
        if (this._pendingFrames > 0) {
            this.partialCommits++;
            this._handOver();
        }
    }

    flush(fadeFrames: number): number {
        this._producerEpoch++;
        this._pendingFrames = 0;
        this.flushFades.push(fadeFrames);
        this._send(new ScriptedSinkItem(true, this._producerEpoch, fadeFrames, new Float32Array(0), 0));
        return this._producerEpoch;
    }

    playOneShot(samples: Float32Array, frames: number, fadeFrames: number): void {
        const copy = samples.slice(0, frames * 2);
        this.oneShots.push(copy);
        this.oneShotStartFrames.push(this.consumedFrames);
        this.oneShotFades.push(fadeFrames);
        const current = this._oneShot;
        if (current !== null && this._oneShotPos < current.length / 2 && fadeFrames > 0) {
            this._oneShotFadeOut = current;
            this._fadeOutPos = this._oneShotPos;
            this._fadeOutRemaining = Math.min(current.length / 2 - this._oneShotPos, fadeFrames);
            this._fadeOutTotal = fadeFrames;
        } else {
            this._oneShotFadeOut = null;
        }
        this._oneShot = frames > 0 ? copy : null;
        this._oneShotPos = 0;
    }

    // ─── Inspection ──────────────────────────────────────────────────

    /** True while a one-shot (or a replaced one fading out) sounds. */
    get isPlayingOneShot(): boolean {
        return this._oneShot !== null || this._oneShotFadeOut !== null;
    }

    /** Consumer epoch (the last flush the consumer has seen). */
    get epoch(): number {
        return this._epoch;
    }

    /** Epoch returned by the last `flush`. */
    get producerEpoch(): number {
        return this._producerEpoch;
    }

    /** Frames the consumer played in its current epoch. */
    get played(): number {
        return this._played;
    }

    /** True while the consumer plays a flush fade. */
    get isFading(): boolean {
        return this._fading;
    }

    /** Frames of the consumer's current epoch queued for playback. */
    get queuedFrames(): number {
        let n = 0;
        for (const item of this._queue) {
            n += item.frames - item.pos;
        }
        return n;
    }

    /** Frames counted against the capacity: pending, in flight, queued and fading. */
    get heldFrames(): number {
        let n = this._pendingFrames + this.queuedFrames;
        for (const item of this._inFlight) {
            n += item.frames;
        }
        for (const item of this._fadeQueue) {
            n += item.frames - item.pos;
        }
        return n;
    }

    /** Queued interleaved floats of the current epoch (ring-buffer style). */
    availableForRead(): number {
        return this.queuedFrames * 2;
    }

    /** Plays `floatCount / 2` frames into `dest` (ring-buffer style). */
    read(dest: Float32Array, floatCount: number): void {
        this.consume(floatCount / 2, dest);
    }

    // ─── Scripted consumer ───────────────────────────────────────────

    /** Delivers chunks and flushes held back by {@link deferMessages}. */
    deliverToConsumer(): void {
        while (this._inFlight.length > 0) {
            this._receive(this._inFlight.shift()!);
        }
    }

    /**
     * Plays up to `frames` frames (silence once the queue is empty), copying the
     * output into `dest` when given, then delivers the consumer's reports and
     * credits the handler. Returns the frames of audio actually played.
     */
    consume(frames: number, dest: Float32Array | null): number {
        let played = 0;
        let i = 0;
        while (i < frames) {
            if (this._fading) {
                const fadeHead = this._fadeQueue.length > 0 ? this._fadeQueue[0] : null;
                if (fadeHead === null || this._fadeRemaining <= 0) {
                    this._endFade();
                    continue;
                }
                const fadeFrames = Math.min(frames - i, fadeHead.frames - fadeHead.pos, this._fadeRemaining);
                for (let k = 0; k < fadeFrames; k++) {
                    this._fadeRemaining--;
                    const gain = this._fadeRemaining / this._fadeTotal;
                    if (dest !== null) {
                        dest[(i + k) * 2] = fadeHead.data[(fadeHead.pos + k) * 2] * gain;
                        dest[(i + k) * 2 + 1] = fadeHead.data[(fadeHead.pos + k) * 2 + 1] * gain;
                    }
                }
                fadeHead.pos += fadeFrames;
                i += fadeFrames;
                played += fadeFrames;
                this._fadePlayed += fadeFrames;
                if (fadeHead.pos >= fadeHead.frames) {
                    this._fadeQueue.shift();
                }
                if (this._fadeRemaining <= 0) {
                    this._endFade();
                }
                continue;
            }
            const head = this._queue.length > 0 ? this._queue[0] : null;
            if (head === null) {
                if (dest !== null) {
                    dest.fill(0, i * 2, frames * 2);
                }
                this.underrunFrames += frames - i;
                break;
            }
            const n = Math.min(frames - i, head.frames - head.pos);
            if (dest !== null) {
                dest.set(head.data.subarray(head.pos * 2, (head.pos + n) * 2), i * 2);
            }
            head.pos += n;
            i += n;
            played += n;
            this._played += n;
            if (head.pos >= head.frames) {
                this._queue.shift();
            }
        }
        this._mixOneShot(frames, dest);
        this.consumedFrames += frames;
        if (this._fading) {
            this._report(this._fadeEpoch, this._fadePlayed);
        } else {
            this._report(this._epoch, this._played);
        }
        this.deliverReports();
        if (this._handler !== null) {
            this._handler.requestRender();
        }
        return played;
    }

    /** Delivers queued reports to the attached handler now. */
    deliverReports(): void {
        this._reportsScheduled = false;
        while (this._reports.length > 0) {
            const r = this._reports.shift()!;
            if (this._handler !== null) {
                this._handler.onSamplesPlayed(r.epoch, r.played);
            }
        }
    }

    private _mixOneShot(frames: number, dest: Float32Array | null): void {
        const fading = this._oneShotFadeOut;
        if (fading !== null) {
            const n = Math.min(frames, this._fadeOutRemaining);
            for (let k = 0; k < n; k++) {
                this._fadeOutRemaining--;
                const gain = this._fadeOutRemaining / this._fadeOutTotal;
                if (dest !== null) {
                    dest[k * 2] += fading[(this._fadeOutPos + k) * 2] * gain;
                    dest[k * 2 + 1] += fading[(this._fadeOutPos + k) * 2 + 1] * gain;
                }
            }
            this._fadeOutPos += n;
            this.oneShotFramesPlayed += n;
            if (this._fadeOutRemaining <= 0) {
                this._oneShotFadeOut = null;
            }
        }
        const data = this._oneShot;
        if (data !== null) {
            const n = Math.min(frames, data.length / 2 - this._oneShotPos);
            if (dest !== null) {
                for (let k = 0; k < n * 2; k++) {
                    dest[k] += data[this._oneShotPos * 2 + k];
                }
            }
            this._oneShotPos += n;
            this.oneShotFramesPlayed += n;
            if (this._oneShotPos * 2 >= data.length) {
                this._oneShot = null;
            }
        }
    }

    private _handOver(): void {
        this._send(
            new ScriptedSinkItem(
                false,
                this._producerEpoch,
                0,
                this._pending.slice(0, this._pendingFrames * 2),
                this._pendingFrames
            )
        );
        this._pendingFrames = 0;
    }

    private _send(item: ScriptedSinkItem): void {
        if (this.deferMessages) {
            this._inFlight.push(item);
        } else {
            this._receive(item);
        }
    }

    private _receive(item: ScriptedSinkItem): void {
        if (!item.isFlush) {
            if (item.epoch === this._epoch) {
                this._queue.push(item);
            }
            return;
        }
        if (this._fading) {
            if (item.fadeFrames < this._fadeRemaining) {
                const gain = this._fadeRemaining / this._fadeTotal;
                this._fadeRemaining = item.fadeFrames;
                this._fadeTotal = gain > 0 ? item.fadeFrames / gain : 1;
            }
        } else {
            this._fadeEpoch = this._epoch;
            this._fadePlayed = this._played;
            let covered = 0;
            while (this.playFade && this._queue.length > 0 && covered < item.fadeFrames) {
                const chunk = this._queue.shift()!;
                covered += chunk.frames - chunk.pos;
                this._fadeQueue.push(chunk);
            }
            const fade = Math.min(covered, item.fadeFrames);
            if (fade > 0) {
                this._fading = true;
                this._fadeRemaining = fade;
                this._fadeTotal = fade;
            }
        }
        this._queue.splice(0, this._queue.length);
        this._epoch = item.epoch;
        this._played = 0;
        if (!this._fading) {
            this._flushed();
        }
    }

    private _endFade(): void {
        this._fading = false;
        this._fadeRemaining = 0;
        this._fadeQueue.splice(0, this._fadeQueue.length);
        this._flushed();
    }

    private _flushed(): void {
        this._report(this._fadeEpoch, this._fadePlayed);
        this._report(this._epoch, this._played);
        this._fadeEpoch = this._epoch;
        this._fadePlayed = this._played;
    }

    private _report(epoch: number, played: number): void {
        this._reports.push(new ScriptedSinkReport(epoch, played));
        if (!this._reportsScheduled && this._scheduler !== null) {
            this._reportsScheduled = true;
            this._scheduler.scheduleMicrotask(() => this.deliverReports());
        }
    }
}

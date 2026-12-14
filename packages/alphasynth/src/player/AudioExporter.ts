import type { AudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';

/**
 * Internal hook used by {@link AudioExporter} to dispatch a render request to
 * the worker handler. The concrete implementation wires the request through
 * whatever transport `SynthPlayer` uses (Web Worker postMessage, native pipe,
 * etc.). Lives next to `AudioExporter` so the facade stays transport-agnostic.
 *
 * @internal
 */
export interface AudioExporterTransport {
    /** Sends an `alphasynth.exporter.render` request for `milliseconds` worth of audio. */
    sendRender(exporterId: number, milliseconds: number): void;
    /** Sends an `alphasynth.exporter.dispose` request. */
    sendDispose(exporterId: number): void;
}

/**
 * Main-thread Promise facade over the worker-hosted `AudioExporterCore`.
 *
 * Each call to {@link render} posts an `alphasynth.exporter.render` message
 * and resolves the returned Promise when the worker replies. A single
 * exporter serves one render at a time — a second `render` while the first
 * is still pending rejects with `Error('render already in progress')`. Any
 * `exporter.error` reply rejects the in-flight Promise; if no Promise is
 * pending when the error arrives, it is stored and rejects the next
 * {@link render} call.
 *
 * Does not use the `async`/`await` keywords — Promises are constructed via
 * `Promise.withResolvers()` so the transpiler emits `suspend fun` (Kotlin) /
 * `Task`-returning methods (C#). `@async` on `render` flags the transpiler.
 *
 * @remarks
 * Instances are obtained from `SynthPlayer.createAudioExporter` (Promise) or
 * the callback-style `createAudioExporterCallback`; never construct directly.
 *
 * @internal
 */
export class AudioExporter {
    private readonly _exporterId: number;
    private readonly _transport: AudioExporterTransport;

    private _pendingResolve: ((chunk: AudioExportChunk | null) => void) | null = null;
    private _pendingReject: ((err: Error) => void) | null = null;
    /** Error received while no render was in flight; consumed by the next render. */
    private _pendingError: Error | null = null;
    private _destroyed: boolean = false;

    constructor(exporterId: number, transport: AudioExporterTransport) {
        this._exporterId = exporterId;
        this._transport = transport;
    }

    /** Worker-side id for this exporter (matches the protocol messages). */
    get exporterId(): number {
        return this._exporterId;
    }

    /**
     * Renders the next chunk of up to `milliseconds` worth of audio.
     *
     * Resolves with `null` when the exporter has reached the end of the
     * requested playback range (or end of song). The worker caps per-reply
     * chunk size internally and may split longer requests into several
     * `rendered` messages — only the final one arrives at this facade because
     * intermediate replies are absorbed by the demultiplexer in
     * `SynthPlayer`. Callers therefore always see chunk lengths ≈ requested.
     *
     * Rejects with `Error('render already in progress')` if called while a
     * prior render has not resolved. Rejects with the error message delivered
     * by the worker if the exporter faulted.
     *
     * @async
     */
    render(milliseconds: number): Promise<AudioExportChunk | null> {
        if (this._destroyed) {
            return Promise.reject(new Error('exporter destroyed'));
        }
        if (this._pendingError !== null) {
            const stored = this._pendingError;
            this._pendingError = null;
            return Promise.reject(stored);
        }
        if (this._pendingResolve !== null) {
            return Promise.reject(new Error('render already in progress'));
        }
        return new Promise<AudioExportChunk | null>(
            (resolve: (chunk: AudioExportChunk | null) => void, reject: (err: Error) => void) => {
                this._pendingResolve = resolve;
                this._pendingReject = reject;
                this._transport.sendRender(this._exporterId, milliseconds);
            }
        );
    }

    /**
     * Releases the worker-side exporter and drops any pending state. Safe to
     * call multiple times. Any in-flight `render` Promise is rejected with an
     * `exporter destroyed` error.
     */
    destroy(): void {
        if (this._destroyed) {
            return;
        }
        this._destroyed = true;
        if (this._pendingReject !== null) {
            const reject = this._pendingReject;
            this._pendingResolve = null;
            this._pendingReject = null;
            reject(new Error('exporter destroyed'));
        }
        this._transport.sendDispose(this._exporterId);
    }

    // ─── Wiring used by SynthPlayer's demultiplexer ───────────────────

    /**
     * Resolves the in-flight render with the given chunk (or `null` for
     * end-of-stream). No-op when no render is pending — worker replies
     * arriving post-dispose are silently dropped.
     */
    deliverChunk(chunk: AudioExportChunk | null): void {
        if (this._pendingResolve === null) {
            return;
        }
        const resolve = this._pendingResolve;
        this._pendingResolve = null;
        this._pendingReject = null;
        resolve(chunk);
    }

    /**
     * Rejects the in-flight render with the given error message. When no
     * render is pending, stores the error so the next `render` call rejects
     * (matches the phase-doc edge-case policy).
     */
    deliverError(message: string): void {
        const err = new Error(message);
        if (this._pendingReject !== null) {
            const reject = this._pendingReject;
            this._pendingResolve = null;
            this._pendingReject = null;
            reject(err);
        } else {
            this._pendingError = err;
        }
    }
}

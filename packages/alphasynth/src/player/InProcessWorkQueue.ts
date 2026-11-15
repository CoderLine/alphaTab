/**
 * Runs work in the calling thread to completion, for a {@link SynthWorkerHandler} or a
 * {@link PlaybackTimeline} hosted there: work arriving while other work runs (from a callback it
 * triggered) is queued and runs in order, after the current work and the work it scheduled,
 * before the outermost call returns. Work arriving before {@link start} is kept until then.
 *
 * @internal
 */
export class InProcessWorkQueue {
    private readonly _inbox: (() => void)[] = [];
    private readonly _scheduled: (() => void)[] = [];
    private _started: boolean = false;
    private _busy: boolean = false;
    private _destroyed: boolean = false;

    public get isStarted(): boolean {
        return this._started;
    }

    /**
     * Runs `init` as the first work, then everything queued so far.
     */
    public start(init: () => void): void {
        if (this._started || this._destroyed) {
            return;
        }
        this._started = true;
        this._busy = true;
        try {
            init();
        } finally {
            this._busy = false;
        }
        this._drain();
    }

    /**
     * Queues `work`; it runs at once when the queue is started and idle.
     */
    public enqueue(work: () => void): void {
        if (this._destroyed) {
            return;
        }
        this._inbox.push(work);
        if (this._started && !this._busy) {
            this._drain();
        }
    }

    /**
     * Queues `callback` as work the running work scheduled (a microtask or timeout of a handler):
     * it runs before the next queued work.
     */
    public schedule(callback: () => void): void {
        if (this._destroyed) {
            return;
        }
        this._scheduled.push(callback);
        if (this._started && !this._busy) {
            this._drain();
        }
    }

    /** Drops all queued work; nothing runs afterwards. */
    public destroy(): void {
        this._destroyed = true;
        this._inbox.splice(0, this._inbox.length);
        this._scheduled.splice(0, this._scheduled.length);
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

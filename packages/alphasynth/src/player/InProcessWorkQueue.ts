import { ThreadLock } from '@coderline/alphasynth/player/ThreadLock';

/**
 * Runs work in the calling thread to completion, for a {@link SynthWorkerHandler} or a
 * {@link PlaybackTimeline} hosted there: work arriving while other work runs (from a callback it
 * triggered) is queued and runs in order, after the current work and the work it scheduled,
 * before the outermost call returns. Work arriving before {@link start} is kept until then.
 *
 * Several threads can add work. It never runs in parallel: the thread that finds the queue idle runs
 * its work and everything added meanwhile, the calls of the others return at once. Work that throws
 * does not keep the rest from running; the thread running it gets the exception afterwards.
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
        return ThreadLock.run(this, () => this._started);
    }

    /**
     * Runs `init` as the first work, then everything queued so far.
     */
    public start(init: () => void): void {
        const claimed = ThreadLock.run(this, () => {
            if (this._started || this._destroyed) {
                return false;
            }
            this._started = true;
            return this._claim();
        });
        if (claimed) {
            this._run(init);
        }
    }

    /**
     * Queues `work`; it runs at once when the queue is started and idle.
     */
    public enqueue(work: () => void): void {
        this._add(this._inbox, work);
    }

    /**
     * Queues `callback` as work the running work scheduled (a microtask or timeout of a handler):
     * it runs before the next queued work.
     */
    public schedule(callback: () => void): void {
        this._add(this._scheduled, callback);
    }

    /**
     * Drops all queued work and runs `last`: at once when the queue is idle, otherwise after the
     * running work. Nothing runs afterwards.
     */
    public destroy(last: () => void): void {
        const claimed = ThreadLock.run(this, () => {
            if (this._destroyed) {
                return false;
            }
            this._destroyed = true;
            this._inbox.splice(0, this._inbox.length);
            this._scheduled.splice(0, this._scheduled.length);
            this._inbox.push(last);
            return this._claim();
        });
        if (claimed) {
            this._run(null);
        }
    }

    private _add(list: (() => void)[], work: () => void): void {
        const claimed = ThreadLock.run(this, () => {
            if (this._destroyed) {
                return false;
            }
            list.push(work);
            return this._started && this._claim();
        });
        if (claimed) {
            this._run(null);
        }
    }

    /** Whether the queue was idle: the caller has to {@link _run} it then. Called in the lock. */
    private _claim(): boolean {
        const idle = !this._busy;
        this._busy = true;
        return idle;
    }

    /**
     * Runs `first`, then the scheduled work, then the next queued work, until both are empty.
     */
    private _run(first: (() => void) | null): void {
        let failed = true;
        try {
            let work = first ?? this._next();
            while (work !== null) {
                work();
                work = this._next();
            }
            failed = false;
        } finally {
            if (failed) {
                this._run(null);
            }
        }
    }

    /** The next work, or `null` and the queue is idle. */
    private _next(): (() => void) | null {
        return ThreadLock.run<(() => void) | null>(this, () => {
            if (this._scheduled.length > 0) {
                return this._scheduled.shift()!;
            }
            if (this._inbox.length > 0) {
                return this._inbox.shift()!;
            }
            this._busy = false;
            return null;
        });
    }
}

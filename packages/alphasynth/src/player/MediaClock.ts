/**
 * How {@link MediaClock.observe} classified a media time.
 *
 * @internal
 */
export enum MediaObservation {
    /** The media reports the time it reported before: no new information about its progress. */
    Unchanged = 0,
    /** The media progressed as predicted, possibly late or with a stale value. */
    Sync = 1,
    /** The media is further ahead than the prediction allows: it jumped forward on its own. */
    ForwardSeek = 2,
    /** The media reports a time earlier than before: it jumped back on its own. */
    BackwardSeek = 3
}

/**
 * The media clock's current line: the media was at {@link mediaTimeMs} at moment
 * {@link observedAtMs} and advances {@link rate} milliseconds per millisecond.
 *
 * @record
 * @internal
 */
export interface MediaLine {
    /**
     * Changes with every seek and speed change, and when a media settles away from the line of a
     * speed change, so a follower can tell a new line from a corrected one.
     */
    lineId: number;
    /** Media time of the anchor in milliseconds. */
    mediaTimeMs: number;
    /** Moment of the anchor in milliseconds of the {@link ISynthClock}. */
    observedAtMs: number;
    /** Media milliseconds per clock millisecond. */
    rate: number;
    /** Whether the media is seen advancing at the moment the line was taken. */
    moving: boolean;
    /** Whether playback was requested (play without a later pause or stop). */
    playing: boolean;
}

/**
 * Follows a media (backing track, video, a host's player) from pairs of media time and the
 * moment it was observed, and predicts its time for any later moment.
 *
 * Each media time is compared with the prediction for the moment it was observed: earlier than
 * the previous time by a millisecond or more is a backward seek, beyond the prediction by more
 * than {@link toleranceMs} a forward seek, anything else a sync, also when it arrives late or
 * carries a stale value. A sync anchors the line on the observations of the last seconds; the
 * rate starts at the requested playback speed and is then measured from the media's own
 * progress, so a media ignoring the requested speed is still followed. The measured rate
 * survives seeks and restarts at a speed change. Seeks requested by the player ({@link seek})
 * anchor the line at their target.
 *
 * After play, a seek or a stall the line moves once the media advances at
 * {@link MinStartRateFraction} of the line's rate or faster over a step of at least
 * {@link MinStartStepMs} of clock or media time (since the previous such step, or the play or
 * seek), or has advanced {@link MinToleranceMs} in all. A media starting its output may first
 * report a few milliseconds at about half its rate and then stand still for up to 300 ms (an
 * audio element in Chromium); until it advances at its rate the line stays at its latest time
 * with the rate unchanged, so start-up progress neither puts the line ahead of the media nor
 * enters the measured rate. After a speed change a media may play on at its old rate for up to 250 ms
 * (Chromium): for {@link SpeedSettleMs} the line follows the latest media time at the new speed,
 * then the rate window starts afresh, and a media settled {@link SpeedResyncMs} or more away from
 * the line the speed change started gets a new line, so a follower restarts where it is. When
 * the media stops advancing unannounced, {@link isMoving} turns false after {@link horizonMs}.
 * Tolerance and horizon are one quantity: twice the median of the last eight intervals between
 * media changes, at least {@link MinToleranceMs} of media time, so a follower that ran on during a
 * stall is never further ahead than the tolerance. Free of platform dependencies; moments come
 * from the caller.
 *
 * @internal
 */
export class MediaClock {
    /** Lower bound of the tolerance in media milliseconds. */
    public static readonly MinToleranceMs: number = 250;
    /** Progress slower than this fraction of the line's rate after play, a seek or a stall is start-up progress. */
    public static readonly MinStartRateFraction: number = 0.65;
    /** A start-up step shorter than this in clock and in media milliseconds is measured together with the next one. */
    public static readonly MinStartStepMs: number = 2;
    /** After a speed change the rate window restarts with the first media time at least this many clock milliseconds later. */
    public static readonly SpeedSettleMs: number = 250;
    /** A media settled this many media milliseconds or more away from the line of its speed change starts a new line. */
    public static readonly SpeedResyncMs: number = 20;
    /** A media time less than this many milliseconds before the previous one counts as unchanged: media round their time. */
    private static readonly _roundingMs: number = 1;
    /** Number of intervals between media changes the median is taken over. */
    private static readonly _intervalCount: number = 8;
    /** Observations older than this (clock milliseconds) leave the rate window. */
    private static readonly _rateWindowMs: number = 3000;
    /** The rate is measured once the window spans at least this many clock milliseconds. */
    private static readonly _minRateSpanMs: number = 250;

    private _speed: number = 1;
    private _rate: number = 1;
    private _playing: boolean = false;
    private _running: boolean = false;
    private _lineId: number = 0;
    private _anchorMedia: number = 0;
    private _anchorMoment: number = 0;
    /** Moment of the last play, seek or stall, or of the end of the latest start-up step; the media is expected to advance from then on. */
    private _armedMoment: number = 0;
    /** The media time at the last play, seek or stall. */
    private _startMedia: number = 0;
    /** The media time at {@link _armedMoment}: where the current start-up step began. */
    private _stepMedia: number = 0;
    /** Whether the line follows the latest media time at the requested speed since a speed change. */
    private _settling: boolean = false;
    private _speedMoment: number = 0;
    private _speedMedia: number = 0;
    private _lastMedia: number = 0;
    private _lastChangeMoment: number = 0;
    private readonly _intervals: Array<number> = [];
    private readonly _sorted: Array<number> = [];
    private readonly _pointMedia: Array<number> = [];
    private readonly _pointMoments: Array<number> = [];

    /** The playback speed requested from the media. */
    public get speed(): number {
        return this._speed;
    }

    /** The media milliseconds per clock millisecond of the current line. */
    public get rate(): number {
        return this._rate;
    }

    public get lineId(): number {
        return this._lineId;
    }

    /** Whether playback was requested. */
    public get isPlaying(): boolean {
        return this._playing;
    }

    /** The media time of the last change, or the target of the last seek. */
    public get lastMediaTimeMs(): number {
        return this._lastMedia;
    }

    /** The median of the last eight intervals between media changes in clock milliseconds; 0 before the first. */
    public get intervalMs(): number {
        const n = this._intervals.length;
        if (n === 0) {
            return 0;
        }
        const sorted = this._sorted;
        sorted.splice(0, sorted.length);
        for (let i = 0; i < n; i++) {
            sorted.push(this._intervals[i]);
        }
        sorted.sort((a: number, b: number) => a - b);
        return n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    }

    /** How far, in media milliseconds, a media time may lie beyond the prediction and still count as a sync. */
    public get toleranceMs(): number {
        const byInterval = 2 * this.intervalMs * this._rate;
        return Math.max(byInterval, MediaClock.MinToleranceMs);
    }

    /** How long, in clock milliseconds, the media counts as moving after its last change. */
    public get horizonMs(): number {
        return this.toleranceMs / this._rate;
    }

    /**
     * Starts following: the media is expected to advance from its last time from `moment` on.
     */
    public play(moment: number): void {
        this._playing = true;
        this._running = false;
        this._settling = false;
        this._armedMoment = moment;
        this._anchorMedia = this._lastMedia;
        this._anchorMoment = moment;
        this._startMedia = this._lastMedia;
        this._stepMedia = this._lastMedia;
        this._clearPoints();
    }

    /** Stops following: the media is expected to stand still. */
    public pause(moment: number): void {
        this._playing = false;
        this._running = false;
        this._settling = false;
        this._anchorMedia = this._lastMedia;
        this._anchorMoment = moment;
        this._clearPoints();
    }

    /** A seek the player requested: the line restarts at `mediaTimeMs` and waits for the media to advance. */
    public seek(mediaTimeMs: number, moment: number): void {
        this._restart(mediaTimeMs, moment);
    }

    /**
     * A playback speed change: the line restarts at its prediction for `moment` with the new speed
     * as rate. A media may play on at its old rate for a moment, so for {@link SpeedSettleMs} the
     * line follows the latest media time at the new speed, and the rate is measured from then on.
     */
    public setSpeed(speed: number, moment: number): void {
        let media: number;
        if (this._running) {
            media = this.predict(moment);
        } else if (this._playing) {
            media = this._anchorMedia + this._rate * (moment - this._armedMoment);
            this._armedMoment = moment;
            this._stepMedia = media;
        } else {
            media = this._anchorMedia;
        }
        this._speed = speed;
        this._rate = speed;
        this._anchorMedia = media;
        this._anchorMoment = moment;
        this._clearPoints();
        this._settling = this._running;
        this._speedMoment = moment;
        this._speedMedia = media;
        this._lineId++;
    }

    /**
     * Classifies the media time `mediaTimeMs` observed at `moment` and updates the line with it.
     */
    public observe(mediaTimeMs: number, moment: number): MediaObservation {
        const m = mediaTimeMs;
        if (m <= this._lastMedia && m > this._lastMedia - MediaClock._roundingMs) {
            return MediaObservation.Unchanged;
        }
        if (m < this._lastMedia) {
            this._restart(m, moment);
            return MediaObservation.BackwardSeek;
        }
        if (m > this._expected(moment) + this.toleranceMs) {
            this._restart(m, moment);
            return MediaObservation.ForwardSeek;
        }
        if (!this._playing) {
            this._lastMedia = m;
            this._lastChangeMoment = moment;
            this._anchorMedia = m;
            this._anchorMoment = moment;
            return MediaObservation.Sync;
        }

        const stalled = this._running && moment - this._lastChangeMoment > this.horizonMs;
        if (stalled) {
            // the media stood still: the window before the stall says nothing about its rate now;
            // the gap still counts as an interval, so a media reporting rarely is learned, while the
            // median keeps a single stall from widening the horizon
            this._clearPoints();
            this._addInterval(moment - this._lastChangeMoment);
            this._running = false;
            this._settling = false;
            this._anchorMedia = this._lastMedia;
            this._armedMoment = this._lastChangeMoment;
            this._startMedia = this._lastMedia;
            this._stepMedia = this._lastMedia;
        } else if (this._pointMoments.length > 0) {
            this._addInterval(moment - this._lastChangeMoment);
        } else if (this._intervals.length === 0) {
            this._addInterval(moment - this._armedMoment);
        }
        this._lastMedia = m;
        this._lastChangeMoment = moment;
        if (!this._running) {
            const step = moment - this._armedMoment;
            const progress = m - this._stepMedia;
            const measurable = step >= MediaClock.MinStartStepMs || progress >= MediaClock.MinStartStepMs;
            const started =
                (measurable && progress >= MediaClock.MinStartRateFraction * this._rate * step) ||
                m - this._startMedia >= MediaClock.MinToleranceMs;
            if (measurable) {
                this._stepMedia = m;
                this._armedMoment = moment;
            }
            this._followLatest(m, moment);
            this._running = started;
            return MediaObservation.Sync;
        }
        if (this._settling) {
            if (moment - this._speedMoment < MediaClock.SpeedSettleMs) {
                this._followLatest(m, moment);
                return MediaObservation.Sync;
            }
            this._settling = false;
            this._clearPoints();
            const offset = m - (this._speedMedia + this._speed * (moment - this._speedMoment));
            if (offset >= MediaClock.SpeedResyncMs || -offset >= MediaClock.SpeedResyncMs) {
                this._lineId++;
            }
        }
        this._pointMedia.push(m);
        this._pointMoments.push(moment);
        while (this._pointMoments.length > 2 && this._pointMoments[0] < moment - MediaClock._rateWindowMs) {
            this._pointMedia.shift();
            this._pointMoments.shift();
        }

        const span = moment - this._pointMoments[0];
        if (span >= MediaClock._minRateSpanMs) {
            const measured = (m - this._pointMedia[0]) / span;
            const low = this._speed * 0.25;
            const high = this._speed * 4;
            this._rate = Math.min(Math.max(measured, low), high);
        }
        // the anchor is the mean of the window's observations projected to `moment` along the rate
        let sum = 0;
        for (let i = 0; i < this._pointMoments.length; i++) {
            sum += this._pointMedia[i] - this._rate * (this._pointMoments[i] - moment);
        }
        this._anchorMedia = sum / this._pointMoments.length;
        this._anchorMoment = moment;
        return MediaObservation.Sync;
    }

    /** Whether the media is seen advancing at `moment`: playing, started since play, seek or stall, within the horizon. */
    public isMoving(moment: number): boolean {
        return this._playing && this._running && moment <= this._lastChangeMoment + this.horizonMs;
    }

    /**
     * The media time the line predicts for `moment`, without the horizon: the anchor while the
     * line does not move.
     */
    public predict(moment: number): number {
        return this._running ? this._anchorMedia + this._rate * (moment - this._anchorMoment) : this._anchorMedia;
    }

    /** The current line, with {@link MediaLine.moving} taken at `moment`. */
    public line(moment: number): MediaLine {
        return {
            lineId: this._lineId,
            mediaTimeMs: this._anchorMedia,
            observedAtMs: this._anchorMoment,
            rate: this._rate,
            moving: this.isMoving(moment),
            playing: this._playing
        };
    }

    /** The media time a sync may reach at `moment` before the tolerance applies. */
    private _expected(moment: number): number {
        if (!this._playing) {
            return this._anchorMedia;
        }
        if (!this._running) {
            return this._anchorMedia + this._rate * (moment - this._armedMoment);
        }
        const horizonEnd = this._lastChangeMoment + this.horizonMs;
        const capped = Math.min(moment, horizonEnd);
        return this._anchorMedia + this._rate * (capped - this._anchorMoment);
    }

    /** Anchors the line at the media time `m` observed at `moment` and restarts the rate window with it. */
    private _followLatest(m: number, moment: number): void {
        this._anchorMedia = m;
        this._anchorMoment = moment;
        this._clearPoints();
        this._pointMedia.push(m);
        this._pointMoments.push(moment);
    }

    private _restart(mediaTimeMs: number, moment: number): void {
        this._anchorMedia = mediaTimeMs;
        this._anchorMoment = moment;
        this._lastMedia = mediaTimeMs;
        this._lastChangeMoment = moment;
        this._armedMoment = moment;
        this._startMedia = mediaTimeMs;
        this._stepMedia = mediaTimeMs;
        this._running = false;
        this._settling = false;
        this._clearPoints();
        this._lineId++;
    }

    private _addInterval(interval: number): void {
        this._intervals.push(interval);
        if (this._intervals.length > MediaClock._intervalCount) {
            this._intervals.shift();
        }
    }

    private _clearPoints(): void {
        this._pointMedia.splice(0, this._pointMedia.length);
        this._pointMoments.splice(0, this._pointMoments.length);
    }
}

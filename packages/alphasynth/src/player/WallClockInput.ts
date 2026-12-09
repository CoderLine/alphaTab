import type { ITimelineClockInput } from '@coderline/alphasynth/player/ITimelineClockInput';
import type { PlaybackTimeline, PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';

/**
 * The clock input of a {@link PlaybackTimeline} in synthesized playback while its renderer holds
 * no sound font: the timeline moves on the host's platform clock
 * ({@link PlaybackTimelineOutput.clock}) at the playback speed, so a player with nothing to hear
 * moves also while the audio device consumes no frames. The renderer gets no transport command.
 *
 * While playing, a tick every {@link TickIntervalMs} plays the timeline through to the song time
 * elapsed since the play or the last seek ({@link PlaybackTimeline.playTo}), with the events in
 * between and the position; the timeline then checks loop, range end and song end itself. A play
 * with a count-in first plays the timeline's count-in for its length, reporting its clicks
 * ({@link PlaybackTimeline.playCountInTo}), then reports `countInFinished` and starts the song.
 *
 * The host switches between this input and the renderer's ({@link attach}, {@link detach}) as the
 * renderer gains its first or loses its last sound font. A host following a media uses it while no
 * media is present and publishes its line ({@link onLineChanged}) to a renderer following lines.
 *
 * @public
 */
export class WallClockInput implements ITimelineClockInput {
    /** The interval of the ticks while playing, in milliseconds. */
    public static readonly TickIntervalMs: number = 50;

    private readonly _timeline: PlaybackTimeline;
    private readonly _output: PlaybackTimelineOutput;
    private readonly _onCountInEnded: () => void;
    private _speed: number = 1;
    private _running: boolean = false;
    private _inCountIn: boolean = false;
    private _hasMoved: boolean = false;
    /** The media time of the song at {@link _baseMoment}. */
    private _baseSyncMs: number = 0;
    private _baseMoment: number = 0;
    /** The clock moment of the count-in's first sample. */
    private _countInMoment: number = 0;

    /**
     * Called whenever the song's line on the clock changes: play, pause, seek, stop, a speed
     * change, a count-in ending, {@link attach} and {@link detach}.
     */
    public onLineChanged: (() => void) | null = null;

    /**
     * @param onCountInEnded Called whenever a count-in of this input ends: played to its end, or
     * dropped by a pause or stop.
     */
    public constructor(timeline: PlaybackTimeline, output: PlaybackTimelineOutput, onCountInEnded: () => void) {
        this._timeline = timeline;
        this._output = output;
        this._onCountInEnded = onCountInEnded;
    }

    public get rendersAhead(): boolean {
        return false;
    }

    /**
     * Whether this input has moved the timeline (play, seek, stop or a take-over) since it was
     * created; until then the renderer, which gets no transport command meanwhile, stands where
     * the timeline does.
     */
    public get hasMoved(): boolean {
        return this._hasMoved;
    }

    /** The media time of the song at {@link baseMoment}. */
    public get baseSyncMs(): number {
        return this._baseSyncMs;
    }

    /** The clock moment the line of the song starts at. */
    public get baseMoment(): number {
        return this._baseMoment;
    }

    /** Media milliseconds per clock millisecond. */
    public get speed(): number {
        return this._speed;
    }

    /** Whether the song moves on the clock (playing, not in a count-in). */
    public get isRunning(): boolean {
        return this._running && !this._inCountIn;
    }

    /** Whether a count-in of this input is in progress. */
    public get isInCountIn(): boolean {
        return this._inCountIn;
    }

    /**
     * Takes over the timeline from another input: a playing timeline continues from its position,
     * a count-in in progress from the count-in sample it reached.
     */
    public attach(): void {
        const timeline = this._timeline;
        this._hasMoved = true;
        this._speed = timeline.playbackSpeed;
        this._inCountIn = false;
        this._running = false;
        if (!timeline.isPlaying) {
            return;
        }
        const now = this._now();
        if (timeline.isInCountIn) {
            this._inCountIn = true;
            this._countInMoment = now - this._countInMs(timeline.countInSample);
        }
        this._rebase(timeline.positionSyncMs, now);
        this._start();
        this._lineChanged();
    }

    /** Hands the timeline to another input; no tick of this input moves it afterwards. */
    public detach(): void {
        this._inCountIn = false;
        this._stop();
    }

    public play(countIn: boolean): void {
        this._hasMoved = true;
        const now = this._now();
        this._speed = this._timeline.playbackSpeed;
        this._inCountIn = countIn;
        this._countInMoment = now;
        this._rebase(this._timeline.positionSyncMs, now);
        this._start();
        this._lineChanged();
    }

    public pause(): void {
        this._stop();
        this._endCountIn();
        this._lineChanged();
    }

    public seek(_tick: number, syncTimeMs: number): void {
        this._hasMoved = true;
        const now = this._now();
        this._rebase(syncTimeMs, now);
        if (this._inCountIn) {
            if (this._timeline.isInCountIn) {
                // the timeline restarted its count-in towards the new tick
                this._countInMoment = now;
            } else {
                this._inCountIn = false;
            }
        }
        this._lineChanged();
    }

    public stop(_tick: number, syncTimeMs: number): void {
        this._hasMoved = true;
        this._stop();
        this._rebase(syncTimeMs, this._now());
        this._endCountIn();
        this._lineChanged();
    }

    public setPlaybackSpeed(speed: number): void {
        const now = this._now();
        if (this._inCountIn) {
            const sample = this._countInSampleAt(now);
            this._speed = speed;
            this._countInMoment = now - this._countInMs(sample);
            return;
        }
        if (this._running) {
            this._rebase(this._syncTimeAt(now), now);
        }
        this._speed = speed;
        this._lineChanged();
    }

    public tick(): void {
        if (!this._running) {
            return;
        }
        const timeline = this._timeline;
        if (!timeline.isPlaying) {
            this._stop();
            return;
        }
        const now = this._now();
        if (this._inCountIn) {
            const total = timeline.countInSamples;
            const sample = this._countInSampleAt(now);
            if (sample < total) {
                timeline.playCountInTo(sample);
                return;
            }
            timeline.playCountInTo(total);
            timeline.countInRendered();
            this._inCountIn = false;
            this._rebase(timeline.positionSyncMs, this._countInMoment + this._countInMs(total));
            this._onCountInEnded();
            this._lineChanged();
            if (!this._running || !timeline.isPlaying) {
                return;
            }
        }
        timeline.playTo(this._syncTimeAt(now), false);
    }

    public handleMessage(_msg: AlphaSynthWorkerMessage): boolean {
        return false;
    }

    public destroy(): void {
        this._stop();
    }

    private _lineChanged(): void {
        const onLineChanged = this.onLineChanged;
        if (onLineChanged !== null) {
            onLineChanged();
        }
    }

    private _start(): void {
        this._running = true;
        this._output.startTicking(WallClockInput.TickIntervalMs);
    }

    private _stop(): void {
        if (this._running) {
            this._running = false;
            this._output.stopTicking();
        }
    }

    private _endCountIn(): void {
        if (this._inCountIn) {
            this._inCountIn = false;
            this._onCountInEnded();
        }
    }

    private _rebase(syncTimeMs: number, moment: number): void {
        this._baseSyncMs = syncTimeMs;
        this._baseMoment = moment;
    }

    /** The media time of the song at clock moment `moment`. */
    private _syncTimeAt(moment: number): number {
        return this._baseSyncMs + (moment - this._baseMoment) * this._speed;
    }

    private _countInSampleAt(moment: number): number {
        return Math.floor((((moment - this._countInMoment) * this._speed) / 1000) * this._timeline.sampleRate);
    }

    /** The clock milliseconds the count-in takes to play `samples` of its samples. */
    private _countInMs(samples: number): number {
        return ((samples / this._timeline.sampleRate) * 1000) / this._speed;
    }

    private _now(): number {
        return this._output.clock!.now();
    }
}

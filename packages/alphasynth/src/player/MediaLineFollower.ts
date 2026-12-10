import type { MediaLine } from '@coderline/alphasynth/player/MediaClock';
import type { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';

/**
 * What a {@link SynthWorkerHandler} following a media line does with its next block.
 *
 * @internal
 */
export enum MediaLineAction {
    /** The line does not move: render nothing and fade out what is buffered. */
    Wait = 0,
    /**
     * Drop the buffered audio and continue at {@link MediaLineFollower.restartSongMs}, the song
     * time the listener hears after the output latency; then ask again.
     */
    Restart = 1,
    /** Render the block at {@link MediaLineFollower.speed}. */
    Render = 2,
    /**
     * The song does not move along the line here (the media plays before the song start): render
     * the block without advancing the song.
     */
    Hold = 3
}

/**
 * Steers the song rendered together with a media so that what the listener hears matches what
 * the media plays at that moment: the audio half of the correction rule of the playback sync
 * design, used by a {@link SynthWorkerHandler} once it follows a media line.
 *
 * For each block it computes the moment the listener hears the block (now, plus the audio
 * buffered after the frames the output reported as played, plus {@link outputLatencyMs}), the
 * media time the {@link MediaLine} predicts for that moment and, through the sync points of the
 * sequencer, the song time. The block's speed is the song milliseconds per clock millisecond
 * the sync points give for the line's rate at that point, corrected by the difference between
 * that song time and the render head, at most {@link MaxCorrection} and closing the difference
 * within about {@link CorrectionTimeMs}. A new line (a seek or speed change) and a difference
 * above {@link RestartThresholdMs} restart the head at the song time heard after the output
 * latency; while the line does not move or playback is not requested, the follower waits. Where
 * the sync points keep the song still along the moving line, before the song start, the head holds
 * and moves off once the media reaches the song start.
 *
 * Allocation-free; the line is kept by reference. Moments are milliseconds of the
 * {@link ISynthClock} the line was observed on.
 *
 * @internal
 */
export class MediaLineFollower {
    /** The largest relative tempo correction applied to a block. */
    public static readonly MaxCorrection: number = 0.03;
    /** The time, in clock milliseconds, over which a difference is closed while the correction is not capped. */
    public static readonly CorrectionTimeMs: number = 1000;
    /** A difference above this many song milliseconds restarts the head instead of being corrected. */
    public static readonly RestartThresholdMs: number = 100;

    private readonly _sampleRate: number;
    private _line: MediaLine | null = null;
    private _following: boolean = false;
    private _lineId: number = 0;
    private _justRestarted: boolean = false;

    /**
     * Milliseconds between the output reporting frames as played and the listener hearing them;
     * 0 where the output reports audible frames.
     */
    public outputLatencyMs: number = 0;

    /** The current clock time in milliseconds, set by the caller before {@link next}. */
    public nowMs: number = 0;

    /** The speed of the next block, in song milliseconds per clock millisecond. */
    public speed: number = 1;
    /** The song time in milliseconds a {@link MediaLineAction.Restart} continues at. */
    public restartSongMs: number = 0;
    /** The difference between the target and the render head at the last block, in song milliseconds. */
    public errorMs: number = 0;
    /** The relative tempo correction of the last block. */
    public correction: number = 0;
    /** Starts at a new line or after waiting. */
    public starts: number = 0;
    /** Restarts because the difference exceeded {@link RestartThresholdMs}. */
    public restarts: number = 0;

    public constructor(sampleRate: number) {
        this._sampleRate = sampleRate;
    }

    /** The line followed; `null` before the first. */
    public get line(): MediaLine | null {
        return this._line;
    }

    /** Whether the follower renders the song (since its last start, until it waits). */
    public get isFollowing(): boolean {
        return this._following;
    }

    /** Replaces the line; a line with a new id restarts the head at the next block. */
    public setLine(line: MediaLine): void {
        this._line = line;
    }

    /** Forgets the head: the next moving line starts it anew. */
    public reset(): void {
        this._following = false;
        this._justRestarted = false;
    }

    /**
     * Decides the next block at clock time {@link nowMs}. Floating-point values reach it through
     * fields, so the render loop passes no boxed number.
     *
     * @param bufferedFrames The frames rendered after those the output reported as played.
     * @param blockFrames The frames of the block.
     * @param sequencer The song: its sync points map media to song time, its current sample is
     * the render head.
     */
    public next(bufferedFrames: number, blockFrames: number, sequencer: MidiSequencer): MediaLineAction {
        const nowMs = this.nowMs;
        const line = this._line;
        if (line === null || !line.playing || !line.moving) {
            this._following = false;
            this._justRestarted = false;
            return MediaLineAction.Wait;
        }
        const latency = this.outputLatencyMs;
        if (!this._following || line.lineId !== this._lineId) {
            this._following = true;
            this._lineId = line.lineId;
            this._justRestarted = true;
            this.starts++;
            this.restartSongMs = sequencer.syncTimeToSynthTimeMs(MediaLineFollower._mediaAt(line, nowMs + latency));
            return MediaLineAction.Restart;
        }

        const sampleRate = this._sampleRate;
        const blockMs = (blockFrames / sampleRate) * 1000;
        const heardAt = nowMs + (bufferedFrames / sampleRate) * 1000 + latency;
        const media = MediaLineFollower._mediaAt(line, heardAt);
        const target = sequencer.syncTimeToSynthTimeMs(media);
        const head = (sequencer.currentSample / sampleRate) * 1000;
        const songEnd = (sequencer.durationSamples / sampleRate) * 1000;
        const error = target - head;
        this.errorMs = error;
        const pastEnd = target >= songEnd && head >= songEnd;
        if (
            !pastEnd &&
            !this._justRestarted &&
            (error > MediaLineFollower.RestartThresholdMs || -error > MediaLineFollower.RestartThresholdMs)
        ) {
            this.restarts++;
            this._justRestarted = true;
            this.restartSongMs = sequencer.syncTimeToSynthTimeMs(MediaLineFollower._mediaAt(line, nowMs + latency));
            return MediaLineAction.Restart;
        }
        this._justRestarted = false;

        const rate = line.rate;
        const nextTarget = sequencer.syncTimeToSynthTimeMs(media + rate * blockMs);
        // past the song end the sync points give no tempo: the head keeps the line's rate
        const base = pastEnd ? rate : (nextTarget - target) / blockMs;
        if (base <= 0) {
            this.correction = 0;
            this.speed = 0;
            return MediaLineAction.Hold;
        }
        // Math.min/max keep every branch a plain double, so V8 boxes nothing per block
        const max = MediaLineFollower.MaxCorrection;
        const correction = pastEnd ? 0 : Math.min(Math.max(error / MediaLineFollower.CorrectionTimeMs, -max), max);
        this.correction = correction;
        this.speed = base * (1 + correction);
        return MediaLineAction.Render;
    }

    /** The media time `line` predicts for `moment`, along the plain line. */
    private static _mediaAt(line: MediaLine, moment: number): number {
        return line.mediaTimeMs + line.rate * (moment - line.observedAtMs);
    }
}

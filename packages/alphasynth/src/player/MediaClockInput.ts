import type { ITimelineClockInput } from '@coderline/alphasynth/player/ITimelineClockInput';
import { MediaClock, type MediaLine, MediaObservation } from '@coderline/alphasynth/player/MediaClock';
import type { PlaybackTimeline, PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';

/**
 * The clock input of a {@link PlaybackTimeline} following a media: each media time
 * (`alphasynth.externalTimeUpdate`) goes with the moment it is received into a
 * {@link MediaClock}, and the timeline follows the clock's line.
 *
 * While playing, an update that the clock takes as a sync moves the timeline forward to the
 * media time at once, with the events in between; a timeline ahead of the media stands still
 * until the media has caught up, so positions never move backward outside a seek. A seek of the
 * media is a jump. Between updates a tick every {@link TickIntervalMs} plays the timeline
 * through to the line's prediction while the media is seen moving; the ticking restarts with
 * each sync and stops while the media stands still. While paused, every update places the
 * timeline at the media time without events. Every update reports a position, so the position
 * is current when the update returns. Seeks the timeline makes itself are passed to the media
 * as `alphasynth.externalSeek`.
 *
 * Whenever the clock's line changes (an update, a seek, a speed change, play, pause, or the
 * media found standing still at a tick), the line is published through
 * {@link PlaybackTimelineOutput.publishMediaLine}, so a renderer can play the song with the
 * media.
 *
 * @internal
 */
export class MediaClockInput implements ITimelineClockInput {
    /** The interval of the ticks between media updates, in milliseconds. */
    public static readonly TickIntervalMs: number = 50;

    private readonly _timeline: PlaybackTimeline;
    private readonly _output: PlaybackTimelineOutput;
    private readonly _clock: MediaClock = new MediaClock();
    private _ticking: boolean = false;
    private _published: MediaLine | null = null;

    public constructor(timeline: PlaybackTimeline, output: PlaybackTimelineOutput) {
        this._timeline = timeline;
        this._output = output;
    }

    public get rendersAhead(): boolean {
        return false;
    }

    /** The media clock this input feeds. */
    public get mediaClock(): MediaClock {
        return this._clock;
    }

    public handleMessage(msg: AlphaSynthWorkerMessage): boolean {
        if (msg.cmd === 'alphasynth.externalTimeUpdate') {
            this._onMediaTime(msg.timeMs);
            this._publishLine();
            return true;
        }
        return false;
    }

    public play(_countIn: boolean): void {
        this._clock.play(this._now());
        this._publishLine();
    }

    public pause(): void {
        this._clock.pause(this._now());
        this._stopTicking();
        this._publishLine();
    }

    public seek(_tick: number, syncTimeMs: number): void {
        this._clock.seek(syncTimeMs, this._now());
        this._output.sendToMain({ cmd: 'alphasynth.externalSeek', timeMs: syncTimeMs });
        this._publishLine();
    }

    /** A stop is a pause of the media followed by a seek to the rewind position. */
    public stop(tick: number, syncTimeMs: number): void {
        this.pause();
        this.seek(tick, syncTimeMs);
    }

    public setPlaybackSpeed(speed: number): void {
        this._clock.setSpeed(speed, this._now());
        this._publishLine();
    }

    public tick(): void {
        const timeline = this._timeline;
        const moment = this._now();
        if (!timeline.isPlaying || !this._clock.isMoving(moment)) {
            this._stopTicking();
            this._publishLine();
            return;
        }
        timeline.playTo(this._clock.predict(moment), false);
    }

    public destroy(): void {
        this._stopTicking();
    }

    private _onMediaTime(timeMs: number): void {
        const timeline = this._timeline;
        const moment = this._now();
        const kind = this._clock.observe(timeMs, moment);
        if (!timeline.isPlaying) {
            if (kind === MediaObservation.Unchanged) {
                timeline.reportPosition();
            } else {
                timeline.placeAt(
                    timeMs,
                    kind === MediaObservation.ForwardSeek || kind === MediaObservation.BackwardSeek
                );
            }
            return;
        }
        switch (kind) {
            case MediaObservation.Unchanged:
                if (this._clock.isMoving(moment)) {
                    timeline.playTo(this._clock.predict(moment), true);
                } else {
                    timeline.reportPosition();
                }
                break;
            case MediaObservation.Sync:
                timeline.playTo(timeMs, true);
                if (timeline.isPlaying) {
                    this._ticking = true;
                    this._output.startTicking(MediaClockInput.TickIntervalMs);
                }
                break;
            case MediaObservation.ForwardSeek:
            case MediaObservation.BackwardSeek:
                timeline.jumpTo(timeMs);
                break;
        }
    }

    /** Publishes the clock's line if it differs from the one published last. */
    private _publishLine(): void {
        const line = this._clock.line(this._now());
        const last = this._published;
        if (
            last !== null &&
            last.lineId === line.lineId &&
            last.mediaTimeMs === line.mediaTimeMs &&
            last.observedAtMs === line.observedAtMs &&
            last.rate === line.rate &&
            last.moving === line.moving &&
            last.playing === line.playing
        ) {
            return;
        }
        this._published = line;
        this._output.publishMediaLine(line);
    }

    /** The host's clock; a host following a media always has one. */
    private _now(): number {
        return this._output.clock!.now();
    }

    private _stopTicking(): void {
        if (this._ticking) {
            this._ticking = false;
            this._output.stopTicking();
        }
    }
}

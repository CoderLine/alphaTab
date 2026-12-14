import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';

/**
 * What moves a {@link PlaybackTimeline}: the timeline reports positions, events, loops and ends,
 * but it never decides on its own when to move. Its clock input decides, through the timeline's
 * operations: playing through to a media time ({@link PlaybackTimeline.playTo}) or jumping to one
 * ({@link PlaybackTimeline.jumpTo}) for an input following a media or the platform clock, and following the song
 * samples a renderer played ({@link PlaybackTimeline.followSample} and the operations next to it)
 * for an input that renders ahead.
 *
 * The timeline tells its input about every transport change it makes. Messages the timeline does
 * not handle itself are offered to the input first, so an input receives the clock signals meant
 * for it (for {@link MediaClockInput} the media times, for {@link PlayedFramesClockInput} the
 * renderer's reports).
 *
 * @internal
 */
export interface ITimelineClockInput {
    /**
     * Whether the input's clock renders ahead of the listener (a renderer): the renderer then
     * decides loop seams, range ends and the song end, and the timeline follows its reports instead
     * of checking them itself.
     */
    readonly rendersAhead: boolean;

    /** The timeline started playing at its current position, after a count-in when `countIn` is set. */
    play(countIn: boolean): void;

    /** The timeline paused. */
    pause(): void;

    /**
     * The timeline moved itself to `tick`, at `syncTimeMs` in media time (a seek of the user, a
     * loop restart, a range start, new sync points while not following a playing media); the input
     * follows it.
     */
    seek(tick: number, syncTimeMs: number): void;

    /** The timeline stopped and rewound to `tick`, at `syncTimeMs` in media time. */
    stop(tick: number, syncTimeMs: number): void;

    /** The playback speed changed. */
    setPlaybackSpeed(speed: number): void;

    /** A periodic tick the input requested through {@link PlaybackTimelineOutput.startTicking}. */
    tick(): void;

    /** Handles `msg` if it is a clock signal of this input; returns whether it did. */
    handleMessage(msg: AlphaSynthWorkerMessage): boolean;

    /** Stops all periodic work; the timeline is released. */
    destroy(): void;
}

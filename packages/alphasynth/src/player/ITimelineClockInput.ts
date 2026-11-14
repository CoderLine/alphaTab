import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';

/**
 * What moves a {@link PlaybackTimeline}: the timeline reports positions, events, loops and ends,
 * but it never decides on its own when to move. Its clock input decides, through the timeline's
 * two operations: playing through to a position ({@link PlaybackTimeline.playTo}) and jumping to
 * one ({@link PlaybackTimeline.jumpTo}).
 *
 * The timeline tells its input about the transport changes it makes; a stop arrives as
 * {@link pause} followed by {@link seek} to the rewind position. Messages the timeline does not
 * handle itself are offered to the input first, so an input receives the clock signals meant for
 * it (for {@link MediaClockInput} the media times).
 *
 * @public
 */
export interface ITimelineClockInput {
    /** The timeline started playing at its current position. */
    play(): void;

    /** The timeline paused or stopped. */
    pause(): void;

    /**
     * The timeline moved itself to `syncTimeMs` (a seek of the user, a loop restart, a range start,
     * the rewind of a stop); the input follows it.
     */
    seek(syncTimeMs: number): void;

    /** The playback speed changed. */
    setPlaybackSpeed(speed: number): void;

    /** A periodic tick the input requested through {@link PlaybackTimelineOutput.startTicking}. */
    tick(): void;

    /** Handles `msg` if it is a clock signal of this input; returns whether it did. */
    handleMessage(msg: AlphaSynthWorkerMessage): boolean;

    /** Stops all periodic work; the timeline is released. */
    destroy(): void;
}

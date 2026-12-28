/**
 * What an `alphasynth.transport` command asks a {@link SynthWorkerHandler} to do. The host of a
 * {@link PlaybackTimeline} sends one command for every transport change of the timeline
 * ({@link PlayedFramesClockInput}); the handler renders accordingly and reports the frames it
 * played with `alphasynth.played`.
 *
 * @internal
 */
export enum TransportAction {
    /** Start playing at the current position, without a count-in. */
    Play = 0,
    /** Start playing at the current position after one count-in bar. */
    PlayWithCountIn = 1,
    /** Fade out and settle at the position the fade reached. */
    Pause = 2,
    /** Continue at the command's tick; a count-in in progress restarts towards it. */
    Seek = 3,
    /** Stop at the command's tick, dropping a count-in. */
    Stop = 4
}

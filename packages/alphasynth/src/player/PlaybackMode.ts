/**
 * The time reference of a {@link SynthWorkerHandler}: what decides which part of the song it
 * renders when.
 *
 * Players following a media (backing track, external media) report their positions from a
 * {@link PlaybackTimeline} in the thread receiving the media times; a handler renders for them
 * only one-shots and, when the song is heard together with the media, the song in
 * {@link ExternalClockMixed}.
 *
 * @public
 */
export enum PlaybackMode {
    /**
     * Synthesized playback: the handler is the clock. Play, pause, seek and stop move it, and it
     * reports positions, played events and the end from the frames the output played.
     */
    Synthesized = 0,
    /**
     * The handler renders the song together with a media and follows the media's line
     * (`alphasynth.mediaLine`, published by the player's {@link PlaybackTimeline}) through a
     * {@link MediaLineFollower}: each block is rendered for the moment the listener hears it, at
     * the song position the sync points map the line's media time of that moment to. Needs
     * {@link SynthWorkerHandler.clock}; without one nothing is rendered.
     *
     * The line is the handler's transport: play, pause, stop, seek, playback range, loop and
     * speed messages are ignored, and the count-in is skipped. The handler reports no positions,
     * played events, end or media seeks; `stateChanged` follows the line's playing flag.
     */
    ExternalClockMixed = 2
}

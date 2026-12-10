/**
 * The part of the playback the frames of an `alphasynth.played` report belong to.
 *
 * @internal
 */
export enum PlayedPart {
    /** The song: the report's sample is a song sample. */
    Song = 0,
    /** The count-in bar: the report's sample is a sample of the count-in. */
    CountIn = 1,
    /** A pause faded out: the report's sample is the song sample the position settled at. */
    Settled = 2,
    /**
     * The output played the last frame of the end ramp at the end of the song or playback range:
     * the report's sample is the last song sample, and the handler stopped itself.
     */
    End = 3
}

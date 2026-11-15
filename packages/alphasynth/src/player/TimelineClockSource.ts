/**
 * What moves the {@link PlaybackTimeline} of a {@link TimelinePlayerOutput}.
 *
 * @public
 */
export enum TimelineClockSource {
    /**
     * A media (backing track, external media): its times arrive as `alphasynth.externalTimeUpdate`
     * and the timeline follows them through a {@link MediaClockInput}.
     */
    Media = 0,
    /**
     * The renderer: the timeline follows the frames its output played through a
     * {@link PlayedFramesClockInput}, and the renderer plays the song.
     */
    Renderer = 1
}

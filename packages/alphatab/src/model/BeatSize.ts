/**
 * Lists the sizes at which a beat is drawn.
 * @since 1.10.0
 * @public
 */
export enum BeatSize {
    /**
     * Grace beats are drawn at cue size, all other beats at full size.
     */
    Auto = 0,
    /**
     * The beat is drawn at full size, also if it is a grace beat.
     */
    Full = 1,
    /**
     * The beat is drawn at cue size, also if it is not a grace beat.
     */
    Cue = 2
}

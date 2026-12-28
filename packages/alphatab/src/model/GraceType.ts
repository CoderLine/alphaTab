/**
 * Lists all types of grace notes
 * @public
 */
export enum GraceType {
    /**
     * No grace, normal beat.
     */
    None = 0,
    /**
     * The grace notes start on the beat and take their time from the following beat.
     */
    OnBeat = 1,
    /**
     * The grace notes end where the following beat starts and take their time from the previous beat.
     * At the end of a bar they end at the bar line.
     */
    BeforeBeat = 2,
    /**
     * The beat contains very special bend-grace notes used in SongBook style displays.
     */
    BendGrace = 3
}

/**
 * Lists the roles a staff has within its track.
 * @remarks
 * Only {@link StaffRole.Regular} staves are played. The role does not change how the staff is rendered.
 * @since 1.10.0
 * @public
 */
export enum StaffRole {
    /**
     * A normal staff which is played.
     */
    Regular = 0,
    /**
     * Shows the same music as the staff before it, displayed differently (e.g. standard notation and tablature).
     * The staff is not played.
     */
    Alternate = 1,
    /**
     * Shows music from another part as a cue. The staff is not played.
     */
    Cue = 2,
    /**
     * Shows music which can be played instead of the regular staff (ossia). The staff is not played.
     */
    Ossia = 3,
    /**
     * Shows alternatives added by an editor. The staff is not played.
     */
    Editorial = 4
}

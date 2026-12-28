/**
 * @internal
 */
export class Spring {
    public timePosition: number = 0;
    /** The position of the spring in the time-sorted springs of its {@link BarLayoutingInfo}. */
    public index: number = 0;
    public longestDuration: number = 0;
    public smallestDuration: number = 0;
    public force: number = 0;
    public springConstant: number = 0;

    /**
     * The minimum distance from this spring's on-time position to the next spring
     * (or to the bar end for the last spring) at which no content overlaps.
     */
    public minWidth: number = 0;

    public get springWidth(): number {
        return this.preSpringWidth + this.postSpringWidth;
    }

    public preBeatWidth: number = 0;
    public graceBeatWidth: number = 0;
    /** The {@link preBeatWidth} of the grace beats at this position that follow another one of their group. */
    public innerPreBeatWidth: number = 0;

    public postSpringWidth: number = 0;
    /**
     * The room the beats need between their post-beat content and the next beat (or the bar end): a minimum of that
     * distance which takes the place of the content padding there, never added to it.
     */
    public postRoom: number = 0;
    public get preSpringWidth() {
        return this.preBeatWidth + this.graceBeatWidth;
    }

    public allDurations: Set<number> = new Set<number>();
}

import type { Beat } from '@coderline/alphatab/model/Beat';

/**
 * Represents a beat and when it is actually played according to the generated audio.
 * @public
 */
export class BeatTickLookupItem {
    /**
     * Gets the beat represented by this item.
     */
    public readonly beat: Beat;

    /**
     * Gets the playback start of the beat according to the generated audio.
     */
    public readonly playbackStart: number;

    public constructor(beat: Beat, playbackStart: number) {
        this.beat = beat;
        this.playbackStart = playbackStart;
    }
}

/**
 * Classes implementing this interface can help in checking whether beats are currently being
 * displayed so that they can be considered for a tick-search.
 * @public
 */
export interface IBeatVisibilityChecker {
    isVisible(beat: Beat): boolean;
}

/**
 * Represents the time period, for which one or multiple {@link Beat}s are played
 * @public
 */
export class BeatTickLookup {
    private _highlightedBeats: Map<number, boolean> = new Map();

    /**
     * Gets or sets the start time in midi ticks at which the given beat is played.
     * @remarks
     * Like all positions of a slice, the tick is relative to the start of the parent {@link MasterBarTickLookup}.
     * The absolute tick is `masterBar.start + beatLookup.start`.
     */
    public start: number;

    /**
     * Gets or sets the end time in midi ticks at which the given beat is played.
     * @remarks
     * Like all positions of a slice, the tick is relative to the start of the parent {@link MasterBarTickLookup}.
     * The absolute tick is `masterBar.start + beatLookup.end`.
     */
    public end: number;

    /**
     * The song time in milliseconds at which this slice starts playing, relative to the start of the parent
     * {@link MasterBarTickLookup} occurrence, like all positions of a slice.
     * @remarks
     * The absolute song time is `masterBar.startTime + beatLookup.startTime`.
     * Song time follows the score tempo at 100 % playback speed. It is filled by {@link MidiTickLookup.updateSyncPoints}.
     * @since 1.10.0
     */
    public startTime: number = 0;

    /**
     * The song time in milliseconds at which this slice ends playing, relative to the start of the parent
     * {@link MasterBarTickLookup} occurrence, like all positions of a slice.
     * @remarks
     * The absolute song time is `masterBar.startTime + beatLookup.endTime`.
     * Song time follows the score tempo at 100 % playback speed. It is filled by {@link MidiTickLookup.updateSyncPoints}.
     * @since 1.10.0
     */
    public endTime: number = 0;

    /**
     * The media time in milliseconds at which this slice starts playing, relative to the start of the parent
     * {@link MasterBarTickLookup} occurrence, like all positions of a slice.
     * @remarks
     * The absolute media time is `masterBar.startSyncTime + beatLookup.startSyncTime`.
     * Media time is the position in the backing track or external media according to the sync points given to
     * {@link MidiTickLookup.updateSyncPoints}, as the player maps it (see {@link MidiTickLookup.tickToTime}).
     * @since 1.10.0
     */
    public startSyncTime: number = 0;

    /**
     * The media time in milliseconds at which this slice ends playing, relative to the start of the parent
     * {@link MasterBarTickLookup} occurrence, like all positions of a slice.
     * @remarks
     * The absolute media time is `masterBar.startSyncTime + beatLookup.endSyncTime`.
     * Media time is the position in the backing track or external media according to the sync points given to
     * {@link MidiTickLookup.updateSyncPoints}, as the player maps it (see {@link MidiTickLookup.tickToTime}).
     * @since 1.10.0
     */
    public endSyncTime: number = 0;

    /**
     * Gets or sets a list of all beats that should be highlighted when
     * the beat of this lookup starts playing. This might not mean
     * the beats start at this position.
     */
    public highlightedBeats: BeatTickLookupItem[] = [];

    /**
     * Gets the next BeatTickLookup which comes after this one and is in the same
     * MasterBarTickLookup.
     */
    public nextBeat: BeatTickLookup | null = null;

    /**
     * Gets the preivous BeatTickLookup which comes before this one and is in the same
     * MasterBarTickLookup.
     */
    public previousBeat: BeatTickLookup | null = null;

    /**
     * Gets the tick duration of this lookup.
     */
    public get duration(): number {
        return this.end - this.start;
    }

    public constructor(start: number, end: number) {
        this.start = start;
        this.end = end;
    }

    /**
     * Marks the given beat as highlighed as part of this lookup.
     * @param beat The beat to add.
     */
    public highlightBeat(beat: Beat, playbackStart: number): void {
        if (!this._highlightedBeats.has(beat.id)) {
            this._highlightedBeats.set(beat.id, true);
            this.highlightedBeats.push(new BeatTickLookupItem(beat, playbackStart));
        }
    }

    /**
     * Looks for the first visible beat which starts at this lookup so it can be used for cursor placement.
     * @param visibleTracks The visible tracks.
     * @returns The first beat which is visible according to the given tracks or null.
     */
    public getVisibleBeatAtStart(visibleTracks: Set<number>): Beat | null {
        for (const b of this.highlightedBeats) {
            if (b.playbackStart === this.start && visibleTracks.has(b.beat.voice.bar.staff.track.index)) {
                return b.beat;
            }
        }
        return null;
    }

    /**
     * Looks for the first visible beat which starts at this lookup so it can be used for cursor placement.
     * @param checker The custom checker to see if a beat is visible.
     * @returns The first beat which is visible according to the given tracks or null.
     */
    getVisibleBeatAtStartWithChecker(checker: IBeatVisibilityChecker): Beat | null {
        for (const b of this.highlightedBeats) {
            if (b.playbackStart === this.start && checker.isVisible(b.beat)) {
                return b.beat;
            }
        }
        return null;
    }
}

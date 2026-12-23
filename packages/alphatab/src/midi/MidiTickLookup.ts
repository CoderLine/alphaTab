import { Environment } from '@coderline/alphatab/Environment';
import { Logger } from '@coderline/alphatab/Logger';
import type { BeatTickLookup, IBeatVisibilityChecker } from '@coderline/alphatab/midi/BeatTickLookup';
import { MasterBarTickLookup } from '@coderline/alphatab/midi/MasterBarTickLookup';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { MasterBar } from '@coderline/alphatab/model/MasterBar';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';

/**
 * Describes how a cursor should be moving.
 * @public
 */
export enum MidiTickLookupFindBeatResultCursorMode {
    /**
     * Unknown/Undetermined mode. Should not happen on user level.
     */
    Unknown = 0,

    /**
     * The cursor should animate to the next beat.
     */
    ToNextBext = 1,

    /**
     * @deprecated replaced by {@link ToEndOfBeat}
     */
    ToEndOfBar = 2,

    /**
     * The cursor should animate to the end of the **beat** (typically on repeats and jumps)
     * (this is named end of bar historically)
     */
    ToEndOfBeat = 3
}

/**
 * Represents the results of searching the currently played beat.
 * @see MidiTickLookup.findBeat
 * @public
 */
export class MidiTickLookupFindBeatResult {
    /**
     * Gets or sets the beat that is currently played and used for the start
     * position of the cursor animation.
     */
    public beat!: Beat;

    /**
     * Gets or sets the parent MasterBarTickLookup to which this beat lookup belongs to.
     */
    public masterBar: MasterBarTickLookup;

    /**
     * Gets or sets the related beat tick lookup.
     */
    public beatLookup!: BeatTickLookup;

    /**
     * Gets or sets the beat that will be played next.
     */
    public nextBeat: MidiTickLookupFindBeatResult | null = null;

    /**
     * Gets or sets the duration in midi ticks how long this lookup is valid.
     */
    public tickDuration: number = 0;

    /**
     * Gets or sets the duration in milliseconds how long this lookup is valid.
     */
    public duration: number = 0;

    /**
     * The mode how the cursor should be handled.
     */
    public cursorMode: MidiTickLookupFindBeatResultCursorMode = MidiTickLookupFindBeatResultCursorMode.Unknown;

    public get start(): number {
        return this.masterBar.start + this.beatLookup.start;
    }

    public get end(): number {
        return this.start + this.tickDuration;
    }

    private readonly _lookup: MidiTickLookup | null;

    /**
     * @param masterBar The played bar the beat belongs to.
     * @param lookup The lookup the result comes from, which provides the song time for {@link calculateDuration}.
     */
    public constructor(masterBar: MasterBarTickLookup, lookup: MidiTickLookup | null = null) {
        this.masterBar = masterBar;
        this._lookup = lookup;
    }

    /**
     * Updates {@link duration} to the song time between {@link start} and {@link end}.
     * @remarks
     * Without a {@link MidiTickLookup} given to the constructor, the first tempo of {@link masterBar} is assumed
     * for the whole duration.
     */
    public calculateDuration() {
        const lookup = this._lookup;
        if (lookup) {
            this.duration = lookup.tickToTime(this.end) - lookup.tickToTime(this.start);
        } else {
            const tempoChanges = this.masterBar.tempoChanges;
            const tempo = tempoChanges.length > 0 ? tempoChanges[0].tempo : MidiTickLookupTimeMap.defaultTempo;
            this.duration = MidiUtils.ticksToMillis(this.tickDuration, tempo);
        }
    }
}

/**
 * @internal
 */
class TrackLookupBeatVisibilityChecker implements IBeatVisibilityChecker {
    private _lookup: Set<number>;
    public constructor(lookup: Set<number>) {
        this._lookup = lookup;
    }
    public isVisible(beat: Beat): boolean {
        return this._lookup.has(beat.voice.bar.staff.track.index);
    }
}

/**
 * The time map of a {@link MidiTickLookup}: anchors sorted by tick, between two neighbours both times are
 * linear in ticks. Built completely before the lookup publishes it, and not changed afterwards.
 * @internal
 */
class MidiTickLookupTimeMap {
    public static readonly defaultTempo: number = 120;

    public readonly ticks: Float64Array;
    public readonly times: Float64Array;
    public readonly syncTimes: Float64Array;
    public count: number = 0;

    public constructor(capacity: number) {
        this.ticks = new Float64Array(capacity);
        this.times = new Float64Array(capacity);
        this.syncTimes = new Float64Array(capacity);
    }

    public tickToTime(tick: number, respectSyncPoints: boolean): number {
        if (this.count < 2) {
            return MidiUtils.ticksToMillis(tick, MidiTickLookupTimeMap.defaultTempo);
        }
        const index = MidiTickLookupTimeMap._findSegment(this.ticks, this.count, tick, true);
        return this.interpolate(respectSyncPoints ? this.syncTimes : this.times, index, tick);
    }

    public timeToTick(time: number, respectSyncPoints: boolean): number {
        if (!Number.isFinite(time)) {
            return time;
        }
        if (this.count < 2) {
            return MidiTickLookupTimeMap._roundTick(
                (time * MidiTickLookupTimeMap.defaultTempo * MidiUtils.QuarterTime) / 60000.0
            );
        }
        const times = respectSyncPoints ? this.syncTimes : this.times;
        const index = MidiTickLookupTimeMap._findSegment(times, this.count, time, false);
        const ticks = this.ticks;
        const segmentStartTime = times[index];
        const segmentDuration = times[index + 1] - segmentStartTime;
        if (segmentDuration <= 0) {
            return ticks[index];
        }
        return MidiTickLookupTimeMap._roundTick(
            ticks[index] + ((time - segmentStartTime) / segmentDuration) * (ticks[index + 1] - ticks[index])
        );
    }

    private static _roundTick(tick: number): number {
        if (!Number.isFinite(tick)) {
            return tick;
        }
        // only the fraction is scaled: Math.round is 32-bit on some platforms
        const whole = Math.floor(tick);
        return whole + Math.round((tick - whole) * 1000000) / 1000000;
    }

    /**
     * Appends an anchor unless one exists at or after the tick.
     * @param tick The tick of the anchor.
     * @param tempo The tempo from the previous anchor up to this one.
     */
    public addAnchor(tick: number, tempo: number) {
        const count = this.count;
        if (count === 0) {
            this.ticks[0] = tick;
            this.times[0] = MidiUtils.ticksToMillis(tick, tempo);
        } else {
            const previousTick = this.ticks[count - 1];
            if (tick <= previousTick) {
                return;
            }
            this.ticks[count] = tick;
            this.times[count] = this.times[count - 1] + MidiUtils.ticksToMillis(tick - previousTick, tempo);
        }
        this.count = count + 1;
    }

    /**
     * Fills the media times of all anchors.
     * @param syncPoints The sync points, every one at the tick of an anchor.
     * @param leadInTime The song time of the lead-in before the first anchor at tick 0.
     * @param leadInSyncTime The media time at which the lead-in starts.
     */
    public fillSyncTimes(syncPoints: BackingTrackSyncPoint[], leadInTime: number, leadInSyncTime: number) {
        const ticks = this.ticks;
        const times = this.times;
        const syncTimes = this.syncTimes;
        const count = this.count;

        // the sync anchor before the last matched one, starting where playback starts
        const originTime = -leadInTime;
        let previousTime = originTime;
        let previousSyncTime = leadInSyncTime;
        let lastAnchor = -1;
        let anchor = 0;
        for (const syncPoint of syncPoints) {
            while (anchor < count && ticks[anchor] < syncPoint.synthTick) {
                anchor++;
            }
            if (anchor === count || ticks[anchor] !== syncPoint.synthTick) {
                continue;
            }

            if (anchor !== lastAnchor) {
                if (lastAnchor >= 0) {
                    previousTime = times[lastAnchor];
                    previousSyncTime = syncTimes[lastAnchor];
                }
                for (let i = lastAnchor + 1; i < anchor; i++) {
                    syncTimes[i] = MidiTickLookupTimeMap._interpolateLinear(
                        previousTime,
                        previousSyncTime,
                        times[anchor],
                        syncPoint.syncTime,
                        times[i]
                    );
                }
                lastAnchor = anchor;
            }
            syncTimes[anchor] = syncPoint.syncTime;
        }

        if (lastAnchor === -1) {
            for (let i = 0; i < count; i++) {
                syncTimes[i] = times[i] - originTime;
            }
            return;
        }

        for (let i = lastAnchor + 1; i < count; i++) {
            syncTimes[i] = MidiTickLookupTimeMap._interpolateLinear(
                previousTime,
                previousSyncTime,
                times[lastAnchor],
                syncTimes[lastAnchor],
                times[i]
            );
        }
    }

    /**
     * Finds the segment containing the tick, walking from a known segment.
     * @returns The index of the segment's first anchor, the same as {@link _findSegment} gives.
     */
    public findSegmentFrom(index: number, tick: number): number {
        const ticks = this.ticks;
        const lastSegment = this.count - 2;
        while (index < lastSegment && ticks[index + 1] <= tick) {
            index++;
        }
        while (index > 0 && ticks[index] > tick) {
            index--;
        }
        return index;
    }

    /**
     * Finds the segment containing the value: the last anchor whose value is less than
     * (or with `inclusive` equal to) the given one, limited to the first and the last segment.
     * @returns The index of the segment's first anchor.
     */
    private static _findSegment(values: Float64Array, count: number, value: number, inclusive: boolean): number {
        let low = 0;
        let high = count - 2;
        while (low < high) {
            const middle = ((low + high + 1) / 2) | 0;
            const middleValue = values[middle];
            if (middleValue < value || (inclusive && middleValue === value)) {
                low = middle;
            } else {
                high = middle - 1;
            }
        }
        return low;
    }

    public interpolate(values: Float64Array, index: number, tick: number): number {
        const ticks = this.ticks;
        const segmentStartTick = ticks[index];
        const fraction = (tick - segmentStartTick) / (ticks[index + 1] - segmentStartTick);
        return values[index] + fraction * (values[index + 1] - values[index]);
    }

    /**
     * The value at `x` on the line through the two points; with both at the same `x`, the line of slope 1
     * through the second one.
     */
    private static _interpolateLinear(fromX: number, fromY: number, toX: number, toY: number, x: number): number {
        if (toX <= fromX) {
            return toY + (x - toX);
        }
        return fromY + ((x - fromX) / (toX - fromX)) * (toY - fromY);
    }
}

/**
 * This class holds all information about when {@link MasterBar}s and {@link Beat}s are played.
 *
 * On top level it is organized into {@link MasterBarTickLookup} objects indicating the
 * master bar start and end times. This information is used to highlight the currently played bars
 * and it gives access to the played beats in this masterbar and their times.
 *
 * The {@link BeatTickLookup} are then the slices into which the masterbar is separated by the voices and beats
 * of all tracks. An example how things are organized:
 *
 * Time (eighths):  | 01 | 02 | 03 | 04 | 05 | 06 | 07 | 08 | 09 | 10 | 11 | 12 | 13 | 14 | 15 | 16 |
 *
 * Track 1:         |        B1         |        B2         |    B3   |    B4   |    B5   |    B6   |
 * Track 2:         |                  B7                   |         B7        | B9 | B10| B11| B12|
 * Track 3:         |                                      B13                                      |
 *
 * Lookup:          |        L1         |        L2         |    L3    |   L4   | L5 | L6 | L7 | L8 |
 * Active Beats:
 * - L1             B1,B7,B13
 * - L2                                 B2,B7,B13
 * - L3                                                      B3,B7,B13
 * - L4                                                                 B4,B7,B13
 * - L5                                                                          B5,B9,B13
 * - L6                                                                               B5,B10,B13
 * - L7                                                                                    B6,B11,B13
 * - L8                                                                                         B6,B12,B13
 *
 * Then during playback we build out of this list {@link MidiTickLookupFindBeatResult} objects which are sepcific
 * to the visible tracks displayed. This is required because if only Track 2 is displayed we cannot use the the
 * Lookup L1 alone to determine the start and end of the beat cursor. In this case we will derive a
 * MidiTickLookupFindBeatResult which holds for Time 01 the lookup L1 as start and L3 as end. This will be used
 * both for the cursor and beat highlighting.
 * @public
 */
export class MidiTickLookup {
    private _currentMasterBar: MasterBarTickLookup | null = null;

    /**
     * A dictionary of all master bars played. The index is the index equals to {@link MasterBar.index}.
     * This lookup only contains the first time a MasterBar is played. For a whole sequence of the song refer to {@link MasterBars}.
     * @internal
     */
    public readonly masterBarLookup: Map<number, MasterBarTickLookup> = new Map();

    /**
     * A dictionary of all beat played. The key is the beat itself, without any proxy a web framework wraps it with.
     * The value is the bar relative tick time at which the beat was registered during midi generation.
     * This lookup only contains the first time a Beat is played.
     * @internal
     */
    public readonly beatLookup: Map<Beat, PlaybackRange> = new Map();

    /**
     * A list of all {@link MasterBarTickLookup} sorted by time.
     */
    public readonly masterBars: MasterBarTickLookup[] = [];

    /**
     * The information about which bars are displayed via multi-bar rests.
     * The key is the start bar, and the value is the additional bars in sequential order.
     * This info allows building the correct "next" beat and duration.
     */
    public multiBarRestInfo: Map<number, number[]> | null = null;

    /**
     * An optional playback range to consider when performing lookups.
     * This will mainly influence the used {@link MidiTickLookupFindBeatResultCursorMode}
     */
    public playbackRange: PlaybackRange | null = null;

    /**
     * The number of midi ticks by which the generated MIDI file starts before tick 0 to play the pre-beat
     * grace notes of the first bar (the lead-in). The player's time axes start there.
     * @internal
     */
    public tickShift: number = 0;

    /**
     * The song time in milliseconds of the lead-in, see {@link tickShift}.
     * @internal
     */
    public get timeShift(): number {
        return -this.tickToTime(-this.tickShift);
    }

    /**
     * The media time in milliseconds at which the lead-in (see {@link tickShift}) starts.
     * @remarks
     * When the first sync point is at the start of the first bar, the lead-in continues the first sync segment
     * backwards from it, but not before media time 0. Otherwise the lead-in starts at media time 0.
     * @param syncPoints The sync points sorted by {@link BackingTrackSyncPoint.synthTick}.
     * @param leadInTime The song time of the lead-in in milliseconds.
     * @internal
     */
    public static leadInSyncTime(syncPoints: BackingTrackSyncPoint[], leadInTime: number): number {
        if (leadInTime <= 0 || syncPoints.length < 2 || syncPoints[0].synthTick !== 0) {
            return 0;
        }
        const first = syncPoints[0];
        const second = syncPoints[1];
        const songDuration = second.synthTime - first.synthTime;
        const mediaDuration = second.syncTime - first.syncTime;
        if (songDuration <= 0 || mediaDuration <= 0) {
            return 0;
        }
        return Math.max(0, first.syncTime - (leadInTime * mediaDuration) / songDuration);
    }

    // replaced as a whole by updateSyncPoints, so a query reading it once sees one complete map
    private _timeMap: MidiTickLookupTimeMap = new MidiTickLookupTimeMap(0);

    /**
     * Finds the currently played beat given a list of tracks and the current time.
     * @param trackLookup The tracks indices in which to search the played beat for.
     * @param tick The current time in midi ticks.
     * @param currentBeatHint Used for optimized lookup during playback. By passing in a previous result lookup of the next one can be optimized using heuristics. (optional).
     * @returns The information about the current beat or null if no beat could be found.
     */
    public findBeat(
        trackLookup: Set<number>,
        tick: number,
        currentBeatHint: MidiTickLookupFindBeatResult | null = null
    ): MidiTickLookupFindBeatResult | null {
        return this.findBeatWithChecker(new TrackLookupBeatVisibilityChecker(trackLookup), tick, currentBeatHint);
    }
    /**
     * Finds the currently played beat given a list of tracks and the current time.
     * @param checker The checker to ask whether a beat is visible and should be considered for result.
     * @param tick The current time in midi ticks.
     * @param currentBeatHint Used for optimized lookup during playback. By passing in a previous result lookup of the next one can be optimized using heuristics. (optional).
     * @returns The information about the current beat or null if no beat could be found.
     */
    public findBeatWithChecker(
        checker: IBeatVisibilityChecker,
        tick: number,
        currentBeatHint: MidiTickLookupFindBeatResult | null = null
    ): MidiTickLookupFindBeatResult | null {
        let result: MidiTickLookupFindBeatResult | null = null;
        if (currentBeatHint) {
            result = this._findBeatFast(checker, currentBeatHint, tick);
        }

        if (!result) {
            result = this._findBeatSlow(checker, currentBeatHint, tick, false);
        }

        if (result) {
            const playbackRange = this.playbackRange;
            const isBeyondRangeEnd = playbackRange !== null && result!.start >= playbackRange.endTick;
            if (isBeyondRangeEnd) {
                return null;
            }
        }

        return result;
    }

    private _findBeatFast(
        checker: IBeatVisibilityChecker,
        currentBeatHint: MidiTickLookupFindBeatResult,
        tick: number
    ): MidiTickLookupFindBeatResult | null {
        // still within current lookup.
        if (tick >= currentBeatHint.start && tick < currentBeatHint.end) {
            return currentBeatHint;
        }
        // already on the next beat?
        if (
            currentBeatHint.nextBeat &&
            tick >= currentBeatHint.nextBeat.start &&
            tick < currentBeatHint.nextBeat.end &&
            (checker === undefined || checker.isVisible(currentBeatHint.nextBeat.beat))
        ) {
            const next = currentBeatHint.nextBeat!;
            // fill next in chain
            this._fillNextBeat(next, checker);
            return next;
        }

        // likely a loop or manual seek, need to fallback to slow path
        return null;
    }

    private _fillNextBeatMultiBarRest(current: MidiTickLookupFindBeatResult, checker: IBeatVisibilityChecker) {
        const group = this.multiBarRestInfo!.get(current.masterBar.masterBar.index)!;

        // this is a bit sensitive. we assume that the sequence of multi-rest bars and the
        // chained nextMasterBar equal. so we just jump over X bars
        let endMasterBar: MasterBarTickLookup | null = current.masterBar;
        for (let i = 0; i < group.length; i++) {
            if (!endMasterBar) {
                break;
            }
            endMasterBar = endMasterBar.nextMasterBar;
        }

        if (endMasterBar) {
            // one more following -> use start of next
            if (endMasterBar.nextMasterBar) {
                current.nextBeat = this._firstBeatInMasterBar(
                    checker,
                    endMasterBar.nextMasterBar!,
                    endMasterBar.nextMasterBar!.start,
                    true
                );

                // if we have the next beat take the difference between the times as duration
                if (current.nextBeat) {
                    current.tickDuration = current.nextBeat.start - current.start;
                    current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToNextBext;

                    // jump back
                    if (
                        current.nextBeat.masterBar.masterBar.index !== endMasterBar.masterBar.index + 1 &&
                        (current.nextBeat.masterBar.masterBar.index !== endMasterBar.masterBar.index ||
                            current.nextBeat.beat.playbackStart <= current.beat.playbackStart)
                    ) {
                        current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat;
                    }
                    // beyond end of playback range
                    else if (this.playbackRange !== null && this.playbackRange.endTick <= current.nextBeat.start) {
                        current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat;
                    }
                }
                // no next beat, animate to the end of the bar (could be an incomplete bar)
                else {
                    current.tickDuration = endMasterBar.nextMasterBar.end - current.start;
                    current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat;
                }
            } else {
                current.tickDuration = endMasterBar.end - current.start;
                current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat;
            }
        } else {
            Logger.warning(
                'Synth',
                'MultiBar Rest Info and the nextMasterBar are out of sync, this is an unexpected error. Please report it as bug.  (broken chain fill-next)'
            );
            // this is wierd, we  have a masterbar without known tick?
            // make a best guess with the number of bars
            current.tickDuration = (current.masterBar.end - current.masterBar.start) * (group.length + 1);
            current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat;
        }

        current.calculateDuration();
    }

    private _fillNextBeat(current: MidiTickLookupFindBeatResult, checker: IBeatVisibilityChecker) {
        // on multibar rests take the duration until the end.
        if (this._isMultiBarRestResult(current)) {
            this._fillNextBeatMultiBarRest(current, checker);
        } else {
            this._fillNextBeatDefault(current, checker);
        }
    }
    private _fillNextBeatDefault(current: MidiTickLookupFindBeatResult, checker: IBeatVisibilityChecker) {
        current.nextBeat = this._findBeatInMasterBar(
            current.masterBar,
            current.beatLookup.nextBeat,
            current.end,
            checker,
            true
        );

        if (current.nextBeat == null) {
            current.nextBeat = this._findBeatSlow(checker, current, current.end, true);
        }

        // if we have the next beat take the difference between the times as duration
        if (current.nextBeat) {
            current.tickDuration = current.nextBeat.start - current.start;
            current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToNextBext;
            current.calculateDuration();
        }
        // no next beat, animate to the end of the bar (could be an incomplete bar)
        else {
            current.tickDuration = current.masterBar.end - current.start;
            current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat;
            current.calculateDuration();
        }

        if (current.nextBeat) {
            // if the next beat is not directly the next master bar (e.g. jumping back or forth)
            // we report no next beat and animate to the end
            if (
                current.nextBeat.masterBar.masterBar.index !== current.masterBar.masterBar.index + 1 &&
                (current.nextBeat.masterBar.masterBar.index !== current.masterBar.masterBar.index ||
                    current.nextBeat.beat.playbackStart <= current.beat.playbackStart)
            ) {
                current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat;
            }
            // the next beat might also be the beyond the selected range
            else if (this.playbackRange !== null && this.playbackRange.endTick <= current.nextBeat.start) {
                current.cursorMode = MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat;
            }
        }
    }

    private _isMultiBarRestResult(current: MidiTickLookupFindBeatResult) {
        return this._internalIsMultiBarRestResult(current.masterBar.masterBar.index, current.beat);
    }

    private _internalIsMultiBarRestResult(masterBarIndex: number, beat: Beat) {
        return (
            this.multiBarRestInfo &&
            this.multiBarRestInfo!.has(masterBarIndex) &&
            beat.isRest &&
            beat.voice.bar.isRestOnly
        );
    }

    private _findBeatSlow(
        checker: IBeatVisibilityChecker,
        currentBeatHint: MidiTickLookupFindBeatResult | null,
        tick: number,
        isNextSearch: boolean
    ): MidiTickLookupFindBeatResult | null {
        // get all beats within the masterbar
        let masterBar: MasterBarTickLookup | null = null;
        if (currentBeatHint != null) {
            // same masterbar?
            if (currentBeatHint.masterBar.start <= tick && currentBeatHint.masterBar.end > tick) {
                masterBar = currentBeatHint.masterBar;
            }
            // next masterbar
            else if (
                currentBeatHint.masterBar.nextMasterBar &&
                currentBeatHint.masterBar.nextMasterBar.start <= tick &&
                currentBeatHint.masterBar.nextMasterBar.end > tick
            ) {
                masterBar = currentBeatHint.masterBar.nextMasterBar;
            }
        }

        // slowest lookup
        if (!masterBar) {
            masterBar = this._findMasterBar(tick);
        }

        // no match
        if (!masterBar) {
            return null;
        }

        return this._firstBeatInMasterBar(checker, masterBar, tick, isNextSearch);
    }

    private _firstBeatInMasterBar(
        checker: IBeatVisibilityChecker,
        startMasterBar: MasterBarTickLookup,
        tick: number,
        isNextSearch: boolean
    ) {
        let masterBar: MasterBarTickLookup | null = startMasterBar;
        // scan through beats and find first one which has a beat visible
        while (masterBar) {
            if (masterBar.firstBeat) {
                const beat = this._findBeatInMasterBar(masterBar, masterBar.firstBeat, tick, checker, isNextSearch);

                if (beat) {
                    return beat;
                }
            }

            masterBar = masterBar.nextMasterBar;
        }
        return null;
    }

    /**
     * Finds the beat at a given tick position within the known master bar.
     * @param masterBar
     * @param currentStartLookup
     * @param tick
     * @param visibleTracks
     * @param isNextSearch
     * @returns
     */
    private _findBeatInMasterBar(
        masterBar: MasterBarTickLookup,
        currentStartLookup: BeatTickLookup | null,
        tick: number,
        checker: IBeatVisibilityChecker,
        isNextSearch: boolean
    ): MidiTickLookupFindBeatResult | null {
        if (!currentStartLookup) {
            return null;
        }

        let startBeatLookup: BeatTickLookup | null = null;
        let startBeat: Beat | null = null;

        const relativeTick = tick - masterBar.start;

        while (currentStartLookup != null && startBeat == null) {
            if (
                // either within exact range or if we're in the "next search" also allow using the first beat
                // of the next bars
                (currentStartLookup.start <= relativeTick || (isNextSearch && relativeTick < 0)) &&
                relativeTick < currentStartLookup.end
            ) {
                startBeatLookup = currentStartLookup;
                startBeat = currentStartLookup.getVisibleBeatAtStartWithChecker(checker);

                // found the matching beat lookup but none of the beats are visible
                // in this case scan further to the next lookup which has any visible beat
                if (!startBeat) {
                    if (isNextSearch) {
                        let currentMasterBar: MasterBarTickLookup | null = masterBar;
                        while (currentMasterBar != null && startBeat == null) {
                            while (currentStartLookup != null) {
                                startBeat = currentStartLookup.getVisibleBeatAtStartWithChecker(checker);

                                if (startBeat) {
                                    startBeatLookup = currentStartLookup;
                                    masterBar = currentMasterBar;
                                    break;
                                }

                                currentStartLookup = currentStartLookup.nextBeat;
                            }

                            if (!startBeat || !startBeatLookup) {
                                currentMasterBar = currentMasterBar.nextMasterBar;
                                currentStartLookup = currentMasterBar?.firstBeat ?? null;
                            }
                        }
                    } else {
                        let currentMasterBar: MasterBarTickLookup | null = masterBar;
                        while (currentMasterBar != null && startBeat == null) {
                            while (currentStartLookup != null) {
                                startBeat = currentStartLookup.getVisibleBeatAtStartWithChecker(checker);

                                if (startBeat) {
                                    startBeatLookup = currentStartLookup;
                                    masterBar = currentMasterBar;
                                    break;
                                }

                                currentStartLookup = currentStartLookup.previousBeat;
                            }

                            if (!startBeat || !startBeatLookup) {
                                currentMasterBar = currentMasterBar.previousMasterBar;
                                currentStartLookup = currentMasterBar?.firstBeat ?? null;
                            }
                        }
                    }
                }
            } else if (currentStartLookup.end > relativeTick) {
                break;
            }

            currentStartLookup = currentStartLookup?.nextBeat ?? null;
        }

        if (startBeat == null) {
            return null;
        }

        const result = this._createResult(masterBar, startBeatLookup!, startBeat, isNextSearch, checker);

        return result;
    }

    private _createResult(
        masterBar: MasterBarTickLookup,
        beatLookup: BeatTickLookup,
        beat: Beat,
        isNextSearch: boolean,
        checker: IBeatVisibilityChecker
    ) {
        const result = new MidiTickLookupFindBeatResult(masterBar, this);

        result.beat = beat;
        result.beatLookup = beatLookup;

        result.tickDuration = beatLookup!.end - beatLookup!.start;

        if (!isNextSearch) {
            // the next beat filling will adjust this result with the respective durations
            this._fillNextBeat(result, checker);
        }
        // if we do not search for the next beat, we need to still stretch multi-bar-rest
        // otherwise the fast path will not work correctly
        else if (this._isMultiBarRestResult(result)) {
            const multiRest = this.multiBarRestInfo!.get(masterBar.masterBar.index)!;
            // this is a bit sensitive. we assume that the sequence of multi-rest bars and the
            // chained nextMasterBar equal. so we just jump over X bars
            let endMasterBar: MasterBarTickLookup | null = masterBar;
            for (let i = 0; i < multiRest.length; i++) {
                if (!endMasterBar) {
                    break;
                }

                endMasterBar = endMasterBar.nextMasterBar;
            }

            if (endMasterBar) {
                // one more following -> use start of next
                if (endMasterBar.nextMasterBar) {
                    result.tickDuration = endMasterBar.nextMasterBar.start - beatLookup!.start;
                }
                // no more following -> use end
                else {
                    result.tickDuration = endMasterBar.end - beatLookup!.start;
                }
            } else {
                Logger.warning(
                    'Synth',
                    'MultiBar Rest Info and the nextMasterBar are out of sync, this is an unexpected error. Please report it as bug.  (broken chain stretch-result)'
                );
            }
        }

        result.calculateDuration();

        return result;
    }

    private _findMasterBar(tick: number): MasterBarTickLookup | null {
        if (tick <= 0 && this.masterBars.length > 0) {
            return this.masterBars[0];
        }
        const bars: MasterBarTickLookup[] = this.masterBars;
        let bottom: number = 0;
        let top: number = bars.length - 1;
        while (bottom <= top) {
            const middle: number = ((top + bottom) / 2) | 0;
            const bar: MasterBarTickLookup = bars[middle];
            // found?
            if (tick >= bar.start && tick < bar.end) {
                return bar;
            }
            // search in lower half
            if (tick < bar.start) {
                top = middle - 1;
            } else {
                bottom = middle + 1;
            }
        }
        return null;
    }

    /**
     * Gets the {@link MasterBarTickLookup} for a given masterbar at which the masterbar is played the first time.
     * @param bar The masterbar to find the time period for.
     * @returns A {@link MasterBarTickLookup} containing the details about the first time the {@link MasterBar} is played.
     */
    public getMasterBar(bar: MasterBar): MasterBarTickLookup {
        if (!this.masterBarLookup.has(bar.index)) {
            const fallback = new MasterBarTickLookup();
            fallback.masterBar = bar;
            return fallback;
        }
        return this.masterBarLookup.get(bar.index)!;
    }

    /**
     * Gets the start time in midi ticks for a given masterbar at which the masterbar is played the first time.
     * @param bar The masterbar to find the time period for.
     * @returns The time in midi ticks at which the masterbar is played the first time or 0 if the masterbar is not contained
     */
    public getMasterBarStart(bar: MasterBar): number {
        if (!this.masterBarLookup.has(bar.index)) {
            return 0;
        }
        return this.masterBarLookup.get(bar.index)!.start;
    }

    /**
     * Gets the start time in midi ticks for a given beat at which the masterbar is played the first time.
     * @param beat The beat to find the time period for.
     * @returns The time in midi ticks at which the beat is played the first time or 0 if the beat is not contained
     */
    public getBeatStart(beat: Beat): number {
        const range = this.getRelativeBeatPlaybackRange(beat);
        if (range === undefined || !this.masterBarLookup.has(beat.voice.bar.index)) {
            return 0;
        }

        const mb = this.masterBarLookup.get(beat.voice.bar.index)!;
        return mb.start + range.startTick;
    }
    /**
     * Gets the playback range in midi ticks for a given beat.
     * @param beat The beat to find the time period for.
     * @returns The relative playback range within the parent masterbar at which the beat start and ends playing 
     */
    public getRelativeBeatPlaybackRange(beat: Beat): PlaybackRange | undefined{
        return this.beatLookup.get(Environment.prepareForPostMessage(beat));
    }

    /**
     * Gets the start time in milliseconds for a given masterbar at which the masterbar is played the first time.
     * @param bar The masterbar to find the time for.
     * @param respectSyncPoints `false` for the song time (score tempo at 100 % playback speed), `true` for the media time
     * according to the sync points given to {@link updateSyncPoints}.
     * @returns The time in milliseconds at which the masterbar is played the first time or 0 if the masterbar is not contained.
     * Other occurrences (repeats, jumps) are available via {@link masterBars} and {@link MasterBarTickLookup.startTime}.
     * @since 1.10.0
     */
    public getMasterBarStartTime(bar: MasterBar, respectSyncPoints: boolean = false): number {
        if (!this.masterBarLookup.has(bar.index)) {
            return 0;
        }
        const masterBar = this.masterBarLookup.get(bar.index)!;
        return respectSyncPoints ? masterBar.startSyncTime : masterBar.startTime;
    }

    /**
     * Gets the start time in milliseconds for a given beat at which the beat is played the first time.
     * @param beat The beat to find the time for.
     * @param respectSyncPoints `false` for the song time (score tempo at 100 % playback speed), `true` for the media time
     * according to the sync points given to {@link updateSyncPoints}.
     * @returns The time in milliseconds at which the beat is played the first time or 0 if the beat is not contained.
     * Other occurrences (repeats, jumps) are available via {@link masterBars}: the bar's {@link MasterBarTickLookup.startTime}
     * plus the slice's {@link BeatTickLookup.startTime}.
     * @since 1.10.0
     */
    public getBeatStartTime(beat: Beat, respectSyncPoints: boolean = false): number {
        if (!this.masterBarLookup.has(beat.voice.bar.index) || this.getRelativeBeatPlaybackRange(beat) === undefined) {
            return 0;
        }
        return this.tickToTime(this.getBeatStart(beat), respectSyncPoints);
    }

    /**
     * Converts a midi tick position into milliseconds.
     * @remarks
     * Song time is 0 at the start of the first bar, pre-beat grace notes before it have negative times.
     * Media time is the time the player seeks the backing track or external media to, as described on
     * {@link updateSyncPoints}.
     * Before the start and after the end of the song the times continue with the tempo of the first and last part
     * of the song.
     * @param tick The position in midi ticks.
     * @param respectSyncPoints `false` for the song time (score tempo at 100 % playback speed), `true` for the media time
     * according to the sync points given to {@link updateSyncPoints}.
     * @returns The time in milliseconds at the given tick. Until {@link updateSyncPoints} is called, 120 BPM are assumed.
     * @since 1.10.0
     */
    public tickToTime(tick: number, respectSyncPoints: boolean = false): number {
        return this._timeMap.tickToTime(tick, respectSyncPoints);
    }

    /**
     * Converts a time in milliseconds into a midi tick position.
     * @remarks
     * This is the inverse of {@link tickToTime}. The result is rounded to a millionth of a tick, so the start time
     * of a beat converts back to exactly its start tick. This does not hold where the time stands still on the chosen
     * axis (e.g. two sync points with the same media time): all ticks there share one time, and the first of them
     * is returned. A time that is not a finite number is returned unchanged.
     * To find the beat played at a time, pass the result to {@link findBeat}.
     * @param time The time in milliseconds.
     * @param respectSyncPoints `false` for the song time (score tempo at 100 % playback speed), `true` for the media time
     * according to the sync points given to {@link updateSyncPoints}.
     * @returns The position in midi ticks at the given time. Until {@link updateSyncPoints} is called, 120 BPM are assumed.
     * @since 1.10.0
     */
    public timeToTick(time: number, respectSyncPoints: boolean = false): number {
        return this._timeMap.timeToTick(time, respectSyncPoints);
    }

    /**
     * Rebuilds the song and media times of all {@link MasterBarTickLookup}s and {@link BeatTickLookup}s
     * and the time conversions of this lookup.
     * @remarks
     * Song time follows the score tempo at 100 % playback speed, as the player reports it before dividing by the
     * playback speed. It is 0 at the start of the first bar, pre-beat grace notes before it have negative times.
     * Media time is the position in the backing track or external media as the player maps it: the sync points map
     * song time to it piecewise-linearly, and before the first point it interpolates from media time 0 where playback
     * starts (the first pre-beat grace note if the song starts with one). If the first sync point is at the start of
     * the first bar, pre-beat grace notes before it continue the first sync segment instead, not before media time 0.
     * After the last sync point the last segment continues; within the song this is what the player does, past the
     * end of the song the player follows the length of the media instead.
     * Without sync points media time is song time plus the lead-in of the pre-beat grace notes.
     *
     * The MIDI generation calls this with its sync points once the lookup is complete, and the API calls it with
     * the sync points it gives the player. Call it again after changing the bars, beats or tempo changes of the lookup.
     * @param syncPoints The sync points sorted by {@link BackingTrackSyncPoint.synthTick}, empty for none.
     * @since 1.10.0
     */
    public updateSyncPoints(syncPoints: BackingTrackSyncPoint[]): void {
        const bars = this.masterBars;
        let capacity = bars.length + syncPoints.length + 2;
        for (const bar of bars) {
            capacity += bar.tempoChanges.length;
        }
        const map = new MidiTickLookupTimeMap(capacity);

        let tempo = MidiTickLookupTimeMap.defaultTempo;
        if (bars.length > 0 && bars[0].tempoChanges.length > 0) {
            tempo = bars[0].tempoChanges[0].tempo;
        }
        if (this.tickShift > 0) {
            map.addAnchor(-this.tickShift, tempo);
        }
        let syncPointIndex = 0;
        for (const bar of bars) {
            syncPointIndex = MidiTickLookup._addSyncPointAnchors(map, syncPoints, syncPointIndex, bar.start, tempo);
            map.addAnchor(bar.start, tempo);
            for (const change of bar.tempoChanges) {
                // pick-up bars place tempo changes by the duration of a full bar, possibly beyond their end
                const tick = Math.max(bar.start, Math.min(change.tick, bar.end));
                syncPointIndex = MidiTickLookup._addSyncPointAnchors(map, syncPoints, syncPointIndex, tick, tempo);
                map.addAnchor(tick, tempo);
                tempo = change.tempo;
            }
        }
        if (bars.length > 0) {
            const end = bars[bars.length - 1].end;
            syncPointIndex = MidiTickLookup._addSyncPointAnchors(map, syncPoints, syncPointIndex, end, tempo);
            map.addAnchor(end, tempo);
        }
        while (syncPointIndex < syncPoints.length) {
            map.addAnchor(syncPoints[syncPointIndex].synthTick, tempo);
            syncPointIndex++;
        }

        const leadInTime = this.tickShift > 0 ? -map.times[0] : 0;
        map.fillSyncTimes(syncPoints, leadInTime, MidiTickLookup.leadInSyncTime(syncPoints, leadInTime));
        this._timeMap = map;
        this._fillBarAndBeatTimes(map);
    }

    private static _addSyncPointAnchors(
        map: MidiTickLookupTimeMap,
        syncPoints: BackingTrackSyncPoint[],
        syncPointIndex: number,
        maxTick: number,
        tempo: number
    ): number {
        while (syncPointIndex < syncPoints.length && syncPoints[syncPointIndex].synthTick <= maxTick) {
            map.addAnchor(syncPoints[syncPointIndex].synthTick, tempo);
            syncPointIndex++;
        }
        return syncPointIndex;
    }

    private _fillBarAndBeatTimes(map: MidiTickLookupTimeMap) {
        if (map.count < 2) {
            return;
        }
        const times = map.times;
        const syncTimes = map.syncTimes;
        let index = 0;
        for (const bar of this.masterBars) {
            index = map.findSegmentFrom(index, bar.start);
            const barStartTime = map.interpolate(times, index, bar.start);
            const barStartSyncTime = map.interpolate(syncTimes, index, bar.start);
            bar.startTime = barStartTime;
            bar.startSyncTime = barStartSyncTime;

            let beat = bar.firstBeat;
            while (beat != null) {
                const start = bar.start + beat.start;
                index = map.findSegmentFrom(index, start);
                beat.startTime = map.interpolate(times, index, start) - barStartTime;
                beat.startSyncTime = map.interpolate(syncTimes, index, start) - barStartSyncTime;

                const end = bar.start + beat.end;
                const beatEndIndex = map.findSegmentFrom(index, end);
                beat.endTime = map.interpolate(times, beatEndIndex, end) - barStartTime;
                beat.endSyncTime = map.interpolate(syncTimes, beatEndIndex, end) - barStartSyncTime;

                beat = beat.nextBeat;
            }

            const endIndex = map.findSegmentFrom(index, bar.end);
            bar.endTime = map.interpolate(times, endIndex, bar.end);
            bar.endSyncTime = map.interpolate(syncTimes, endIndex, bar.end);
        }
    }

    /**
     * Adds a new {@link MasterBarTickLookup} to the lookup table.
     * @param masterBar The item to add.
     */
    public addMasterBar(masterBar: MasterBarTickLookup): void {
        this.masterBars.push(masterBar);
        if (this._currentMasterBar) {
            masterBar.previousMasterBar = this._currentMasterBar;
            this._currentMasterBar.nextMasterBar = masterBar;
        }
        this._currentMasterBar = masterBar;
        if (!this.masterBarLookup.has(masterBar.masterBar.index)) {
            this.masterBarLookup.set(masterBar.masterBar.index, masterBar);
        }
    }

    public addBeat(beat: Beat, start: number, duration: number): void {
        const key = Environment.prepareForPostMessage(beat);
        if (!this.beatLookup.has(key)) {
            const playbackRange = new PlaybackRange();
            playbackRange.startTick = start;
            playbackRange.endTick = start + duration;
            this.beatLookup.set(key, playbackRange);
        }
        const currentMasterBar = this._currentMasterBar;
        if (currentMasterBar) {
            // pre-beat grace notes at the start of the bar we also add the beat to the previous bar
            if (start < 0 && currentMasterBar.previousMasterBar) {
                const relativeMasterBarEnd =
                    currentMasterBar.previousMasterBar!.end - currentMasterBar.previousMasterBar!.start;
                const previousStart = relativeMasterBarEnd + start;
                const previousEnd = previousStart + duration;

                // add to previous bar
                currentMasterBar.previousMasterBar!.addBeat(beat, previousStart, previousStart, duration);

                // overlap to current bar?
                if (previousEnd > relativeMasterBarEnd) {
                    // the start is negative and representing the overlap to the previous bar.
                    const overlapDuration = duration + start;
                    currentMasterBar.addBeat(beat, start, 0, overlapDuration);
                }
            } else {
                currentMasterBar.addBeat(beat, start, start, duration);
            }
        }
    }
}

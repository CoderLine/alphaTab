import type { Bar } from '@coderline/alphatab/model/Bar';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { Duration } from '@coderline/alphatab/model/Duration';
import { ElementStyle } from '@coderline/alphatab/model/ElementStyle';
import { GraceGroup } from '@coderline/alphatab/model/GraceGroup';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import type { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * Lists all graphical sub elements within a {@link Voice} which can be styled via {@link Voice.style}
 * @public
 */
export enum VoiceSubElement {
    /**
     * All general glyphs (like notes heads and rests).
     */
    Glyphs = 0
}

/**
 * Defines the custom styles for voices.
 * @json
 * @json_strict
 * @public
 */
export class VoiceStyle extends ElementStyle<VoiceSubElement> {}

/**
 * A voice represents a group of beats
 * that can be played during a bar.
 * @json
 * @json_strict
 * @public
 */
export class Voice {
    private _beatLookup!: Map<number, Beat>;
    private _isEmpty: boolean = true;
    private _isRestOnly: boolean = true;

    private static _globalVoiceId: number = 0;

    /**
     * @internal
     */
    public static resetIds() {
        Voice._globalVoiceId = 0;
    }

    /**
     * Gets or sets the id of this voice.
     * @deprecated Use the voice itself or its position (the index of the track, staff, bar and voice) to identify it.
     * Ids can repeat after another file is loaded.
     */
    public id: number = Voice._globalVoiceId++;

    /**
     * Gets or sets the zero-based index of this voice within the bar.
     * @json_ignore
     */
    public index: number = 0;

    /**
     * Gets or sets the reference to the bar this voice belongs to.
     * @json_ignore
     */
    public bar!: Bar;

    /**
     * Gets or sets the list of beats contained in this voice.
     * @json_add addBeat
     */
    public beats: Beat[] = [];

    /**
     * Gets or sets a value indicating whether this voice is empty.
     */
    public get isEmpty(): boolean {
        return this._isEmpty;
    }

    /**
     * The style customizations for this item.
     */
    public style?: VoiceStyle;

    /**
     * @internal
     */
    public forceNonEmpty() {
        this._isEmpty = false;
    }

    /**
     * Gets or sets a value indicating whether this voice is empty.
     */
    public get isRestOnly() {
        return this._isRestOnly;
    }

    /**
     * The shortest duration contained across beats in this bar.
     * @internal
     * @json_ignore
     */
    public shortestDuration = Duration.DoubleWhole;

    /**
     * The first stem direction set on a beat of this voice, null if none is set.
     * @internal
     * @json_ignore
     */
    public preferredBeamDirection: BeamDirection | null = null;

    /**
     * Whether this voice is an upper part of its bar: the first voice, and the third one unless it is the second
     * voice in use.
     * @internal
     * @json_ignore
     */
    public get isUpper(): boolean {
        const voices = this.bar.voices;
        return this.index === 0 || (this.index === 2 && voices[0].isEmpty === voices[1].isEmpty);
    }

    public insertBeat(after: Beat, newBeat: Beat): void {
        newBeat.nextBeat = after.nextBeat;
        if (newBeat.nextBeat) {
            newBeat.nextBeat.previousBeat = newBeat;
        }
        newBeat.previousBeat = after;
        newBeat.voice = this;
        after.nextBeat = newBeat;
        this.beats.splice(after.index + 1, 0, newBeat);
    }

    public addBeat(beat: Beat): void {
        beat.voice = this;
        beat.index = this.beats.length;
        this.beats.push(beat);
        if (!beat.isEmpty) {
            this._isEmpty = false;
        }
        if (!beat.isRest) {
            this._isRestOnly = false;
        }
    }

    private _chainBeat(beat: Beat, sharedDataBag: Map<string, unknown> | null = null): void {
        if (!this.bar) {
            return;
        }
        const index: number = beat.index;
        if (index > 0) {
            beat.previousBeat = this.beats[index - 1];
        } else {
            const previousVoice: Voice | null = Voice._sameVoiceIn(this.bar.previousBar, this.index);
            beat.previousBeat =
                previousVoice !== null && previousVoice.beats.length > 0
                    ? previousVoice.beats[previousVoice.beats.length - 1]
                    : null;
        }
        if (index < this.beats.length - 1) {
            beat.nextBeat = this.beats[index + 1];
        } else {
            const nextVoice: Voice | null = Voice._sameVoiceIn(this.bar.nextBar, this.index);
            beat.nextBeat = nextVoice !== null && nextVoice.beats.length > 0 ? nextVoice.beats[0] : null;
        }

        beat.chain(sharedDataBag);
    }

    private static _sameVoiceIn(bar: Bar | null, voiceIndex: number): Voice | null {
        return bar !== null && voiceIndex < bar.voices.length ? bar.voices[voiceIndex] : null;
    }

    public addGraceBeat(beat: Beat): void {
        if (this.beats.length === 0) {
            this.addBeat(beat);
            return;
        }
        // remove last beat
        const lastBeat: Beat = this.beats[this.beats.length - 1];
        this.beats.splice(this.beats.length - 1, 1);
        // insert grace beat
        this.addBeat(beat);
        // reinsert last beat
        this.addBeat(lastBeat);
        this._isEmpty = false;
        this._isRestOnly = false;
    }

    /**
     * Sets the value which grace beats have without a written one, for the grace beats at the end of this voice:
     * a single one is an eighth, two are 16ths, three or more are 32nds.
     * @internal
     */
    public setDefaultGraceDurations(): void {
        let first = this.beats.length;
        while (first > 0 && this.beats[first - 1].graceType !== GraceType.None) {
            first--;
        }
        const count = this.beats.length - first;
        const duration = count === 1 ? Duration.Eighth : count === 2 ? Duration.Sixteenth : Duration.ThirtySecond;
        for (let i = first; i < this.beats.length; i++) {
            this.beats[i].duration = duration;
        }
    }

    public getBeatAtPlaybackStart(playbackStart: number): Beat | null {
        if (this._beatLookup.has(playbackStart)) {
            return this._beatLookup.get(playbackStart)!;
        }
        return null;
    }

    /**
     * Links the beats and notes of this voice to their neighbours (incl. ties from earlier bars) and groups the
     * grace beats. Runs for every bar of a staff before any bar is finished, so finishing a beat sees the ties
     * into later bars.
     * @internal
     */
    public chain(sharedDataBag: Map<string, unknown> | null = null): void {
        this._isEmpty = true;
        this._isRestOnly = true;
        let currentGraceGroup: GraceGroup | null = null;
        for (let index = 0; index < this.beats.length; index++) {
            const beat: Beat = this.beats[index];
            beat.index = index;
            this._chainBeat(beat, sharedDataBag);
            if (beat.graceType === GraceType.None) {
                beat.graceGroup = currentGraceGroup;
                if (currentGraceGroup) {
                    currentGraceGroup.isComplete = true;
                }
                currentGraceGroup = null;
            } else {
                if (!currentGraceGroup) {
                    currentGraceGroup = new GraceGroup();
                }
                currentGraceGroup.addBeat(beat);
            }
            if (!beat.isEmpty) {
                this._isEmpty = false;
            }
            if (!beat.isRest) {
                this._isRestOnly = false;
            }
        }
    }

    /**
     * Finishes the beats of this voice; {@link chain} must have run for all bars of the staff before.
     */
    public finish(settings: Settings, sharedDataBag: Map<string, unknown> | null = null): void {
        this._beatLookup = new Map<number, Beat>();
        // the exact positions of the beats are counted in 1/tickResolution ticks, a resolution in which
        // every tuplet member of this voice has a whole length. Display ticks keep the exact position,
        // playback ticks round it to whole MIDI ticks.
        let tickResolution: number = 1;
        this.preferredBeamDirection = null;
        for (const beat of this.beats) {
            if (this.preferredBeamDirection === null) {
                this.preferredBeamDirection = beat.preferredBeamDirection;
            }
            if (beat.tupletNumerator > 0) {
                tickResolution = Voice._leastCommonMultiple(tickResolution, beat.tupletNumerator);
            }
        }

        let exactTick: number = 0;
        let currentDisplayTick: number = 0;
        let currentPlaybackTick: number = 0;
        this.shortestDuration = Duration.DoubleWhole;
        for (let i = 0; i < this.beats.length; i++) {
            const beat: Beat = this.beats[i];
            beat.index = i;
            beat.finish(settings, sharedDataBag);

            if (beat.graceType === GraceType.None) {
                const exactStart: number = exactTick;
                exactTick += beat.calculateDuration(tickResolution);
                beat.updateDurationsForTicks(
                    (exactTick - exactStart) / tickResolution,
                    Voice._roundTicks(exactTick, tickResolution) - Voice._roundTicks(exactStart, tickResolution)
                );
            } else {
                beat.updateDurations();
            }

            // if this beat is a non-grace but has grace notes
            // we need to first steal the duration from the right beat
            // and place the grace beats correctly
            if (beat.graceType === GraceType.None) {
                if (beat.duration > this.shortestDuration) {
                    this.shortestDuration = beat.duration;
                }

                if (beat.graceGroup) {
                    const endingGraceBeats = beat.graceGroup!.beats[0].index > 0 ? beat.graceGroup!.endingBeatCount : 0;
                    if (endingGraceBeats > 0) {
                        this._placeEndingGraceBeats(beat.graceGroup!, endingGraceBeats);
                    }
                    const firstGraceBeat = beat.graceGroup!.beats[endingGraceBeats];
                    const lastGraceBeat = beat.graceGroup!.beats[beat.graceGroup!.beats.length - 1];
                    if (firstGraceBeat.playedGraceType !== GraceType.None) {
                        // the bend of this beat is played in the time of this beat
                        const ownBendBeat = lastGraceBeat.playedGraceType === GraceType.None ? lastGraceBeat : null;
                        // find out the stolen duration first
                        const stolenDuration: number =
                            lastGraceBeat.playbackStart +
                            (ownBendBeat === null ? lastGraceBeat.playbackDuration : 0) -
                            firstGraceBeat.playbackStart;

                        switch (firstGraceBeat.playedGraceType) {
                            case GraceType.BeforeBeat:
                                // steal duration from previous beat and then place grace beats newly
                                if (firstGraceBeat.previousBeat) {
                                    Voice._stealFromPreviousBeat(firstGraceBeat.previousBeat, stolenDuration);
                                    // place beats starting after new beat end
                                    if (firstGraceBeat.previousBeat.voice === this) {
                                        currentPlaybackTick =
                                            firstGraceBeat.previousBeat.playbackStart +
                                            firstGraceBeat.previousBeat.playbackDuration;
                                    } else {
                                        // stealing into the previous bar
                                        currentPlaybackTick = -stolenDuration;
                                    }
                                } else {
                                    // before-beat on start is somehow not possible as it causes negative ticks
                                    currentPlaybackTick = -stolenDuration;
                                }

                                for (const graceBeat of beat.graceGroup!.beats) {
                                    this._beatLookup.delete(graceBeat.playbackStart);
                                    graceBeat.playbackStart = currentPlaybackTick;
                                    this._beatLookup.set(graceBeat.playbackStart, beat);
                                    currentPlaybackTick += graceBeat.playbackDuration;
                                }

                                break;
                            case GraceType.OnBeat:
                                // steal duration from current beat
                                if (ownBendBeat !== null) {
                                    ownBendBeat.playbackDuration -= (stolenDuration / 2) | 0;
                                    beat.playbackDuration += (stolenDuration / 2) | 0;
                                }
                                beat.playbackDuration -= stolenDuration;
                                if (lastGraceBeat.voice === this) {
                                    // with changed durations, update current position to be after the last grace beat
                                    currentPlaybackTick = lastGraceBeat.playbackStart + lastGraceBeat.playbackDuration;
                                } else {
                                    // if last grace beat is on the previous bar, we shift the time back to have the note played earlier
                                    currentPlaybackTick = -stolenDuration;
                                }
                                break;
                        }
                    }
                }

                beat.displayStart = currentDisplayTick;
                beat.playbackStart = currentPlaybackTick;

                this._beatLookup.set(beat.playbackStart, beat);
            } else {
                beat.displayStart = currentDisplayTick;
                beat.playbackStart = currentPlaybackTick;
            }

            if (beat.fermata) {
                this.bar.masterBar.addFermata(beat.playbackStart, beat.fermata);
            } else {
                beat.fermata = this.bar.masterBar.getFermata(beat);
            }

            beat.finishTuplet();
            if (beat.graceGroup) {
                beat.graceGroup.finish();
            }
            currentDisplayTick = exactTick / tickResolution;
            currentPlaybackTick += beat.playbackDuration;
        }

        const lastGroup = this.beats.length > 0 ? this.beats[this.beats.length - 1].graceGroup : null;
        if (lastGroup && Voice._isTrailingBeforeBeat(lastGroup)) {
            this._placeEndingGraceBeats(lastGroup, lastGroup.beats.length);
        }
    }

    /**
     * Whether the group ends the bar with before-beat grace beats after a normal beat.
     */
    private static _isTrailingBeforeBeat(group: GraceGroup): boolean {
        return !group.isComplete && group.beats[0].playedGraceType === GraceType.BeforeBeat && group.beats[0].index > 0;
    }

    /**
     * Lets the first `count` grace beats of the group end the previous beat of the bar. They take their time from this
     * beat, but never more than half of it. The rest of the group follows where the previous beat ended.
     */
    private _placeEndingGraceBeats(group: GraceGroup, count: number): void {
        const previousBeat = this.beats[group.beats[0].index - 1];
        let graceDuration = 0;
        for (let i = 0; i < count; i++) {
            graceDuration += group.beats[i].playbackDuration;
        }
        const available = Math.min(graceDuration, (previousBeat.playbackDuration / 2) | 0);
        if (available <= 0) {
            return;
        }

        for (let i = 0; i < count; i++) {
            const graceBeat = group.beats[i];
            graceBeat.playbackDuration = ((graceBeat.playbackDuration * available) / graceDuration) | 0;
            previousBeat.playbackDuration -= graceBeat.playbackDuration;
        }
        let playbackTick = previousBeat.playbackStart + previousBeat.playbackDuration;
        for (const graceBeat of group.beats) {
            graceBeat.playbackStart = playbackTick;
            playbackTick += graceBeat.playbackDuration;
        }
    }

    private static _stealFromPreviousBeat(previousBeat: Beat, duration: number): void {
        const group = previousBeat.graceGroup;
        if (group && Voice._isTrailingBeforeBeat(group)) {
            // the grace beats ending the previous bar keep their length and move ahead
            for (const graceBeat of group.beats) {
                graceBeat.playbackStart -= duration;
            }
            group.beats[0].previousBeat!.playbackDuration -= duration;
        } else {
            previousBeat.playbackDuration -= duration;
        }
    }

    private static _roundTicks(exactTicks: number, tickResolution: number): number {
        return ((2 * exactTicks + tickResolution) / (2 * tickResolution)) | 0;
    }

    private static _leastCommonMultiple(a: number, b: number): number {
        let x: number = a;
        let y: number = b;
        while (y !== 0) {
            const r: number = x % y;
            x = y;
            y = r;
        }
        return (a / x) * b;
    }

    public calculateDuration(): number {
        if (this.isEmpty || this.beats.length === 0) {
            return 0;
        }
        const lastBeat: Beat = this.beats[this.beats.length - 1];
        const firstBeat: Beat = this.beats[0];
        return lastBeat.playbackStart + lastBeat.playbackDuration - firstBeat.playbackStart;
    }
}

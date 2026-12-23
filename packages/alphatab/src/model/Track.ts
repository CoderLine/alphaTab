import { Color } from '@coderline/alphatab/model/Color';
import type { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PlaybackInformation } from '@coderline/alphatab/model/PlaybackInformation';
import type { Score } from '@coderline/alphatab/model/Score';
import { Staff } from '@coderline/alphatab/model/Staff';
import type { Settings } from '@coderline/alphatab/Settings';
import type { InstrumentArticulation } from '@coderline/alphatab/model/InstrumentArticulation';
import { InstrumentArticulationCloner } from '@coderline/alphatab/generated/model/InstrumentArticulationCloner';
import { ElementStyle } from '@coderline/alphatab/model/ElementStyle';

/**
 * Lists all graphical sub elements within a {@link Track} which can be styled via {@link Track.style}
 * @public
 */
export enum TrackSubElement {
    /**
     * The track names shown before the staves.
     */
    TrackName = 0,

    /**
     * The braces and brackets grouping the staves.
     * If a bracket spans multiple tracks, the color of the first track counts.
     */
    BracesAndBrackets = 1,

    /**
     * The system separator.
     */
    SystemSeparator = 2,

    /**
     * The tuning of the strings.
     */
    StringTuning = 3
}

/**
 * Defines the custom styles for tracks.
 * @json
 * @json_strict
 * @public
 */
export class TrackStyle extends ElementStyle<TrackSubElement> {}

/**
 * This public class describes a single track or instrument of score.
 * It is primarily a list of staves containing individual music notation kinds.
 * @json
 * @json_strict
 * @public
 */
export class Track {
    private static readonly _shortNameMaxLength: number = 10;
    /**
     * Gets or sets the zero-based index of this track.
     * @json_ignore
     */
    public index: number = 0;

    /**
     * Gets or sets the reference this track belongs to.
     * @json_ignore
     */
    public score!: Score;

    /**
     * Gets or sets the list of staves that are defined for this track.
     * @json_add addStaff
     */
    public staves: Staff[] = [];

    /**
     * Gets or sets the playback information for this track.
     */
    public playbackInfo: PlaybackInformation = new PlaybackInformation();

    /**
     * Gets or sets the display color defined for this track.
     * @remarks
     * Apps can use it to mark the track in their UI, the notation is not drawn in it. The Guitar Pro and alphaTex formats
     * hold an RGB color here: with a CSS color ({@link Color.css}) the Guitar Pro export writes the default color, and
     * the alphaTex export leaves the color out.
     */
    public color: Color = new Color(200, 0, 0, 255);

    /**
     * Gets or sets the long name of this track.
     */
    public name: string = '';

    /**
     * Gets or sets whether this track should be visible in the UI.
     * This information is purely informational and might not be provided by all input formats.
     * In formats like Guitar Pro this flag indicates whether on the default "multi-track" layout
     * tracks should be visible or not.
     */
    public isVisibleOnMultiTrack: boolean = true;

    /**
     * Gets or sets the short name of this track.
     */
    public shortName: string = '';

    /**
     * Defines how many bars are placed into the systems (rows) when displaying
     * the track unless a value is set in the systemsLayout.
     */
    public defaultSystemsLayout: number = 3;

    /**
     * Defines how many bars are placed into the systems (rows) when displaying
     * the track.
     */
    public systemsLayout: number[] = [];

    /**
     * Defines on which bars specifically a line break is forced. Only the Parchment layout applies them.
     * @json_add addLineBreaks
     */
    public lineBreaks?: Set<number>;
    
    /**
     * Gets whether this track is a percussion track.
     */
    public get isPercussion(): boolean {
        return this.staves.some(s => s.isPercussion);
    }

    /**
     * Adds a new line break.
     * @param index  The index of the bar before which a line break should happen.
     */
    public addLineBreaks(index: number) {
        if (!this.lineBreaks) {
            this.lineBreaks = new Set<number>();
        }

        this.lineBreaks!.add(index);
    }

    /**
     * Gets or sets a mapping on which staff lines particular percussion instruments
     * should be shown.
     */
    public percussionArticulations: InstrumentArticulation[] = [];

    /**
     * The style customizations for this item.
     */
    public style?: TrackStyle;

    public ensureStaveCount(staveCount: number): void {
        while (this.staves.length < staveCount) {
            this.addStaff(new Staff());
        }
    }

    public addStaff(staff: Staff): void {
        staff.index = this.staves.length;
        staff.track = this;
        this.staves.push(staff);
    }

    /**
     * Returns the index of the articulation with the `uniqueId` of `articulation` in
     * {@link percussionArticulations}, appending a copy of `articulation` when not yet present.
     * Callers store the returned index in {@link Note.percussionArticulation}.
     * @remarks
     * The track owns its articulations: changing a registered articulation affects only this track,
     * never `articulation` or the default drum kit it may come from.
     * @since 1.9.0
     */
    public getOrRegisterPercussionArticulation(articulation: InstrumentArticulation): number {
        for (let i = 0; i < this.percussionArticulations.length; i++) {
            const registered = this.percussionArticulations[i];
            if (registered.id === articulation.id && registered.elementType === articulation.elementType) {
                return i;
            }
        }
        const index = this.percussionArticulations.length;
        this.percussionArticulations.push(InstrumentArticulationCloner.clone(articulation));
        return index;
    }

    /**
     * Adds every articulation of the default Guitar Pro drum kit to {@link percussionArticulations}. Articulations
     * the track has already are kept with their positions, only the missing ones are added at the end.
     * @remarks
     * Call it before you add notes: once the track has articulations, {@link Note.percussionArticulation} is a position
     * in this list. Notes which were given the id of a sound before then show and play another sound; the method does
     * not convert them.
     * @example
     * JavaScript
     * ```js
     * track.registerDefaultPercussionArticulations();
     * const kit = track.percussionArticulations;
     * note.percussionArticulation = kit.findIndex(a => a.id === 42); // closed hi-hat
     * ```
     * @since 1.10.0
     */
    public registerDefaultPercussionArticulations(): void {
        for (const articulation of PercussionMapper.instrumentArticulations.values()) {
            this.getOrRegisterPercussionArticulation(articulation);
        }
    }

    public finish(settings: Settings, sharedDataBag: Map<string, unknown> | null = null): void {
        if (!this.shortName) {
            this.shortName = this.name;
            if (this.shortName.length > Track._shortNameMaxLength) {
                this.shortName = this.shortName.substr(0, Track._shortNameMaxLength);
            }
        }
        for (const s of this.staves) {
            s.finish(settings, sharedDataBag);
        }
    }

    /**
     * Sets the verses of the first staff. Existing verses of the first voice are replaced in order, the others
     * are kept.
     * @param lyrics The verses to set; the list itself is not changed.
     * @deprecated Set `staves[0].lyrics` instead.
     */
    public applyLyrics(lyrics: Lyrics[]): void {
        const count = lyrics.length;
        if (count === 0) {
            return;
        }
        const verses = lyrics.slice();
        const staff: Staff = this.staves[0];
        for (const verse of verses) {
            verse.staff = staff;
        }
        const existing = staff.lyrics;
        if (existing !== null) {
            let rank = 0;
            for (const verse of existing) {
                if (verse.voice !== 0) {
                    verses.push(verse);
                } else {
                    if (rank >= count) {
                        verses.push(verse);
                    }
                    rank++;
                }
            }
        }
        staff.lyrics = verses;
    }
}

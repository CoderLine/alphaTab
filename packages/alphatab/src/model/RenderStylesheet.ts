import { TabRhythmMode } from '@coderline/alphatab/NotationSettings';
import { StaffPlacement, SystemDisplay } from '@coderline/alphatab/model/ElementDisplay';
import {
    NumberedNoteMode,
    type NumberedStaffConfig,
    type ScoreStaffConfig,
    type SlashStaffConfig,
    type TabStaffConfig
} from '@coderline/alphatab/model/StaffConfigs';
import type { Track } from '@coderline/alphatab/model/Track';

/**
 * Lists the different modes on how the brackets/braces are drawn and extended.
 * @public
 */
export enum BracketExtendMode {
    /**
     * Do not draw brackets
     */
    NoBrackets = 0,

    /**
     * Groups staves into bracket (or braces for grand staff).
     */
    GroupStaves = 1,

    /**
     * Groups similar instruments in multi-track rendering into brackets.
     * The braces of tracks with grand-staffs break any brackets.
     * Similar instruments means actually the same "midi program". No custom grouping is currently done.
     */
    GroupSimilarInstruments = 2
}

/**
 * Lists the different policies on how to display the track names.
 * @public
 */
export enum TrackNamePolicy {
    /**
     * Track names are hidden everywhere.
     */
    Hidden = 0,
    /**
     * Track names are displayed on the first system.
     */
    FirstSystem = 1,
    /**
     * Track names are displayed on all systems.
     */
    AllSystems = 2
}

/**
 * Lists the different modes what text to display for track names.
 * @public
 */
export enum TrackNameMode {
    /**
     * Full track names are displayed {@link Track.name}
     */
    FullName = 0,
    /**
     * Short Track names (abbreviations) are displayed {@link Track.shortName}
     */
    ShortName = 1
}

/**
 * Lists the different orientations modes how to render the track names.
 * @public
 */
export enum TrackNameOrientation {
    /**
     * Text is shown horizontally (left-to-right)
     */
    Horizontal = 0,
    /**
     * Vertically rotated (bottom-to-top)
     */
    Vertical = 1
}

/**
 * Lists the different places where string tuning information is displayed.
 * @since 1.9.0
 * @public
 */
export enum TuningDisplayMode {
    /**
     * Tuning information is displayed above the score.
     */
    Score = 0,

    /**
     * Tuning note names are displayed beside the corresponding tab staff lines.
     */
    Staff = 1
}

/**
 * How bar numbers are displayed
 * @public
 */
export enum BarNumberDisplay {
    /**
     * Show bar numbers on all bars.
     */
    AllBars = 0,
    /**
     * Show bar numbers on the first bar of every system.
     */
    FirstOfSystem = 1,
    /**
     * Hide all bar numbers
     */
    Hide = 2
}

/**
 * Lists the places where lyrics are displayed.
 * @since 1.10.0
 * @public
 */
export enum LyricsPlacement {
    /**
     * Lyrics are displayed below the standard notation staff. Without standard notation,
     * they are displayed below the next shown staff (tablature, slash, numbered).
     */
    Below = 0,

    /**
     * Lyrics are displayed above the standard notation staff. Without standard notation,
     * they are displayed above the next shown staff (tablature, slash, numbered).
     */
    Above = 1,

    /**
     * Lyrics are not displayed.
     */
    Hidden = 2
}

/**
 * Lists which notes and rests that fill a whole bar are centered in the bar.
 * @since 1.10.0
 * @public
 */
export enum FullBarCenteringMode {
    /**
     * No note or rest is centered, all are placed at the start of the bar.
     */
    None = 0,

    /**
     * Bar rests, a whole rest as the only beat of a voice, are centered in the free space of their bar,
     * regardless of what other voices and staves play. Notes and other rests are placed at the start of the bar.
     */
    Rests = 1,

    /**
     * Bar rests are centered like in {@link FullBarCenteringMode.Rests}. When every voice of every staff rendered in the bar
     * holds a single beat that fills the bar, these notes and rests are centered as well.
     */
    NotesAndRests = 2
}

/**
 * This class represents the rendering stylesheet.
 * It contains settings which control the display of the score when rendered.
 * @json
 * @json_strict
 * @public
 */
export class RenderStylesheet {
    /**
     * Whether dynamics are hidden.
     */
    public hideDynamics: boolean = false;

    /**
     * The mode in which brackets and braces are drawn.
     */
    public bracketExtendMode: BracketExtendMode = BracketExtendMode.GroupStaves;

    /**
     * Whether to draw the // sign to separate systems.
     */
    public useSystemSignSeparator: boolean = false;

    /**
     * Whether to show the tuning.
     */
    public globalDisplayTuning: boolean = true;

    /**
     * The place where tuning information is displayed.
     * @since 1.9.0
     */
    public tuningDisplayMode: TuningDisplayMode = TuningDisplayMode.Score;

    /**
     * The place where lyrics are displayed.
     * @since 1.10.0
     */
    public lyricsPlacement: LyricsPlacement = LyricsPlacement.Below;

    /**
     * Which notes and rests that fill a whole bar are centered in the bar.
     * @since 1.10.0
     */
    public fullBarCenteringMode: FullBarCenteringMode = FullBarCenteringMode.Rests;

    /**
     * Whether to show the tuning.(per-track)
     */
    public perTrackDisplayTuning: Map<number, boolean> | null = null;

    /**
     * Whether to show the chord diagrams on top.
     */
    public globalDisplayChordDiagramsOnTop: boolean = true;

    /**
     * Whether to show the chord diagrams on top. (per-track)
     */
    public perTrackChordDiagramsOnTop: Map<number, boolean> | null = null;

    /**
     * Whether to show the chord diagrams in score.
     */
    public globalDisplayChordDiagramsInScore: boolean = false;

    /**
     * The policy where to show track names when a single track is rendered.
     */
    public singleTrackTrackNamePolicy: TrackNamePolicy = TrackNamePolicy.FirstSystem;

    /**
     * The policy where to show track names when a multiple tracks are rendered.
     */
    public multiTrackTrackNamePolicy: TrackNamePolicy = TrackNamePolicy.FirstSystem;

    /**
     * The mode what text to display for the track name on the first system
     */
    public firstSystemTrackNameMode: TrackNameMode = TrackNameMode.ShortName;

    /**
     * The mode what text to display for the track name on the first system
     */
    public otherSystemsTrackNameMode: TrackNameMode = TrackNameMode.ShortName;

    /**
     * The orientation of the the track names on the first system
     */
    public firstSystemTrackNameOrientation: TrackNameOrientation = TrackNameOrientation.Vertical;

    /**
     * The orientation of the the track names on other systems
     */
    public otherSystemsTrackNameOrientation: TrackNameOrientation = TrackNameOrientation.Vertical;

    /**
     * If multi track: Whether to render multiple subsequent empty (or rest-only) bars together as multi-bar rest.
     */
    public multiTrackMultiBarRest: boolean = false;

    /**
     * If single track: Whether to render multiple subsequent empty (or rest-only) bars together as multi-bar rest.
     */
    public perTrackMultiBarRest: Set<number> | null = null;

    /**
     * Whether barlines should be drawn across staves within the same system.
     */
    public extendBarLines: boolean = false;

    /**
     * Whether to hide empty staves.
     */
    public hideEmptyStaves: boolean = false;

    /**
     * Whether to also hide empty staves in the first system.
     * @remarks
     * Only has an effect when activating {@link hideEmptyStaves}.
     */
    public hideEmptyStavesInFirstSystem: boolean = false;

    /**
     * Whether to show brackets and braces across single staves.
     * @remarks
     * This allows a more consistent view for identifying staves when using
     * {@link hideEmptyStaves}
     */
    public showSingleStaffBrackets: boolean = false;

    /**
     * How bar numbers should be displayed score-wide.
     * @deprecated Use {@link scoreConfig}, {@link tabConfig},
     * {@link slashConfig}, or {@link numberedConfig} `.barNumber` for
     * per-staff-type control. The setter broadcasts to all four
     * staff-type entries.
     */
    public get barNumberDisplay(): BarNumberDisplay {
        return this.scoreConfig.barNumber!;
    }
    public set barNumberDisplay(value: BarNumberDisplay) {
        this.scoreConfig.barNumber = value;
        this.tabConfig.barNumber = value;
        this.slashConfig.barNumber = value;
        this.numberedConfig.barNumber = value;
    }

    /**
     * Score-wide display configuration for the standard-notation staff.
     * @since 1.9.0
     */
    public scoreConfig: ScoreStaffConfig = {
        clef: { isVisible: true, staffPlacement: StaffPlacement.AllStaves, systemDisplay: SystemDisplay.AllSystems },
        keySignature: { isVisible: true, staffPlacement: StaffPlacement.AllStaves, systemDisplay: SystemDisplay.AllSystems },
        timeSignature: { isVisible: true, staffPlacement: StaffPlacement.AllStaves, systemDisplay: SystemDisplay.AllSystems },
        barNumber: BarNumberDisplay.FirstOfSystem
    };

    /**
     * Score-wide display configuration for the tablature staff.
     * @since 1.9.0
     */
    public tabConfig: TabStaffConfig = {
        clef: { isVisible: true, staffPlacement: StaffPlacement.AllStaves, systemDisplay: SystemDisplay.AllSystems },
        timeSignature: { isVisible: true, staffPlacement: StaffPlacement.Primary, systemDisplay: SystemDisplay.AllSystems },
        barNumber: BarNumberDisplay.FirstOfSystem,
        rhythm: TabRhythmMode.Automatic,
        rests: { isVisible: true, staffPlacement: StaffPlacement.Primary }
    };

    /**
     * Score-wide display configuration for the slash staff.
     * @since 1.9.0
     */
    public slashConfig: SlashStaffConfig = {
        keySignature: { isVisible: false },
        timeSignature: { isVisible: true, staffPlacement: StaffPlacement.Primary, systemDisplay: SystemDisplay.AllSystems },
        barNumber: BarNumberDisplay.FirstOfSystem
    };

    /**
     * Score-wide display configuration for the numbered (jianpu) staff.
     * @since 1.9.0
     */
    public numberedConfig: NumberedStaffConfig = {
        timeSignature: { isVisible: true, staffPlacement: StaffPlacement.Primary, systemDisplay: SystemDisplay.AllSystems },
        barNumber: BarNumberDisplay.FirstOfSystem,
        notes: NumberedNoteMode.AllNotes
    };

    /**
     * Whether to show the first track's lyrics when that track is not displayed.
     * @remarks
     * The first displayed part shows the lyrics once, alongside its own verses. The syllables follow the
     * musical time of the original beats. This changes only the layout and is not saved in Guitar Pro files.
     * @since 1.11.0
     */
    public showFirstTrackLyrics: boolean = false;
}

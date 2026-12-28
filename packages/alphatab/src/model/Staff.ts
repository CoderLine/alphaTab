import type { Bar } from '@coderline/alphatab/model/Bar';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Chord } from '@coderline/alphatab/model/Chord';
import type {
    NumberedStaffConfig,
    ScoreStaffConfig,
    SlashStaffConfig,
    TabStaffConfig
} from '@coderline/alphatab/model/StaffConfigs';
import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import type { Track } from '@coderline/alphatab/model/Track';
import { Tuning } from '@coderline/alphatab/model/Tuning';
import type { Settings } from '@coderline/alphatab/Settings';
import { StaffRole } from '@coderline/alphatab/model/StaffRole';

/**
 * This class describes a single staff within a track. There are instruments like pianos
 * where a single track can contain multiple staves.
 * @json
 * @json_strict
 * @public
 */
export class Staff {
    public static readonly DefaultStandardNotationLineCount = 5;

    /**
     * Gets or sets the zero-based index of this staff within the track.
     * @json_ignore
     */
    public index: number = 0;

    /**
     * Gets or sets the reference to the track this staff belongs to.
     * @json_ignore
     */
    public track!: Track;

    /**
     * Gets or sets a list of all bars contained in this staff.
     * @json_add addBar
     */
    public bars: Bar[] = [];

    /**
     * Gets or sets a list of all chords defined for this staff. {@link Beat.chordId} refers to entries in this lookup.
     * @json_add addChord
     */
    public chords: Map<string, Chord> | null = null;

    /**
     * Gets or sets the fret on which a capo is set.
     */
    public capo: number = 0;

    /**
     * Gets or sets the number of semitones this track should be
     * transposed. This applies to rendering and playback.
     */
    public transpositionPitch: number = 0;

    /**
     * Gets or sets the number of semitones this track should be
     * transposed. This applies only to rendering.
     */
    public displayTranspositionPitch: number = 0;

    /**
     * Get or set the guitar tuning of the guitar. This tuning also indicates the number of strings shown in the
     * guitar tablature. Unlike the {@link Note.string} property this array directly represents
     * the order of the tracks shown in the tablature. The first item is the most top tablature line.
     */
    public stringTuning: Tuning = new Tuning('', [], false);

    /**
     * Get or set the values of the related guitar tuning.
     */
    public get tuning(): number[] {
        return this.stringTuning.tunings;
    }

    /**
     * Gets or sets the name of the tuning.
     */
    public get tuningName(): string {
        return this.stringTuning.name;
    }

    public get isStringed(): boolean {
        return this.stringTuning.tunings.length > 0;
    }

    /**
     * Gets or sets whether the slash notation is shown.
     */
    public showSlash: boolean = false;

    /**
     * Gets or sets whether the numbered notation is shown.
     */
    public showNumbered: boolean = false;

    /**
     * Gets or sets whether the tabs are shown.
     */
    public showTablature: boolean = true;

    /**
     * Gets or sets whether the standard notation is shown.
     */
    public showStandardNotation: boolean = true;

    /**
     * Per-{@link Staff} override for the standard-notation staff's display.
     * @since 1.9.0
     */
    public scoreConfig?: ScoreStaffConfig;

    /**
     * Per-{@link Staff} override for the tablature staff's display.
     * @since 1.9.0
     */
    public tabConfig?: TabStaffConfig;

    /**
     * Per-{@link Staff} override for the slash staff's display.
     * @since 1.9.0
     */
    public slashConfig?: SlashStaffConfig;

    /**
     * Per-{@link Staff} override for the numbered (jianpu) staff's display.
     * @since 1.9.0
     */
    public numberedConfig?: NumberedStaffConfig;

    /**
     * Gets or sets whether the staff contains percussion notation
     */
    public isPercussion: boolean = false; // alphaTab2.0: should be on track level

    /**
     * The number of lines shown for the standard notation.
     * For some percussion instruments this number might vary.
     */
    public standardNotationLineCount: number = Staff.DefaultStandardNotationLineCount;

    /**
     * The verses of lyrics sung on this staff, null if the staff has none.
     * @remarks
     * The verses of one voice are drawn in rows in the order of this list.
     * @since 1.10.0
     */
    public lyrics: Lyrics[] | null = null;

    /**
     * The role of this staff within its track. Only {@link StaffRole.Regular} staves are played.
     * @since 1.10.0
     */
    public role: StaffRole = StaffRole.Regular;

    private _filledVoices: Set<number> = new Set<number>([0]);
    private _pendingLyricsBeats: Beat[] | null = null;

    /**
     * The indexes of the non-empty voices in this staff..
     * @json_ignore
     */
    public get filledVoices(): Set<number> {
        return this._filledVoices;
    }

    public finish(settings: Settings, sharedDataBag: Map<string, unknown> | null = null): void {
        this.stringTuning.finish();
        if (this.isPercussion) {
            this.displayTranspositionPitch = 0;
            this.stringTuning.tunings = [0, 0, 0, 0, 0, 0];
        }
        if (this.stringTuning.tunings.length === 0) {
            this.showTablature = false;
        }

        if (this.bars.length > 0) {
            ModelUtils.ensureFirstBeat(this.bars[0]);
        }
        // ties into later bars must be linked before a beat is finished (e.g. the SongBook bend conversion)
        for (let i = 0, j = this.bars.length; i < j; i++) {
            // the last beat of a bar links to the first beat of the next bar
            if (i + 1 < j) {
                ModelUtils.ensureFirstBeat(this.bars[i + 1]);
            }
            this.bars[i].chain(sharedDataBag);
        }
        this._filledVoices.clear();
        this._filledVoices.add(0);
        for (let i = 0, j = this.bars.length; i < j; i++) {
            this.bars[i].finish(settings, sharedDataBag);
            for (const v of this.bars[i].filledVoices) {
                this._filledVoices.add(v);
            }
        }

        const verses = this.lyrics;
        if (verses !== null) {
            for (const verse of verses) {
                verse.staff = this;
            }
        }
        const pendingLyricsBeats = this._pendingLyricsBeats;
        if (pendingLyricsBeats !== null) {
            this._pendingLyricsBeats = null;
            for (const beat of pendingLyricsBeats) {
                beat.applyPendingLyrics();
            }
        }
    }

    /**
     * Registers a finished beat whose lyrics were assigned through the deprecated `Beat.lyrics` before it was
     * finished. They are moved into the verses at the end of {@link finish}, when all beats are mapped.
     * @internal
     */
    public addPendingLyrics(beat: Beat): void {
        let beats = this._pendingLyricsBeats;
        if (beats === null) {
            beats = [];
            this._pendingLyricsBeats = beats;
        }
        beats.push(beat);
    }

    /**
     * Gets a verse of a voice by its position among the verses of this voice. Missing verses up to it are
     * added with the given start bar.
     * @param voice The index of the voice.
     * @param rank The position of the verse among the verses of the voice.
     * @param startBar The start bar of added verses.
     * @internal
     */
    public getOrAddVerse(voice: number, rank: number, startBar: number): Lyrics {
        let verses = this.lyrics;
        if (verses === null) {
            verses = [];
            this.lyrics = verses;
        }
        let current = 0;
        for (const existing of verses) {
            if (existing.voice === voice) {
                if (current === rank) {
                    return existing;
                }
                current++;
            }
        }
        while (current < rank) {
            verses.push(this._createVerse(voice, startBar));
            current++;
        }
        const verse = this._createVerse(voice, startBar);
        verses.push(verse);
        return verse;
    }

    private _createVerse(voice: number, startBar: number): Lyrics {
        const verse = new Lyrics();
        verse.voice = voice;
        verse.startBar = startBar;
        verse.staff = this;
        return verse;
    }

    public addChord(chordId: string, chord: Chord): void {
        chord.staff = this;
        let chordMap = this.chords;
        if (chordMap === null) {
            chordMap = new Map<string, Chord>();
            this.chords = chordMap;
        }
        chordMap.set(chordId, chord);
    }

    public hasChord(chordId: string): boolean {
        return this.chords?.has(chordId) ?? false;
    }

    public getChord(chordId: string): Chord | null {
        return this.chords?.get(chordId) ?? null;
    }

    public addBar(bar: Bar): void {
        const bars: Bar[] = this.bars;
        bar.staff = this;
        bar.index = bars.length;
        if (bars.length > 0) {
            bar.previousBar = bars[bars.length - 1];
            bar.previousBar.nextBar = bar;
        }
        bars.push(bar);
    }
}

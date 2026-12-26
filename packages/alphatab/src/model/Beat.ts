import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { Automation, AutomationType } from '@coderline/alphatab/model/Automation';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendStyle } from '@coderline/alphatab/model/BendStyle';
import { BendType } from '@coderline/alphatab/model/BendType';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import type { Chord } from '@coderline/alphatab/model/Chord';
import { CrescendoType } from '@coderline/alphatab/model/CrescendoType';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import type { Fermata } from '@coderline/alphatab/model/Fermata';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { Note } from '@coderline/alphatab/model/Note';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { PickStroke } from '@coderline/alphatab/model/PickStroke';
import type { Slur } from '@coderline/alphatab/model/Slur';
import { TupletGroup } from '@coderline/alphatab/model/TupletGroup';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import type { Voice } from '@coderline/alphatab/model/Voice';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import type { Settings } from '@coderline/alphatab/Settings';
import type { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { BeatCloner } from '@coderline/alphatab/generated/model/BeatCloner';
import { BeatSize } from '@coderline/alphatab/model/BeatSize';
import { GraceGroup } from '@coderline/alphatab/model/GraceGroup';
import { GolpeType } from '@coderline/alphatab/model/GolpeType';
import { FadeType } from '@coderline/alphatab/model/FadeType';
import { WahPedal } from '@coderline/alphatab/model/WahPedal';
import { BarreShape } from '@coderline/alphatab/model/BarreShape';
import { Rasgueado } from '@coderline/alphatab/model/Rasgueado';
import { ElementStyle } from '@coderline/alphatab/model/ElementStyle';
import { TremoloPickingEffect } from '@coderline/alphatab/model/TremoloPickingEffect';

/**
 * Lists the different modes on how beaming for a beat should be done.
 * @public
 */
export enum BeatBeamingMode {
    /**
     * Automatic beaming based on the timing rules.
     */
    Auto = 0,
    /**
     * Force a split to the next beat.
     */
    ForceSplitToNext = 1,
    /**
     * Force a merge with the next beat.
     */
    ForceMergeWithNext = 2,
    /**
     * Force a split to the next beat on the secondary beam.
     */
    ForceSplitOnSecondaryToNext = 3
}

/**
 * Lists all graphical sub elements within a {@link Beat} which can be styled via {@link Beat.style}
 * @public
 */
export enum BeatSubElement {
    /**
     * The effects and annotations shown in dedicated effect bands above the staves (e.g. fermata).
     * Only applies to items which are on beat level but not any individual note level effects.
     */
    Effects = 0,

    /**
     * The stems drawn for note heads in this beat on the standard notation staff.
     */
    StandardNotationStem = 1,

    /**
     * The flags drawn for note heads in this beat on the standard notation staff.
     */
    StandardNotationFlags = 2,

    /**
     * The beams drawn between this and the next beat on the standard notation staff.
     */
    StandardNotationBeams = 3,

    /**
     * The tuplet drawn on the standard notation staff (the first beat affects the whole tuplet if grouped).
     */
    StandardNotationTuplet = 4,

    /**
     * The effects and annotations applied to this beat on the standard notation staff (e.g. brushes).
     * Only applies to items which are on beat level but not any individual note level effects.
     */
    StandardNotationEffects = 5,

    /**
     * The rest symbol on the standard notation staff.
     */
    StandardNotationRests = 6,

    /**
     * The stems drawn for note heads in this beat on the guitar tab staff.
     */
    GuitarTabStem = 7,

    /**
     * The flags drawn for note heads in this beat on the guitar tab staff.
     */
    GuitarTabFlags = 8,

    /**
     * The beams drawn between this and the next beat on the guitar tab staff.
     */
    GuitarTabBeams = 9,

    /**
     * The tuplet drawn on the guitar tab staff (the first beat affects the whole tuplet if grouped).
     */
    GuitarTabTuplet = 10,

    /**
     * The effects and annotations applied to this beat on the guitar tab staff (e.g. brushes).
     * Only applies to items which are on beat level but not any individual note level effects.
     */
    GuitarTabEffects = 11,

    /**
     * The rest symbol on the guitar tab staff.
     */
    GuitarTabRests = 12,

    /**
     * The stems drawn for note heads in this beat on the slash staff.
     */
    SlashStem = 13,

    /**
     * The flags drawn for note heads in this beat on the slash staff.
     */
    SlashFlags = 14,

    /**
     * The beams drawn between this and the next beat on the slash staff.
     */
    SlashBeams = 15,

    /**
     * The tuplet drawn on the slash staff (the first beat affects the whole tuplet if grouped).
     */
    SlashTuplet = 16,

    /**
     * The rest symbol on the slash staff.
     */
    SlashRests = 17,

    /**
     * The effects and annotations applied to this beat on the slash staff (e.g. brushes).
     * Only applies to items which are on beat level but not any individual note level effects.
     */
    SlashEffects = 18,

    /**
     * The duration lines drawn for this beat on the numbered notation staff.
     */
    NumberedDuration = 19,

    /**
     * The effects and annotations applied to this beat on the numbered notation staff (e.g. brushes).
     * Only applies to items which are on beat level but not any individual note level effects.
     */
    NumberedEffects = 20,

    /**
     * The rest (0) on the numbered notation staff.
     */
    NumberedRests = 21,

    /**
     * The tuplet drawn on the numbered notation staff (the first beat affects the whole tuplet if grouped).
     */
    NumberedTuplet = 22
}

/**
 * Defines the custom styles for beats.
 * @json
 * @json_strict
 * @public
 */
export class BeatStyle extends ElementStyle<BeatSubElement> {}

/**
 * A beat is a single block within a bar. A beat is a combination
 * of several notes played at the same time.
 * @json
 * @json_strict
 * @cloneable
 * @public
 */
export class Beat {
    private static _globalBeatId: number = 0;

    /**
     * @internal
     */
    public static resetIds() {
        Beat._globalBeatId = 0;
    }

    /**
     * Gets or sets the id of this beat.
     * @deprecated Use the beat itself or its position (the index of the track, staff, bar, voice and beat) to identify
     * it. Ids can repeat after another file is loaded.
     * @clone_ignore
     */
    public id: number = Beat._globalBeatId++;

    /**
     * Gets or sets the zero-based index of this beat within the voice.
     * @json_ignore
     */
    public index: number = 0;

    /**
     * Gets or sets the previous beat of the same voice, across bar lines. It is null at the start of the song and
     * where the previous bar does not have the voice or the voice has no beats there.
     * @json_ignore
     * @clone_ignore
     */
    public previousBeat: Beat | null = null;

    /**
     * Gets the previous beat of this voice, also across bars in which the voice has no beats and where
     * {@link previousBeat} is null.
     * @internal
     */
    public findPreviousBeat(): Beat | null {
        let previous = this.previousBeat;
        const voiceIndex = this.voice.index;
        let bar = this.voice.bar.previousBar;
        while (previous === null && bar !== null) {
            if (voiceIndex < bar.voices.length) {
                const beats = bar.voices[voiceIndex].beats;
                if (beats.length > 0) {
                    previous = beats[beats.length - 1];
                }
            }
            bar = bar.previousBar;
        }
        return previous;
    }

    /**
     * Gets or sets the next beat of the same voice, across bar lines. It is null at the end of the song and
     * where the next bar does not have the voice or the voice has no beats there.
     * @json_ignore
     * @clone_ignore
     */
    public nextBeat: Beat | null = null;

    /**
     * The number of singable beats before this beat in its staff and voice, across bars; -1 until the beat
     * is finished. Lyrics map their syllables to beats through it.
     * @internal
     * @json_ignore
     * @clone_ignore
     */
    public lyricsOrdinal: number = -1;

    /**
     * Whether a lyric syllable can be sung on this beat: all beats with notes, hidden ones included. The tied copy
     * that a SongBook bend places after its grace beat is part of the note of the grace beat and has no
     * syllable of its own.
     * @internal
     */
    public get isSingable(): boolean {
        // hidden notes make a beat empty for display, they are still sung
        const hasNotes = this.notes.length > 0 || this.deadSlapped;
        const previous = this.previousBeat;
        return hasNotes && (previous === null || previous.graceType !== GraceType.BendGrace);
    }

    public get isLastOfVoice(): boolean {
        return this.index === this.voice.beats.length - 1;
    }

    /**
     * Gets or sets the reference to the parent voice this beat belongs to.
     * @json_ignore
     * @clone_ignore
     */
    public voice!: Voice;

    /**
     * Gets or sets the list of notes contained in this beat.
     * @json_add addNote
     * @clone_add addNote
     */
    public notes: Note[] = [];

    /**
     * Gets the lookup where the notes per string are registered.
     * If this staff contains string based notes this lookup allows fast access.
     * @json_ignore
     */
    public readonly noteStringLookup: Map<number, Note> = new Map();

    /**
     * Gets the lookup where the notes per value are registered.
     * If this staff contains string based notes this lookup allows fast access.
     * @json_ignore
     */
    public readonly noteValueLookup: Map<number, Note> = new Map();

    /**
     * Gets or sets a value indicating whether this beat is considered empty.
     */
    public isEmpty: boolean = false;

    /**
     * Gets or sets which whammy bar style should be used for this bar.
     */
    public whammyStyle: BendStyle = BendStyle.Default;

    /**
     * Gets or sets the ottava applied to this beat.
     */
    public ottava: Ottavia = Ottavia.Regular;

    /**
     * Gets or sets the fermata applied to this beat.
     * @clone_ignore
     * @json_ignore
     */
    public fermata: Fermata | null = null;

    /**
     * Gets a value indicating whether this beat starts a legato slur.
     */
    public isLegatoOrigin: boolean = false;

    /**
     * The direction of the legato slur starting at this beat, or null to decide it automatically.
     * @internal
     */
    public legatoDirection: BeamDirection | null = null;

    public get isLegatoDestination(): boolean {
        return !!this.previousBeat && this.previousBeat.isLegatoOrigin;
    }

    /**
     * Gets or sets the note with the lowest pitch in this beat. Only visible notes are considered.
     * @json_ignore
     * @clone_ignore
     */
    public minNote: Note | null = null;

    /**
     * Gets or sets the note with the highest pitch in this beat. Only visible notes are considered.
     * @json_ignore
     * @clone_ignore
     */
    public maxNote: Note | null = null;

    /**
     * Gets or sets the note with the highest string number in this beat. Only visible notes are considered.
     * @json_ignore
     * @clone_ignore
     */
    public maxStringNote: Note | null = null;

    /**
     * Gets or sets the note with the lowest string number in this beat. Only visible notes are considered.
     * @json_ignore
     * @clone_ignore
     */
    public minStringNote: Note | null = null;

    /**
     * Gets or sets the duration of this beat.
     * @remarks
     * On grace beats it is the note value they are drawn with. The grace beats of a group share the playback time of a
     * 32nd note, whatever values they have.
     */
    public duration: Duration = Duration.Quarter;

    public get isRest(): boolean {
        return this.isEmpty || (!this.deadSlapped && this.notes.length === 0);
    }

    /**
     * Gets a value indicating whether this beat is a full bar rest.
     */
    public get isFullBarRest(): boolean {
        return this.isRest && this.voice.beats.length === 1 && this.duration === Duration.Whole;
    }

    /**
     * Gets or sets whether any note in this beat has a let-ring applied.
     * @json_ignore
     */
    public isLetRing: boolean = false;

    /**
     * Gets or sets whether any note in this beat has a palm-mute applied.
     * @json_ignore
     */
    public isPalmMute: boolean = false;

    /**
     * Gets or sets a list of all automations on this beat.
     */
    public automations: Automation[] = [];

    /**
     * Gets or sets the number of dots applied to the duration of this beat.
     */
    public dots: number = 0;

    /**
     * Gets a value indicating whether this beat is fade-in.
     * @deprecated Use `fade`
     * @json_read_only
     */
    public get fadeIn(): boolean {
        return this.fade === FadeType.FadeIn;
    }

    /**
     * Sets a value indicating whether this beat is fade-in.
     * @deprecated Use `fade`
     */
    public set fadeIn(value: boolean) {
        this.fade = value ? FadeType.FadeIn : FadeType.None;
    }

    /**
     * Gets or sets a value indicating whether this beat is fade-in.
     */
    public fade: FadeType = FadeType.None;

    /**
     * The lyrics assigned through {@link lyrics} before the beat is finished, moved into the verses of the staff
     * when the staff is finished.
     * @internal
     * @json_ignore
     */
    public pendingLyrics: string[] | null = null;

    /**
     * The syllables sung on this beat, one entry per verse of its staff and voice up to the last verse with a
     * syllable here; null if no verse has one. A {@link LyricsConnector.Hyphen} syllable ends with `-`.
     * @remarks
     * Every read creates a new array from the verses; changing it does not change the lyrics.
     * @deprecated Use the verses of `Staff.lyrics`, for example {@link Lyrics.getSyllableAt}.
     * @json_read_only
     */
    public get lyrics(): string[] | null {
        if (this.lyricsOrdinal < 0) {
            return this.pendingLyrics;
        }
        const verses = this.voice.bar.staff.lyrics;
        if (verses === null) {
            return null;
        }
        let result: string[] | null = null;
        let rank = 0;
        for (const verse of verses) {
            if (verse.voice !== this.voice.index) {
                continue;
            }
            const index = verse.getSyllableIndex(this);
            const syllable = verse.getSyllable(index);
            const text = verse.getConnector(index) === LyricsConnector.Hyphen ? `${syllable}-` : syllable;
            if (text.length > 0) {
                if (result === null) {
                    result = [];
                }
                while (result.length < rank) {
                    result.push('');
                }
                result.push(text);
            }
            rank++;
        }
        return result;
    }

    /**
     * Sets the syllables sung on this beat: entry `i` goes to the `i`-th verse of the staff and voice, which is
     * created if needed. Each entry is one syllable in lyric syntax (see {@link Lyrics}), spaces included: a
     * trailing `-` gives a {@link LyricsConnector.Hyphen}, a trailing `_` a {@link LyricsConnector.Extender},
     * and a backslash makes the following character literal.
     * @deprecated Use the verses of `Staff.lyrics`, for example {@link Lyrics.setSyllableAt}.
     */
    public set lyrics(value: string[] | null) {
        if (this.lyricsOrdinal < 0) {
            this.pendingLyrics = value;
        } else {
            this._writeLyrics(value);
        }
    }

    /**
     * Moves the {@link pendingLyrics} into the verses of the staff.
     * @internal
     */
    public applyPendingLyrics(): void {
        const value = this.pendingLyrics;
        this.pendingLyrics = null;
        this._writeLyrics(value);
    }

    private _writeLyrics(value: string[] | null): void {
        const staff = this.voice.bar.staff;
        const voiceIndex = this.voice.index;
        let lastWithText = -1;
        if (value !== null) {
            for (let i = 0; i < value.length; i++) {
                if (value[i].length > 0) {
                    lastWithText = i;
                }
            }
        }

        let rank = 0;
        const verses = staff.lyrics;
        if (verses !== null) {
            for (const verse of verses) {
                if (verse.voice !== voiceIndex) {
                    continue;
                }
                const text = value !== null && rank < value.length ? value[rank] : '';
                const index = verse.getSyllableIndex(this);
                if (text.length > 0 || (index >= 0 && index < verse.syllableCount)) {
                    verse.setChunkAt(this, text);
                }
                rank++;
            }
        }

        while (rank <= lastWithText) {
            const verse = new Lyrics();
            verse.voice = voiceIndex;
            verse.startBar = this.voice.bar.index;
            verse.staff = staff;
            if (staff.lyrics === null) {
                staff.lyrics = [];
            }
            staff.lyrics!.push(verse);
            const text = value![rank];
            if (text.length > 0) {
                verse.setChunkAt(this, text);
            }
            rank++;
        }
    }

    /**
     * Gets or sets a value indicating whether the beat is played in rasgueado style.
     */
    public get hasRasgueado(): boolean {
        return this.rasgueado !== Rasgueado.None;
    }

    /**
     * Gets or sets a value indicating whether the notes on this beat are played with a pop-style (bass).
     */
    public pop: boolean = false;

    /**
     * Gets or sets a value indicating whether the notes on this beat are played with a slap-style (bass).
     */
    public slap: boolean = false;

    /**
     * Gets or sets a value indicating whether the notes on this beat are played with a tap-style (bass).
     */
    public tap: boolean = false;

    /**
     * Gets or sets the text annotation shown on this beat.
     */
    public text: string | null = null;

    /**
     * Gets or sets whether this beat should be rendered as slashed note.
     */
    public slashed: boolean = false;

    /**
     * Whether this beat should rendered and played as "dead slapped".
     */
    public deadSlapped: boolean = false;

    /**
     * Gets or sets the chromatic tone value (0–11) of the pitch at which this rest should be displayed.
     * A value of NaN means use the default position formula.
     * @since 1.9.0
     */
    public restDisplayTone: number = Number.NaN;

    /**
     * Gets or sets the octave at which this rest should be displayed.
     * Only relevant when {@link restDisplayTone} is set. NaN means use the default position formula.
     * @since 1.9.0
     */
    public restDisplayOctave: number = Number.NaN;

    /**
     * Gets or sets the brush type applied to the notes of this beat.
     */
    public brushType: BrushType = BrushType.None;

    /**
     * Gets or sets the duration of the brush between the notes in midi ticks.
     */
    public brushDuration: number = 0;

    /**
     * Gets or sets the tuplet denominator.
     */
    public tupletDenominator: number = -1;

    /**
     * Gets or sets the tuplet numerator.
     */
    public tupletNumerator: number = -1;

    public get hasTuplet(): boolean {
        return (
            !(this.tupletDenominator === -1 && this.tupletNumerator === -1) &&
            !(this.tupletDenominator === 1 && this.tupletNumerator === 1)
        );
    }

    /**
     * @clone_ignore
     * @json_ignore
     */
    public tupletGroup: TupletGroup | null = null;

    /**
     * Gets or sets whether this beat continues a whammy effect.
     */
    public isContinuedWhammy: boolean = false;

    /**
     * Gets or sets the whammy bar style of this beat.
     */
    public whammyBarType: WhammyType = WhammyType.None;

    /**
     * Gets or sets the points defining the whammy bar usage.
     * @json_add addWhammyBarPoint
     * @clone_add addWhammyBarPoint
     */
    public whammyBarPoints: BendPoint[] | null = null;

    /**
     * Gets or sets the highest point with for the highest whammy bar value.
     * @json_ignore
     * @clone_ignore
     */
    public maxWhammyPoint: BendPoint | null = null;

    /**
     * Gets or sets the highest point with for the lowest whammy bar value.
     * @json_ignore
     * @clone_ignore
     */
    public minWhammyPoint: BendPoint | null = null;

    public get hasWhammyBar(): boolean {
        return this.whammyBarPoints !== null && this.whammyBarType !== WhammyType.None;
    }

    /**
     * Gets or sets the vibrato effect used on this beat.
     */
    public vibrato: VibratoType = VibratoType.None;

    /**
     * Gets or sets the ID of the chord used on this beat.
     */
    public chordId: string | null = null;

    public get hasChord(): boolean {
        return !!this.chordId;
    }

    public get chord(): Chord | null {
        return this.chordId ? this.voice.bar.staff.getChord(this.chordId)! : null;
    }

    /**
     * Gets or sets when this beat is played if it is a grace beat, see {@link graceSlash} for the notation.
     */
    public graceType: GraceType = GraceType.None;

    /**
     * Whether this grace beat is notated with a slash through its stem or beam. The first beat of a beamed group
     * decides for the group.
     * @remarks
     * The slash does not define when the grace notes are played, see {@link graceType}. Guitar Pro always writes it for
     * {@link GraceType.BeforeBeat} and never for {@link GraceType.OnBeat}, other formats like MusicXML allow every
     * combination.
     * @since 1.10.0
     */
    public graceSlash: boolean = false;

    /**
     * How large the noteheads, stems, flags, beams, rests and dots of this beat are drawn.
     * The size does not change the spacing, which follows the duration.
     * @since 1.10.0
     */
    public size: BeatSize = BeatSize.Auto;

    /**
     * Whether the beat is drawn at cue size, with {@link BeatSize.Auto} resolved by the grace type.
     * @internal
     */
    public get isCueSized(): boolean {
        return this.size === BeatSize.Cue || (this.size === BeatSize.Auto && this.graceType !== GraceType.None);
    }

    /**
     * When this beat is played. A bend grace beat is played in the time of the next beat, the one it bends to.
     * @internal
     */
    public get playedGraceType(): GraceType {
        return this.graceType === GraceType.BendGrace && this.nextBeat ? this.nextBeat.graceType : this.graceType;
    }

    /**
     * Gets or sets the grace group this beat belongs to.
     * If this beat is not a grace note, it holds the group which belongs to this beat.
     * @json_ignore
     * @clone_ignore
     */
    public graceGroup: GraceGroup | null = null;

    /**
     * Gets or sets the index of this beat within the grace group if
     * this is a grace beat.
     * @json_ignore
     * @clone_ignore
     */
    public graceIndex: number = -1;

    /**
     * Gets or sets the pickstroke applied on this beat.
     */
    public pickStroke: PickStroke = PickStroke.None;

    /**
     * Whether this beat has a tremolo picking effect.
     */
    public get isTremolo(): boolean {
        return this.tremoloPicking !== undefined;
    }

    /**
     * The tremolo picking effect.
     */
    public tremoloPicking?: TremoloPickingEffect;

    /**
     * The speed of the tremolo.
     * @deprecated Set {@link tremoloPicking} instead.
     * @json_read_only
     */
    public get tremoloSpeed(): Duration | null {
        const tremolo = this.tremoloPicking;
        if (tremolo) {
            return tremolo.getDuration(this.duration);
        }
        return null;
    }

    /**
     * The speed of the tremolo.
     * @deprecated Set {@link tremoloPicking} instead.
     */
    public set tremoloSpeed(value: Duration | null) {
        if (value === null) {
            this.tremoloPicking = undefined;
            return;
        }

        let effect = this.tremoloPicking;
        if (effect === undefined) {
            effect = new TremoloPickingEffect();
            this.tremoloPicking = effect;
        }

        switch (value) {
            case Duration.Eighth:
                effect.marks = 1;
                break;
            case Duration.Sixteenth:
                effect.marks = 2;
                break;
            case Duration.ThirtySecond:
                effect.marks = 3;
                break;
            case Duration.SixtyFourth:
                effect.marks = 4;
                break;
            case Duration.OneHundredTwentyEighth:
                effect.marks = 5;
                break;
        }
    }

    /**
     * Gets or sets whether a crescendo/decrescendo is applied on this beat.
     */
    public crescendo: CrescendoType = CrescendoType.None;

    /**
     * The timeline position of the voice within the current bar as it is displayed. (unit: midi ticks)
     * This might differ from the actual playback time due to special grace types.
     */
    public displayStart: number = 0;

    /**
     * The calculated visual end position of this beat in midi ticks.
     */
    public get displayEnd(): number {
        return this.displayStart + this.displayDuration;
    }

    /**
     * The timeline position of the voice within the current bar as it is played. (unit: midi ticks)
     * This might differ from the actual playback time due to special grace types. A quarter note has 960 ticks.
     */
    public playbackStart: number = 0;

    /**
     * Gets or sets the duration that is used for the display of this beat. It defines the size/width of the beat in
     * the music sheet. (unit: midi ticks).
     */
    public displayDuration: number = 0;

    /**
     * Gets or sets the duration that the note is played during the audio generation. (unit: midi ticks, 960 per quarter
     * note)
     */
    public playbackDuration: number = 0;

    /**
     * The duration in midi ticks to use for this beat on the {@link displayDuration}
     * controlling the visual display of the beat.
     * @remarks
     * This is used in scenarios where the bar might not have 100% exactly
     * a linear structure between the beats. e.g. in MusicXML when using `<forward />`.
     */
    public overrideDisplayDuration?: number;

    /**
     * The type of golpe to play.
     */
    public golpe: GolpeType = GolpeType.None;

    public get absoluteDisplayStart(): number {
        return this.voice.bar.masterBar.start + this.displayStart;
    }

    /**
     * The position of this beat within the song as it is played, without repeats and jumps. (unit: midi ticks, 960 per
     * quarter note)
     */
    public get absolutePlaybackStart(): number {
        return this.voice.bar.masterBar.start + this.playbackStart;
    }

    /**
     * Gets or sets the dynamics applied to this beat.
     */
    public dynamics: DynamicValue = DynamicValue.F;

    /**
     * Whether a dynamics marking with the {@link dynamics} of this beat is shown.
     * @remarks
     * If not set, a marking is shown where the dynamics change.
     * Formats encoding the written markings (e.g. MusicXML, alphaTex) set it, as the dynamics in effect can differ
     * from the shown markings: e.g. a single marking on a piano applies to both staves. It is `false` for a marking
     * which repeats the previous one in alphaTex. If voices show the same dynamics at the same time, the marking is
     * drawn once.
     * @since 1.9.0
     */
    public showDynamics?: boolean;

    /**
     * Gets or sets a value indicating whether the beam direction should be inverted.
     */
    public invertBeamDirection: boolean = false;

    /**
     * Gets or sets the preferred beam direction as specified in the input source.
     */
    public preferredBeamDirection: BeamDirection | null = null;

    /**
     * @json_ignore
     */
    public isEffectSlurOrigin: boolean = false;

    public get isEffectSlurDestination(): boolean {
        return !!this.effectSlurOrigin;
    }

    /**
     * @clone_ignore
     * @json_ignore
     */
    public effectSlurOrigin: Beat | null = null;

    /**
     * @clone_ignore
     * @json_ignore
     */
    public effectSlurDestination: Beat | null = null;

    /**
     * Convenience accessor for the {@link Slur} of this beat. Returns
     * the effect slur of whichever note in this beat owns it (the
     * chain-origin note populated during `Note.finish()`), or `null`
     * when no note in the beat is an effect-slur origin.
     * @clone_ignore
     * @json_ignore
     * @internal
     */
    public get effectSlur(): Slur | null {
        for (const n of this.notes) {
            if (n.effectSlur !== null) {
                return n.effectSlur;
            }
        }
        return null;
    }

    /**
     * Gets or sets how the beaming should be done for this beat.
     */
    public beamingMode: BeatBeamingMode = BeatBeamingMode.Auto;

    /**
     * Whether the wah pedal should be used when playing the beat.
     */
    public wahPedal: WahPedal = WahPedal.None;

    /**
     * The fret of a barré being played on this beat.
     */
    public barreFret: number = -1;

    /**
     * The shape how the barre should be played on this beat.
     */
    public barreShape: BarreShape = BarreShape.None;

    /**
     * Gets a value indicating whether the beat should be played as Barré
     */
    public get isBarre() {
        return this.barreShape !== BarreShape.None && this.barreFret >= 0;
    }

    /**
     * The Rasgueado pattern to play with this beat.
     */
    public rasgueado: Rasgueado = Rasgueado.None;

    /**
     * Whether to show the time when this beat is played the first time.
     * (requires that the midi for the song is generated so that times are calculated).
     * If no midi is generated the timer value might be filled from the input file (or manually).
     */
    public showTimer: boolean = false;

    /**
     * The absolute time in milliseconds when this beat will be played the first time.
     */
    public timer: number | null = null;

    /**
     * The style customizations for this item.
     * @clone_ignore
     */
    public style?: BeatStyle;

    public addWhammyBarPoint(point: BendPoint): void {
        let points = this.whammyBarPoints;
        if (points === null) {
            points = [];
            this.whammyBarPoints = points;
        }
        points.push(point);
        if (!this.maxWhammyPoint || point.value > this.maxWhammyPoint.value) {
            this.maxWhammyPoint = point;
        }
        if (!this.minWhammyPoint || point.value < this.minWhammyPoint.value) {
            this.minWhammyPoint = point;
        }
        if (this.whammyBarType === WhammyType.None) {
            this.whammyBarType = WhammyType.Custom;
        }
    }

    public removeWhammyBarPoint(index: number): void {
        // check index
        const points = this.whammyBarPoints;
        if (points === null || index < 0 || index >= points.length) {
            return;
        }

        // remove point
        points.splice(index, 1);
        const point: BendPoint = points[index];

        // update maxWhammy point if required
        if (point === this.maxWhammyPoint) {
            this.maxWhammyPoint = null;
            for (const currentPoint of points) {
                if (!this.maxWhammyPoint || currentPoint.value > this.maxWhammyPoint.value) {
                    this.maxWhammyPoint = currentPoint;
                }
            }
        }

        if (point === this.minWhammyPoint) {
            this.minWhammyPoint = null;
            for (const currentPoint of points) {
                if (!this.minWhammyPoint || currentPoint.value < this.minWhammyPoint.value) {
                    this.minWhammyPoint = currentPoint;
                }
            }
        }
    }

    /**
     * Adds the given note to this beat.
     * @remarks
     * On a finished score call `score.finish(settings)` afterwards to update the derived state, like pitch
     * lookups, ties and effect links.
     */
    public addNote(note: Note): void {
        note.beat = this;
        note.index = this.notes.length;
        this.notes.push(note);
        if (note.string >= 0) {
            this.noteStringLookup.set(note.string, note);
        }
    }

    /**
     * Removes the given note from this beat. The remaining notes are renumbered and the removed note is
     * unlinked from the notes it is tied, slurred, slid or hammered to.
     * @remarks
     * On a finished score call `score.finish(settings)` afterwards to update the derived state, like pitch
     * lookups, ties and effect links.
     */
    public removeNote(note: Note): void {
        const index: number = this.notes.indexOf(note);
        if (index < 0) {
            return;
        }
        this.notes.splice(index, 1);

        const hasString: boolean = note.string >= 0;
        let otherNoteOnString: Note | null = null;
        for (let i = 0; i < this.notes.length; i++) {
            const remaining: Note = this.notes[i];
            remaining.index = i;
            if (hasString && remaining.string === note.string) {
                otherNoteOnString = remaining;
            }
        }
        if (hasString && this.noteStringLookup.has(note.string) && this.noteStringLookup.get(note.string)! === note) {
            if (otherNoteOnString !== null) {
                this.noteStringLookup.set(note.string, otherNoteOnString);
            } else {
                this.noteStringLookup.delete(note.string);
            }
        }

        note.unlink();
    }

    public getAutomation(type: AutomationType): Automation | null {
        for (let i = 0, j = this.automations.length; i < j; i++) {
            const automation: Automation = this.automations[i];
            if (automation.type === type) {
                return automation;
            }
        }
        return null;
    }

    public getNoteOnString(noteString: number): Note | null {
        if (this.noteStringLookup.has(noteString)) {
            return this.noteStringLookup.get(noteString)!;
        }
        return null;
    }

    /**
     * Calculates the duration of this beat in units of `1 / resolution` ticks.
     * The result is exact if the resolution is a multiple of the tuplet numerator, otherwise it is rounded.
     * @internal
     */
    public calculateDuration(resolution: number): number {
        if (this.overrideDisplayDuration !== undefined) {
            return this.overrideDisplayDuration! * resolution;
        }
        return this.calculateWrittenDuration(resolution);
    }

    /**
     * Calculates the duration like {@link calculateDuration}, but always from the note value.
     * @internal
     */
    public calculateWrittenDuration(resolution: number): number {
        if (this.isFullBarRest) {
            return this.voice.bar.masterBar.calculateDuration() * resolution;
        }
        let ticks: number = MidiUtils.toTicks(this.duration);
        if (this.dots === 2) {
            ticks = MidiUtils.applyDot(ticks, true);
        } else if (this.dots === 1) {
            ticks = MidiUtils.applyDot(ticks, false);
        }
        ticks *= resolution;
        if (this.tupletDenominator > 0 && this.tupletNumerator > 0) {
            ticks = MidiUtils.applyTuplet(ticks, this.tupletNumerator, this.tupletDenominator);
        }
        return ticks;
    }

    public updateDurations(): void {
        const ticks: number = this.calculateDuration(1);
        this.updateDurationsForTicks(ticks, ticks);
    }

    /**
     * Updates the durations of a beat which spans the given display ticks in the notation
     * and the given whole ticks in playback.
     * @internal
     */
    public updateDurationsForTicks(displayTicks: number, playbackTicks: number): void {
        const playedGraceType: GraceType = this.playedGraceType;
        if (playedGraceType === GraceType.BeforeBeat || playedGraceType === GraceType.OnBeat) {
            // the grace beats of a group share the time of a 32nd note, whatever values they are written with
            const groupSize: number = this.graceGroup !== null ? this.graceGroup.timedBeatCount : 0;
            playbackTicks = (MidiUtils.toTicks(Duration.ThirtySecond) / Math.max(1, groupSize)) | 0;
        }

        const previous: Beat | null = this.previousBeat;
        if (this.graceType === GraceType.BendGrace) {
            this.playbackDuration = (playbackTicks / 2) | 0;
        } else if (previous && previous.graceType === GraceType.BendGrace) {
            this.playbackDuration = playbackTicks - previous.playbackDuration;
        } else {
            this.playbackDuration = playbackTicks;
        }
        this.displayDuration = this.graceType === GraceType.None ? displayTicks : 0;
    }

    public finishTuplet(): void {
        const previousBeat: Beat | null = this.previousBeat;
        let currentTupletGroup: TupletGroup | null = previousBeat ? previousBeat.tupletGroup : null;
        if (this.hasTuplet || (this.graceType !== GraceType.None && currentTupletGroup)) {
            if (!previousBeat || !currentTupletGroup || !currentTupletGroup.check(this)) {
                currentTupletGroup = new TupletGroup(this.voice);
                currentTupletGroup.check(this);
            }
            this.tupletGroup = currentTupletGroup;
        }

        if (this.automations.length === 0) {
            return;
        }
        const barDuration = this.voice.bar.masterBar.calculateDuration(false);
        const validBeatAutomations: Automation[] = [];
        for (const automation of this.automations) {
            if (automation.ratioPosition === 0) {
                automation.ratioPosition = this.playbackStart / barDuration;
            }

            // we store tempo automations only on masterbar level
            if (automation.type !== AutomationType.Tempo) {
                validBeatAutomations.push(automation);
            }
        }
        this.automations = validBeatAutomations;
    }

    public finish(settings: Settings, sharedDataBag: Map<string, unknown> | null = null): void {
        if (this.brushType === BrushType.None) {
            this.brushDuration = 0;
        }

        const tremolo = this.tremoloPicking;
        if (tremolo !== undefined) {
            if (tremolo.marks < TremoloPickingEffect.minMarks || tremolo.marks > TremoloPickingEffect.maxMarks) {
                this.tremoloPicking = undefined;
            }
        }

        const displayMode: NotationMode = !settings ? NotationMode.GuitarPro : settings.notation.notationMode;
        let isGradual: boolean = this.text === 'grad' || this.text === 'grad.';
        if (isGradual && displayMode === NotationMode.SongBook) {
            this.text = '';
        }
        let needCopyBeatForBend: boolean = false;
        this.minNote = null;
        this.maxNote = null;
        this.minStringNote = null;
        this.maxStringNote = null;
        let visibleNotes: number = 0;
        let isEffectSlurBeat: boolean = false;
        for (let i = 0, j = this.notes.length; i < j; i++) {
            const note: Note = this.notes[i];
            note.dynamics = this.dynamics;
            note.finish(settings, sharedDataBag);
            if (note.isLetRing) {
                this.isLetRing = true;
            }
            if (note.isPalmMute) {
                this.isPalmMute = true;
            }
            if (displayMode === NotationMode.SongBook && note.hasBend && this.graceType !== GraceType.BendGrace) {
                if (!note.isTieOrigin) {
                    switch (note.bendType) {
                        case BendType.Bend:
                        case BendType.PrebendRelease:
                        case BendType.PrebendBend:
                            needCopyBeatForBend = true;
                            break;
                    }
                }
                if (isGradual || note.bendStyle === BendStyle.Gradual) {
                    isGradual = true;
                    note.bendStyle = BendStyle.Gradual;
                    needCopyBeatForBend = false;
                } else {
                    note.bendStyle = BendStyle.Fast;
                    if (note.bendType === BendType.BendRelease && note.isTieOrigin && !note.tieDestination!.hasBend) {
                        Beat._holdReleaseOverTies(note);
                    }
                }
            }
            if (note.isVisible) {
                visibleNotes++;
                if (!this.minNote || note.realValue < this.minNote.realValue) {
                    this.minNote = note;
                }
                if (!this.maxNote || note.realValue > this.maxNote.realValue) {
                    this.maxNote = note;
                }
                if (!this.minStringNote || note.string < this.minStringNote.string) {
                    this.minStringNote = note;
                }
                if (!this.maxStringNote || note.string > this.maxStringNote.string) {
                    this.maxStringNote = note;
                }
                if (note.hasEffectSlur) {
                    isEffectSlurBeat = true;
                }
            }
        }
        if (isEffectSlurBeat) {
            if (this.effectSlurOrigin) {
                this.effectSlurOrigin.effectSlurDestination = this.nextBeat;
                if (this.effectSlurOrigin.effectSlurDestination) {
                    this.effectSlurOrigin.effectSlurDestination.effectSlurOrigin = this.effectSlurOrigin;
                }
                this.effectSlurOrigin = null;
            } else {
                this.isEffectSlurOrigin = true;
                this.effectSlurDestination = this.nextBeat;
                if (this.effectSlurDestination) {
                    this.effectSlurDestination.effectSlurOrigin = this;
                }
            }
        }
        if (this.notes.length > 0 && visibleNotes === 0) {
            this.isEmpty = true;
        }
        const previousBeat = this.findPreviousBeat();
        this.lyricsOrdinal =
            previousBeat !== null ? Math.max(previousBeat.lyricsOrdinal, 0) + (previousBeat.isSingable ? 1 : 0) : 0;
        if (this.pendingLyrics !== null) {
            this.voice.bar.staff.addPendingLyrics(this);
        }
        // we need to clean al letring/palmmute flags for rests
        // in case the effect is not continued on this beat
        if (!this.isRest && (!this.isLetRing || !this.isPalmMute)) {
            let currentBeat: Beat | null = this.previousBeat;
            while (currentBeat && currentBeat.isRest) {
                if (!this.isLetRing) {
                    currentBeat.isLetRing = false;
                }
                if (!this.isPalmMute) {
                    currentBeat.isPalmMute = false;
                }
                currentBeat = currentBeat.previousBeat;
            }
        } else if (
            this.isRest &&
            this.previousBeat &&
            settings &&
            settings.notation.notationMode === NotationMode.GuitarPro
        ) {
            if (this.previousBeat.isLetRing) {
                this.isLetRing = true;
            }
            if (this.previousBeat.isPalmMute) {
                this.isPalmMute = true;
            }
        }
        // try to detect what kind of bend was used and cleans unneeded points if required
        // Guitar Pro 6 and above (gpif.xml) uses exactly 4 points to define all whammys
        const points = this.whammyBarPoints;
        const hasWhammy = points !== null && points.length > 0;
        this.isContinuedWhammy = hasWhammy && this.previousBeat !== null && this.previousBeat.hasWhammyBar;
        if (!hasWhammy) {
            this.whammyBarType = WhammyType.None;
        }

        if (hasWhammy && this.whammyBarType === WhammyType.Custom) {
            ModelUtils.trimHeldCurveEnd(points!);
            if (displayMode === NotationMode.SongBook) {
                this.whammyStyle = isGradual ? BendStyle.Gradual : BendStyle.Fast;
            }
            if (points!.length === 4) {
                const origin: BendPoint = points[0];
                const middle1: BendPoint = points[1];
                const middle2: BendPoint = points[2];
                const destination: BendPoint = points[3];
                // the middle points are used for holds, anything else is a new feature we do not support yet
                if (middle1.value === middle2.value) {
                    // constant decrease or increase
                    if (
                        (origin.value < middle1.value && middle1.value < destination.value) ||
                        (origin.value > middle1.value && middle1.value > destination.value)
                    ) {
                        if (origin.value !== 0 && !this.isContinuedWhammy) {
                            this.whammyBarType = WhammyType.PrediveDive;
                        } else {
                            this.whammyBarType = WhammyType.Dive;
                        }
                        points.splice(2, 1);
                        points.splice(1, 1);
                    } else if (
                        (origin.value > middle1.value && middle1.value < destination.value) ||
                        (origin.value < middle1.value && middle1.value > destination.value)
                    ) {
                        this.whammyBarType = WhammyType.Dip;
                        if (middle1.offset === middle2.offset || displayMode === NotationMode.SongBook) {
                            points.splice(2, 1);
                        }
                    } else if (origin.value === middle1.value && middle1.value === destination.value) {
                        if (origin.value !== 0 && !this.isContinuedWhammy) {
                            this.whammyBarType = WhammyType.Predive;
                        } else {
                            this.whammyBarType = WhammyType.Hold;
                        }
                        points.splice(2, 1);
                        points.splice(1, 1);
                    }
                }
            } else if (points!.length === 3) {
                const origin: BendPoint = points[0];
                const middle: BendPoint = points[1];
                const destination: BendPoint = points[2];
                // constant decrease or increase
                if (
                    (origin.value < middle.value && middle.value < destination.value) ||
                    (origin.value > middle.value && middle.value > destination.value)
                ) {
                    if (origin.value !== 0 && !this.isContinuedWhammy) {
                        this.whammyBarType = WhammyType.PrediveDive;
                    } else {
                        this.whammyBarType = WhammyType.Dive;
                    }
                    points.splice(1, 1);
                } else if (
                    (origin.value > middle.value && middle.value < destination.value) ||
                    (origin.value < middle.value && middle.value > destination.value)
                ) {
                    this.whammyBarType = WhammyType.Dip;
                } else if (origin.value === middle.value && middle.value === destination.value) {
                    if (origin.value !== 0 && !this.isContinuedWhammy) {
                        this.whammyBarType = WhammyType.Predive;
                    } else {
                        this.whammyBarType = WhammyType.Hold;
                    }
                    points.splice(1, 1);
                }
            } else if (points!.length === 2) {
                const origin: BendPoint = points[0];
                const destination: BendPoint = points[1];

                if (origin.value < destination.value || origin.value > destination.value) {
                    if (origin.value !== 0 && !this.isContinuedWhammy) {
                        this.whammyBarType = WhammyType.PrediveDive;
                    } else {
                        this.whammyBarType = WhammyType.Dive;
                    }
                } else if (origin.value === destination.value) {
                    if (origin.value !== 0 && !this.isContinuedWhammy) {
                        this.whammyBarType = WhammyType.Predive;
                    } else {
                        this.whammyBarType = WhammyType.Hold;
                    }
                }
            }
        } else if (this.hasWhammyBar) {
            const count = points!.length;
            const value = points![count - 1].value;
            if (this.whammyBarType === WhammyType.Dip && count < 3) {
                const origin = count > 1 ? points![0].value : 0;
                this.whammyBarPoints = null;
                this.maxWhammyPoint = null;
                this.minWhammyPoint = null;
                this.addWhammyBarPoint(new BendPoint(0, origin));
                this.addWhammyBarPoint(new BendPoint((BendPoint.MaxPosition / 2) | 0, value));
                this.addWhammyBarPoint(new BendPoint(BendPoint.MaxPosition, origin));
            } else if (count === 1) {
                this.addWhammyBarPoint(new BendPoint(BendPoint.MaxPosition, value));
            }
        }

        if (needCopyBeatForBend) {
            // if this beat is a simple bend convert it to a grace beat
            // and generate a placeholder beat with tied notes
            const cloneBeat: Beat = BeatCloner.clone(this);
            cloneBeat.id = Beat._globalBeatId++;
            cloneBeat.pickStroke = PickStroke.None;
            cloneBeat.pendingLyrics = null;
            if (cloneBeat.showDynamics === true) {
                cloneBeat.showDynamics = false;
            }
            for (let i = 0, j = cloneBeat.notes.length; i < j; i++) {
                const cloneNote: Note = cloneBeat.notes[i];
                const note: Note = this.notes[i];

                // remove bend on cloned note
                cloneNote.bendType = BendType.None;
                cloneNote.maxBendPoint = null;
                cloneNote.bendPoints = null;
                cloneNote.bendStyle = BendStyle.Default;
                cloneNote.id = Note.globalNoteId++;

                // the clone takes over the outgoing tie, the grace note ties into the clone
                const tieDestination: Note | null = note.tieDestination;
                if (tieDestination) {
                    cloneNote.tieDestination = tieDestination;
                    tieDestination.tieOrigin = cloneNote;
                    // a bend continued on the tied note is held on the clone until then
                    if (note.hasBend && tieDestination.hasBend) {
                        cloneNote.bendType = BendType.Hold;
                        const lastPoint: BendPoint = note.bendPoints![note.bendPoints!.length - 1];
                        cloneNote.addBendPoint(new BendPoint(0, lastPoint.value));
                        cloneNote.addBendPoint(new BendPoint(BendPoint.MaxPosition, lastPoint.value));
                    }
                }
                note.tieDestination = cloneNote;
                cloneNote.tieOrigin = note;
                cloneNote.isTieDestination = true;
            }
            // the grace group holds this beat and its bend target like any other grace beats, see Voice.chain
            const graceGroup: GraceGroup = this.graceGroup ?? new GraceGroup();
            if (this.graceType === GraceType.None) {
                graceGroup.addBeat(this);
                graceGroup.isComplete = true;
                cloneBeat.graceGroup = graceGroup;
            } else {
                graceGroup.insertBeat(this, cloneBeat);
            }
            this.graceType = GraceType.BendGrace;
            this.voice.insertBeat(this, cloneBeat);
        }
    }

    /**
     * Splits a SongBook bend-release tied into notes without a bend of their own: the note bends to the peak, the
     * tied notes hold it and the last of them releases it, so each movement is a fast bend before the next note.
     */
    private static _holdReleaseOverTies(note: Note): void {
        const points = note.bendPoints!;
        const start = points[0].value;
        const peak = note.maxBendPoint!.value;
        const released = points[points.length - 1].value;
        Beat._setSongBookBend(note, BendType.Bend, start, peak);
        let held = note.tieDestination!;
        while (held.isTieOrigin && !held.tieDestination!.hasBend) {
            Beat._setSongBookBend(held, BendType.Hold, peak, peak);
            held = held.tieDestination!;
        }
        Beat._setSongBookBend(held, BendType.Release, peak, released);
    }

    private static _setSongBookBend(note: Note, type: BendType, from: number, to: number): void {
        note.bendPoints = null;
        note.maxBendPoint = null;
        note.addBendPoint(new BendPoint(0, from));
        note.addBendPoint(new BendPoint(BendPoint.MaxPosition, to));
        note.bendType = type;
        note.bendStyle = BendStyle.Fast;
    }

    /**
     * Checks whether the current beat is timewise before the given beat.
     * @param beat
     * @returns
     */
    public isBefore(beat: Beat): boolean {
        return (
            this.voice.bar.index < beat.voice.bar.index ||
            (beat.voice.bar.index === this.voice.bar.index && this.index < beat.index)
        );
    }

    /**
     * Checks whether the current beat is timewise after the given beat.
     * @param beat
     * @returns
     */
    public isAfter(beat: Beat): boolean {
        return (
            this.voice.bar.index > beat.voice.bar.index ||
            (beat.voice.bar.index === this.voice.bar.index && this.index > beat.index)
        );
    }

    public hasNoteOnString(noteString: number): boolean {
        return this.noteStringLookup.has(noteString);
    }

    public getNoteWithRealValue(noteRealValue: number): Note | null {
        if (this.noteValueLookup.has(noteRealValue)) {
            return this.noteValueLookup.get(noteRealValue)!;
        }
        return null;
    }

    public chain(sharedDataBag: Map<string, unknown> | null = null) {
        this.noteValueLookup.clear();
        for (const n of this.notes) {
            // chaining a tie destination can take over the pitch of its origin
            n.chain(sharedDataBag);
            this.noteValueLookup.set(n.realValue, n);
        }
    }
}

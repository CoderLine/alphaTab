import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendStyle } from '@coderline/alphatab/model/BendStyle';
import { BendType } from '@coderline/alphatab/model/BendType';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { Fingers } from '@coderline/alphatab/model/Fingers';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { NoteAccidentalMode } from '@coderline/alphatab/model/NoteAccidentalMode';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { Slur } from '@coderline/alphatab/model/Slur';
import type { SlurSegment } from '@coderline/alphatab/model/SlurSegment';
import { SlurSegmentKind } from '@coderline/alphatab/model/SlurSegmentKind';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import type { Staff } from '@coderline/alphatab/model/Staff';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import type { Settings } from '@coderline/alphatab/Settings';
import { Logger } from '@coderline/alphatab/Logger';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { PickStroke } from '@coderline/alphatab/model/PickStroke';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import type { InstrumentArticulation } from '@coderline/alphatab/model/InstrumentArticulation';
import { NoteOrnament } from '@coderline/alphatab/model/NoteOrnament';
import { ElementStyle } from '@coderline/alphatab/model/ElementStyle';
import type { IObjectReader } from '@coderline/alphatab/io/IObjectReader';
import type { IObjectWriter } from '@coderline/alphatab/io/IObjectWriter';
import type { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * The link numbers read for a note until {@link Note.chain} connects the notes, -1 for the ones not set.
 * @internal
 */
class NoteLinkBag {
    public link: number = -1;
    public tieDestinationLink: number = -1;
    public tieOriginLink: number = -1;
    public slurDestinationLink: number = -1;
    public slurOriginLink: number = -1;
    public hammerPullDestinationLink: number = -1;
    public hammerPullOriginLink: number = -1;
    public slideTargetLink: number = -1;
    public slideOriginLink: number = -1;
}

/**
 * Lists all graphical sub elements within a {@link Note} which can be styled via {@link Note.style}
 * @public
 */
export enum NoteSubElement {
    /**
     * The effects and annotations shown in dedicated effect bands above the staves (e.g. vibrato).
     * The style of the first note with the effect wins.
     */
    Effects = 0,

    /**
     * The note head on the standard notation staff.
     */
    StandardNotationNoteHead = 1,

    /**
     * The accidentals on the standard notation staff.
     */
    StandardNotationAccidentals = 2,

    /**
     * The effects and annotations applied to this note on the standard notation staff (e.g. bends).
     * If effects on beats result in individual note elements shown, this color will apply.
     */
    StandardNotationEffects = 3,

    /**
     * The fret number on the guitar tab staff.
     */
    GuitarTabFretNumber = 4,

    /**
     * The effects and annotations applied to this note on the guitar tab staff (e.g. bends).
     * If effects on beats result in individual note elements shown, this color will apply.
     */
    GuitarTabEffects = 5,

    /**
     * The note head on the slash notation staff.
     */
    SlashNoteHead = 6,

    /**
     * The effects and annotations applied to this note on the slash notation staff (e.g. dots).
     * If effects on beats result in individual note elements shown, this color will apply.
     */
    SlashEffects = 7,

    /**
     * The note number on the numbered notation staff.
     */
    NumberedNumber = 8,

    /**
     * The accidentals on the numbered notation staff.
     */
    NumberedAccidentals = 9,

    /**
     * The effects and annotations applied to this note on the number notation staff (e.g. dots).
     * If effects on beats result in individual note elements shown, this color will apply.
     */
    NumberedEffects = 10
}

/**
 * Defines the custom styles for notes.
 * @json
 * @json_strict
 * @public
 */
export class NoteStyle extends ElementStyle<NoteSubElement> {
    /**
     * The symbol that should be used as note head.
     */
    public noteHead?: MusicFontSymbol;

    /**
     * Whether the note head symbol should be centered on the stem (e.g. for arrow notes)
     */
    public noteHeadCenterOnStem?: boolean;
}

/**
 * A note is a single played sound on a fretted instrument.
 * It consists of a fret offset and a string on which the note is played on.
 * It also can be modified by a lot of different effects.
 * @cloneable
 * @json
 * @json_strict
 * @public
 */
export class Note {
    /**
     * @internal
     */
    public static globalNoteId: number = 0;

    /**
     * @internal
     */
    public static resetIds() {
        Note.globalNoteId = 0;
    }

    /**
     * Gets or sets the id of this note.
     * @deprecated Use the note itself or its position (the index of the track, staff, bar, voice, beat and note) to
     * identify it. Ids can repeat after another file is loaded.
     * @clone_ignore
     */
    public id: number = Note.globalNoteId++;

    /**
     * Gets or sets the zero-based index of this note within the beat.
     * @json_ignore
     */
    public index: number = 0;

    /**
     * Gets or sets the accentuation of this note.
     */
    public accentuated: AccentuationType = AccentuationType.None;

    /**
     * Gets or sets the bend type for this note.
     */
    public bendType: BendType = BendType.None;

    /**
     * Gets or sets the bend style for this note.
     */
    public bendStyle: BendStyle = BendStyle.Default;

    /**
     * Gets or sets the note from which this note continues the bend.
     * @clone_ignore
     * @json_ignore
     */
    public bendOrigin: Note | null = null;

    /**
     * Gets or sets whether this note continues a bend from a previous note.
     */
    public isContinuedBend: boolean = false;

    /**
     * Gets or sets a list of the points defining the bend behavior.
     * @clone_add addBendPoint
     * @json_add addBendPoint
     */
    public bendPoints: BendPoint[] | null = null;

    /**
     * Gets or sets the bend point with the highest bend value.
     * @clone_ignore
     * @json_ignore
     */
    public maxBendPoint: BendPoint | null = null;

    public get hasBend(): boolean {
        return this.bendPoints !== null && this.bendType !== BendType.None;
    }

    public get isStringed(): boolean {
        return !Number.isNaN(this.string) && !Number.isNaN(this.fret);
    }

    /**
     * Gets or sets the fret on which this note is played on the instrument.
     * 0 is the nut.
     */
    public fret: number = Number.NaN;

    /**
     * Gets or sets the string number where the note is placed.
     * 1 is the lowest string on the guitar and the bottom line on the tablature.
     * It then increases the the number of strings on available on the track.
     * On pitched notes (no fret) the string is only an annotation shown via {@link showStringNumber}
     * and has no effect on playback. Staves without tuning assume a standard 6 string instrument for this case.
     */
    public string: number = Number.NaN;

    /**
     * Gets or sets whether the string number for this note should be shown.
     * For pitched notes this requires {@link string} to be set.
     */
    public showStringNumber: boolean = false;

    public get isPiano(): boolean {
        return !this.isStringed && !Number.isNaN(this.octave) && !Number.isNaN(this.tone);
    }

    /**
     * Gets or sets the octave on which this note is played.
     */
    public octave: number = Number.NaN;

    /**
     * Gets or sets the tone of this note within the octave.
     */
    public tone: number = Number.NaN;

    public get isPercussion(): boolean {
        return !Number.isNaN(this.percussionArticulation);
    }

    /**
     * Gets or sets the percusson element.
     * @deprecated
     */
    public get element(): number {
        return this.isPercussion ? PercussionMapper.getElementAndVariation(this)[0] : -1;
    }

    /**
     * Gets or sets the variation of this note.
     * @deprecated
     */
    public get variation(): number {
        return this.isPercussion ? PercussionMapper.getElementAndVariation(this)[1] : -1;
    }

    /**
     * Gets or sets the drum sound of this note, `NaN` for notes which are no percussion.
     * @remarks
     * The number has two meanings:
     * - If it is lower than the length of `track.percussionArticulations`, it is the position of the sound in this list.
     *   Tracks of imported files always have such a list.
     * - Otherwise it is the id of a sound in the default Guitar Pro drum kit. This is always the case for tracks without
     *   a list, for example in a score built in code.
     *
     * {@link getPercussionArticulation} resolves both. A number which is neither a position nor an id has no sound.
     * As soon as sounds are added to the list of a track, low ids become positions: fill the list with
     * {@link Track.getOrRegisterPercussionArticulation} or {@link Track.registerDefaultPercussionArticulations}
     * before you add notes, and use the positions.
     *
     * The ids of the default kit (the id 83 exists twice, notes with this id use the tinkle bell):
     * - 029 Ride (choke)
     * - 030 Reverse Cymbal (hit)
     * - 031 Snare (side stick)
     * - 033 Metronome (hit)
     * - 034 Metronome (bell)
     * - 035 Kick (hit)
     * - 036 Kick (hit)
     * - 037 Snare (side stick)
     * - 038 Snare (hit)
     * - 039 Hand Clap (hit)
     * - 040 Electric Snare (hit)
     * - 041 Low Floor Tom (hit)
     * - 042 Hi-Hat (closed)
     * - 043 Very Low Tom (hit)
     * - 044 Pedal Hi-Hat (hit)
     * - 045 Low Tom (hit)
     * - 046 Hi-Hat (open)
     * - 047 Mid Tom (hit)
     * - 048 High Tom (hit)
     * - 049 Crash high (hit)
     * - 050 High Floor Tom (hit)
     * - 051 Ride (middle)
     * - 052 China (hit)
     * - 053 Ride (bell)
     * - 054 Tambourine (hit)
     * - 055 Splash (hit)
     * - 056 Cowbell medium (hit)
     * - 057 Crash medium (hit)
     * - 058 Vibraslap (hit)
     * - 059 Ride (edge)
     * - 060 Bongo High (hit)
     * - 061 Bongo Low (hit)
     * - 062 Conga high (mute)
     * - 063 Conga high (hit)
     * - 064 Conga low (hit)
     * - 065 Timbale high (hit)
     * - 066 Timbale low (hit)
     * - 067 Agogo high (hit)
     * - 068 Agogo low (hit)
     * - 069 Cabasa (hit)
     * - 070 Left Maraca (hit)
     * - 071 Whistle high (hit)
     * - 072 Whistle low (hit)
     * - 073 Guiro (hit)
     * - 074 Guiro (scrap-return)
     * - 075 Claves (hit)
     * - 076 Woodblock high (hit)
     * - 077 Woodblock low (hit)
     * - 078 Cuica (mute)
     * - 079 Cuica (open)
     * - 080 Triangle (mute)
     * - 081 Triangle (hit)
     * - 082 Shaker (hit)
     * - 083 Jingle Bell (hit)
     * - 083 Tinkle Bell (hit)
     * - 084 Bell Tree (hit)
     * - 085 Castanets (hit)
     * - 086 Surdo (hit)
     * - 087 Surdo (mute)
     * - 091 Snare (rim shot)
     * - 092 Hi-Hat (half)
     * - 093 Ride (edge)
     * - 094 Ride (choke)
     * - 095 Splash (choke)
     * - 096 China (choke)
     * - 097 Crash high (choke)
     * - 098 Crash medium (choke)
     * - 099 Cowbell low (hit)
     * - 100 Cowbell low (tip)
     * - 101 Cowbell medium (tip)
     * - 102 Cowbell high (hit)
     * - 103 Cowbell high (tip)
     * - 104 Bongo High (mute)
     * - 105 Bongo High (slap)
     * - 106 Bongo Low (mute)
     * - 107 Bongo Low (slap)
     * - 108 Conga low (slap)
     * - 109 Conga low (mute)
     * - 110 Conga high (slap)
     * - 111 Tambourine (return)
     * - 112 Tambourine (roll)
     * - 113 Tambourine (hand)
     * - 114 Grancassa (hit)
     * - 115 Piatti (hit)
     * - 116 Piatti (hand)
     * - 117 Cabasa (return)
     * - 118 Left Maraca (return)
     * - 119 Right Maraca (hit)
     * - 120 Right Maraca (return)
     * - 122 Shaker (return)
     * - 123 Bell Tree (return)
     * - 124 Golpe (thumb)
     * - 125 Golpe (finger)
     * - 126 Ride (middle)
     * - 127 Ride (bell)
     */
    public percussionArticulation: number = Number.NaN;

    /**
     * Gets the articulation this percussion note is shown and played with.
     * @returns The articulation from `track.percussionArticulations` or, if the track does not list it, from
     * the default Guitar Pro drum kit; null if the note references no articulation.
     * @since 1.10.0
     */
    public getPercussionArticulation(): InstrumentArticulation | null {
        return PercussionMapper.getArticulation(this);
    }

    /**
     * Gets or sets whether this note is visible on the music sheet.
     */
    public isVisible: boolean = true;

    /**
     * Gets a value indicating whether the note is left hand tapped.
     */
    public isLeftHandTapped: boolean = false;

    /**
     * Gets or sets whether this note starts a hammeron or pulloff.
     */
    public isHammerPullOrigin: boolean = false;

    public get isHammerPullDestination(): boolean {
        return !!this.hammerPullOrigin;
    }

    /**
     * Gets the origin of the hammeron/pulloff of this note.
     * @clone_ignore
     * @json_ignore
     */
    public hammerPullOrigin: Note | null = null;

    /**
     * Gets or sets the destination for the hammeron/pullof started by this note.
     * @remarks
     * Importers set the destination their format defines. If it is not set, finishing the score takes the note on the
     * same string on the next beat of the voice, or a left-hand tapped note on that beat. A hammer-on or pull-off
     * without destination is drawn as a short arc after the note.
     * @clone_ignore
     * @json_ignore
     */
    public hammerPullDestination: Note | null = null;

    public get isSlurOrigin(): boolean {
        return !!this.slurDestination;
    }

    /**
     * Gets or sets whether this note finishes a slur.
     */
    public isSlurDestination: boolean = false;

    /**
     * Gets or sets the note where the slur of this note starts.
     * @clone_ignore
     * @json_ignore
     */
    public slurOrigin: Note | null = null;

    /**
     * Gets or sets the note where the slur of this note ends.
     * @clone_ignore
     * @json_ignore
     */
    public slurDestination: Note | null = null;

    /**
     * The direction of the slur starting at this note, or null to decide it automatically.
     * @internal
     */
    public slurDirection: BeamDirection | null = null;

    public get isHarmonic(): boolean {
        return this.harmonicType !== HarmonicType.None;
    }

    /**
     * Gets or sets the harmonic type applied to this note.
     */
    public harmonicType: HarmonicType = HarmonicType.None;

    /**
     * Gets or sets the value defining the harmonic pitch.
     */
    public harmonicValue: number = 0;

    /**
     * Gets or sets whether the note is a ghost note and shown in parenthesis. Also this will make the note a bit more silent.
     */
    public isGhost: boolean = false;

    /**
     * Gets or sets whether this note has a let-ring effect.
     */
    public isLetRing: boolean = false;

    /**
     * Gets or sets the destination note for the let-ring effect.
     * @clone_ignore
     * @json_ignore
     */
    public letRingDestination: Note | null = null;

    /**
     * Gets or sets whether this note has a palm-mute effect.
     */
    public isPalmMute: boolean = false;

    /**
     * Gets or sets the destination note for the palm-mute effect.
     * @clone_ignore
     * @json_ignore
     */
    public palmMuteDestination: Note | null = null;

    /**
     * Gets or sets whether the note is shown and played as dead note.
     */
    public isDead: boolean = false;

    /**
     * Gets a value indicating whether the note is played as (plain) staccato.
     * @deprecated Use `staccato`
     * @json_read_only
     */
    public get isStaccato(): boolean {
        return this.staccato === StaccatoType.Staccato;
    }

    /**
     * Sets a value indicating whether the note is played as (plain) staccato.
     * @deprecated Use `staccato`
     */
    public set isStaccato(value: boolean) {
        this.staccato = value ? StaccatoType.Staccato : StaccatoType.None;
    }

    /**
     * Gets or sets the staccato articulation this note is played with.
     * @since 1.10.0
     */
    public staccato: StaccatoType = StaccatoType.None;

    /**
     * Gets or sets the slide-in type this note is played with.
     */
    public slideInType: SlideInType = SlideInType.None;

    /**
     * Gets or sets the slide-out type this note is played with.
     */
    public slideOutType: SlideOutType = SlideOutType.None;

    /**
     * Gets or sets the target note for several slide types.
     * @remarks
     * Importers set the target their format defines. If it is not set, finishing the score takes the note on the same
     * string on the next beat of the voice for legato and shift slides. A legato or shift slide without target is drawn
     * and played as a slide out downwards.
     * @clone_ignore
     * @json_ignore
     */
    public slideTarget: Note | null = null;

    /**
     * Gets or sets the source note for several slide types.
     * @clone_ignore
     * @json_ignore
     */
    public slideOrigin: Note | null = null;

    /**
     * Gets or sets whether a vibrato is played on the note.
     */
    public vibrato: VibratoType = VibratoType.None;

    /**
     * Gets the origin of the tied if this note is tied.
     * @clone_ignore
     * @json_ignore
     */
    public tieOrigin: Note | null = null;

    /**
     * Gets the desination of the tie.
     * @clone_ignore
     * @json_ignore
     */
    public tieDestination: Note | null = null;

    /**
     * Gets or sets whether this note is ends a tied note.
     */
    public isTieDestination: boolean = false;

    /**
     * The direction of the tie ending at this note, or null to decide it automatically.
     * @internal
     */
    public tieDirection: BeamDirection | null = null;

    public get isTieOrigin(): boolean {
        return this.tieDestination !== null;
    }

    /**
     * Gets or sets the fingers used for this note on the left hand.
     */
    public leftHandFinger: Fingers = Fingers.Unknown;

    /**
     * Gets or sets the fingers used for this note on the right hand.
     */
    public rightHandFinger: Fingers = Fingers.Unknown;

    /**
     * Gets or sets whether this note has fingering defined.
     */
    public get isFingering(): boolean {
        return this.leftHandFinger !== Fingers.Unknown || this.rightHandFinger !== Fingers.Unknown;
    }

    /**
     * Gets or sets the target note value for the trill effect.
     */
    public trillValue: number = -1;

    public get trillFret(): number {
        return this.trillValue - this.stringTuning;
    }

    public get isTrill(): boolean {
        return this.trillValue >= 0;
    }

    /**
     * Gets or sets the speed of the trill effect.
     */
    public trillSpeed: Duration = Duration.ThirtySecond;

    /**
     * Gets or sets whether a separate trill starts on this note.
     * If set, the trill does not continue a trill on the previous beat.
     * @since 1.9.0
     */
    public isTrillStart: boolean = false;

    /**
     * Multiplies the sounding duration of this note. A value of 1 leaves the duration unchanged.
     * For tied notes and legato slides the value of the first note applies to the whole sound,
     * a let ring note always sounds its full length.
     */
    public durationPercent: number = 1;

    /**
     * Gets or sets how accidetnals for this note should  be handled.
     */
    public accidentalMode: NoteAccidentalMode = NoteAccidentalMode.Default;

    /**
     * Gets or sets the reference to the parent beat to which this note belongs to.
     * @clone_ignore
     * @json_ignore
     */
    public beat!: Beat;

    /**
     * Gets or sets the dynamics for this note.
     */
    public dynamics: DynamicValue = DynamicValue.F;

    /**
     * The MIDI note-on velocity before applying {@link playbackVelocityGain}.
     * Use 1 to 127 for an explicit base velocity, or null to derive it from the dynamics.
     * Articulation and gain adjustments apply to either value.
     * Use 0 for a note which is not played: it makes no sound, and articulation and gain adjustments do not apply.
     * @since 1.10.0
     */
    public playbackVelocity: number | null = null;

    /**
     * Relative playback gain in decibels. MIDI generation approximates it with a velocity adjustment.
     * @since 1.10.0
     */
    public playbackVelocityGain: number = 0;

    /**
     * Shifts the playback start by this many ticks (960 ticks per quarter note).
     * Has no effect on notes that continue a tie or legato slide.
     * @since 1.10.0
     */
    public playbackStartOffset: number = 0;

    /**
     * Shifts the playback end, in playback ticks, after applying {@link durationPercent}.
     * This offset is independent of {@link playbackStartOffset}.
     * For tied notes and legato slides the value of the first note moves the end of the whole sound.
     * @since 1.10.0
     */
    public playbackEndOffset: number = 0;

    /**
     * @clone_ignore
     * @json_ignore
     */
    public isEffectSlurOrigin: boolean = false;

    /**
     * @clone_ignore
     * @json_ignore
     */
    public hasEffectSlur: boolean = false;

    public get isEffectSlurDestination(): boolean {
        return !!this.effectSlurOrigin;
    }

    /**
     * @clone_ignore
     * @json_ignore
     */
    public effectSlurOrigin: Note | null = null;

    /**
     * @clone_ignore
     * @json_ignore
     */
    public effectSlurDestination: Note | null = null;

    /**
     * The {@link Slur} object whose origin is this note. Populated by
     * `finish()`; non-null only on the chain-origin note of an effect
     * slur. Carries the inner articulation segments used by the
     * renderer to paint H/P/sl. labels along the arc.
     * @clone_ignore
     * @json_ignore
     * @internal
     */
    public effectSlur: Slur | null = null;

    /**
     * The {@link SlurSegment} of the effect slur chain starting at this note
     * (hammer-on, pull-off or legato slide to the next note). Populated by `finish()`.
     * @clone_ignore
     * @json_ignore
     * @internal
     */
    public effectSlurSegment: SlurSegment | null = null;

    /**
     * Whether the note starts a hammer-on, pull-off or legato slide without a note to connect to, which is drawn as a
     * short arc after the note. In {@link NotationMode.SongBook} a hammer-on or pull-off without destination has no arc.
     * @internal
     */
    public hasUnconnectedEffectSlur(settings: Settings): boolean {
        const isSongBook = settings.notation.notationMode === NotationMode.SongBook;
        return (
            (this.isHammerPullOrigin && !this.hammerPullDestination && !isSongBook) ||
            (this.slideOutType === SlideOutType.Legato && !this.slideTarget)
        );
    }

    /**
     * The slide-out as drawn and played: a legato or shift slide without target slides out downwards.
     * @internal
     */
    public get effectiveSlideOutType(): SlideOutType {
        switch (this.slideOutType) {
            case SlideOutType.Shift:
            case SlideOutType.Legato:
                return this.slideTarget ? this.slideOutType : SlideOutType.OutDown;
        }
        return this.slideOutType;
    }

    /**
     * The ornament applied on the note.
     */
    public ornament: NoteOrnament = NoteOrnament.None;

    /**
     * The style customizations for this item.
     * @clone_ignore
     */
    public style?: NoteStyle;

    public get stringTuning(): number {
        return this.beat.voice.bar.staff.capo + Note.getStringTuning(this.beat.voice.bar.staff, this.string);
    }

    public static getStringTuning(staff: Staff, noteString: number): number {
        if (staff.tuning.length > 0 && noteString >= 0) {
            return staff.tuning[staff.tuning.length - (noteString - 1) - 1];
        }
        return 0;
    }

    /**
     * The number of strings assumed for string number annotations on staves without tuning.
     */
    private static readonly _defaultAnnotationStringCount: number = 6;

    /**
     * Gets the number of strings to which {@link string} relates on the given staff.
     * Staves without tuning assume a standard 6 string instrument (used for string number annotations on pitched notes).
     * @internal
     */
    public static getStringCount(staff: Staff): number {
        return staff.tuning.length > 0 ? staff.tuning.length : Note._defaultAnnotationStringCount;
    }

    public get realValue(): number {
        return this.calculateRealValue(true, true);
    }

    public get realValueWithoutHarmonic(): number {
        return this.calculateRealValue(true, false);
    }

    /**
     * Calculates the real note value of this note as midi key respecting the given options.
     * @param applyTranspositionPitch Whether or not to apply the transposition pitch of the current staff.
     * @param applyHarmonic Whether or not to apply harmonic pitches to the note.
     * @returns The calculated note value as midi key.
     */
    public calculateRealValue(applyTranspositionPitch: boolean, applyHarmonic: boolean): number {
        const transpositionPitch = applyTranspositionPitch ? this.beat.voice.bar.staff.transpositionPitch : 0;

        if (applyHarmonic) {
            const realValue = this.calculateRealValue(applyTranspositionPitch, false);
            if (this.isStringed && this.harmonicType === HarmonicType.Natural) {
                return this.harmonicPitch + this.stringTuning - transpositionPitch;
            }
            return realValue + this.harmonicPitch;
        }

        if (this.isPercussion) {
            const art = PercussionMapper.getArticulation(this);
            return art !== null ? art.outputMidiNumber : this.percussionArticulation;
        }
        if (this.isStringed) {
            return this.fret + this.stringTuning - transpositionPitch;
        }
        if (this.isPiano) {
            return this.octave * 12 + this.tone - transpositionPitch;
        }
        return 0;
    }

    /**
     * The interval in semitones the harmonic sounds above the played pitch. Natural harmonics are relative to the open string
     * and therefore need a string, the other types are an interval above the played note on any pitched note.
     */
    public get harmonicPitch(): number {
        const hasHarmonicPitch = this.isStringed || (this.isPiano && this.harmonicType !== HarmonicType.Natural);
        if (this.harmonicType === HarmonicType.None || !hasHarmonicPitch) {
            return 0;
        }
        return ModelUtils.harmonicValueToPitch(this.harmonicValue);
    }

    public get initialBendValue(): number {
        if (this.hasBend) {
            return Math.floor(this.bendPoints![0].value / 2);
        }
        if (this.bendOrigin) {
            return Math.floor(this.bendOrigin.heldBendPoint.value / 2);
        }
        if (this.isTieDestination && this.tieOrigin!.bendOrigin) {
            return Math.floor(this.tieOrigin!.bendOrigin.heldBendPoint.value / 2);
        }
        if (this.beat.hasWhammyBar) {
            return Math.floor(this.beat.whammyBarPoints![0].value / 2);
        }
        if (this.beat.isContinuedWhammy) {
            return Math.floor(
                this.beat.previousBeat!.whammyBarPoints![this.beat.previousBeat!.whammyBarPoints!.length - 1].value / 2
            );
        }
        return 0;
    }

    /**
     * The point of this note's bend whose pitch the notes tied from it show: the peak of a bend that rises to it and
     * falls back below it (the release is shown after the last tied note), otherwise the last point.
     * @internal
     */
    public get heldBendPoint(): BendPoint {
        const points = this.bendPoints!;
        const last = points[points.length - 1];
        const peak = this.maxBendPoint;
        return peak !== null && peak !== points[0] && peak.value > last.value ? peak : last;
    }

    /**
     * Whether the pitch moves across the tie from this note to its {@link tieDestination}: a bend slur instead of a
     * tie leads into the destination. Valid after the score is finished.
     *
     * `true` when this note is a tie origin and
     * - it has a bend of any type but {@link BendType.Hold} and {@link BendType.Prebend} (this includes the
     *   {@link BendType.Bend} and {@link BendType.Release} that SongBook mode splits a tied bend-release into), or
     * - its beat has a {@link WhammyType.Dip}, or a dive ({@link WhammyType.Dive}, {@link WhammyType.PrediveDive},
     *   {@link WhammyType.Custom}) that is part of a whammy chain: the beat continues the previous beat's whammy
     *   ({@link Beat.isContinuedWhammy}) or the destination's beat has a whammy bar.
     *
     * `false` when this note is no tie origin or holds its pitch into the destination: no bend or a held one
     * ({@link BendType.Hold}, {@link BendType.Prebend}), and no whammy, a held one ({@link WhammyType.Hold},
     * {@link WhammyType.Predive}) or a dive that ends on this beat.
     * @internal
     */
    public get pitchChangesIntoTie(): boolean {
        if (!this.isTieOrigin) {
            return false;
        }
        if (this.hasBend && this.bendType !== BendType.Hold && this.bendType !== BendType.Prebend) {
            return true;
        }
        const beat = this.beat;
        switch (beat.hasWhammyBar ? beat.whammyBarType : WhammyType.None) {
            case WhammyType.None:
            case WhammyType.Hold:
            case WhammyType.Predive:
                return false;
            case WhammyType.Dip:
                return true;
            default:
                return beat.isContinuedWhammy || this.tieDestination!.beat.hasWhammyBar;
        }
    }

    public get displayValue(): number {
        return this.displayValueWithoutBend + this.initialBendValue;
    }

    public get displayValueWithoutBend(): number {
        let noteValue: number = this.realValue;
        if (this.harmonicType !== HarmonicType.Natural && this.harmonicType !== HarmonicType.None) {
            noteValue -= this.harmonicPitch;
        }
        switch (this.beat.ottava) {
            case Ottavia._15ma:
                noteValue -= 24;
                break;
            case Ottavia._8va:
                noteValue -= 12;
                break;
            case Ottavia.Regular:
                break;
            case Ottavia._8vb:
                noteValue += 12;
                break;
            case Ottavia._15mb:
                noteValue += 24;
                break;
        }
        switch (this.beat.voice.bar.clefOttava) {
            case Ottavia._15ma:
                noteValue -= 24;
                break;
            case Ottavia._8va:
                noteValue -= 12;
                break;
            case Ottavia.Regular:
                break;
            case Ottavia._8vb:
                noteValue += 12;
                break;
            case Ottavia._15mb:
                noteValue += 24;
                break;
        }
        return noteValue - this.beat.voice.bar.staff.displayTranspositionPitch;
    }

    public get hasQuarterToneOffset(): boolean {
        if (this.hasBend) {
            return this.bendPoints![0].value % 2 !== 0;
        }
        if (this.bendOrigin) {
            return this.bendOrigin.heldBendPoint.value % 2 !== 0;
        }
        if (this.beat.hasWhammyBar) {
            return this.beat.whammyBarPoints![0].value % 2 !== 0;
        }
        if (this.beat.isContinuedWhammy) {
            return (
                this.beat.previousBeat!.whammyBarPoints![this.beat.previousBeat!.whammyBarPoints!.length - 1].value %
                    2 !==
                0
            );
        }
        return false;
    }

    public addBendPoint(point: BendPoint): void {
        let points = this.bendPoints;
        if (points === null) {
            points = [];
            this.bendPoints = points;
        }
        points.push(point);
        if (!this.maxBendPoint || point.value > this.maxBendPoint.value) {
            this.maxBendPoint = point;
        }
        if (this.bendType === BendType.None) {
            this.bendType = BendType.Custom;
        }
    }

    public finish(settings: Settings, sharedDataBag: Map<string, unknown> | null = null): void {
        const isSongBook: boolean = settings && settings.notation.notationMode === NotationMode.SongBook;

        // the start of a slur can be missing, e.g. if its beat was removed before the score was serialized
        if (this.slurOrigin === null) {
            this.isSlurDestination = false;
        }
        // connect ties
        if (this.isTieDestination) {
            this.chain(sharedDataBag);
            // implicit let ring
            if (isSongBook && this.tieOrigin && this.tieOrigin.isLetRing) {
                this.isLetRing = true;
            }
        }
        const nextNoteOnLine = this.isLetRing || this.isPalmMute ? Note.nextNoteOnSameLine(this) : null;
        // connect letring
        if (this.isLetRing) {
            if (!nextNoteOnLine || !nextNoteOnLine.isLetRing) {
                this.letRingDestination = this;
            } else {
                this.letRingDestination = nextNoteOnLine;
            }
            if (isSongBook && this.isTieDestination && !this.tieOrigin!.hasBend) {
                this.isVisible = false;
            }
        }
        // connect palmmute
        if (this.isPalmMute) {
            if (!nextNoteOnLine || !nextNoteOnLine.isPalmMute) {
                this.palmMuteDestination = this;
            } else {
                this.palmMuteDestination = nextNoteOnLine;
            }
        }
        // set hammeron/pulloffs
        if (this.isHammerPullOrigin) {
            if (!this.hammerPullDestination) {
                this.hammerPullDestination = Note.findHammerPullDestination(this, settings);
            }
            if (this.hammerPullDestination) {
                this.hammerPullDestination.hammerPullOrigin = this;
            }
        }
        // set slides
        switch (this.slideOutType) {
            case SlideOutType.Shift:
            case SlideOutType.Legato:
                if (!this.slideTarget) {
                    this.slideTarget = Note.findSlideTarget(this);
                }
                if (this.slideTarget) {
                    this.slideTarget.slideOrigin = this;
                }
                break;
        }
        this.effectSlurSegment = null;
        let effectSlurDestination: Note | null = null;
        let effectSlurSegmentKind: SlurSegmentKind | null = null;
        if (this.isHammerPullOrigin && this.hammerPullDestination) {
            effectSlurDestination = this.hammerPullDestination;
            effectSlurSegmentKind = SlurSegmentKind.HammerPull;
        } else if (this.slideOutType === SlideOutType.Legato && this.slideTarget) {
            effectSlurDestination = this.slideTarget;
            effectSlurSegmentKind = SlurSegmentKind.LegatoSlide;
        }
        if (effectSlurDestination) {
            this.hasEffectSlur = true;
            if (this.effectSlurOrigin && this.beat.pickStroke === PickStroke.None) {
                const chainOrigin = this.effectSlurOrigin;
                chainOrigin.effectSlurDestination = effectSlurDestination;
                effectSlurDestination.effectSlurOrigin = chainOrigin;
                this.effectSlurOrigin = null;

                if (effectSlurSegmentKind !== null && chainOrigin.effectSlur !== null) {
                    chainOrigin.effectSlur.destinationNote = effectSlurDestination;
                    const segment: SlurSegment = {
                        fromNote: this,
                        toNote: effectSlurDestination,
                        kind: effectSlurSegmentKind,
                        text: null
                    };
                    chainOrigin.effectSlur.segments.push(segment);
                    this.effectSlurSegment = segment;
                }
            } else {
                this.isEffectSlurOrigin = true;
                this.effectSlurDestination = effectSlurDestination;
                effectSlurDestination.effectSlurOrigin = this;

                // Always allocate a fresh Slur — finish() may run twice (worker re-finish);
                // overwriting unconditionally keeps the derivation idempotent.
                const slur = new Slur();
                slur.originNote = this;
                slur.destinationNote = effectSlurDestination;
                if (effectSlurSegmentKind !== null) {
                    const segment: SlurSegment = {
                        fromNote: this,
                        toNote: effectSlurDestination,
                        kind: effectSlurSegmentKind,
                        text: null
                    };
                    slur.segments.push(segment);
                    this.effectSlurSegment = segment;
                }
                this.effectSlur = slur;
            }
        }
        // try to detect what kind of bend was used and cleans unneeded points if required
        // Guitar Pro 6 and above (gpif.xml) uses exactly 4 points to define all bends
        const points = this.bendPoints;
        const hasBend = points != null && points.length > 0;

        if (hasBend) {
            const isContinuedBend: boolean = this.isTieDestination && this.tieOrigin!.hasBend;
            this.isContinuedBend = isContinuedBend;
        } else {
            this.bendType = BendType.None;
        }

        if (hasBend && this.bendType === BendType.Custom) {
            ModelUtils.trimHeldCurveEnd(points!);
            if (points!.length === 4) {
                const origin: BendPoint = points[0];
                const middle1: BendPoint = points[1];
                const middle2: BendPoint = points[2];
                const destination: BendPoint = points[3];
                // the middle points are used for holds, anything else is a new feature we do not support yet
                if (middle1.value === middle2.value) {
                    // bend higher?
                    if (destination.value > origin.value) {
                        if (middle1.value > destination.value) {
                            this.bendType = BendType.BendRelease;
                        } else if (!this.isContinuedBend && origin.value > 0) {
                            this.bendType = BendType.PrebendBend;
                            points.splice(2, 1);
                            points.splice(1, 1);
                        } else {
                            this.bendType = BendType.Bend;
                            points.splice(2, 1);
                            points.splice(1, 1);
                        }
                    } else if (destination.value < origin.value) {
                        // origin must be > 0 otherwise it's no release, we cannot bend negative
                        if (this.isContinuedBend) {
                            this.bendType = BendType.Release;
                            points.splice(2, 1);
                            points.splice(1, 1);
                        } else {
                            this.bendType = BendType.PrebendRelease;
                            points.splice(2, 1);
                            points.splice(1, 1);
                        }
                    } else {
                        if (middle1.value > origin.value) {
                            this.bendType = BendType.BendRelease;
                        } else if (origin.value > 0 && !this.isContinuedBend) {
                            this.bendType = BendType.Prebend;
                            points.splice(2, 1);
                            points.splice(1, 1);
                        } else {
                            this.bendType = BendType.Hold;
                            points.splice(2, 1);
                            points.splice(1, 1);
                        }
                    }
                } else {
                    Logger.debug('Model', 'Unsupported bend type detected, fallback to custom');
                }
            } else if (points!.length === 3) {
                const origin: BendPoint = points[0];
                const middle: BendPoint = points[1];
                const destination: BendPoint = points[2];
                // bend higher?
                if (destination.value > origin.value) {
                    if (middle.value > destination.value) {
                        this.bendType = BendType.BendRelease;
                        points.splice(1, 0, new BendPoint(middle.offset, middle.value));
                    } else if (!this.isContinuedBend && origin.value > 0) {
                        this.bendType = BendType.PrebendBend;
                        points.splice(1, 1);
                    } else {
                        this.bendType = BendType.Bend;
                        points.splice(1, 1);
                    }
                } else if (destination.value < origin.value) {
                    // origin must be > 0 otherwise it's no release, we cannot bend negative
                    if (this.isContinuedBend) {
                        this.bendType = BendType.Release;
                        points.splice(1, 1);
                    } else {
                        this.bendType = BendType.PrebendRelease;
                        points.splice(1, 1);
                    }
                } else {
                    if (middle.value > origin.value) {
                        this.bendType = BendType.BendRelease;
                        points.splice(1, 0, new BendPoint(middle.offset, middle.value));
                    } else if (origin.value > 0 && !this.isContinuedBend) {
                        this.bendType = BendType.Prebend;
                        points.splice(1, 1);
                    } else {
                        this.bendType = BendType.Hold;
                        points.splice(1, 1);
                    }
                }
            } else if (points.length === 2) {
                const origin: BendPoint = points[0];
                const destination: BendPoint = points[1];
                // bend higher?
                if (destination.value > origin.value) {
                    if (!this.isContinuedBend && origin.value > 0) {
                        this.bendType = BendType.PrebendBend;
                    } else {
                        this.bendType = BendType.Bend;
                    }
                } else if (destination.value < origin.value) {
                    // origin must be > 0 otherwise it's no release, we cannot bend negative
                    if (this.isContinuedBend) {
                        this.bendType = BendType.Release;
                    } else {
                        this.bendType = BendType.PrebendRelease;
                    }
                } else {
                    if (origin.value > 0 && !this.isContinuedBend) {
                        this.bendType = BendType.Prebend;
                    } else {
                        this.bendType = BendType.Hold;
                    }
                }
            }
        } else if (this.hasBend) {
            const count = points!.length;
            const value = points![count - 1].value;
            if (this.bendType === BendType.BendRelease && count < 3) {
                const origin = count > 1 ? Math.min(points![0].value, value) : 0;
                this.bendPoints = null;
                this.maxBendPoint = null;
                this.addBendPoint(new BendPoint(0, origin));
                this.addBendPoint(new BendPoint((BendPoint.MaxPosition / 2) | 0, Math.max(points![0].value, value)));
                this.addBendPoint(new BendPoint(BendPoint.MaxPosition, origin));
            } else if (count === 1) {
                this.addBendPoint(new BendPoint(BendPoint.MaxPosition, value));
            }
        }

        // initial bend pitch offsets and forced accidentals don't play well together
        // we reset it
        if (this.initialBendValue > 0) {
            this.accidentalMode = NoteAccidentalMode.Default;
        }
    }

    private static readonly _maxOffsetForSameLineSearch: number = 3;

    public static nextNoteOnSameLine(note: Note): Note | null {
        let nextBeat: Beat | null = note.beat.nextBeat;
        // keep searching in same bar
        while (nextBeat && nextBeat.voice.bar.index <= note.beat.voice.bar.index + Note._maxOffsetForSameLineSearch) {
            const noteOnString: Note | null = nextBeat.getNoteOnString(note.string);
            if (noteOnString) {
                return noteOnString;
            }
            nextBeat = nextBeat.nextBeat;
        }
        return null;
    }

    /**
     * The destination a hammer-on or pull-off of the note has without explicit destination: the note on the same
     * string on the next beat of the voice, or else the nearest left-hand tapped note on that beat with no other note
     * between it and the string of the origin. In {@link NotationMode.SongBook} the search continues on the following
     * beats (up to three bars ahead) until a beat has such a note.
     * @param settings The settings the score is finished with, they define the notation mode.
     */
    public static findHammerPullDestination(note: Note, settings: Settings | null = null): Note | null {
        const searchLaterBeats = !!settings && settings.notation.notationMode === NotationMode.SongBook;
        let nextBeat: Beat | null = note.beat.nextBeat;
        while (nextBeat && nextBeat.voice.bar.index <= note.beat.voice.bar.index + Note._maxOffsetForSameLineSearch) {
            let noteOnString: Note | null = nextBeat.getNoteOnString(note.string);
            if (noteOnString) {
                return noteOnString;
            }

            // search toward lower strings, then toward higher strings
            for (let str = note.string; str > 0; str--) {
                noteOnString = nextBeat.getNoteOnString(str);
                if (noteOnString) {
                    if (noteOnString.isLeftHandTapped) {
                        return noteOnString;
                    }
                    break;
                }
            }
            for (let str = note.string; str <= note.beat.voice.bar.staff.tuning.length; str++) {
                noteOnString = nextBeat.getNoteOnString(str);
                if (noteOnString) {
                    if (noteOnString.isLeftHandTapped) {
                        return noteOnString;
                    }
                    break;
                }
            }

            if (!searchLaterBeats) {
                return null;
            }
            nextBeat = nextBeat.nextBeat;
        }
        return null;
    }

    /**
     * Whether a hammer-on or pull-off can lead from the origin to the destination: to a note on the same string or to
     * a left-hand tapped note. Notes without string (e.g. on staves without tablature) can always be linked.
     * @internal
     */
    public static canHammerPullTo(origin: Note, destination: Note): boolean {
        return (
            !origin.isStringed ||
            !destination.isStringed ||
            origin.string === destination.string ||
            destination.isLeftHandTapped
        );
    }

    /**
     * The target a legato or shift slide of the note has without explicit target: the note on the same string on
     * the next beat of the voice.
     * @internal
     */
    public static findSlideTarget(note: Note): Note | null {
        const nextBeat: Beat | null = note.beat.nextBeat;
        return nextBeat ? nextBeat.getNoteOnString(note.string) : null;
    }

    public static findTieOrigin(note: Note): Note | null {
        let previousBeat: Beat | null = note.beat.findPreviousBeat();
        // keep searching in same bar
        while (
            previousBeat &&
            previousBeat.voice.bar.index >= note.beat.voice.bar.index - Note._maxOffsetForSameLineSearch
        ) {
            if (note.isStringed) {
                const noteOnString: Note | null = previousBeat.getNoteOnString(note.string);
                if (noteOnString) {
                    return noteOnString;
                }
            } else {
                if (Number.isNaN(note.octave) && Number.isNaN(note.tone)) {
                    // if the note has no value (e.g. alphaTex dash tie), we try to find a matching
                    // note on the previous beat by index.
                    if (note.index < previousBeat.notes.length) {
                        return previousBeat.notes[note.index];
                    }
                } else {
                    const noteWithValue: Note | null = previousBeat.getNoteWithRealValue(note.realValue);
                    if (noteWithValue) {
                        return noteWithValue;
                    }
                }
            }
            previousBeat = previousBeat.findPreviousBeat();
        }
        return null;
    }

    private static _linkLookupKey = 'NoteLinkLookup';

    /**
     * The origin note with the given link number. Origins in earlier voices and bars are registered already, an origin
     * in a later voice of the same bar (e.g. a tie from another voice) is not chained yet.
     */
    private _linkedNote(linkLookup: Map<number, Note>, link: number): Note | null {
        if (!linkLookup.has(link)) {
            for (const voice of this.beat.voice.bar.voices) {
                for (const beat of voice.beats) {
                    for (const note of beat.notes) {
                        if (note._linkBag !== null && note._linkBag.link === link) {
                            linkLookup.set(link, note);
                        }
                    }
                }
            }
        }
        return linkLookup.has(link) ? linkLookup.get(link)! : null;
    }

    /**
     * The note with the given link number in the bar of the given note or a later bar of its staff.
     */
    private static _laterLinkedNote(note: Note, link: number): Note | null {
        const staff = note.beat.voice.bar.staff;
        for (let i = note.beat.voice.bar.index; i < staff.bars.length; i++) {
            for (const voice of staff.bars[i].voices) {
                for (const beat of voice.beats) {
                    for (const n of beat.notes) {
                        if (n._linkBag !== null && n._linkBag.link === link) {
                            return n;
                        }
                    }
                }
            }
        }
        return null;
    }

    /**
     * Removes the tie, slur, slide and hammer-on/pull-off links between this note and other notes, on both sides.
     * @internal
     */
    public unlink(): void {
        if (this.tieOrigin !== null) {
            this.tieOrigin.tieDestination = null;
            this.tieOrigin = null;
        }
        if (this.tieDestination !== null) {
            this.tieDestination.tieOrigin = null;
            this.tieDestination = null;
        }
        if (this.slurOrigin !== null) {
            this.slurOrigin.slurDestination = null;
            this.slurOrigin = null;
        }
        if (this.slurDestination !== null) {
            this.slurDestination.slurOrigin = null;
            this.slurDestination = null;
        }
        if (this.slideOrigin !== null) {
            this.slideOrigin.slideTarget = null;
            this.slideOrigin = null;
        }
        if (this.slideTarget !== null) {
            this.slideTarget.slideOrigin = null;
            this.slideTarget = null;
        }
        if (this.hammerPullOrigin !== null) {
            this.hammerPullOrigin.hammerPullDestination = null;
            this.hammerPullOrigin = null;
        }
        if (this.hammerPullDestination !== null) {
            this.hammerPullDestination.hammerPullOrigin = null;
            this.hammerPullDestination = null;
        }
    }

    private _linkBag: NoteLinkBag | null = null;
    public chain(sharedDataBag: Map<string, unknown> | null = null) {
        // mainly for backwards compat in case we reach this code from somewhere outside.
        if (sharedDataBag === null) {
            return;
        }

        // if we have some link numbers from a serialization flow,
        // we need to lookup/register the notes correctly
        const links = this._linkBag;
        if (links !== null) {
            // get or create lookup
            let linkLookup: Map<number, Note>;
            if (sharedDataBag.has(Note._linkLookupKey)) {
                linkLookup = sharedDataBag.get(Note._linkLookupKey) as Map<number, Note>;
            } else {
                linkLookup = new Map<number, Note>();
                sharedDataBag.set(Note._linkLookupKey, linkLookup);
            }
            linkLookup.set(links.link, this);

            // the destinations of hammer-ons and slides are needed when the origin is finished, which can be before
            // the destination is chained (e.g. in a later bar)
            if (links.hammerPullDestinationLink !== -1 && !this.hammerPullDestination) {
                this.hammerPullDestination = Note._laterLinkedNote(this, links.hammerPullDestinationLink);
            }
            if (links.slideTargetLink !== -1 && !this.slideTarget) {
                this.slideTarget = Note._laterLinkedNote(this, links.slideTargetLink);
            }

            // on any effect destination, lookup the origin
            if (links.hammerPullOriginLink !== -1) {
                this.hammerPullOrigin = this._linkedNote(linkLookup, links.hammerPullOriginLink);
                if (this.hammerPullOrigin !== null) {
                    this.hammerPullOrigin.hammerPullDestination = this;
                }
            }
            if (links.tieOriginLink !== -1) {
                this.tieOrigin = this._linkedNote(linkLookup, links.tieOriginLink);
                if (this.tieOrigin !== null) {
                    this.tieOrigin.tieDestination = this;
                }
            }
            if (links.slurOriginLink !== -1) {
                this.slurOrigin = this._linkedNote(linkLookup, links.slurOriginLink);
                if (this.slurOrigin !== null) {
                    this.slurOrigin.slurDestination = this;
                }
            }
            // the destination of a slur on an earlier staff or bar is chained before its origin
            if (links.slurDestinationLink !== -1 && linkLookup.has(links.slurDestinationLink)) {
                const destination = linkLookup.get(links.slurDestinationLink)!;
                if (destination.slurOrigin === null) {
                    destination.slurOrigin = this;
                    destination.isSlurDestination = true;
                    this.slurDestination = destination;
                }
            }
            if (links.slideOriginLink !== -1) {
                this.slideOrigin = this._linkedNote(linkLookup, links.slideOriginLink);
                if (this.slideOrigin !== null) {
                    this.slideOrigin.slideTarget = this;
                }
            }

            this._linkBag = null; // not needed anymore
        } else {
            // no tie destination at all?
            if (!this.isTieDestination && this.tieOrigin === null) {
                return;
            }

            const tieOrigin = this.tieOrigin ?? Note.findTieOrigin(this);
            if (!tieOrigin) {
                this.isTieDestination = false;
            } else {
                tieOrigin.tieDestination = this;
                this.tieOrigin = tieOrigin;
                this.fret = tieOrigin.fret;
                this.octave = tieOrigin.octave;
                this.tone = tieOrigin.tone;
                this.bendOrigin = tieOrigin.hasBend ? tieOrigin : null;
            }
        }
    }

    /**
     * @internal
     */
    public toJson(w: IObjectWriter) {
        if (
            this.tieDestination === null &&
            this.tieOrigin === null &&
            this.slurDestination === null &&
            this.slurOrigin === null &&
            this.hammerPullOrigin === null &&
            this.hammerPullDestination === null &&
            this.slideTarget === null &&
            this.slideOrigin === null
        ) {
            return;
        }
        Note._writeLink(w, 'link', this);
        Note._writeLink(w, 'tiedestinationlink', this.tieDestination);
        Note._writeLink(w, 'tieoriginlink', this.tieOrigin);
        Note._writeLink(w, 'slurdestinationlink', this.slurDestination);
        Note._writeLink(w, 'sluroriginlink', this.slurOrigin);
        Note._writeLink(w, 'hammerpulloriginlink', this.hammerPullOrigin);
        Note._writeLink(w, 'hammerpulldestinationlink', this.hammerPullDestination);
        Note._writeLink(w, 'slidetargetlink', this.slideTarget);
        Note._writeLink(w, 'slideoriginlink', this.slideOrigin);
    }

    private static _writeLink(w: IObjectWriter, key: string, note: Note | null) {
        if (note !== null) {
            w.prop(key);
            w.writeNumber(w.noteLinkNumbers.numberOf(note));
        }
    }

    /**
     * @internal
     */
    public afterFromJson() {
        // 1.8 and earlier write all of these with -1 for unset values, later versions omit unset values,
        // which are read as NaN
        if (
            Number.isNaN(this.fret) ||
            Number.isNaN(this.string) ||
            Number.isNaN(this.octave) ||
            Number.isNaN(this.tone) ||
            Number.isNaN(this.percussionArticulation)
        ) {
            return;
        }

        if (this.string === -1) {
            this.string = Number.NaN;
            if (this.fret === -1) {
                this.fret = Number.NaN;
            }
        }
        if (this.octave === -1) {
            this.octave = Number.NaN;
        }
        if (this.tone === -1) {
            this.tone = Number.NaN;
        }
        if (this.percussionArticulation === -1) {
            this.percussionArticulation = Number.NaN;
        }
    }

    /**
     * @internal
     */
    public setProperty(property: string, r: IObjectReader): boolean {
        switch (property) {
            case 'link':
                this._links().link = r.readNumber();
                return true;
            case 'tiedestinationlink':
                this._links().tieDestinationLink = r.readNumber();
                return true;
            case 'tieoriginlink':
                this._links().tieOriginLink = r.readNumber();
                return true;
            case 'slurdestinationlink':
                this._links().slurDestinationLink = r.readNumber();
                return true;
            case 'sluroriginlink':
                this._links().slurOriginLink = r.readNumber();
                return true;
            case 'hammerpulloriginlink':
                this._links().hammerPullOriginLink = r.readNumber();
                return true;
            case 'hammerpulldestinationlink':
                this._links().hammerPullDestinationLink = r.readNumber();
                return true;
            case 'slidetargetlink':
                this._links().slideTargetLink = r.readNumber();
                return true;
            case 'slideoriginlink':
                this._links().slideOriginLink = r.readNumber();
                return true;
        }
        return false;
    }

    private _links(): NoteLinkBag {
        if (this._linkBag === null) {
            this._linkBag = new NoteLinkBag();
        }
        return this._linkBag!;
    }
}

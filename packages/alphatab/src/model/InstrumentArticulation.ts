import { Duration } from '@coderline/alphatab/model/Duration';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';

/**
 * This public enum lists all base line modes
 * @public
 */
export enum TechniqueSymbolPlacement {
    /**
     * Symbol is shown above
     */
    Above = 0,
    /**
     * Symbol is shown inside.
     */
    Inside = 1,
    /**
     * Symbol is shown below.
     */
    Below = 2,
    /**
     * Symbol is shown outside.
     */
    Outside = 3
}

/**
 * Describes an instrument articulation which is used for percussions.
 * @cloneable
 * @json
 * @json_strict
 * @public
 */
export class InstrumentArticulation {
    /**
     * An internal ID to identify this articulation for purposes like
     * mapping during exports.The exact meaning of the ID is not defined and dependes on the
     * importer source.
     */
    public id: number = 0;

    /**
     * A unique id for this articulation.
     */
    public get uniqueId() {
        return `${this.elementType}.${this.id}`;
    }

    /**
     * Gets or sets the type of the element for which this articulation is for.
     */
    public elementType: string;

    /**
     * The line the note head should be shown for standard notation.
     *
     * @remarks
     * This value is a bit special and its semantics are adopted from Guitar Pro:
     * Staff lines are actually "steps" including lines and spaces on the staff.
     * 0 means the note is on the top line of the staff, 1 is the space below it, and from there its counting downwards.
     * Negative values are above the staff.
     */
    public staffLine: number;
    /**
     * Gets or sets the note head to display by default.
     */
    public noteHeadDefault: MusicFontSymbol;
    /**
     * Gets or sets the note head to display for half duration notes.
     */
    public noteHeadHalf: MusicFontSymbol;
    /**
     * Gets or sets the note head to display for whole duration notes.
     */
    public noteHeadWhole: MusicFontSymbol;
    /**
     * Gets or sets which additional technique symbol should be placed for the note head.
     */
    public techniqueSymbol: MusicFontSymbol;
    /**
     * Gets or sets where the technique symbol should be placed.
     */
    public techniqueSymbolPlacement: TechniqueSymbolPlacement;

    /**
     * Gets or sets which midi key to use when playing the note.
     */
    public outputMidiNumber: number;

    /**
     * Gets or sets the display name of this articulation, like "Snare (side stick)".
     * @remarks
     * Importers keep the name the file gives: the articulation name of Guitar Pro files and the instrument
     * name of unpitched MusicXML instruments. The articulations of the default drum kit
     * carry the names Guitar Pro shows for them. Empty when the source has no name.
     *
     * Several articulations can share a name, like the two kick drums of the default kit. alphaTex identifies
     * articulations by its own identifiers, which number repeated names.
     * @since 1.10.0
     */
    public name: string = '';

    public constructor(
        elementType: string = '',
        staffLine: number = 0,
        outputMidiNumber: number = 0,
        noteHeadDefault: MusicFontSymbol = MusicFontSymbol.None,
        noteHeadHalf: MusicFontSymbol = MusicFontSymbol.None,
        noteHeadWhole: MusicFontSymbol = MusicFontSymbol.None,
        techniqueSymbol: MusicFontSymbol = MusicFontSymbol.None,
        techniqueSymbolPlacement: TechniqueSymbolPlacement = TechniqueSymbolPlacement.Inside,
        id: number = 0
    ) {
        this.id = id;
        this.elementType = elementType;
        this.outputMidiNumber = outputMidiNumber;
        this.staffLine = staffLine;
        this.noteHeadDefault = noteHeadDefault;
        this.noteHeadHalf = noteHeadHalf !== MusicFontSymbol.None ? noteHeadHalf : noteHeadDefault;
        this.noteHeadWhole = noteHeadWhole !== MusicFontSymbol.None ? noteHeadWhole : noteHeadDefault;
        this.techniqueSymbol = techniqueSymbol;
        this.techniqueSymbolPlacement = techniqueSymbolPlacement;
    }

    // avoiding breaking change
    /**
     * @internal
     */
    public static create(
        id: number = 0,
        elementType: string = '',
        name: string = '',
        staffLine: number = 0,
        outputMidiNumber: number = 0,
        noteHeadDefault: MusicFontSymbol = MusicFontSymbol.None,
        noteHeadHalf: MusicFontSymbol = MusicFontSymbol.None,
        noteHeadWhole: MusicFontSymbol = MusicFontSymbol.None,
        techniqueSymbol: MusicFontSymbol = MusicFontSymbol.None,
        techniqueSymbolPlacement: TechniqueSymbolPlacement = TechniqueSymbolPlacement.Inside
    ) {
        const articulation = new InstrumentArticulation(
            elementType,
            staffLine,
            outputMidiNumber,
            noteHeadDefault,
            noteHeadHalf,
            noteHeadWhole,
            techniqueSymbol,
            techniqueSymbolPlacement,
            id
        );
        articulation.name = name;
        return articulation;
    }

    public getSymbol(duration: Duration): MusicFontSymbol {
        switch (duration) {
            case Duration.Whole:
                return this.noteHeadWhole;
            case Duration.Half:
                return this.noteHeadHalf;
            default:
                return this.noteHeadDefault;
        }
    }
}

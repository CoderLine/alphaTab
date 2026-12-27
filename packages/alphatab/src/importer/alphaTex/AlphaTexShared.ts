import type {
    AlphaTexAstNode,
    AlphaTexPropertyNode,
    AlphaTexAstNodeLocation,
    AlphaTexBarNode,
    AlphaTexNoteNode
} from '@coderline/alphatab/importer/alphaTex/AlphaTexAst';
import type { AlphaTexParseMode } from '@coderline/alphatab/importer/alphaTex/AlphaTexParser';
import type { FlatSyncPoint } from '@coderline/alphatab/model/Automation';
import type { SustainPedalMarker } from '@coderline/alphatab/model/Bar';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import type { Lyrics } from '@coderline/alphatab/model/Lyrics';
import type { Note } from '@coderline/alphatab/model/Note';
import type { Score } from '@coderline/alphatab/model/Score';
import type { Staff } from '@coderline/alphatab/model/Staff';
import type { Track } from '@coderline/alphatab/model/Track';
import type { Voice } from '@coderline/alphatab/model/Voice';

/**
 * The different severity levels for diagnostics parsing alphaTex.
 * @public
 */
export enum AlphaTexDiagnosticsSeverity {
    Hint = 0,
    Warning = 1,
    Error = 2
}

/**
 * A diagnostics message for the alphaTex parser.
 * @record
 * @public
 */
export interface AlphaTexDiagnostic {
    /**
     * The severity of the diagnostic.
     */
    severity: AlphaTexDiagnosticsSeverity;

    /**
     * The start location to which the diagnostic message belongs.
     */
    start?: AlphaTexAstNodeLocation;

    /**
     * The end location to which the diagnostic message belongs.
     */
    end?: AlphaTexAstNodeLocation;

    /**
     * A technical code describing the diagnostic message.
     */
    code: AlphaTexDiagnosticCode;

    /**
     * The textual message for the diagnostic.
     */
    message: string;
}

/**
 * @public
 */
export enum AlphaTexDiagnosticCode {
    // 000 - 99 Lexer Errors
    // 100 - 199 Lexer Warnings
    // 200 - 299 Parser Errors
    // 300 - 399 Parser Warnings
    // 400 - 499 Parser Hints

    /**
     * Unexpected character at comment start, expected '//' or '/*' but found '/%s'.
     */
    AT001 = 1,

    /**
     * Missing identifier after meta data start.
     */
    AT002 = 2,

    /**
     * Unexpected end of file. Need 4 hex characters on a \uXXXX escape sequence.
     */
    AT003 = 3,

    /**
     * Invalid unicode value. Need 4 hex characters on a \uXXXX escape sequence.
     */
    AT004 = 4,

    /**
     * Unsupported escape sequence. Expected '\n', '\r', '\t', or '\uXXXX' but found '\%s'.
     */
    AT005 = 5,

    /**
     * Unexpected end of file. String not closed.
     */
    AT006 = 6,

    /**
     * Missing beat multiplier value after '*'.
     */
    AT200 = 200,

    /**
     * Missing duration value after ':'.
     */
    AT201 = 201,

    /**
     * Unexpected '%s' token. Expected one of following: %s
     */
    AT202 = 202,

    /**
     * Unexpected end of file.
     */
    AT203 = 203,

    /**
     * Unrecognized metadata '%s'.
     */
    AT204 = 204,

    /**
     * Unrecognized property '%s'.
     */
    AT205 = 205,

    /**
     * Unexpected end of file. Group not closed.
     */
    AT206 = 206,

    /**
     * Missing string for fretted note.
     */
    AT207 = 207,

    /**
     * Note string is out of range. Available range: 1-%s
     */
    AT208 = 208,

    /**
     * Unexpected %s arguments '%s', Signature: %s
     */
    AT209 = 209,

    /**
     * Missing arguments. Expected following arguments: %s
     */
    AT210 = 210,

    /**
     * Value is out of valid range. Allowed range: %s, Actual Value: %s
     */
    AT211 = 211,

    /**
     * Unrecognized property '%s', expected one of %s
     */
    AT212 = 212,

    /**
     * Invalid format for color
     */
    AT213 = 213,

    /**
     * The '%s' effect needs %s arguments per item. With %s points, %s arguments are needed, only %s arguments found.
     */
    AT214 = 214,

    /**
     * Cannot use pitched note value '%s' on %s staff, please specify notes using the 'fret.string' syntax.
     */
    AT215 = 215,

    /**
     * Cannot use pitched note value '%s' on percussion staff, please specify percussion articulations with numbers or names.
     */
    AT216 = 216,

    /**
     * Unrecognized note value '%s'.
     */
    AT217 = 217,

    /**
     * Wrong note kind '%s' for staff with note kind '%s'. Do not mix incompatible staves and notes.
     */
    AT218 = 218,

    /**
     * Error parsing arguments: no overload matched arguments %s. Signatures: %s
     */
    AT219 = 219,

    /**
     * Error parsing arguments: unexpected additional arguments. Signatures: %s
     */
    AT220 = 220,

    /**
     * A string number can only be specified on pitched notes, use the 'fret.string' syntax to specify the string of fretted notes.
     * @since 1.9.0
     */
    AT221 = 221,

    /**
     * A hammer-on, pull-off or slide link ID (a quoted string, e.g. `h "a"`) needs exactly two notes that the effect can connect.
     * @since 1.10.0
     */
    AT222 = 222,

    /**
     * Expected no arguments, but found some.
     */
    AT300 = 300,

    /**
     * Metadata arguments should be wrapped into parenthesis.
     */
    AT301 = 301,

    /**
     * Metadata arguments should be placed before metadata properties.
     */
    AT302 = 302,

    /**
     * Property arguments should be wrapped into parenthesis.
     */
    AT303 = 303,

    /**
     * The beat multiplier should be specified after the beat effects.
     */
    AT304 = 304,

    /**
     * This value should be rather specified via the properties.
     */
    AT305 = 305,

    /**
     * This staff metadata tag should be specified as staff property.
     */
    AT306 = 306,

    /**
     * The staff display property is not supported by the staff type, the value has no effect.
     * @since 1.9.0
     */
    AT307 = 307,

    /**
     * The direction of a slur is given on its start, a direction on the end has no effect.
     * @since 1.10.0
     */
    AT308 = 308,

    /**
     * The dots separating score metadata, score contents and the sync points can be removed.
     */
    AT400 = 400
}

/**
 * @public
 */
export class AlphaTexDiagnosticBag implements Iterable<AlphaTexDiagnostic> {
    private _hasErrors = false;
    public readonly items: AlphaTexDiagnostic[] = [];

    public get errors(): AlphaTexDiagnostic[] {
        return this.items.filter(i => i.severity === AlphaTexDiagnosticsSeverity.Error);
    }

    public get hasErrors() {
        return this._hasErrors;
    }

    public push(diagnostic: AlphaTexDiagnostic) {
        this.items.push(diagnostic);
        if (diagnostic.severity === AlphaTexDiagnosticsSeverity.Error) {
            this._hasErrors = true;
        }
    }

    [Symbol.iterator](): Iterator<AlphaTexDiagnostic> {
        return this.items[Symbol.iterator]();
    }
}

/**
 * @public
 */
export enum AlphaTexAccidentalMode {
    Auto = 0,
    Explicit = 1
}

/**
 * @public
 */
export enum AlphaTexVoiceMode {
    StaffWise = 0,
    BarWise = 1
}

/**
 * The staff types selected by the alphaTex staff display tags (`\defaultStaffDisplay`, `\staffDisplay`, `\barDisplay`).
 * @since 1.9.0
 * @public
 */
export enum AlphaTexStaffType {
    /** Standard notation */
    Score = 0,
    /** Guitar tablature */
    Tabs = 1,
    /** Slash notation */
    Slash = 2,
    /** Numbered notation (Jianpu) */
    Numbered = 3
}

/**
 * @public
 */
export interface IAlphaTexImporterState {
    score: Score;
    accidentalMode: AlphaTexAccidentalMode;
    voiceMode: AlphaTexVoiceMode;
    currentDynamics: DynamicValue;
    currentTupletNumerator: number;
    currentTupletDenominator: number;
    readonly syncPoints: FlatSyncPoint[];
    readonly slurs: Map<string, Note>;
    readonly percussionArticulationNames: Map<string, string>;
    /**
     * @deprecated `\lyrics` adds its verse to `Staff.lyrics` of the staff where it is written. Verses in this map
     * are still set on the first staff of the track with the given index.
     */
    readonly lyrics: Map<number, Lyrics[]>;
    /**
     * The syllables set through the beat property `lyrics`, applied when the score is finished: syllable `i` is
     * set on verse `i` of the staff and voice of the beat.
     * @since 1.10.0
     */
    readonly beatLyrics: Map<Beat, Lyrics>;
    readonly staffHasExplicitDisplayTransposition: Set<Staff>;
    readonly staffHasExplicitTuning: Set<Staff>;
    readonly staffTuningApplied: Set<Staff>;
    readonly sustainPedalToBeat: Map<SustainPedalMarker, Beat>;
    /**
     * The syntax node each beat was imported from, filled only when `recordSourceNodes` is enabled on the importer.
     * @remarks
     * A beat maps to its `AlphaTexBeatNode`. Beats repeated with a multiplier like `C4 * 4` map to the node they
     * repeat. The placeholder beat of a bar without beats in the first voice maps to the `AlphaTexBarNode` of the
     * bar. Beats alphaTab adds for bars the source does not contain have no entry.
     * @since 1.10.0
     */
    readonly beatNodes?: Map<Beat, AlphaTexAstNode>;
    /**
     * The syntax node each note was imported from, filled only when `recordSourceNodes` is enabled on the importer.
     * Notes of repeated beats map to the node of the note they repeat.
     * @since 1.10.0
     */
    readonly noteNodes?: Map<Note, AlphaTexNoteNode>;
    /**
     * The bar node each voice got its content from, filled only when `recordSourceNodes` is enabled on the importer.
     * @remarks
     * Every bar written in the source fills one voice of a bar: the first voice, or the voice started with `\voice`.
     * Voices alphaTab adds without content from the source have no entry. A later voice written without beats has an
     * entry, but is only part of the score if a voice after it has content in this bar.
     * @since 1.10.0
     */
    readonly voiceNodes?: Map<Voice, AlphaTexBarNode>;
    /**
     * The notes of the current staff with a hammer-on, pull-off or slide property naming a link ID (e.g. `h "a"`), in
     * source order. They are linked when the staff is complete.
     * @since 1.10.0
     */
    readonly noteLinks: AlphaTexNoteLink[];
}

/**
 * A note property naming a hammer-on, pull-off or slide link ID (e.g. `h "a"`).
 * @since 1.10.0
 * @public
 * @record
 */
export interface AlphaTexNoteLink {
    /**
     * The note with the property.
     */
    note: Note;
    /**
     * The property naming the link ID.
     */
    property: AlphaTexPropertyNode;
}

/**
 * Lists the note kinds we can detect
 * @public
 */
export enum AlphaTexStaffNoteKind {
    Pitched = 0,
    Fretted = 1,
    Articulation = 2
}

/**
 * @public
 */
export interface IAlphaTexImporter {
    readonly state: IAlphaTexImporterState;
    readonly parseMode: AlphaTexParseMode;

    applyStaffNoteKind(staff: Staff, staffNoteKind: AlphaTexStaffNoteKind): void;
    startNewVoice(): void;
    startNewTrack(): Track;
    startNewStaff(): Staff;
    addSemanticDiagnostic(diagnostic: AlphaTexDiagnostic): void;
}

/**
 * Defines how the arguments of the meta data tag is parsed.
 * @public
 */
export enum ArgumentListParseTypesMode {
    /**
     * Indicates that the parameter of the given types is required.
     * If the token matches, it is added to the value list.
     * If the token does not match, an error diagnostic is added and parsing is stopped.
     */
    Required = 0,
    /**
     * Indicates that the parameter of the given types is optional.
     * If the token matches, it is added to the value list.
     * If the token does not match, the value list completes and parsing continues.
     */
    Optional = 1,
    /**
     * Same as {@link Required} but the next argument is interpreted as a float.
     */
    RequiredAsFloat = 2,
    /**
     * Same as {@link Optional} but the next argument is interpreted as a float.
     */
    OptionalAsFloat = 3,
    /**
     * Indicates that multiple arguments of the same types should be parsed as a list
     * Think: rest-parameter that allows parameters to follow if the type doesn't match anymore.
     * If the token is a open parenthesis, it starts reading the specified types as value list. If an unexpected item is
     * encountered an error diagnostic is added.
     * If the token matches the expected type, a single value is read.
     * If the token is any other type, an error diagnostic is added and parsing is stopped.
     */
    RequiredAsValueList = 4,

    /**
     * Indicates that multiple parameters of the same types should be parsed. (this is mainly for backwards compatibility with older alphaTex files)
     * If the token matches, it is added to the value list. Parsing stays on the current type.
     * If the token does not match, the value list completes and parsing continues.
     */
    ValueListWithoutParenthesis = 5
}

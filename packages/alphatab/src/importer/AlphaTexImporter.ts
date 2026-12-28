import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { BeatCloner } from '@coderline/alphatab/generated/model/BeatCloner';
import { AlphaTex1LanguageHandler } from '@coderline/alphatab/importer/alphaTex/AlphaTex1LanguageHandler';
import {
    type AlphaTexAstNode,
    type AlphaTexBarNode,
    type AlphaTexBeatDurationChangeNode,
    type AlphaTexBeatNode,
    type AlphaTexMetaDataNode,
    AlphaTexNodeType,
    type AlphaTexNoteNode,
    type AlphaTexNumberLiteral,
    type AlphaTexPropertiesNode,
    type AlphaTexPropertyNode,
    type AlphaTexScoreNode,
    type AlphaTexTextNode
} from '@coderline/alphatab/importer/alphaTex/AlphaTexAst';
import { type AlphaTexParseMode, AlphaTexParser } from '@coderline/alphatab/importer/alphaTex/AlphaTexParser';
import {
    AlphaTexAccidentalMode,
    type AlphaTexDiagnostic,
    AlphaTexDiagnosticBag,
    type AlphaTexNoteLink,
    AlphaTexDiagnosticCode,
    AlphaTexDiagnosticsSeverity,
    AlphaTexStaffNoteKind,
    AlphaTexVoiceMode,
    type IAlphaTexImporter,
    type IAlphaTexImporterState
} from '@coderline/alphatab/importer/alphaTex/AlphaTexShared';
import {
    ApplyNodeResult,
    ApplyStructuralMetaDataResult,
    type IAlphaTexLanguageImportHandler
} from '@coderline/alphatab/importer/alphaTex/IAlphaTexLanguageImportHandler';
import { ScoreImporter } from '@coderline/alphatab/importer/ScoreImporter';
import { UnsupportedFormatError } from '@coderline/alphatab/importer/UnsupportedFormatError';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { Logger } from '@coderline/alphatab/Logger';
import { Automation, type FlatSyncPoint } from '@coderline/alphatab/model/Automation';
import { Bar, type SustainPedalMarker } from '@coderline/alphatab/model/Bar';
import { Beat } from '@coderline/alphatab/model/Beat';
import { Clef } from '@coderline/alphatab/model/Clef';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import type { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { MasterBar } from '@coderline/alphatab/model/MasterBar';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { Note } from '@coderline/alphatab/model/Note';
import { NoteAccidentalMode } from '@coderline/alphatab/model/NoteAccidentalMode';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { Score } from '@coderline/alphatab/model/Score';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import type { Staff } from '@coderline/alphatab/model/Staff';
import { Track } from '@coderline/alphatab/model/Track';
import { Tuning } from '@coderline/alphatab/model/Tuning';
import { Voice } from '@coderline/alphatab/model/Voice';
import type { Settings } from '@coderline/alphatab/Settings';
import { Lazy } from '@coderline/alphatab/util/Lazy';

/**
 * @public
 */
export class AlphaTexErrorWithDiagnostics extends AlphaTabError {
    public lexerDiagnostics?: AlphaTexDiagnosticBag;
    public parserDiagnostics?: AlphaTexDiagnosticBag;
    public semanticDiagnostics?: AlphaTexDiagnosticBag;

    public *iterateDiagnostics() {
        if (this.lexerDiagnostics) {
            for (const d of this.lexerDiagnostics.items) {
                yield d;
            }
        }
        if (this.parserDiagnostics) {
            for (const d of this.parserDiagnostics.items) {
                yield d;
            }
        }
        if (this.semanticDiagnostics) {
            for (const d of this.semanticDiagnostics.items) {
                yield d;
            }
        }
    }

    public constructor(
        message: string,
        lexerDiagnostics?: AlphaTexDiagnosticBag,
        parserDiagnostics?: AlphaTexDiagnosticBag,
        semanticDiagnostics?: AlphaTexDiagnosticBag
    ) {
        super(AlphaTabErrorType.AlphaTex, message);
        this.lexerDiagnostics = lexerDiagnostics;
        this.parserDiagnostics = parserDiagnostics;
        this.semanticDiagnostics = semanticDiagnostics;
    }

    public override toString(): string {
        return [
            this.message!,
            'lexer diagnostics:',
            AlphaTexErrorWithDiagnostics._diagnosticsToString(this.lexerDiagnostics, '  '),
            'parser diagnostics:',
            AlphaTexErrorWithDiagnostics._diagnosticsToString(this.parserDiagnostics, '  '),
            'semantic diagnostics:',
            AlphaTexErrorWithDiagnostics._diagnosticsToString(this.semanticDiagnostics, '  ')
        ].join('\n');
    }

    private static _diagnosticsToString(semanticDiagnostics: AlphaTexDiagnosticBag | undefined, indent: string) {
        if (!semanticDiagnostics) {
            return `${indent}none`;
        }

        return semanticDiagnostics.items
            .map(
                d =>
                    `${indent}${AlphaTexDiagnosticsSeverity[d.severity]} AT${(d.code as number).toString().padStart(3, '0')}${AlphaTexErrorWithDiagnostics._locationToString(d)}: ${d.message}`
            )
            .join('\n');
    }

    private static _locationToString(d: AlphaTexDiagnostic): string {
        let s = '';
        if (d.start) {
            s += `(${d.start.line},${d.start.col})`;
        }
        if (d.end) {
            if (s.length > 0) {
                s += '->';
            }
            s += `(${d.end.line},${d.end.col})`;
        }
        return s;
    }
}

/**
 * @internal
 */
class AlphaTexImportState implements IAlphaTexImporterState {
    public trackChannel: number = 0;
    public score!: Score;
    public currentTrack?: Track;
    public currentStaff?: Staff;
    public barIndex: number = 0;
    public voiceIndex: number = 0;
    /** The number of bars up to the last one with a written beat, at least 1. */
    public writtenBarCount: number = 1;
    public ignoredInitialVoice = false;
    public ignoredInitialStaff = false;
    public ignoredInitialTrack = false;
    public currentDuration = Duration.Quarter;
    public hasGraceDuration = false;
    public articulationUniqueIdToIndex = new Map<string, number>();

    public hasAnyProperData = false;

    public readonly percussionArticulationNames = new Map<string, string>();

    public readonly slurs = new Map<string, Note>();
    public readonly noteLinks: AlphaTexNoteLink[] = [];
    public readonly lyrics = new Map<number, Lyrics[]>();
    public readonly beatLyrics = new Map<Beat, Lyrics>();
    public readonly sustainPedalToBeat = new Map<SustainPedalMarker, Beat>();
    public readonly staffTuningApplied = new Set<Staff>();
    public readonly staffNoteKind = new Map<Staff, AlphaTexStaffNoteKind>();
    public readonly staffHasExplicitTuning = new Set<Staff>();
    public readonly staffHasExplicitDisplayTransposition = new Set<Staff>();
    public readonly staffDisplayTranspositionApplied = new Set<Staff>();
    public readonly staffInitialClef = new Map<Staff, Clef>();
    public readonly syncPoints: FlatSyncPoint[] = [];

    public currentDynamics = DynamicValue.F;
    /**
     * The last dynamics written in the voices of the staff. They differ from {@link shownDynamics} until the marking
     * reaches a note.
     */
    public readonly writtenDynamics = new Map<number, DynamicValue>();
    public readonly shownDynamics = new Map<number, DynamicValue>();
    public accidentalMode = AlphaTexAccidentalMode.Explicit;
    public voiceMode = AlphaTexVoiceMode.StaffWise;
    public currentTupletNumerator = -1;
    public currentTupletDenominator = -1;
    public scoreNode: AlphaTexScoreNode | undefined;
    public beatNodes?: Map<Beat, AlphaTexAstNode>;
    public noteNodes?: Map<Note, AlphaTexNoteNode>;
    public voiceNodes?: Map<Voice, AlphaTexBarNode>;
}

/**
 * @public
 */
export class AlphaTexImporter extends ScoreImporter implements IAlphaTexImporter {
    private _parser?: AlphaTexParser;
    private _handler: IAlphaTexLanguageImportHandler = AlphaTex1LanguageHandler.instance;

    private _state = new AlphaTexImportState();

    public get state(): IAlphaTexImporterState {
        return this._state;
    }

    public get scoreNode(): AlphaTexScoreNode | undefined {
        return this._state.scoreNode;
    }

    public get name(): string {
        return 'AlphaTex';
    }

    public get lexerDiagnostics() {
        return this._parser!.lexerDiagnostics;
    }

    public get parserDiagnostics() {
        return this._parser!.parserDiagnostics;
    }

    /**
     * The underlying parser used for parsing the AST. Available after initialization of the importer.
     */
    public get parser(): AlphaTexParser | undefined {
        return this._parser;
    }

    public get parseMode(): AlphaTexParseMode {
        return this._parser!.mode;
    }

    public logErrors: boolean = false;

    /**
     * Whether {@link readScore} records the syntax node each beat, note and voice was imported from, in
     * {@link IAlphaTexImporterState.beatNodes}, {@link IAlphaTexImporterState.noteNodes} and
     * {@link IAlphaTexImporterState.voiceNodes} of {@link state}.
     * @remarks
     * Editors use these links to map between positions in the alphaTex source and elements of the score,
     * e.g. to move the caret to the beat clicked in the rendered score.
     * @defaultValue `false`
     * @since 1.10.0
     */
    public recordSourceNodes: boolean = false;

    public readonly semanticDiagnostics = new AlphaTexDiagnosticBag();

    public addSemanticDiagnostic(diagnostic: AlphaTexDiagnostic) {
        this.semanticDiagnostics.push(diagnostic);
    }

    public initFromString(tex: string, settings: Settings) {
        this.data = ByteBuffer.empty();
        this._parser = new AlphaTexParser(tex);
        this.settings = settings;
        // when beginning reading a new score we reset the IDs.
        Score.resetIds();
    }

    public readScore(): Score {
        this._state = new AlphaTexImportState();
        if (this.recordSourceNodes) {
            this._state.beatNodes = new Map<Beat, AlphaTexAstNode>();
            this._state.noteNodes = new Map<Note, AlphaTexNoteNode>();
            this._state.voiceNodes = new Map<Voice, AlphaTexBarNode>();
        }
        this._createDefaultScore();

        if (this.data.length > 0) {
            this._parser = new AlphaTexParser(IOHelper.toString(this.data.readAll(), this.settings.importer.encoding));
        }

        let scoreNode: AlphaTexScoreNode;
        try {
            scoreNode = this._parser!.read();
            this._state.scoreNode = scoreNode;
        } catch (e) {
            if (this.logErrors) {
                Logger.error('AlphaTex', `Error while parsing alphaTex: ${(e as Error).toString()}`);
            }
            throw new UnsupportedFormatError('Error parsing alphaTex, check inner error for details', e as Error);
        }

        if (this._parser!.parserDiagnostics.hasErrors || this._parser!.lexer.lexerDiagnostics.hasErrors) {
            const error = new AlphaTexErrorWithDiagnostics(
                'There are errors in the parsed alphaTex, check the diagnostics for details',
                this.lexerDiagnostics,
                this.parserDiagnostics,
                this.semanticDiagnostics
            );

            if (this.logErrors) {
                Logger.error('AlphaTex', `Error while parsing alphaTex: ${error.toString()}`);
            }

            throw new UnsupportedFormatError(
                'Error parsing alphaTex, check diagnostics on inner error for details',
                error
            );
        }

        // even start translating when we have parser errors
        // as long we have some nodes, we can already start semantically
        // validating and using them

        this._bars(scoreNode);
        this._linkNotes();

        if (this.semanticDiagnostics.hasErrors) {
            if (this._state.hasAnyProperData) {
                const error = new AlphaTexErrorWithDiagnostics(
                    'There are errors in the parsed alphaTex, check the diagnostics for details',
                    this.lexerDiagnostics,
                    this.parserDiagnostics,
                    this.semanticDiagnostics
                );
                if (this.logErrors) {
                    Logger.error('AlphaTex', `Error while parsing alphaTex: ${error.toString()}`);
                }

                throw error;
            } else {
                throw new UnsupportedFormatError('No alphaTex data found');
            }
        }

        ModelUtils.consolidate(this._state.score);
        this._state.score.finish(this.settings);
        this._ensureInitialTempo();
        ModelUtils.trimEmptyBarsAtEnd(this._state.score, this._state.writtenBarCount);
        this._state.score.rebuildRepeatGroups();
        this._state.score.applyFlatSyncPoints(this._state.syncPoints);
        for (const [track, lyrics] of this._state.lyrics) {
            this._state.score.tracks[track].applyLyrics(lyrics);
        }
        for (const [beat, syllables] of this._state.beatLyrics) {
            const staff = beat.voice.bar.staff;
            for (let i = 0; i < syllables.syllableCount; i++) {
                const text = syllables.getSyllable(i);
                const connector = syllables.getConnector(i);
                if (text.length > 0 || connector !== LyricsConnector.None) {
                    staff.getOrAddVerse(beat.voice.index, i, beat.voice.bar.index).setSyllableAt(beat, text, connector);
                }
            }
        }
        for (const [sustainPedal, beat] of this._state.sustainPedalToBeat) {
            if (sustainPedal.ratioPosition < 1) {
                sustainPedal.ratioPosition = ModelUtils.tickToRatioPosition(beat.voice.bar.masterBar, beat.playbackStart);
            }
        }
        return this._state.score;
    }

    /**
     * Ensures the song starts with a tempo: without `\tempo` it plays at 120 BPM until the first beat tempo change.
     * @remarks
     * Beat tempo changes get their position only when the score is finished, so {@link ModelUtils.consolidate}
     * takes a change on a later beat of the first bar for the initial tempo.
     */
    private _ensureInitialTempo(): void {
        const firstBar = this._state.score.masterBars[0];
        if (!firstBar.tempoAutomations.some(a => a.ratioPosition === 0)) {
            firstBar.tempoAutomations.splice(0, 0, Automation.buildTempoAutomation(false, 0, 120, 2, false));
        }
    }

    private _createDefaultScore(): void {
        this._state.score = new Score();
        this._newTrack();
    }

    private _newTrack(): void {
        this._state.currentTrack = new Track();
        this._state.currentTrack.ensureStaveCount(1);
        this._state.currentTrack.playbackInfo.program = 25;
        this._state.currentTrack.playbackInfo.primaryChannel = this._state.trackChannel++;
        this._state.currentTrack.playbackInfo.secondaryChannel = this._state.trackChannel++;
        const staff = this._state.currentTrack.staves[0];
        staff.displayTranspositionPitch = 0;
        staff.stringTuning = Tuning.getDefaultTuningFor(6)!;
        this._state.articulationUniqueIdToIndex.clear();

        this._beginStaff(staff);

        this._state.score.addTrack(this._state.currentTrack);
        this._state.lyrics.set(this._state.currentTrack.index, []);
        this._state.currentTupletDenominator = -1;
        this._state.currentTupletNumerator = -1;
    }

    private _beginStaff(staff: Staff) {
        // ensure previous staff is properly initialized
        if (this._state.currentStaff) {
            this._detectTuningForStaff(this._state.currentStaff!);
            this._handleTransposition(this._state.currentStaff!);
        }

        this._linkNotes();
        this._state.currentStaff = staff;
        this._state.slurs.clear();
        this._state.barIndex = 0;
        this._state.voiceIndex = 0;
        this._state.writtenDynamics.clear();
        this._state.shownDynamics.clear();
    }

    /**
     * Links the notes of {@link IAlphaTexImporterState.noteLinks} that name the same property and ID, in pairs in source
     * order. The earlier note of a pair in the score is the origin of the hammer-on, pull-off or slide.
     */
    private _linkNotes(): void {
        const open = new Map<string, AlphaTexNoteLink>();
        for (const link of this._state.noteLinks) {
            const key = AlphaTexImporter._noteLinkKey(link.property);
            if (open.has(key)) {
                const first = open.get(key)!;
                open.delete(key);
                this._linkNotePair(first, link);
            } else {
                open.set(key, link);
            }
        }
        for (const link of open.values()) {
            this._noteLinkError(link, 'No other note of the staff has this link ID.');
        }
        this._state.noteLinks.splice(0, this._state.noteLinks.length);
    }

    private static _noteLinkKey(property: AlphaTexPropertyNode): string {
        return `${property.property.text.toLowerCase()} ${AlphaTexImporter._noteLinkId(property)}`;
    }

    private static _noteLinkId(property: AlphaTexPropertyNode): string {
        return (property.arguments!.arguments[0] as AlphaTexTextNode).text;
    }

    private _linkNotePair(first: AlphaTexNoteLink, second: AlphaTexNoteLink): void {
        const firstIsOrigin = AlphaTexImporter._startsBefore(first.note.beat, second.note.beat);
        if (!firstIsOrigin && !AlphaTexImporter._startsBefore(second.note.beat, first.note.beat)) {
            this._noteLinkError(second, 'The two notes with this link ID must be on beats one after the other.');
            return;
        }
        const origin = firstIsOrigin ? first.note : second.note;
        const target = firstIsOrigin ? second.note : first.note;
        switch (first.property.property.text.toLowerCase()) {
            case 'h':
                if (!Note.canHammerPullTo(origin, target)) {
                    this._noteLinkError(
                        second,
                        'A hammer-on or pull-off leads to a note on the same string or to a left-hand tapped note.'
                    );
                    return;
                }
                origin.isHammerPullOrigin = true;
                origin.hammerPullDestination = target;
                break;
            default:
                if (origin.isStringed && target.isStringed && origin.string !== target.string) {
                    this._noteLinkError(second, 'A slide leads to a note on the same string.');
                    return;
                }
                origin.slideOutType =
                    first.property.property.text.toLowerCase() === 'ss' ? SlideOutType.Shift : SlideOutType.Legato;
                origin.slideTarget = target;
                break;
        }
    }

    private _noteLinkError(link: AlphaTexNoteLink, message: string): void {
        this.addSemanticDiagnostic({
            code: AlphaTexDiagnosticCode.AT222,
            message: `Invalid link '${link.property.property.text} "${AlphaTexImporter._noteLinkId(link.property)}"': ${message}`,
            severity: AlphaTexDiagnosticsSeverity.Error,
            start: link.property.start,
            end: link.property.end
        });
    }

    /**
     * Whether the first beat starts before the second one, both on the same staff. Beats of different voices in one
     * bar are compared by their position in the bar, which is not computed yet.
     */
    private static _startsBefore(first: Beat, second: Beat): boolean {
        const firstBar = first.voice.bar.index;
        const secondBar = second.voice.bar.index;
        if (firstBar !== secondBar) {
            return firstBar < secondBar;
        }
        if (first.voice === second.voice) {
            return first.index < second.index;
        }
        return AlphaTexImporter._startInBar(first) < AlphaTexImporter._startInBar(second);
    }

    private static _startInBar(beat: Beat): number {
        let start = 0;
        for (const b of beat.voice.beats) {
            if (b === beat) {
                break;
            }
            if (b.graceType === GraceType.None) {
                start += b.calculateDuration(1);
            }
        }
        return start;
    }

    private _bars(node: AlphaTexScoreNode) {
        if (node.bars.length > 0) {
            let previousBarCompleted = false;
            for (const b of node.bars) {
                this._bar(b, previousBarCompleted);

                switch (this.state.voiceMode) {
                    case AlphaTexVoiceMode.StaffWise:
                        // if voices are staff-wise, we definitly have a new bar here
                        this._state.barIndex++;
                        previousBarCompleted = true;
                        break;
                    case AlphaTexVoiceMode.BarWise:
                        // if voices are bar-wise, the next bar might be another voice in the same bar
                        // (barIndex increment is handled inside _barMeta)
                        // if we have an explicit bar end, we can increase already
                        if (b.pipe) {
                            this._state.barIndex++;
                            this._state.voiceIndex = 0;
                            this._state.ignoredInitialVoice = false;
                            previousBarCompleted = true;
                        }
                        break;
                }
            }
        } else {
            this._getBar(this._state.currentStaff!);
            this._detectTuningForStaff(this._state.currentStaff!);
            this._handleTransposition(this._state.currentStaff!);
        }
    }

    private _bar(node: AlphaTexBarNode, previousBarCompleted: boolean) {
        const bar = this._barMeta(node, previousBarCompleted);

        this._detectTuningForStaff(this._state.currentStaff!);
        this._handleTransposition(this._state.currentStaff!);

        if (bar.index === 0 && this._state.staffInitialClef.has(this._state.currentStaff!)) {
            bar.clef = this._state.staffInitialClef.get(this._state.currentStaff!)!;
        }

        while (bar.voices.length <= this._state.voiceIndex) {
            bar.addVoice(new Voice());
        }
        const voice: Voice = bar.voices[this._state.voiceIndex];
        this._state.voiceNodes?.set(voice, node);
        this._state.currentDynamics = this._state.writtenDynamics.has(this._state.voiceIndex)
            ? this._state.writtenDynamics.get(this._state.voiceIndex)!
            : DynamicValue.F;

        for (const b of node.beats) {
            this._beat(voice, b);
        }

        if (voice.index === 0 && voice.beats.length === 0) {
            const emptyBeat = new Beat();
            emptyBeat.isEmpty = true;
            voice.addBeat(emptyBeat);
            this._state.beatNodes?.set(emptyBeat, node);
        }
    }

    private _beat(voice: Voice, node: AlphaTexBeatNode) {
        if (node.durationChange) {
            this._beatDuration(node.durationChange);
        }

        if (!node.notes && !node.rest) {
            return;
        }

        const beat = new Beat();
        voice.addBeat(beat);
        this._state.beatNodes?.set(beat, node);
        this._state.writtenBarCount = Math.max(this._state.writtenBarCount, voice.bar.index + 1);

        if (node.notes) {
            for (const n of node.notes!.notes) {
                this._note(beat, n);
            }
        } else if (node.rest) {
            // beat is already a rest at start
        }

        if (node.durationValue) {
            this._state.currentDuration = this._parseDuration(node.durationValue!);
        }

        beat.duration = this._state.currentDuration;
        beat.dynamics = this._state.currentDynamics;
        if (this._state.currentTupletNumerator !== -1 && !beat.hasTuplet) {
            beat.tupletNumerator = this._state.currentTupletNumerator;
            beat.tupletDenominator = this._state.currentTupletDenominator;
        }

        // beat multiplier (repeat beat n times)
        let beatRepeat: number = 1;
        if (node.beatMultiplierValue !== undefined) {
            beatRepeat = node.beatMultiplierValue.value;
        }

        if (node.beatEffects) {
            this._beatEffects(beat, node.beatEffects!);
        }

        beat.isEmpty = !node.rest && beat.notes.length === 0 && !beat.deadSlapped;

        // a marking written on a rest is the one of the next note, a repeated one is not shown again
        const voiceIndex = this._state.voiceIndex;
        if (beat.showDynamics === true) {
            this._state.writtenDynamics.set(voiceIndex, beat.dynamics);
        }
        beat.showDynamics =
            !beat.isRest &&
            this._state.writtenDynamics.has(voiceIndex) &&
            (!this._state.shownDynamics.has(voiceIndex) ||
                this._state.writtenDynamics.get(voiceIndex)! !== this._state.shownDynamics.get(voiceIndex)!);
        if (beat.showDynamics === true) {
            this._state.shownDynamics.set(voiceIndex, this._state.writtenDynamics.get(voiceIndex)!);
        }

        const noteNodes = this._state.noteNodes;
        for (let i = 0; i < beatRepeat - 1; i++) {
            const repeated = BeatCloner.clone(beat);
            repeated.showDynamics = false;
            voice.addBeat(repeated);
            this._state.beatNodes?.set(repeated, node);
            if (noteNodes) {
                for (let n = 0; n < beat.notes.length; n++) {
                    if (noteNodes.has(beat.notes[n])) {
                        noteNodes.set(repeated.notes[n], noteNodes.get(beat.notes[n])!);
                    }
                }
            }
        }

        if (beat.graceType !== GraceType.None) {
            // only a duration written on a grace beat is meant for it, it counts for the rest of its group
            const startsGroup = beat.index === 0 || voice.beats[beat.index - 1].graceType === GraceType.None;
            const hasDuration = node.durationValue !== undefined;
            this._state.hasGraceDuration = hasDuration || (!startsGroup && this._state.hasGraceDuration);
            if (!this._state.hasGraceDuration) {
                voice.setDefaultGraceDurations();
            }
        }
    }

    private _beatEffects(beat: Beat, node: AlphaTexPropertiesNode) {
        for (const p of node.properties) {
            const result = this._handler.applyBeatProperty(this, beat, p);
            switch (result) {
                case ApplyNodeResult.Applied:
                case ApplyNodeResult.NotAppliedSemanticError:
                    this._state.hasAnyProperData = true;
                    break;

                case ApplyNodeResult.NotAppliedUnrecognizedMarker:
                    const knownProps = Array.from(this._handler.knownBeatProperties).join(',');
                    this.addSemanticDiagnostic({
                        code: AlphaTexDiagnosticCode.AT212,
                        message: `Unrecognized property '${p.property.text}', expected one of ${knownProps}`,
                        severity: AlphaTexDiagnosticsSeverity.Error,
                        start: p.start,
                        end: p.end
                    });
                    break;
            }
        }
    }

    private _beatDuration(node: AlphaTexBeatDurationChangeNode) {
        if (node.value) {
            this._state.currentDuration = this._parseDuration(node.value!);
        }

        this._state.currentTupletNumerator = -1;
        this._state.currentTupletDenominator = -1;

        if (node.properties) {
            for (const p of node.properties.properties) {
                const result = this._handler.applyBeatDurationProperty(this, p);
                switch (result) {
                    case ApplyNodeResult.Applied:
                    case ApplyNodeResult.NotAppliedSemanticError:
                        this._state.hasAnyProperData = true;
                        break;

                    case ApplyNodeResult.NotAppliedUnrecognizedMarker:
                        const knownProps = Array.from(this._handler.knownBeatDurationProperties).join(',');
                        this.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT212,
                            message: `Unrecognized property '${p.property.text}', expected one of ${knownProps}`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: p.start,
                            end: p.end
                        });
                        break;
                }
            }
        }
    }

    private _parseDuration(duration: AlphaTexNumberLiteral): Duration {
        switch (duration.value) {
            case -4:
                return Duration.QuadrupleWhole;
            case -2:
                return Duration.DoubleWhole;
            case 1:
                return Duration.Whole;
            case 2:
                return Duration.Half;
            case 4:
                return Duration.Quarter;
            case 8:
                return Duration.Eighth;
            case 16:
                return Duration.Sixteenth;
            case 32:
                return Duration.ThirtySecond;
            case 64:
                return Duration.SixtyFourth;
            case 128:
                return Duration.OneHundredTwentyEighth;
            case 256:
                return Duration.TwoHundredFiftySixth;
            default:
                this.addSemanticDiagnostic({
                    code: AlphaTexDiagnosticCode.AT209,
                    message: `Unexpected duration value '${duration.value}', expected: -4, -2, 1, 2, 4, 8, 16, 32, 64, 128 or 256`,
                    severity: AlphaTexDiagnosticsSeverity.Error,
                    start: duration.start,
                    end: duration.end
                });
                return this._state.currentDuration;
        }
    }

    private _note(beat: Beat, node: AlphaTexNoteNode) {
        //
        // Note value
        let isDead: boolean = false;
        let isTie: boolean = false;
        let numericValue: number = Number.NaN;
        let articulationValue: string = '';
        let octave: number = Number.NaN;
        let tone: number = Number.NaN;
        let accidentalMode = NoteAccidentalMode.Default;
        const noteValue = node.noteValue as AlphaTexAstNode;
        let detectedNoteKind: AlphaTexStaffNoteKind | undefined = undefined;
        let staffNoteKind = this._state.staffNoteKind.has(this._state.currentStaff!)
            ? this._state.staffNoteKind.get(this._state.currentStaff!)!
            : undefined;

        switch (noteValue.nodeType) {
            case AlphaTexNodeType.Number:
                numericValue = (noteValue as AlphaTexNumberLiteral).value;
                if (node.noteString !== undefined) {
                    detectedNoteKind = AlphaTexStaffNoteKind.Fretted;
                } else {
                    detectedNoteKind = AlphaTexStaffNoteKind.Articulation;
                }
                break;
            case AlphaTexNodeType.String:
            case AlphaTexNodeType.Ident:
                const str = (noteValue as AlphaTexTextNode).text;

                isDead = str === 'x';
                isTie = str === '-';
                if (isTie || isDead) {
                    numericValue = 0;
                    if (node.noteStringSeparator && node.noteString) {
                        detectedNoteKind = AlphaTexStaffNoteKind.Fretted;
                    } else {
                        detectedNoteKind = undefined; // don't know on those notes
                    }
                } else {
                    const pitch = ModelUtils.parsePitch(str);
                    if (pitch) {
                        detectedNoteKind = AlphaTexStaffNoteKind.Pitched;
                        octave = pitch.noteOctave;
                        tone = pitch.noteTone;
                        if (this._state.accidentalMode === AlphaTexAccidentalMode.Explicit) {
                            accidentalMode = pitch.accidentalMode;
                        }
                    } else {
                        detectedNoteKind = AlphaTexStaffNoteKind.Articulation;
                        const articulationName = str.toLowerCase();
                        // apply defaults
                        const percussionArticulationNames = this._state.percussionArticulationNames;
                        if (staffNoteKind === undefined && percussionArticulationNames.size === 0) {
                            for (const [defaultName, defaultValue] of PercussionMapper.instrumentArticulationNames) {
                                const articulation = PercussionMapper.getInstrumentArticulationByUniqueId(defaultValue);
                                if (articulation) {
                                    percussionArticulationNames.set(defaultName.toLowerCase(), defaultValue);
                                    percussionArticulationNames.set(
                                        ModelUtils.toArticulationId(defaultName),
                                        defaultValue
                                    );
                                }
                            }
                        }

                        if (percussionArticulationNames.has(articulationName)) {
                            articulationValue = percussionArticulationNames.get(articulationName)!;
                        } else {
                            this.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT209,
                                message: `Unexpected percussion articulation value '${articulationName}', expected: oneOf(${Array.from(this._state.percussionArticulationNames.keys()).join(',')}).`,
                                severity: AlphaTexDiagnosticsSeverity.Error,
                                start: noteValue.start,
                                end: noteValue.end
                            });
                            // avoid double error
                            articulationValue = Array.from(PercussionMapper.instrumentArticulationNames.values())[0];
                            return;
                        }
                    }
                }
                break;
        }

        if (detectedNoteKind !== undefined) {
            if (staffNoteKind === undefined) {
                staffNoteKind = detectedNoteKind;
                this.applyStaffNoteKind(this._state.currentStaff!, staffNoteKind);
            } else if (staffNoteKind !== detectedNoteKind) {
                this.addSemanticDiagnostic({
                    code: AlphaTexDiagnosticCode.AT218,
                    message: `Wrong note kind '${AlphaTexStaffNoteKind[detectedNoteKind]}' for staff with note kind ''${AlphaTexStaffNoteKind[staffNoteKind]}'. Do not mix incompatible staves and notes.`,
                    severity: AlphaTexDiagnosticsSeverity.Error,
                    start: noteValue.start,
                    end: noteValue.end
                });
            }
        } else if (staffNoteKind !== undefined) {
            detectedNoteKind = staffNoteKind;
        }

        //
        // Construct Note
        const note = new Note();
        note.isDead = isDead;
        if (isDead || isTie) {
            note.fret = numericValue;
        }
        note.isTieDestination = isTie;

        // valid note kind detected, apply values, tied/dead notes at start might be rare, but can happen.
        if (detectedNoteKind !== undefined && detectedNoteKind === staffNoteKind) {
            switch (detectedNoteKind) {
                case AlphaTexStaffNoteKind.Pitched:
                    note.octave = octave;
                    note.tone = tone;
                    note.accidentalMode = accidentalMode;
                    break;
                case AlphaTexStaffNoteKind.Fretted:
                    // Fret [Dot] String
                    if (!node.noteString) {
                        this.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT207,
                            message: `Missing string for fretted note.`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: noteValue.end,
                            end: noteValue.end
                        });
                        return;
                    }

                    const frettedNoteString: number = node.noteString!.value;
                    if (frettedNoteString < 1 || frettedNoteString > this._state.currentStaff!.tuning.length) {
                        this.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT208,
                            message: `Note string is out of range. Available range: 1-${this._state.currentStaff!.tuning.length}`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: node.noteString.start,
                            end: node.noteString.end
                        });
                        return;
                    }

                    note.string = this._state.currentStaff!.tuning.length - (frettedNoteString - 1);
                    if (!isTie) {
                        note.fret = numericValue;
                    }

                    break;
                case AlphaTexStaffNoteKind.Articulation:
                    let articulationIndex: number = 0;

                    if (articulationValue.length === 0 && numericValue > 0) {
                        const byId = PercussionMapper.getArticulationById(numericValue);
                        if (byId) {
                            articulationValue = byId.uniqueId;
                        }
                    }

                    if (this._state.articulationUniqueIdToIndex.has(articulationValue)) {
                        articulationIndex = this._state.articulationUniqueIdToIndex.get(articulationValue)!;
                    } else {
                        const articulation = PercussionMapper.getInstrumentArticulationByUniqueId(articulationValue);
                        if (!articulation) {
                            this.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT209,
                                message: `Unexpected articulation value '${numericValue}', expected: oneOf(${Array.from(PercussionMapper.instrumentArticulations.keys()).join(',')}).`,
                                severity: AlphaTexDiagnosticsSeverity.Error,
                                start: noteValue.end,
                                end: noteValue.end
                            });
                            return;
                        }

                        articulationIndex = this._state.currentTrack!.getOrRegisterPercussionArticulation(articulation);
                        this._state.articulationUniqueIdToIndex.set(articulationValue, articulationIndex);
                    }
                    note.percussionArticulation = articulationIndex;

                    if (node.noteString) {
                        const percussionNoteString: number = node.noteString!.value;
                        if (percussionNoteString < 1 || percussionNoteString > this._state.currentStaff!.tuning.length) {
                            this.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT208,
                                message: `Note string is out of range. Available range: 1-${this._state.currentStaff!.tuning.length}`,
                                severity: AlphaTexDiagnosticsSeverity.Error,
                                start: node.noteString.start,
                                end: node.noteString.end
                            });
                            return;
                        }
                        note.string = this._state.currentStaff!.tuning.length - (percussionNoteString - 1);
                    } else {
                        // find free string
                        for (let i = 0; i < this._state.currentStaff!.tuning.length; i++) {
                            const s = this._state.currentStaff!.tuning.length - i;
                            if (!beat.noteStringLookup.has(s)) {
                                note.string = s;
                                break;
                            }
                        }
                        if (Number.isNaN(note.string)) {
                            note.string = this._state.currentStaff!.tuning.length;
                        }
                    }

                    break;
            }
        }

        beat.addNote(note);
        this._state.noteNodes?.set(note, node);
        this._state.hasAnyProperData = true;

        //
        // Note Effects
        if (node.noteEffects) {
            this._noteEffects(note, node.noteEffects!);
        }
    }

    /**
     * @internal
     */
    public getStaffNoteKind(staff: Staff): AlphaTexStaffNoteKind | undefined {
        return this._state.staffNoteKind.has(staff) ? this._state.staffNoteKind.get(staff) : undefined;
    }

    public applyStaffNoteKind(staff: Staff, staffNoteKind: AlphaTexStaffNoteKind) {
        this._state.staffNoteKind.set(staff, staffNoteKind);
        switch (staffNoteKind) {
            case AlphaTexStaffNoteKind.Pitched:
                staff.isPercussion = false;
                staff.showTablature = false;
                staff.stringTuning.reset();
                if (!this._state.staffHasExplicitDisplayTransposition.has(staff)) {
                    staff.displayTranspositionPitch = 0;
                }
                break;
            case AlphaTexStaffNoteKind.Fretted:
                staff.isPercussion = false;
                this._detectTuningForStaff(staff);
                this._handleTransposition(staff);
                break;
            case AlphaTexStaffNoteKind.Articulation:
                staff.isPercussion = true;
                staff.stringTuning.reset();
                staff.stringTuning.tunings = [0, 0, 0, 0, 0, 0];
                if (!this._state.staffHasExplicitDisplayTransposition.has(staff)) {
                    staff.displayTranspositionPitch = 0;
                }
                break;
        }
    }

    private _noteEffects(note: Note, node: AlphaTexPropertiesNode) {
        for (const p of node.properties) {
            let result = this._handler.applyNoteProperty(this, note, p);
            if (result === ApplyNodeResult.NotAppliedUnrecognizedMarker) {
                result = this._handler.applyBeatProperty(this, note.beat, p);
            }

            switch (result) {
                case ApplyNodeResult.Applied:
                case ApplyNodeResult.NotAppliedSemanticError:
                    break;

                case ApplyNodeResult.NotAppliedUnrecognizedMarker:
                    const knownProps = Array.from(this._handler.knownNoteProperties)
                        .concat(Array.from(this._handler.knownBeatProperties))
                        .join(',');
                    this.addSemanticDiagnostic({
                        code: AlphaTexDiagnosticCode.AT212,
                        message: `Unrecognized property '${p.property.text}', expected one of ${knownProps}`,
                        severity: AlphaTexDiagnosticsSeverity.Error,
                        start: p.start,
                        end: p.end
                    });
                    break;
            }
        }
    }

    private _handleTransposition(staff: Staff) {
        if (
            !this._state.staffDisplayTranspositionApplied.has(staff) &&
            !this._state.staffHasExplicitDisplayTransposition.has(staff)
        ) {
            const program = staff.track.playbackInfo.program;
            if (ModelUtils.displayTranspositionPitches.has(program)) {
                // guitar E4 B3 G3 D3 A2 E2
                staff.displayTranspositionPitch = ModelUtils.displayTranspositionPitches.get(program)!;
            } else {
                this._state.currentStaff!.displayTranspositionPitch = 0;
            }
            this._state.staffDisplayTranspositionApplied.add(staff);
        }
    }

    private _detectTuningForStaff(staff: Staff) {
        // detect tuning for staff
        const program = staff.track.playbackInfo.program;
        if (!this._state.staffTuningApplied.has(staff) && !this._state.staffHasExplicitTuning.has(staff)) {
            // reset to defaults
            staff.stringTuning.reset();

            if (staff.isPercussion) {
                staff.stringTuning.tunings = [0, 0, 0, 0, 0, 0];
            } else if (program === 15) {
                // dulcimer E4 B3 G3 D3 A2 E2
                staff.stringTuning.tunings = Tuning.getDefaultTuningFor(6)!.tunings;
            } else if (program >= 24 && program <= 31) {
                // guitar E4 B3 G3 D3 A2 E2
                staff.stringTuning.tunings = Tuning.getDefaultTuningFor(6)!.tunings;
            } else if (program >= 32 && program <= 39) {
                // bass G2 D2 A1 E1
                staff.stringTuning.tunings = [43, 38, 33, 28];
                this._state.staffInitialClef.set(staff, Clef.F4);
            } else if (
                program === 40 ||
                program === 44 ||
                program === 45 ||
                program === 48 ||
                program === 49 ||
                program === 50 ||
                program === 51
            ) {
                // violin E3 A3 D3 G2
                staff.stringTuning.tunings = [52, 57, 50, 43];
            } else if (program === 41) {
                // viola A3 D3 G2 C2
                staff.stringTuning.tunings = [57, 50, 43, 36];
            } else if (program === 42) {
                // cello A2 D2 G1 C1
                staff.stringTuning.tunings = [45, 38, 31, 24];
            } else if (program === 43) {
                // contrabass
                // G2 D2 A1 E1
                staff.stringTuning.tunings = [43, 38, 33, 28];
            } else if (program === 105) {
                // banjo
                // D3 B2 G2 D2 G3
                staff.stringTuning.tunings = [50, 47, 43, 38, 55];
            } else if (program === 106) {
                // shamisen
                // A3 E3 A2
                staff.stringTuning.tunings = [57, 52, 45];
            } else if (program === 107) {
                // koto
                // E3 A2 D2 G1
                staff.stringTuning.tunings = [52, 45, 38, 31];
            } else if (program === 110) {
                // Fiddle
                // E4 A3 D3 G2
                staff.stringTuning.tunings = [64, 57, 50, 43];
            } else {
                // any non-guitar instrument -> use guitar 6 string tuning
                const staffNoteKind = this.getStaffNoteKind(staff);
                if (staffNoteKind === undefined) {
                    // decided by the first note
                    return;
                }
                if (staffNoteKind === AlphaTexStaffNoteKind.Fretted) {
                    staff.stringTuning = Tuning.getDefaultTuningFor(6)!;
                }
            }

            this._state.staffTuningApplied.add(staff);
        }
    }

    private _barMeta(node: AlphaTexBarNode, previousBarCompleted: boolean): Bar {
        // it might be a bit an edge case but a valid one:
        // one might repeat multiple structural metadata
        // in one bar starting multiple tracks/staves/voices which are
        // empty.
        // for this reason we first remember the bar metadata
        // and do not create bars directly
        // the tricky thing is: \track, \staff, \voice might not create
        // new items but reuse the initial ones.
        // here we need to detect such scenarios and ensure we apply
        // any preceeding metadata to empty bars

        let initialBarMeta: AlphaTexMetaDataNode[] | undefined =
            this._state.score.masterBars.length > 0 ? undefined : [];

        let previousStaff = this._state.currentStaff!;
        let hadNewTrack = false;
        let hadNewStaff = false;
        let hadNewVoice = false;
        let applyInitialBarMetaToPreviousStaff = false;

        const resetInitialBarMeta = () => {
            // reset state
            if (!initialBarMeta) {
                return;
            }

            initialBarMeta = undefined;
            previousStaff = this._state.currentStaff!;
            hadNewTrack = false;
            hadNewStaff = false;
            hadNewVoice = false;
            applyInitialBarMetaToPreviousStaff = false;
        };

        const bar: Lazy<Bar> = new Lazy<Bar>(() => {
            // had a \voice in this bar -> barIndex and voice were updated already
            // if not, we start a new bar here
            if (!hadNewVoice && !previousBarCompleted) {
                this._state.barIndex++;
            }

            const b = this._getBar(this._state.currentStaff!);
            if (initialBarMeta) {
                for (const initial of initialBarMeta) {
                    this._handler.applyBarMetaData(this, b, initial);
                }
                resetInitialBarMeta();
            }
            return b;
        });

        // bar meta
        for (const m of node.metaData) {
            const tag = m.tag.tag.text.toLowerCase();
            if (this._handler.knownStructuralMetaDataTags.has(tag)) {
                this._state.hasAnyProperData = true;

                const result = this._handler.applyStructuralMetaData(this, m);
                switch (result) {
                    case ApplyStructuralMetaDataResult.AppliedNewTrack:
                        if (hadNewStaff) {
                            // new track after new staff -> apply to previous staff
                            applyInitialBarMetaToPreviousStaff = true;
                        } else if (hadNewTrack) {
                            // multiple new tracks -> apply to previous staff
                            applyInitialBarMetaToPreviousStaff = true;
                        } else {
                            hadNewTrack = true;
                            previousStaff = this._state.currentStaff!;
                        }

                        bar.reset();

                        break;
                    case ApplyStructuralMetaDataResult.AppliedNewStaff:
                        if (hadNewStaff) {
                            applyInitialBarMetaToPreviousStaff = true;
                        } else {
                            hadNewStaff = true;
                            previousStaff = this._state.currentStaff!;
                        }

                        // new bar needed on new structural level
                        bar.reset();
                        break;
                    case ApplyStructuralMetaDataResult.AppliedNewVoice:
                        hadNewVoice = true;
                        bar.reset();
                        break;
                }

                if (initialBarMeta) {
                    if (applyInitialBarMetaToPreviousStaff) {
                        if (previousStaff.bars.length === 0) {
                            // need initial bar
                            const initialBar: Bar = new Bar();
                            previousStaff.addBar(initialBar);

                            if (previousStaff.bars.length > this._state.score.masterBars.length) {
                                const master = new MasterBar();
                                this._state.score.addMasterBar(master);
                            }

                            // apply all data
                            for (const initial of initialBarMeta) {
                                this._handler.applyBarMetaData(this, initialBar, initial);
                            }

                            resetInitialBarMeta();
                        } else {
                            // this should never occur. as far I can judge,
                            // we only run into this case when we have multiple \ and \staff tags
                            // without content inbetween, hence they should be empty
                            throw new AlphaTabError(
                                AlphaTabErrorType.AlphaTex,
                                `Unexpected internal error, didn't expect a filled staff after multiple \\track and/or \\staff tags. Please report this problem providing the input alphaTex.`
                            );
                        }
                    }
                }
            } else if (this._handler.knownScoreMetaDataTags.has(m.tag.tag.text.toLowerCase())) {
                this._state.hasAnyProperData = true;
                this._handler.applyScoreMetaData(this, this._state.score, m);
            } else if (this._handler.knownStaffMetaDataTags.has(m.tag.tag.text.toLowerCase())) {
                // backwards compatiblity (staff metadata tags)
                this._state.hasAnyProperData = true;
                this._handler.applyStaffMetaData(this, this._state.currentStaff!, m);
                // this.addSemanticDiagnostic({
                //     code: AlphaTexDiagnosticCode.AT306,
                //     message: 'This staff metadata tag should be specified as staff property.',
                //     severity: AlphaTexDiagnosticsSeverity.Warning,
                //     start: m.start,
                //     end: m.end
                // });
            } else if (this._handler.knownBarMetaDataTags.has(m.tag.tag.text.toLowerCase())) {
                this._state.hasAnyProperData = true;
                if (initialBarMeta) {
                    initialBarMeta.push(m);
                } else {
                    this._handler.applyBarMetaData(this, bar.value, m);
                }
            } else {
                const knownMeta = Array.from(this._handler.allKnownMetaDataTags).join(',');
                this.addSemanticDiagnostic({
                    code: AlphaTexDiagnosticCode.AT204,
                    message: `Unrecognized metadata '${m.tag.tag.text}', expected one of: ${knownMeta}`,
                    severity: AlphaTexDiagnosticsSeverity.Error,
                    start: m.tag.start,
                    end: m.tag.end
                });
            }
        }

        return bar.value;
    }

    private _getBar(staff: Staff): Bar {
        // existing bar? -> e.g. in multi-voice setups where we fill later voices
        if (this._state.barIndex < staff.bars.length) {
            const bar = staff.bars[this._state.barIndex];
            return bar;
        }

        // need new bar
        const newBar: Bar = new Bar();
        staff.addBar(newBar);
        if (newBar.previousBar) {
            newBar.clef = newBar.previousBar.clef;
            newBar.clefOttava = newBar.previousBar.clefOttava;
            newBar.keySignature = newBar.previousBar!.keySignature;
            newBar.keySignatureType = newBar.previousBar!.keySignatureType;
        }
        this._state.barIndex = newBar.index;

        if (newBar.index > 0) {
            newBar.clef = newBar.previousBar!.clef;
        }

        if (this._state.currentStaff!.bars.length > this._state.score.masterBars.length) {
            const master = new MasterBar();
            this._state.score.addMasterBar(master);
            if (master.index > 0) {
                master.timeSignatureDenominator = master.previousMasterBar!.timeSignatureDenominator;
                master.timeSignatureNumerator = master.previousMasterBar!.timeSignatureNumerator;
                master.tripletFeel = master.previousMasterBar!.tripletFeel;
            }
        }

        return newBar;
    }

    public startNewStaff(): Staff {
        this._state.ignoredInitialVoice = false;

        if (this._state.ignoredInitialStaff || this._state.currentTrack!.staves[0].bars.length > 0) {
            const previousWasPercussion = this._state.currentStaff!.isPercussion;
            this._state.currentTrack!.ensureStaveCount(this._state.currentTrack!.staves.length + 1);
            const staff = this._state.currentTrack!.staves[this._state.currentTrack!.staves.length - 1];
            this._beginStaff(staff);

            if (previousWasPercussion) {
                this.applyPercussionStaff(this._state.currentStaff!);
            }
        } else {
            this._state.ignoredInitialStaff = true;
        }
        return this._state.currentStaff!;
    }

    public applyPercussionStaff(staff: Staff) {
        staff.isPercussion = true;
        staff.track.playbackInfo.program = 0;
    }

    public startNewTrack(): Track {
        this._state.ignoredInitialVoice = false;
        this._state.ignoredInitialStaff = false;

        // new track starting? - if no masterbars it's the \track of the initial track.
        if (this._state.ignoredInitialTrack || this._state.score.masterBars.length > 0) {
            this._newTrack();
        } else {
            this._state.ignoredInitialTrack = true;
        }

        return this._state.currentTrack!;
    }

    public startNewVoice() {
        // only if we're on the first voice we might skip the initial \voice meta
        let shouldIgnoreInitialVoice = this._state.voiceIndex === 0 && !this._state.ignoredInitialVoice;

        // this logic is expanded for readability
        if (shouldIgnoreInitialVoice) {
            // if we have no bars created yet, we stay on the initial voice
            if (this._state.currentStaff!.bars.length === 0) {
                shouldIgnoreInitialVoice = true;
            } else {
                switch (this._state.voiceMode) {
                    case AlphaTexVoiceMode.StaffWise:
                        // on staffwise voices, we can only ignore the "initial" voice if the
                        // first bar we have is completely empty
                        shouldIgnoreInitialVoice =
                            this._state.currentStaff!.bars.length === 1 && this._state.currentStaff!.bars[0].isEmpty;
                        break;
                    case AlphaTexVoiceMode.BarWise:
                        // on barwise voices, we ignore the bar count but check only the first voice of the current bar
                        // to find out if it is the initial empty one
                        if (this._state.barIndex < this._state.currentStaff!.bars.length) {
                            // bar exists -> check if empty
                            const bar = this._state.currentStaff!.bars[this._state.barIndex];
                            shouldIgnoreInitialVoice = bar.voices.length === 0 || bar.voices[0].isEmpty;
                        } else {
                            // bar doesn't exist yet
                            shouldIgnoreInitialVoice = true;
                        }
                        break;
                }
            }
        }

        if (shouldIgnoreInitialVoice) {
            this._state.ignoredInitialVoice = true;
            return;
        }

        switch (this._state.voiceMode) {
            case AlphaTexVoiceMode.StaffWise:
                // start using the new voice (see newBar for details on matching)
                this._state.voiceIndex++;
                this._state.barIndex = 0;
                this._state.currentTupletDenominator = -1;
                this._state.currentTupletNumerator = -1;

                break;
            case AlphaTexVoiceMode.BarWise:
                this._state.voiceIndex++;

                this._state.currentTupletDenominator = -1;
                this._state.currentTupletNumerator = -1;
                break;
        }
    }
}

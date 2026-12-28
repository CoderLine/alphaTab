// unfortunately the "old" alphaTex syntax had no strict delimiters
// for arguments and properties. That's why we need to parse the properties exactly
// as needed for the identifiers. In an alphaTex2 we should make this parsing simpler.
// the parser should not need to do that semantic checks, that's the importers job
// but we emit "Hint" diagnostics for now.

import { AlphaTex1EnumMappings } from '@coderline/alphatab/importer/alphaTex/AlphaTex1EnumMappings';
import {
    AlphaTex1LanguageDefinitions,
    type AlphaTexSignatureDefinition
} from '@coderline/alphatab/importer/alphaTex/AlphaTex1LanguageDefinitions';
import {
    AlphaTex1MetaDataReader,
    type SignatureResolutionInfo
} from '@coderline/alphatab/importer/alphaTex/AlphaTex1MetaDataReader';
import {
    type AlphaTexArgumentList,
    type AlphaTexAstNode,
    type AlphaTexIdentifier,
    type AlphaTexMetaDataNode,
    AlphaTexNodeType,
    type AlphaTexNumberLiteral,
    type AlphaTexPropertiesNode,
    type AlphaTexPropertyNode,
    type AlphaTexStringLiteral,
    type AlphaTexTextNode,
    type IAlphaTexArgumentValue,
    type IAlphaTexAstNode
} from '@coderline/alphatab/importer/alphaTex/AlphaTexAst';
import { AlphaTexParseMode } from '@coderline/alphatab/importer/alphaTex/AlphaTexParser';
import {
    AlphaTexDiagnosticCode,
    AlphaTexDiagnosticsSeverity,
    AlphaTexStaffNoteKind,
    AlphaTexStaffType,
    ArgumentListParseTypesMode,
    type IAlphaTexImporter
} from '@coderline/alphatab/importer/alphaTex/AlphaTexShared';
import { Atnf } from '@coderline/alphatab/importer/alphaTex/ATNF';
import {
    ApplyNodeResult,
    ApplyStructuralMetaDataResult,
    type IAlphaTexLanguageImportHandler
} from '@coderline/alphatab/importer/alphaTex/IAlphaTexLanguageImportHandler';
import { GeneralMidi } from '@coderline/alphatab/midi/GeneralMidi';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import { Automation, AutomationType, type FlatSyncPoint } from '@coderline/alphatab/model/Automation';
import { type Bar, BarLineStyle, SustainPedalMarker, SustainPedalMarkerType } from '@coderline/alphatab/model/Bar';
import type {
    NumberedBarOverride,
    ScoreBarOverride,
    SlashBarOverride,
    TabBarOverride
} from '@coderline/alphatab/model/BarOverrides';
import { BarreShape } from '@coderline/alphatab/model/BarreShape';
import { type Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendStyle } from '@coderline/alphatab/model/BendStyle';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import { Chord } from '@coderline/alphatab/model/Chord';
import { Clef } from '@coderline/alphatab/model/Clef';
import { Color } from '@coderline/alphatab/model/Color';
import { CrescendoType } from '@coderline/alphatab/model/CrescendoType';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { type ElementDisplay, StaffPlacement, SystemDisplay } from '@coderline/alphatab/model/ElementDisplay';
import { FadeType } from '@coderline/alphatab/model/FadeType';
import { Fermata } from '@coderline/alphatab/model/Fermata';
import { Fingers } from '@coderline/alphatab/model/Fingers';
import { GolpeType } from '@coderline/alphatab/model/GolpeType';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { BeatSize } from '@coderline/alphatab/model/BeatSize';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { KeySignatureType } from '@coderline/alphatab/model/KeySignatureType';
import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { BeamingRules, type MasterBar } from '@coderline/alphatab/model/MasterBar';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { Note } from '@coderline/alphatab/model/Note';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import { NoteAccidentalMode } from '@coderline/alphatab/model/NoteAccidentalMode';
import type { NoteLinkNumbers } from '@coderline/alphatab/model/NoteLinkNumbers';
import { NoteOrnament } from '@coderline/alphatab/model/NoteOrnament';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PickStroke } from '@coderline/alphatab/model/PickStroke';
import {
    BarNumberDisplay,
    LyricsPlacement,
    type RenderStylesheet,
    TuningDisplayMode
} from '@coderline/alphatab/model/RenderStylesheet';
import { HeaderFooterStyle, Score, ScoreStyle, ScoreSubElement } from '@coderline/alphatab/model/Score';
import { Section } from '@coderline/alphatab/model/Section';
import { SimileMark } from '@coderline/alphatab/model/SimileMark';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { SpelledPitch } from '@coderline/alphatab/model/SpelledPitch';
import { Staff } from '@coderline/alphatab/model/Staff';
import { StaffRole } from '@coderline/alphatab/model/StaffRole';
import {
    NumberedNoteMode,
    type NumberedStaffConfig,
    type ScoreStaffConfig,
    type SlashStaffConfig,
    type TabStaffConfig
} from '@coderline/alphatab/model/StaffConfigs';
import { Track } from '@coderline/alphatab/model/Track';
import { TremoloPickingEffect, TremoloPickingStyle } from '@coderline/alphatab/model/TremoloPickingEffect';
import { TripletFeel } from '@coderline/alphatab/model/TripletFeel';
import { Tuning } from '@coderline/alphatab/model/Tuning';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import type { Voice } from '@coderline/alphatab/model/Voice';
import { WahPedal } from '@coderline/alphatab/model/WahPedal';
import { TabRhythmMode } from '@coderline/alphatab/NotationSettings';
import type { Settings } from '@coderline/alphatab/Settings';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { SynthConstants } from '@coderline/alphatab/synth/SynthConstants';

/**
 * @internal
 */
export class AlphaTex1LanguageHandler implements IAlphaTexLanguageImportHandler {
    public static readonly instance = new AlphaTex1LanguageHandler();

    private static readonly _timeSignatureDenominators = new Set<number>([1, 2, 4, 8, 16, 32, 64, 128]);

    public applyScoreMetaData(
        importer: IAlphaTexImporter,
        score: Score,
        metaData: AlphaTexMetaDataNode
    ): ApplyNodeResult {
        const result = this._checkArgumentTypes(
            importer,
            [AlphaTex1LanguageDefinitions.scoreMetaDataSignatures],
            metaData,
            metaData.tag.tag.text.toLowerCase(),
            metaData.arguments
        );
        if (result !== undefined) {
            return result!;
        }

        switch (metaData.tag.tag.text.toLowerCase()) {
            case 'title':
                score.title = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                this._headerFooterStyle(importer, score, ScoreSubElement.Title, metaData);
                return ApplyNodeResult.Applied;
            case 'subtitle':
                score.subTitle = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                this._headerFooterStyle(importer, score, ScoreSubElement.SubTitle, metaData);
                return ApplyNodeResult.Applied;
            case 'artist':
                score.artist = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                this._headerFooterStyle(importer, score, ScoreSubElement.Artist, metaData);
                return ApplyNodeResult.Applied;
            case 'album':
                score.album = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                this._headerFooterStyle(importer, score, ScoreSubElement.Album, metaData);
                return ApplyNodeResult.Applied;
            case 'words':
                score.words = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                this._headerFooterStyle(importer, score, ScoreSubElement.Words, metaData);
                return ApplyNodeResult.Applied;
            case 'music':
                score.music = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                this._headerFooterStyle(importer, score, ScoreSubElement.Music, metaData);
                return ApplyNodeResult.Applied;
            case 'copyright':
                score.copyright = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                this._headerFooterStyle(importer, score, ScoreSubElement.Copyright, metaData);
                return ApplyNodeResult.Applied;
            case 'instructions':
                score.instructions = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                return ApplyNodeResult.Applied;
            case 'notices':
                score.notices = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                return ApplyNodeResult.Applied;
            case 'tab':
                score.tab = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                this._headerFooterStyle(importer, score, ScoreSubElement.Transcriber, metaData);
                return ApplyNodeResult.Applied;
            case 'copyright2':
                this._headerFooterStyle(importer, score, ScoreSubElement.CopyrightSecondLine, metaData, 0);
                return ApplyNodeResult.Applied;
            case 'wordsandmusic':
                this._headerFooterStyle(importer, score, ScoreSubElement.WordsAndMusic, metaData, 0);
                return ApplyNodeResult.Applied;
            case 'defaultsystemslayout':
                score.defaultSystemsLayout = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                return ApplyNodeResult.Applied;
            case 'systemslayout':
                for (const v of metaData.arguments!.arguments) {
                    score.systemsLayout.push((v as AlphaTexNumberLiteral).value);
                }
                return ApplyNodeResult.Applied;
            case 'hidedynamics':
                score.stylesheet.hideDynamics = true;
                return ApplyNodeResult.Applied;
            case 'showdynamics':
                score.stylesheet.hideDynamics = false;
                return ApplyNodeResult.Applied;
            case 'extendbarlines':
                score.stylesheet.extendBarLines = true;
                return ApplyNodeResult.Applied;
            case 'bracketextendmode':
                const bracketExtendMode = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'bracket extend mode',
                    AlphaTex1EnumMappings.bracketExtendMode
                );
                if (bracketExtendMode === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.bracketExtendMode = bracketExtendMode!;
                return ApplyNodeResult.Applied;
            case 'usesystemsignseparator':
                score.stylesheet.useSystemSignSeparator = true;
                return ApplyNodeResult.Applied;
            case 'tuningdisplaymode':
                const tuningDisplayMode = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'tuning display mode',
                    AlphaTex1EnumMappings.tuningDisplayMode
                );
                if (tuningDisplayMode === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.tuningDisplayMode = tuningDisplayMode!;
                return ApplyNodeResult.Applied;
            case 'lyricsplacement':
                const lyricsPlacement = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'lyrics placement',
                    AlphaTex1EnumMappings.lyricsPlacement
                );
                if (lyricsPlacement === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.lyricsPlacement = lyricsPlacement!;
                return ApplyNodeResult.Applied;
            case 'fullbarcenteringmode':
                const fullBarCenteringMode = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'full bar centering mode',
                    AlphaTex1EnumMappings.fullBarCenteringMode
                );
                if (fullBarCenteringMode === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.fullBarCenteringMode = fullBarCenteringMode!;
                return ApplyNodeResult.Applied;
            case 'multibarrest':
                score.stylesheet.multiTrackMultiBarRest = true;
                return ApplyNodeResult.Applied;
            case 'singletracktracknamepolicy':
                const singleTrackTrackNamePolicy = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'track name policy',
                    AlphaTex1EnumMappings.trackNamePolicy
                );
                if (singleTrackTrackNamePolicy === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.singleTrackTrackNamePolicy = singleTrackTrackNamePolicy!;
                return ApplyNodeResult.Applied;
            case 'multitracktracknamepolicy':
                const multiTrackTrackNamePolicy = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'track name policy',
                    AlphaTex1EnumMappings.trackNamePolicy
                );
                if (multiTrackTrackNamePolicy === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.multiTrackTrackNamePolicy = multiTrackTrackNamePolicy!;
                return ApplyNodeResult.Applied;
            case 'firstsystemtracknamemode':
                const firstSystemTrackNameMode = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'track name mode',
                    AlphaTex1EnumMappings.trackNameMode
                );
                if (firstSystemTrackNameMode === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.firstSystemTrackNameMode = firstSystemTrackNameMode!;
                return ApplyNodeResult.Applied;
            case 'othersystemstracknamemode':
                const otherSystemsTrackNameMode = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'track name mode',
                    AlphaTex1EnumMappings.trackNameMode
                );
                if (otherSystemsTrackNameMode === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.otherSystemsTrackNameMode = otherSystemsTrackNameMode!;
                return ApplyNodeResult.Applied;
            case 'firstsystemtracknameorientation':
                const firstSystemTrackNameOrientation = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'track name orientation',
                    AlphaTex1EnumMappings.trackNameOrientation
                );
                if (firstSystemTrackNameOrientation === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.firstSystemTrackNameOrientation = firstSystemTrackNameOrientation!;
                return ApplyNodeResult.Applied;
            case 'othersystemstracknameorientation':
                const otherSystemsTrackNameOrientation = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'track name orientation',
                    AlphaTex1EnumMappings.trackNameOrientation
                );
                if (otherSystemsTrackNameOrientation === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.otherSystemsTrackNameOrientation = otherSystemsTrackNameOrientation!;
                return ApplyNodeResult.Applied;
            case 'chorddiagramsinscore':
                score.stylesheet.globalDisplayChordDiagramsInScore = metaData.arguments
                    ? AlphaTex1LanguageHandler._booleanLikeValue(metaData.arguments!.arguments, 0)
                    : true;
                return ApplyNodeResult.Applied;
            case 'hideemptystaves':
                score.stylesheet.hideEmptyStaves = true;
                return ApplyNodeResult.Applied;
            case 'hideemptystavesinfirstsystem':
                score.stylesheet.hideEmptyStavesInFirstSystem = true;
                return ApplyNodeResult.Applied;
            case 'showsinglestaffbrackets':
                score.stylesheet.showSingleStaffBrackets = true;
                return ApplyNodeResult.Applied;
            case 'defaultbarnumberdisplay':
                const barNumberDisplay = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'bar number display',
                    AlphaTex1EnumMappings.barNumberDisplay
                );
                if (barNumberDisplay === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                score.stylesheet.barNumberDisplay = barNumberDisplay!;
                return ApplyNodeResult.Applied;
            case 'defaultstaffdisplay':
                this._staffDisplayProperties(importer, metaData, score.stylesheet, undefined, undefined);
                return ApplyNodeResult.Applied;

            default:
                return ApplyNodeResult.NotAppliedUnrecognizedMarker;
        }
    }

    private _checkArgumentTypes(
        importer: IAlphaTexImporter,
        lookupList: Map<string, AlphaTexSignatureDefinition[] | null>[],
        parent: AlphaTexAstNode,
        tag: string,
        args: AlphaTexArgumentList | undefined
    ): ApplyNodeResult | undefined {
        const lookup = lookupList.find(l => l.has(tag));
        if (!lookup) {
            return ApplyNodeResult.NotAppliedUnrecognizedMarker;
        }

        const types = lookup.get(tag);
        if (!types) {
            if (args && args.arguments.length > 0) {
                importer.addSemanticDiagnostic({
                    code: AlphaTexDiagnosticCode.AT300,
                    message: `Expected no arguments, but found some.`,
                    start: args.start,
                    end: args.end,
                    severity: AlphaTexDiagnosticsSeverity.Warning
                });
            }
            return undefined;
        }

        if (!this._validateArgumentTypes(importer, types, parent, args)) {
            return ApplyNodeResult.NotAppliedSemanticError;
        }

        return undefined;
    }

    public applyStaffMetaData(
        importer: IAlphaTexImporter,
        staff: Staff,
        metaData: AlphaTexMetaDataNode
    ): ApplyNodeResult {
        const result = this._checkArgumentTypes(
            importer,
            [AlphaTex1LanguageDefinitions.staffMetaDataSignatures],
            metaData,
            metaData.tag.tag.text.toLowerCase(),
            metaData.arguments
        );
        if (result !== undefined) {
            return result!;
        }

        switch (metaData.tag.tag.text.toLowerCase()) {
            case 'capo':
                staff.capo = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                return ApplyNodeResult.Applied;
            case 'tuning':
                const pitches: SpelledPitch[] = [];
                let hideTuning = false;
                let tuningName = '';
                for (let i = 0; i < metaData.arguments!.arguments.length; i++) {
                    const v = metaData.arguments!.arguments[i];
                    const text = (v as AlphaTexTextNode).text;
                    switch (text) {
                        case 'piano':
                        case 'none':
                        case 'voice':
                            importer.applyStaffNoteKind(staff, AlphaTexStaffNoteKind.Pitched);
                            i = metaData.arguments!.arguments.length;
                            break;
                        // backwards compatibility only
                        case 'hide':
                            hideTuning = true;
                            importer.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT305,
                                message: `This value should be rather specified via the properties.`,
                                start: v.start,
                                end: v.end,
                                severity: AlphaTexDiagnosticsSeverity.Warning
                            });
                            break;
                        default:
                            const t = ModelUtils.parsePitch(text);
                            if (t) {
                                pitches.push(t.pitch);
                            } else if (i === metaData.arguments!.arguments.length - 1 && pitches.length > 0) {
                                tuningName = text;
                                importer.addSemanticDiagnostic({
                                    code: AlphaTexDiagnosticCode.AT305,
                                    message: `This value should be rather specified via the properties.`,
                                    start: v.start,
                                    end: v.end,
                                    severity: AlphaTexDiagnosticsSeverity.Warning
                                });
                            } else {
                                const tuningLetters = Array.from(ModelUtils.tuningLetters).join(',');
                                const accidentalModes = Array.from(ModelUtils.accidentalModeMapping.keys()).join(',');
                                importer.addSemanticDiagnostic({
                                    code: AlphaTexDiagnosticCode.AT209,
                                    message: `Unexpected tuning value '${text}', expected: <note><accidental><octave> where <note>=oneOf(${tuningLetters}) <accidental>=oneOf(${accidentalModes}), <octave>=number`,
                                    start: v.start,
                                    end: v.end,
                                    severity: AlphaTexDiagnosticsSeverity.Error
                                });
                            }
                            break;
                    }
                }

                importer.state.staffHasExplicitTuning.add(staff);
                importer.state.staffTuningApplied.delete(staff);
                staff.stringTuning = new Tuning();
                staff.stringTuning.pitches = pitches;
                staff.stringTuning.name = tuningName;

                this._tuningProperties(importer, staff, staff.stringTuning, metaData);

                if (hideTuning) {
                    if (!staff.track.score.stylesheet.perTrackDisplayTuning) {
                        staff.track.score.stylesheet.perTrackDisplayTuning = new Map<number, boolean>();
                    }
                    staff.track.score.stylesheet.perTrackDisplayTuning!.set(staff.track.index, false);
                }
                return ApplyNodeResult.Applied;
            case 'instrument':
                importer.state.staffTuningApplied.delete(staff);
                this._readTrackInstrument(importer, staff.track, metaData.arguments!);

                return ApplyNodeResult.Applied;
            case 'staffdisplay':
                this._staffDisplayProperties(importer, metaData, undefined, staff, undefined);
                return ApplyNodeResult.Applied;
            case 'bank':
                staff.track.playbackInfo.bank = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                return ApplyNodeResult.Applied;
            case 'lyrics':
                const lyrics: Lyrics = new Lyrics();
                lyrics.startBar = 0;
                lyrics.text = '';
                if (metaData.arguments!.arguments.length === 2) {
                    lyrics.startBar = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    lyrics.text = (metaData.arguments!.arguments[1] as AlphaTexTextNode).text;
                } else {
                    lyrics.text = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                }
                this._lyricsProperties(importer, lyrics, metaData);
                if (staff.lyrics === null) {
                    staff.lyrics = [];
                }
                staff.lyrics!.push(lyrics);

                return ApplyNodeResult.Applied;
            case 'chord':
                const chord = new Chord();
                this._chordProperties(importer, chord, metaData);
                chord.name = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;

                for (let i = 1; i < metaData.arguments!.arguments.length; i++) {
                    const v = metaData.arguments!.arguments[i];
                    if (v.nodeType === AlphaTexNodeType.Number) {
                        chord.strings.push((v as AlphaTexNumberLiteral).value);
                    } else if (v.nodeType === AlphaTexNodeType.Ident) {
                        const txt = (v as AlphaTexIdentifier).text;
                        if (txt === 'x') {
                            chord.strings.push(-1);
                        } else {
                            importer.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT209,
                                message: `Unexpected chord value '${txt}', expected: 'x'`,
                                severity: AlphaTexDiagnosticsSeverity.Error,
                                start: v.start,
                                end: v.end
                            });
                        }
                    }
                }
                staff.addChord(AlphaTex1LanguageHandler._getChordId(staff, chord.name), chord);
                return ApplyNodeResult.Applied;
            case 'articulation':
                const percussionArticulationNames = importer.state.percussionArticulationNames;
                const articulationName = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                if (articulationName === 'defaults') {
                    for (const [defaultName, defaultValue] of PercussionMapper.instrumentArticulationNames) {
                        percussionArticulationNames.set(defaultName.toLowerCase(), defaultValue);
                        percussionArticulationNames.set(ModelUtils.toArticulationId(defaultName), defaultValue);
                    }
                    return ApplyNodeResult.Applied;
                }

                if (metaData.arguments!.arguments.length === 2) {
                    const number = (metaData.arguments!.arguments[1] as AlphaTexNumberLiteral).value;
                    const articulation = PercussionMapper.getArticulationById(number);
                    if (articulation) {
                        percussionArticulationNames.set(articulationName.toLowerCase(), articulation.uniqueId);
                        return ApplyNodeResult.Applied;
                    } else {
                        const articulations = Array.from(PercussionMapper.instrumentArticulationIds())
                            .map(n => `${n}`)
                            .join(',');
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT209,
                            message: `Unexpected articulation value '${number}', expected: ${articulations}`,
                            start: metaData.arguments!.arguments[1].start,
                            end: metaData.arguments!.arguments[1].end,
                            severity: AlphaTexDiagnosticsSeverity.Error
                        });
                        return ApplyNodeResult.NotAppliedSemanticError;
                    }
                }

                return ApplyNodeResult.Applied;
            case 'accidentals':
                return AlphaTex1LanguageHandler._handleAccidentalMode(importer, metaData.arguments!);
            case 'displaytranspose':
                staff.displayTranspositionPitch =
                    (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value * -1;
                importer.state.staffHasExplicitDisplayTransposition.add(staff);
                return ApplyNodeResult.Applied;
            case 'transpose':
                staff.transpositionPitch = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value * -1;
                return ApplyNodeResult.Applied;
            case 'staffrole':
                const staffRole = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'staff role',
                    AlphaTex1EnumMappings.staffRole
                );
                if (staffRole === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                staff.role = staffRole!;
                return ApplyNodeResult.Applied;
            default:
                return ApplyNodeResult.NotAppliedUnrecognizedMarker;
        }
    }

    public applyBarMetaData(importer: IAlphaTexImporter, bar: Bar, metaData: AlphaTexMetaDataNode): ApplyNodeResult {
        const result = this._checkArgumentTypes(
            importer,
            [AlphaTex1LanguageDefinitions.barMetaDataSignatures],
            metaData,
            metaData.tag.tag.text.toLowerCase(),
            metaData.arguments
        );
        if (result !== undefined) {
            return result!;
        }

        switch (metaData.tag.tag.text.toLowerCase()) {
            case 'sync':
                const syncPoint = this._buildSyncPoint(metaData);
                importer.state.syncPoints.push(syncPoint);
                return ApplyNodeResult.Applied;
            case 'tempo':
                let ti = 0;
                const tempo = (metaData.arguments!.arguments[ti++] as AlphaTexNumberLiteral).value;
                let tempoLabel = '';
                let isVisible = true;
                let ratioPosition = 0;

                while (ti < metaData.arguments!.arguments.length) {
                    switch (metaData.arguments!.arguments[ti].nodeType) {
                        case AlphaTexNodeType.Ident:
                        case AlphaTexNodeType.String:
                            const txt = (metaData.arguments!.arguments[ti] as AlphaTexTextNode).text;
                            if (txt === 'hide') {
                                isVisible = false;
                            } else {
                                tempoLabel = txt;
                            }
                            break;
                        case AlphaTexNodeType.Number:
                            ratioPosition = (metaData.arguments!.arguments[ti] as AlphaTexNumberLiteral).value;
                            break;
                    }
                    ti++;
                }

                let tempoAutomation = bar.masterBar.tempoAutomations.find(a => a.ratioPosition === ratioPosition);
                if (!tempoAutomation) {
                    tempoAutomation = new Automation();
                    bar.masterBar.tempoAutomations.push(tempoAutomation);
                }
                tempoAutomation.isLinear = false;
                tempoAutomation.type = AutomationType.Tempo;
                tempoAutomation.value = tempo;
                tempoAutomation.text = tempoLabel;
                tempoAutomation.ratioPosition = ratioPosition;
                tempoAutomation.isVisible = isVisible;

                return ApplyNodeResult.Applied;
            case 'rc':
                bar.masterBar.repeatCount = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                return ApplyNodeResult.Applied;
            case 'ae':
                for (const e of metaData.arguments!.arguments) {
                    if (e.nodeType === AlphaTexNodeType.Number) {
                        const num = (e as AlphaTexNumberLiteral).value;
                        if (num < 1 || num > 31) {
                            importer.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT211,
                                message: `Value is out of valid range. Allowed range: %s, Actual Value: %s`,
                                severity: AlphaTexDiagnosticsSeverity.Error,
                                start: e.start,
                                end: e.end
                            });
                            return ApplyNodeResult.NotAppliedSemanticError;
                        } else {
                            // Alternate endings bitflag starts from 0
                            bar.masterBar.alternateEndings |= 1 << (num - 1);
                        }
                    } else {
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT202,
                            message: `Unexpected '${AlphaTexNodeType[e.nodeType]}' token. Expected one of following: ${AlphaTexNodeType[AlphaTexNodeType.Number]}`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: e.start,
                            end: e.end
                        });
                    }
                }
                return ApplyNodeResult.Applied;
            case 'ts':
                switch (metaData.arguments!.arguments[0].nodeType) {
                    case AlphaTexNodeType.Number:
                        bar.masterBar.timeSignatureNumerator =
                            (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value | 0;

                        if (bar.masterBar.timeSignatureNumerator < 1 || bar.masterBar.timeSignatureNumerator > 10000) {
                            importer.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT211,
                                message: `Value is out of valid range. Allowed range: 1-10000, Actual Value: ${bar.masterBar.timeSignatureNumerator}`,
                                start: metaData.arguments!.arguments[0].start,
                                end: metaData.arguments!.arguments[0].end,
                                severity: AlphaTexDiagnosticsSeverity.Error
                            });
                        }

                        bar.masterBar.timeSignatureDenominator =
                            (metaData.arguments!.arguments[1] as AlphaTexNumberLiteral).value | 0;

                        if (
                            !AlphaTex1LanguageHandler._timeSignatureDenominators.has(
                                bar.masterBar.timeSignatureDenominator
                            )
                        ) {
                            const valueList = Array.from(AlphaTex1LanguageHandler._timeSignatureDenominators).join(
                                ', '
                            );
                            importer.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT211,
                                message: `Value is out of valid range. Allowed range: ${valueList}, Actual Value: ${bar.masterBar.timeSignatureDenominator}`,
                                start: metaData.arguments!.arguments[0].start,
                                end: metaData.arguments!.arguments[0].end,
                                severity: AlphaTexDiagnosticsSeverity.Error
                            });
                        }

                        break;
                    case AlphaTexNodeType.Ident:
                    case AlphaTexNodeType.String:
                        const tsValue = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                        if (tsValue.toLowerCase() === 'common') {
                            bar.masterBar.timeSignatureCommon = true;
                            bar.masterBar.timeSignatureNumerator = 4;
                            bar.masterBar.timeSignatureDenominator = 4;
                        } else {
                            importer.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT209,
                                message: `Unexpected time signature value '${tsValue}', expected: common or two numbers`,
                                severity: AlphaTexDiagnosticsSeverity.Error,
                                start: metaData.arguments!.arguments[0].start,
                                end: metaData.arguments!.arguments[0].end
                            });
                            return ApplyNodeResult.NotAppliedSemanticError;
                        }
                        break;
                }
                return ApplyNodeResult.Applied;
            case 'beaming':
                return this._parseBeamingRule(importer, metaData, bar.masterBar);
            case 'ks':
                const keySignature = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'key signature',
                    AlphaTex1EnumMappings.keySignature
                );
                if (keySignature === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }

                const keySignatureType = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'key signature type',
                    AlphaTex1EnumMappings.keySignatureType
                );
                if (keySignatureType === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }

                bar.keySignature = keySignature!;
                bar.keySignatureType = keySignatureType!;

                return ApplyNodeResult.Applied;
            case 'clef':
                switch (metaData.arguments!.arguments[0].nodeType) {
                    case AlphaTexNodeType.Ident:
                    case AlphaTexNodeType.String:
                        const clef = AlphaTex1LanguageHandler._parseEnumValue(
                            importer,
                            metaData.arguments!,
                            'clef',
                            AlphaTex1EnumMappings.clef
                        );
                        if (clef === undefined) {
                            return ApplyNodeResult.NotAppliedSemanticError;
                        }
                        bar.clef = clef!;
                        break;

                    case AlphaTexNodeType.Number:
                        const clefValue = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;

                        switch (clefValue) {
                            case 0:
                                bar.clef = Clef.Neutral;
                                break;
                            case 43:
                                bar.clef = Clef.G2;
                                break;
                            case 65:
                                bar.clef = Clef.F4;
                                break;
                            case 48:
                                bar.clef = Clef.C3;
                                break;
                            case 60:
                                bar.clef = Clef.C4;
                                break;
                            default:
                                importer.addSemanticDiagnostic({
                                    code: AlphaTexDiagnosticCode.AT209,
                                    message: `Unexpected clef value '${clefValue}', expected: ${Array.from(AlphaTex1EnumMappings.clef.keys()).join(',')}`,
                                    severity: AlphaTexDiagnosticsSeverity.Error,
                                    start: metaData.arguments!.arguments[0].start,
                                    end: metaData.arguments!.arguments[0].end
                                });
                                return ApplyNodeResult.NotAppliedSemanticError;
                        }

                        break;
                }

                return ApplyNodeResult.Applied;
            case 'section':
                const section = new Section();
                if (metaData.arguments!.arguments.length === 1) {
                    section.text = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                } else {
                    section.marker = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                    section.text = (metaData.arguments!.arguments[1] as AlphaTexTextNode).text;
                }
                bar.masterBar.section = section;
                return ApplyNodeResult.Applied;
            case 'tf':
                switch (metaData.arguments!.arguments[0].nodeType) {
                    case AlphaTexNodeType.Ident:
                    case AlphaTexNodeType.String:
                        const tripletFeel = AlphaTex1LanguageHandler._parseEnumValue(
                            importer,
                            metaData.arguments!,
                            'triplet feel',
                            AlphaTex1EnumMappings.tripletFeel
                        );
                        if (tripletFeel === undefined) {
                            return ApplyNodeResult.NotAppliedSemanticError;
                        }
                        bar.masterBar.tripletFeel = tripletFeel!;
                        break;

                    case AlphaTexNodeType.Number:
                        const tripletFeelValue = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;

                        switch (tripletFeelValue) {
                            case 0:
                                bar.masterBar.tripletFeel = TripletFeel.NoTripletFeel;
                                break;
                            case 1:
                                bar.masterBar.tripletFeel = TripletFeel.Triplet16th;
                                break;
                            case 2:
                                bar.masterBar.tripletFeel = TripletFeel.Triplet8th;
                                break;
                            case 3:
                                bar.masterBar.tripletFeel = TripletFeel.Dotted16th;
                                break;
                            case 4:
                                bar.masterBar.tripletFeel = TripletFeel.Dotted8th;
                                break;
                            case 5:
                                bar.masterBar.tripletFeel = TripletFeel.Scottish16th;
                                break;
                            case 6:
                                bar.masterBar.tripletFeel = TripletFeel.Scottish8th;
                                break;
                            default:
                                importer.addSemanticDiagnostic({
                                    code: AlphaTexDiagnosticCode.AT209,
                                    message: `Unexpected triplet feel value '${tripletFeelValue}', expected: ${Array.from(AlphaTex1EnumMappings.tripletFeel.keys()).join(',')}`,
                                    severity: AlphaTexDiagnosticsSeverity.Error,
                                    start: metaData.arguments!.arguments[0].start,
                                    end: metaData.arguments!.arguments[0].end
                                });
                                return ApplyNodeResult.NotAppliedSemanticError;
                        }

                        break;
                }
                return ApplyNodeResult.Applied;
            case 'barlineleft':
                const barLineLeft = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'bar line',
                    AlphaTex1EnumMappings.barLineStyle
                );
                if (barLineLeft === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                bar.barLineLeft = barLineLeft!;
                return ApplyNodeResult.Applied;
            case 'barlineright':
                const barLineRight = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'bar line',
                    AlphaTex1EnumMappings.barLineStyle
                );
                if (barLineRight === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                bar.barLineRight = barLineRight!;
                return ApplyNodeResult.Applied;
            case 'accidentals':
                return AlphaTex1LanguageHandler._handleAccidentalMode(importer, metaData.arguments!);
            case 'voicemode':
                return AlphaTex1LanguageHandler._handleVoiceMode(importer, metaData.arguments!);
            case 'jump':
                const direction = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'direction',
                    AlphaTex1EnumMappings.direction
                );
                if (direction === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                bar.masterBar.addDirection(direction!);
                return ApplyNodeResult.Applied;
            case 'ottava':
                const ottava = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'clef ottava',
                    AlphaTex1EnumMappings.ottavia
                );
                if (ottava === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                bar.clefOttava = ottava!;
                return ApplyNodeResult.Applied;
            case 'simile':
                const simile = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'simile mark',
                    AlphaTex1EnumMappings.simileMark
                );
                if (simile === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                bar.simileMark = simile!;
                return ApplyNodeResult.Applied;
            case 'width':
                bar.masterBar.displayWidth = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                bar.displayWidth = bar.masterBar.displayWidth;
                return ApplyNodeResult.Applied;
            case 'scale':
                bar.masterBar.displayScale = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                bar.displayScale = bar.masterBar.displayScale;
                return ApplyNodeResult.Applied;
            case 'spd':
                const sustainPedalDown = new SustainPedalMarker();
                sustainPedalDown.pedalType = SustainPedalMarkerType.Down;
                sustainPedalDown.ratioPosition = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                bar.sustainPedals.push(sustainPedalDown);
                return ApplyNodeResult.Applied;
            case 'spu':
                const sustainPedalUp = new SustainPedalMarker();
                sustainPedalUp.pedalType = SustainPedalMarkerType.Up;
                sustainPedalUp.ratioPosition = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                bar.sustainPedals.push(sustainPedalUp);
                return ApplyNodeResult.Applied;
            case 'sph':
                const sustainPedalHold = new SustainPedalMarker();
                sustainPedalHold.pedalType = SustainPedalMarkerType.Hold;
                sustainPedalHold.ratioPosition = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                bar.sustainPedals.push(sustainPedalHold);
                return ApplyNodeResult.Applied;
            case 'ft':
                bar.masterBar.isFreeTime = true;
                return ApplyNodeResult.Applied;
            case 'ro':
                bar.masterBar.isRepeatStart = true;
                return ApplyNodeResult.Applied;
            case 'ac':
                bar.masterBar.isAnacrusis = true;
                return ApplyNodeResult.Applied;
            case 'db':
                bar.masterBar.isDoubleBar = true;
                bar.barLineRight = BarLineStyle.LightLight;
                return ApplyNodeResult.Applied;
            case 'barnumberdisplay':
                const barNumberDisplay = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    metaData.arguments!,
                    'bar number display',
                    AlphaTex1EnumMappings.barNumberDisplay
                );
                if (barNumberDisplay === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                bar.barNumberDisplay = barNumberDisplay!;
                return ApplyNodeResult.Applied;
            case 'bardisplay':
                this._staffDisplayProperties(importer, metaData, undefined, undefined, bar);
                return ApplyNodeResult.Applied;
            case 'barnumber':
                switch (metaData.arguments!.arguments[0].nodeType) {
                    case AlphaTexNodeType.Number:
                        bar.masterBar.customBarNumber = (
                            metaData.arguments!.arguments[0] as AlphaTexNumberLiteral
                        ).value;
                        break;
                    case AlphaTexNodeType.String:
                        bar.masterBar.customBarNumberText = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                        break;
                }

                bar.scoreDisplay ??= {};
                bar.scoreDisplay!.barNumber = BarNumberDisplay.AllBars;
                bar.tabDisplay ??= {};
                bar.tabDisplay!.barNumber = BarNumberDisplay.AllBars;
                bar.slashDisplay ??= {};
                bar.slashDisplay!.barNumber = BarNumberDisplay.AllBars;
                bar.numberedDisplay ??= {};
                bar.numberedDisplay!.barNumber = BarNumberDisplay.AllBars;
                return ApplyNodeResult.Applied;
            default:
                return ApplyNodeResult.NotAppliedUnrecognizedMarker;
        }
    }

    private _parseBeamingRule(importer: IAlphaTexImporter, metaData: AlphaTexMetaDataNode, masterBar: MasterBar) {
        let duration = Duration.Eighth;
        const groupSizes: number[] = [];

        const durationValue = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
        switch (durationValue) {
            case 4:
                duration = Duration.QuadrupleWhole;
                break;
            case 8:
                duration = Duration.Eighth;
                break;
            case 16:
                duration = Duration.Sixteenth;
                break;
            case 32:
                duration = Duration.ThirtySecond;
                break;
            default:
                importer.addSemanticDiagnostic({
                    code: AlphaTexDiagnosticCode.AT209,
                    message: `Value is out of valid range. Allowed range: 4,8,16 or 32, Actual Value: ${durationValue}`,
                    severity: AlphaTexDiagnosticsSeverity.Error,
                    start: metaData.arguments!.arguments[0].start,
                    end: metaData.arguments!.arguments[0].end
                });
                return ApplyNodeResult.NotAppliedSemanticError;
        }

        for (let i = 1; i < metaData.arguments!.arguments.length; i++) {
            const groupSize = (metaData.arguments!.arguments[i] as AlphaTexNumberLiteral).value;
            if (groupSize < 1) {
                importer.addSemanticDiagnostic({
                    code: AlphaTexDiagnosticCode.AT209,
                    message: `Value is out of valid range. Allowed range: >0, Actual Value: ${durationValue}`,
                    severity: AlphaTexDiagnosticsSeverity.Error,
                    start: metaData.arguments!.arguments[i].start,
                    end: metaData.arguments!.arguments[i].end
                });
                return ApplyNodeResult.NotAppliedSemanticError;
            }
            groupSizes.push((metaData.arguments!.arguments[i] as AlphaTexNumberLiteral).value);
        }

        if (!masterBar.beamingRules) {
            masterBar.beamingRules = new BeamingRules();
        }
        masterBar.beamingRules!.groups.set(duration, groupSizes);
        return ApplyNodeResult.Applied;
    }

    private static _handleAccidentalMode(importer: IAlphaTexImporter, args: AlphaTexArgumentList): ApplyNodeResult {
        const accidentalMode = AlphaTex1LanguageHandler._parseEnumValue(
            importer,
            args,
            'accidental mode',
            AlphaTex1EnumMappings.alphaTexAccidentalMode
        );
        if (accidentalMode === undefined) {
            return ApplyNodeResult.NotAppliedSemanticError;
        }
        importer.state.accidentalMode = accidentalMode!;
        return ApplyNodeResult.Applied;
    }

    private static _handleVoiceMode(importer: IAlphaTexImporter, args: AlphaTexArgumentList): ApplyNodeResult {
        const voiceMode = AlphaTex1LanguageHandler._parseEnumValue(
            importer,
            args,
            'voice mode',
            AlphaTex1EnumMappings.alphaTexVoiceMode
        );
        if (voiceMode === undefined) {
            return ApplyNodeResult.NotAppliedSemanticError;
        }
        importer.state.voiceMode = voiceMode!;
        return ApplyNodeResult.Applied;
    }

    private static _getChordId(currentStaff: Staff, chordName: string): string {
        return chordName.toLowerCase() + currentStaff.index + currentStaff.track.index;
    }

    private _buildSyncPoint(metaData: AlphaTexMetaDataNode): FlatSyncPoint {
        const barIndex = (metaData.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
        const barOccurence = (metaData.arguments!.arguments[1] as AlphaTexNumberLiteral).value;
        const millisecondOffset = (metaData.arguments!.arguments[2] as AlphaTexNumberLiteral).value;
        let barPosition = 0;
        if (metaData.arguments!.arguments.length > 3) {
            barPosition = (metaData.arguments!.arguments[3] as AlphaTexNumberLiteral).value;
        }

        return {
            barIndex,
            barOccurence,
            barPosition,
            millisecondOffset
        };
    }

    private _validateArgumentTypes(
        importer: IAlphaTexImporter,
        signatures: AlphaTexSignatureDefinition[],
        parent: AlphaTexAstNode,
        args: AlphaTexArgumentList | undefined
    ) {
        if (!args) {
            const hasEmptyParameterOverload = signatures.some(
                c =>
                    c.parameters.length === 0 ||
                    !c.parameters.some(
                        v =>
                            v.parseMode === ArgumentListParseTypesMode.Required ||
                            v.parseMode === ArgumentListParseTypesMode.RequiredAsFloat ||
                            v.parseMode === ArgumentListParseTypesMode.RequiredAsValueList
                    )
            );

            if (hasEmptyParameterOverload) {
                return true;
            }

            importer.addSemanticDiagnostic({
                code: AlphaTexDiagnosticCode.AT219,
                message: `Error parsing arguments: no overload matched arguments ${AlphaTex1MetaDataReader.generateSignaturesFromArguments(undefined)}. Signatures: ${AlphaTex1MetaDataReader.generateSignatures(signatures)}`,
                severity: AlphaTexDiagnosticsSeverity.Error,
                start: parent.start,
                end: parent.end
            });
            return false;
        }

        if (args.validated) {
            return true;
        }

        let error = false;
        const candidates = new Map<number, SignatureResolutionInfo>(
            signatures.map((v, i) => [
                i,
                {
                    signature: v,
                    parameterIndex: 0,
                    parameterValueMatches: 0,
                    parameterHasValues: false
                } as SignatureResolutionInfo
            ])
        );

        const parseFull = importer.parseMode === AlphaTexParseMode.Full;
        const trackValue = parseFull
            ? (value: IAlphaTexAstNode, overloadIndex: number) => {
                  const overload = candidates.get(overloadIndex)!;
                  const valueNode = value as IAlphaTexArgumentValue;
                  if (!valueNode.parameterIndices) {
                      valueNode.parameterIndices = new Map<number, number>();
                  }
                  valueNode.parameterIndices.set(overloadIndex, overload.parameterIndex);
              }
            : (_value: IAlphaTexAstNode, _overloadIndex: number) => {};

        for (const value of args.arguments) {
            AlphaTex1MetaDataReader.filterSignatureCandidates(candidates, value, false, trackValue);
            if (candidates.size === 0) {
                break;
            }
        }

        const allCandidates = parseFull ? Array.from(candidates.entries()) : undefined;
        AlphaTex1MetaDataReader.filterIncompleteCandidates(candidates);

        if (candidates.size === 0) {
            importer.addSemanticDiagnostic({
                code: AlphaTexDiagnosticCode.AT219,
                message: `Error parsing arguments: no overload matched arguments ${AlphaTex1MetaDataReader.generateSignaturesFromArguments(args.arguments)}. Signatures:\n${AlphaTex1MetaDataReader.generateSignatures(signatures)}`,
                severity: AlphaTexDiagnosticsSeverity.Error,
                start: args.start,
                end: args.end
            });
            error = true;
        }

        if (allCandidates) {
            // sort by how well the candidate matches
            AlphaTex1MetaDataReader.sortCandidates(allCandidates);
            args.signatureCandidateIndices = allCandidates.map(c => c[0]);
        }

        return !error;
    }

    private _headerFooterStyle(
        importer: IAlphaTexImporter,
        score: Score,
        element: ScoreSubElement,
        metaData: AlphaTexMetaDataNode,
        startIndex: number = 1
    ) {
        const remaining = metaData.arguments!.arguments.length - startIndex;
        if (remaining < 1) {
            return;
        }

        const style = ModelUtils.getOrCreateHeaderFooterStyle(score, element);
        if (style.isVisible === undefined) {
            style.isVisible = true;
        }

        const value = (metaData.arguments!.arguments[startIndex] as AlphaTexTextNode).text;
        if (value) {
            style.template = value;
        } else {
            style.isVisible = false;
        }

        if (remaining < 2) {
            return;
        }

        const textAlign = AlphaTex1LanguageHandler._parseEnumValue(
            importer,
            metaData.arguments!,
            'textAlign',
            AlphaTex1EnumMappings.textAlign,
            startIndex + 1
        );
        if (textAlign === undefined) {
            return;
        }
        style.textAlign = textAlign!;
    }

    private _readTrackInstrument(importer: IAlphaTexImporter, track: Track, args: AlphaTexArgumentList) {
        switch (args!.arguments[0].nodeType) {
            case AlphaTexNodeType.Number:
                const instrument = (args!.arguments[0] as AlphaTexNumberLiteral).value;
                if (instrument >= 0 && instrument <= 127) {
                    track.playbackInfo.program = instrument;
                } else {
                    importer.addSemanticDiagnostic({
                        code: AlphaTexDiagnosticCode.AT211,
                        message: `Value is out of valid range. Allowed range: 0-127, Actual Value: ${instrument}`,
                        start: args!.arguments[0].start,
                        end: args!.arguments[0].end,
                        severity: AlphaTexDiagnosticsSeverity.Error
                    });
                }
                break;
            case AlphaTexNodeType.Ident:
            case AlphaTexNodeType.String:
                const instrumentName = (args!.arguments[0] as AlphaTexTextNode).text.toLowerCase();
                if (instrumentName === 'percussion') {
                    for (const staff of track.staves) {
                        // hide tablature by default unless explicitly requested in staff
                        staff.showTablature = false;
                        importer.applyStaffNoteKind(staff, AlphaTexStaffNoteKind.Articulation);
                    }
                    track.playbackInfo.primaryChannel = SynthConstants.PercussionChannel;
                    track.playbackInfo.secondaryChannel = SynthConstants.PercussionChannel;
                    // alphaTex has no drum kits, percussion plays the standard kit
                    track.playbackInfo.program = 0;
                } else {
                    track.playbackInfo.program = AlphaTex1LanguageHandler._parseInstrumentName(importer, args);
                }
                break;
        }
    }

    private static _parseInstrumentName(importer: IAlphaTexImporter, args: AlphaTexArgumentList): number {
        const name = args.arguments[0] as AlphaTexTextNode;
        const program = GeneralMidi.getValue(name.text);
        if (program >= 0) {
            return program;
        }
        importer.addSemanticDiagnostic({
            code: AlphaTexDiagnosticCode.AT209,
            message: `Unexpected instrument value '${name.text}', expected: a number from 0 to 127, percussion or a General MIDI name like 'acousticguitarsteel'. The acoustic grand piano is used.`,
            severity: AlphaTexDiagnosticsSeverity.Warning,
            start: name.start,
            end: name.end
        });
        return 0;
    }

    private _chordProperties(importer: IAlphaTexImporter, chord: Chord, metaData: AlphaTexMetaDataNode) {
        if (!metaData.properties) {
            return;
        }

        for (const p of metaData.properties.properties) {
            if (!this._checkProperty(importer, [AlphaTex1LanguageDefinitions.metaDataProperties.get('chord')!], p)) {
                continue;
            }

            switch (p.property.text.toLowerCase()) {
                case 'firstfret':
                    chord.firstFret = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    break;
                case 'showdiagram':
                    chord.showDiagram = AlphaTex1LanguageHandler._booleanLikeValue(p.arguments!.arguments, 0);
                    break;
                case 'showfingering':
                    chord.showFingering = AlphaTex1LanguageHandler._booleanLikeValue(p.arguments!.arguments, 0);
                    break;
                case 'showname':
                    chord.showName = AlphaTex1LanguageHandler._booleanLikeValue(p.arguments!.arguments, 0);
                    break;
                case 'barre':
                    chord.barreFrets = p.arguments!.arguments.map(v => (v as AlphaTexNumberLiteral).value);
                    break;
            }
        }
    }

    private _tuningProperties(
        importer: IAlphaTexImporter,
        staff: Staff,
        tuning: Tuning,
        metaData: AlphaTexMetaDataNode
    ) {
        if (!metaData.properties) {
            return;
        }

        for (const p of metaData.properties.properties) {
            if (!this._checkProperty(importer, [AlphaTex1LanguageDefinitions.metaDataProperties.get('tuning')!], p)) {
                continue;
            }

            switch (p.property.text.toLowerCase()) {
                case 'hide':
                    if (!staff.track.score.stylesheet.perTrackDisplayTuning) {
                        staff.track.score.stylesheet.perTrackDisplayTuning = new Map<number, boolean>();
                    }
                    staff.track.score.stylesheet.perTrackDisplayTuning!.set(staff.track.index, false);
                    break;
                case 'label':
                    tuning.name = (p.arguments!.arguments[0] as AlphaTexStringLiteral).text;
                    break;
            }
        }
    }

    private _lyricsProperties(importer: IAlphaTexImporter, lyrics: Lyrics, metaData: AlphaTexMetaDataNode) {
        if (!metaData.properties) {
            return;
        }

        for (const p of metaData.properties.properties) {
            if (!this._checkProperty(importer, [AlphaTex1LanguageDefinitions.metaDataProperties.get('lyrics')!], p)) {
                continue;
            }

            switch (p.property.text.toLowerCase()) {
                case 'voice':
                    lyrics.voice = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    break;
            }
        }
    }

    /**
     * Parses the value of the beat property `lyrics`: one syllable in lyric syntax, its spaces belong to the
     * syllable.
     */
    private static _parseBeatSyllable(value: string): Lyrics {
        const text = value.trim();
        let joined = '';
        let segmentStart = 0;
        let p = 0;
        while (p < text.length) {
            switch (text.charCodeAt(p)) {
                case 0x5c /* \ */:
                    p++;
                    break;
                case 0x09 /* \t */:
                case 0x0a /* \n */:
                case 0x0d /* \r */:
                case 0x20 /* space */:
                    joined += `${text.substring(segmentStart, p)}+`;
                    segmentStart = p + 1;
                    break;
            }
            p++;
        }
        const syllable = new Lyrics();
        syllable.text = joined + text.substring(segmentStart);
        return syllable;
    }

    private static _booleanLikeValue(args: IAlphaTexArgumentValue[], i: number): boolean {
        if (i >= args.length) {
            return true;
        }

        const v = args[i];
        switch (v.nodeType) {
            case AlphaTexNodeType.String:
            case AlphaTexNodeType.Ident:
                return (v as AlphaTexTextNode).text !== 'false';
            case AlphaTexNodeType.Number:
                return (v as AlphaTexNumberLiteral).value !== 0;
            default:
                return false;
        }
    }

    private _staffDisplayProperties(
        importer: IAlphaTexImporter,
        metaData: AlphaTexMetaDataNode,
        stylesheet: RenderStylesheet | undefined,
        staff: Staff | undefined,
        bar: Bar | undefined
    ) {
        if (!metaData.properties) {
            return;
        }

        // without arguments the properties apply to all staff types supporting them
        const staffTypes: AlphaTexStaffType[] = [];
        if (metaData.arguments) {
            for (const a of metaData.arguments!.arguments) {
                staffTypes.push(
                    AlphaTex1EnumMappings.alphaTexStaffType.get((a as AlphaTexTextNode).text.toLowerCase())!
                );
            }
        }
        const isExplicit = staffTypes.length > 0;
        if (!isExplicit) {
            for (const t of AlphaTex1EnumMappings.alphaTexStaffType.values()) {
                staffTypes.push(t);
            }
        }

        const lookup = [AlphaTex1LanguageDefinitions.metaDataProperties.get(metaData.tag.tag.text.toLowerCase())!];
        for (const p of metaData.properties.properties) {
            if (!this._checkProperty(importer, lookup, p)) {
                continue;
            }

            for (const t of staffTypes) {
                if (!AlphaTex1LanguageHandler._applyStaffDisplayProperty(p, t, stylesheet, staff, bar) && isExplicit) {
                    importer.addSemanticDiagnostic({
                        code: AlphaTexDiagnosticCode.AT307,
                        message: `The property '${p.property.text}' has no effect on the staff type '${AlphaTex1EnumMappings.alphaTexStaffTypeReversed.get(t)}'`,
                        severity: AlphaTexDiagnosticsSeverity.Warning,
                        start: p.start,
                        end: p.end
                    });
                }
            }
        }
    }

    /**
     * Applies the property to the display settings of the staff type on the stylesheet, staff or bar
     * (created on demand). Returns false if the staff type has no such setting.
     */
    private static _applyStaffDisplayProperty(
        p: AlphaTexPropertyNode,
        t: AlphaTexStaffType,
        stylesheet: RenderStylesheet | undefined,
        staff: Staff | undefined,
        bar: Bar | undefined
    ): boolean {
        const name = p.property.text.toLowerCase();
        const value = () => (p.arguments!.arguments[0] as AlphaTexTextNode).text.toLowerCase();
        // all staff types have a bar number display
        let applied = name === 'barnumber';
        const barNumber = (v: BarNumberDisplay | undefined): BarNumberDisplay | undefined =>
            name === 'barnumber' ? AlphaTex1EnumMappings.barNumberDisplay.get(value())! : v;
        // <element>Visibility, <element>Placement and <element>Systems
        const element = (prefix: string, display: ElementDisplay | undefined): ElementDisplay | undefined => {
            if (!name.startsWith(prefix)) {
                return display;
            }
            applied = true;
            const d: ElementDisplay = display ?? {};
            if (name.endsWith('visibility')) {
                d.isVisible = p.arguments
                    ? AlphaTex1LanguageHandler._booleanLikeValue(p.arguments!.arguments, 0)
                    : true;
            } else if (name.endsWith('placement')) {
                d.staffPlacement = AlphaTex1EnumMappings.staffPlacement.get(value())!;
            } else {
                d.systemDisplay = AlphaTex1EnumMappings.systemDisplay.get(value())!;
            }
            return d;
        };

        if (bar && t === AlphaTexStaffType.Score) {
            const c: ScoreBarOverride = bar.scoreDisplay ?? {};
            c.clef = element('clef', c.clef);
            c.keySignature = element('ks', c.keySignature);
            c.timeSignature = element('ts', c.timeSignature);
            c.barNumber = barNumber(c.barNumber);
            bar.scoreDisplay = applied ? c : bar.scoreDisplay;
        } else if (bar && t === AlphaTexStaffType.Tabs) {
            const c: TabBarOverride = bar.tabDisplay ?? {};
            c.clef = element('clef', c.clef);
            c.timeSignature = element('ts', c.timeSignature);
            c.barNumber = barNumber(c.barNumber);
            bar.tabDisplay = applied ? c : bar.tabDisplay;
        } else if (bar && t === AlphaTexStaffType.Slash) {
            const c: SlashBarOverride = bar.slashDisplay ?? {};
            c.keySignature = element('ks', c.keySignature);
            c.timeSignature = element('ts', c.timeSignature);
            c.barNumber = barNumber(c.barNumber);
            bar.slashDisplay = applied ? c : bar.slashDisplay;
        } else if (bar) {
            const c: NumberedBarOverride = bar.numberedDisplay ?? {};
            c.timeSignature = element('ts', c.timeSignature);
            c.barNumber = barNumber(c.barNumber);
            bar.numberedDisplay = applied ? c : bar.numberedDisplay;
        } else if (t === AlphaTexStaffType.Score) {
            const c: ScoreStaffConfig = staff?.scoreConfig ?? stylesheet?.scoreConfig ?? {};
            c.clef = element('clef', c.clef);
            c.keySignature = element('ks', c.keySignature);
            c.timeSignature = element('ts', c.timeSignature);
            c.barNumber = barNumber(c.barNumber);
            if (staff && applied) {
                staff.scoreConfig = c;
            }
        } else if (t === AlphaTexStaffType.Tabs) {
            const c: TabStaffConfig = staff?.tabConfig ?? stylesheet?.tabConfig ?? {};
            c.clef = element('clef', c.clef);
            c.timeSignature = element('ts', c.timeSignature);
            c.rests = element('rests', c.rests);
            c.barNumber = barNumber(c.barNumber);
            if (name === 'rhythm') {
                c.rhythm = AlphaTex1EnumMappings.tabRhythmMode.get(value())!;
                applied = true;
            }
            if (staff && applied) {
                staff.tabConfig = c;
            }
        } else if (t === AlphaTexStaffType.Slash) {
            const c: SlashStaffConfig = staff?.slashConfig ?? stylesheet?.slashConfig ?? {};
            c.keySignature = element('ks', c.keySignature);
            c.timeSignature = element('ts', c.timeSignature);
            c.barNumber = barNumber(c.barNumber);
            if (staff && applied) {
                staff.slashConfig = c;
            }
        } else {
            const c: NumberedStaffConfig = staff?.numberedConfig ?? stylesheet?.numberedConfig ?? {};
            c.timeSignature = element('ts', c.timeSignature);
            c.barNumber = barNumber(c.barNumber);
            if (name === 'notes') {
                c.notes = AlphaTex1EnumMappings.numberedNoteMode.get(value())!;
                applied = true;
            }
            if (staff && applied) {
                staff.numberedConfig = c;
            }
        }
        return applied;
    }

    public applyStructuralMetaData(
        importer: IAlphaTexImporter,
        metaData: AlphaTexMetaDataNode
    ): ApplyStructuralMetaDataResult {
        const result = this._checkArgumentTypes(
            importer,
            [AlphaTex1LanguageDefinitions.structuralMetaDataSignatures],
            metaData,
            metaData.tag.tag.text.toLowerCase(),
            metaData.arguments
        );
        if (result !== undefined) {
            switch (result) {
                case ApplyNodeResult.NotAppliedSemanticError:
                    return ApplyStructuralMetaDataResult.NotAppliedSemanticError;
                case ApplyNodeResult.NotAppliedUnrecognizedMarker:
                    return ApplyStructuralMetaDataResult.NotAppliedUnrecognizedMarker;
            }
        }

        switch (metaData.tag.tag.text.toLowerCase()) {
            case 'staff':
                const staff = importer.startNewStaff();
                this._staffProperties(importer, staff, metaData);

                return ApplyStructuralMetaDataResult.AppliedNewStaff;
            case 'track':
                const track = importer.startNewTrack();

                if (metaData.arguments && metaData.arguments.arguments.length > 0) {
                    track.name = (metaData.arguments!.arguments[0] as AlphaTexTextNode).text;
                    if (metaData.arguments!.arguments.length > 1) {
                        track.shortName = (metaData.arguments!.arguments[1] as AlphaTexTextNode).text;
                    }
                }

                this._trackProperties(importer, track, metaData);

                return ApplyStructuralMetaDataResult.AppliedNewTrack;
            case 'voice':
                importer.startNewVoice();
                return ApplyStructuralMetaDataResult.AppliedNewVoice;
            default:
                return ApplyStructuralMetaDataResult.NotAppliedUnrecognizedMarker;
        }
    }

    private _checkProperty(
        importer: IAlphaTexImporter,
        lookupList: Map<string, AlphaTexSignatureDefinition[] | null>[],
        p: AlphaTexPropertyNode
    ): boolean {
        const result = this._checkArgumentTypes(importer, lookupList, p, p.property.text.toLowerCase(), p.arguments);
        if (result !== undefined) {
            switch (result!) {
                case ApplyNodeResult.Applied:
                case ApplyNodeResult.NotAppliedSemanticError:
                    return false;

                case ApplyNodeResult.NotAppliedUnrecognizedMarker:
                    const knownProps = lookupList.flatMap(l => Array.from(l.keys()));
                    importer.addSemanticDiagnostic({
                        code: AlphaTexDiagnosticCode.AT212,
                        message: `Unrecognized property '${p.property.text}', expected one of ${knownProps}`,
                        severity: AlphaTexDiagnosticsSeverity.Error,
                        start: p.start,
                        end: p.end
                    });
                    return false;
            }
        }

        return true;
    }

    private _staffProperties(importer: IAlphaTexImporter, staff: Staff, metaData: AlphaTexMetaDataNode) {
        if (!metaData.properties) {
            return;
        }

        let showStandardNotation: boolean = false;
        let showTabs: boolean = false;
        let showSlash: boolean = false;
        let showNumbered: boolean = false;

        for (const p of metaData.properties.properties) {
            if (!this._checkProperty(importer, [AlphaTex1LanguageDefinitions.metaDataProperties.get('staff')!], p)) {
                continue;
            }

            switch (p.property.text.toLowerCase()) {
                case 'score':
                    showStandardNotation = true;
                    if (p.arguments && p.arguments.arguments.length > 0) {
                        staff.standardNotationLineCount = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    }
                    break;
                case 'tabs':
                    showTabs = true;
                    break;
                case 'slash':
                    showSlash = true;
                    break;
                case 'numbered':
                    showNumbered = true;
                    break;
            }
        }

        if (showStandardNotation || showTabs || showSlash || showNumbered) {
            staff.showStandardNotation = showStandardNotation;
            staff.showTablature = showTabs;
            staff.showSlash = showSlash;
            staff.showNumbered = showNumbered;
        }
    }

    private _trackProperties(importer: IAlphaTexImporter, track: Track, metaData: AlphaTexMetaDataNode) {
        if (!metaData.properties) {
            return;
        }

        for (const p of metaData.properties.properties) {
            if (!this._checkProperty(importer, [AlphaTex1LanguageDefinitions.metaDataProperties.get('track')!], p)) {
                continue;
            }

            switch (p.property.text.toLowerCase()) {
                case 'color':
                    let color: Color | null;
                    try {
                        color = Color.fromJson((p.arguments!.arguments[0] as AlphaTexTextNode).text);
                    } catch {
                        color = null;
                    }
                    if (color !== null && color.css === null) {
                        track.color = color;
                    } else {
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT213,
                            message: `Invalid format for color`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: p.arguments!.arguments[0].start,
                            end: p.arguments!.arguments[0].end
                        });
                    }
                    break;
                case 'defaultsystemslayout':
                    track.defaultSystemsLayout = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    break;
                case 'systemslayout':
                    track.systemsLayout = p.arguments!.arguments.map(v => (v as AlphaTexNumberLiteral).value);
                    break;
                case 'volume':
                    track.playbackInfo.volume = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    break;
                case 'balance':
                    track.playbackInfo.balance = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    break;
                case 'mute':
                    track.playbackInfo.isMute = true;
                    break;
                case 'solo':
                    track.playbackInfo.isSolo = true;
                    break;
                case 'multibarrest':
                    if (!track.score.stylesheet.perTrackMultiBarRest) {
                        track.score.stylesheet.perTrackMultiBarRest = new Set<number>();
                    }
                    track.score.stylesheet.perTrackMultiBarRest!.add(track.index);
                    break;
                case 'instrument':
                    this._readTrackInstrument(importer, track, p.arguments!);
                    break;
                case 'bank':
                    track.playbackInfo.bank = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    break;
            }
        }
    }

    public applyBeatDurationProperty(importer: IAlphaTexImporter, p: AlphaTexPropertyNode): ApplyNodeResult {
        const result = this._checkArgumentTypes(
            importer,
            [AlphaTex1LanguageDefinitions.durationChangeProperties],
            p,
            p.property.text.toLowerCase(),
            p.arguments
        );
        if (result !== undefined) {
            return result;
        }

        switch (p.property.text.toLowerCase()) {
            case 'tu':
                if (p.arguments!.arguments.length === 2) {
                    importer.state.currentTupletNumerator = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    importer.state.currentTupletDenominator = (
                        p.arguments!.arguments[1] as AlphaTexNumberLiteral
                    ).value;
                } else {
                    const numerator = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    importer.state.currentTupletNumerator = numerator;
                    const denominator = AlphaTex1LanguageHandler._getTupletDenominator(numerator);
                    if (denominator < 0) {
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT209,
                            message: `Unexpected default tuplet value '${numerator}', expected: 3, 5, 6, 7, 9, 10, 11 or 12`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: p.arguments!.arguments[0].start,
                            end: p.arguments!.arguments[0].end
                        });
                        importer.state.currentTupletNumerator = -1;
                        importer.state.currentTupletDenominator = -1;
                    } else {
                        importer.state.currentTupletDenominator = denominator;
                    }
                }
                return ApplyNodeResult.Applied;
        }

        return ApplyNodeResult.NotAppliedUnrecognizedMarker;
    }
    private static _getTupletDenominator(numerator: number) {
        switch (numerator) {
            case 3:
                return 2;
            case 5:
                return 4;
            case 6:
                return 4;
            case 7:
                return 4;
            case 9:
                return 8;
            case 10:
                return 8;
            case 11:
                return 8;
            case 12:
                return 8;
            default:
                return -1;
        }
    }

    private _allKnownBarMetaDataTags: Set<string> | undefined = undefined;
    public get allKnownMetaDataTags() {
        if (!this._allKnownBarMetaDataTags) {
            this._allKnownBarMetaDataTags = new Set<string>();
            const lists: Iterable<string>[] = [
                AlphaTex1LanguageDefinitions.scoreMetaDataSignatures.keys(),
                AlphaTex1LanguageDefinitions.structuralMetaDataSignatures.keys(),
                AlphaTex1LanguageDefinitions.staffMetaDataSignatures.keys(),
                AlphaTex1LanguageDefinitions.barMetaDataSignatures.keys()
            ];
            for (const l of lists) {
                for (const v of l) {
                    this._allKnownBarMetaDataTags.add(v);
                }
            }
        }
        return this._allKnownBarMetaDataTags;
    }

    private _knownScoreMetaDataTags: Set<string> | undefined = undefined;
    public get knownScoreMetaDataTags() {
        if (!this._knownScoreMetaDataTags) {
            this._knownScoreMetaDataTags = new Set<string>(AlphaTex1LanguageDefinitions.scoreMetaDataSignatures.keys());
        }
        return this._knownScoreMetaDataTags;
    }

    private _knownStructuralMetaDataTags: Set<string> | undefined = undefined;
    public get knownStructuralMetaDataTags() {
        if (!this._knownStructuralMetaDataTags) {
            this._knownStructuralMetaDataTags = new Set<string>(
                AlphaTex1LanguageDefinitions.structuralMetaDataSignatures.keys()
            );
        }
        return this._knownStructuralMetaDataTags;
    }

    private _knownBarMetaDataTags: Set<string> | undefined = undefined;
    public get knownBarMetaDataTags() {
        if (!this._knownBarMetaDataTags) {
            this._knownBarMetaDataTags = new Set<string>(AlphaTex1LanguageDefinitions.barMetaDataSignatures.keys());
        }
        return this._knownBarMetaDataTags;
    }

    private _knownStaffMetaDataTags: Set<string> | undefined = undefined;
    public get knownStaffMetaDataTags() {
        if (!this._knownStaffMetaDataTags) {
            this._knownStaffMetaDataTags = new Set<string>(AlphaTex1LanguageDefinitions.staffMetaDataSignatures.keys());
        }
        return this._knownStaffMetaDataTags;
    }

    private _knownBeatDurationProperties: Set<string> | undefined = undefined;
    public get knownBeatDurationProperties() {
        if (!this._knownBeatDurationProperties) {
            this._knownBeatDurationProperties = new Set<string>(
                AlphaTex1LanguageDefinitions.durationChangeProperties.keys()
            );
        }
        return this._knownBeatDurationProperties;
    }

    private _knownBeatProperties: Set<string> | undefined = undefined;
    public get knownBeatProperties() {
        if (!this._knownBeatProperties) {
            this._knownBeatProperties = new Set<string>(AlphaTex1LanguageDefinitions.beatProperties.keys());
        }
        return this._knownBeatProperties;
    }

    private _knownNoteProperties: Set<string> | undefined = undefined;
    public get knownNoteProperties() {
        if (!this._knownNoteProperties) {
            this._knownNoteProperties = new Set<string>(AlphaTex1LanguageDefinitions.noteProperties.keys());
        }
        return this._knownNoteProperties;
    }

    /**
     * Whether a sound change on the beat is the sound the track starts with.
     */
    private static _isTrackStart(beat: Beat): boolean {
        return beat.index === 0 && beat.voice.bar.index === 0;
    }

    public applyBeatProperty(importer: IAlphaTexImporter, beat: Beat, p: AlphaTexPropertyNode): ApplyNodeResult {
        const tag = p.property.text.toLowerCase();
        const result = this._checkArgumentTypes(
            importer,
            [AlphaTex1LanguageDefinitions.beatProperties],
            p,
            tag,
            p.arguments
        );
        if (result !== undefined) {
            return result;
        }

        switch (tag) {
            case 'f':
                beat.fade = FadeType.FadeIn;
                return ApplyNodeResult.Applied;
            case 'fo':
                beat.fade = FadeType.FadeOut;
                return ApplyNodeResult.Applied;
            case 'vs':
                beat.fade = FadeType.VolumeSwell;
                return ApplyNodeResult.Applied;
            case 'v':
                beat.vibrato = VibratoType.Slight;
                return ApplyNodeResult.Applied;
            case 'vw':
                beat.vibrato = VibratoType.Wide;
                return ApplyNodeResult.Applied;
            case 's':
                beat.slap = true;
                return ApplyNodeResult.Applied;
            case 'p':
                beat.pop = true;
                return ApplyNodeResult.Applied;
            case 'tt':
                beat.tap = true;
                return ApplyNodeResult.Applied;
            case 'txt':
                beat.text = (p.arguments!.arguments[0] as AlphaTexTextNode).text;
                return ApplyNodeResult.Applied;
            case 'restdisplaypitch': {
                const pitch = ModelUtils.parsePitch((p.arguments!.arguments[0] as AlphaTexTextNode).text);
                if (pitch !== null) {
                    beat.restDisplayTone = pitch.noteTone;
                    beat.restDisplayOctave = pitch.noteOctave - 1;
                } else {
                    importer.addSemanticDiagnostic({
                        code: AlphaTexDiagnosticCode.AT212,
                        message: `Invalid pitch value '${(p.arguments!.arguments[0] as AlphaTexTextNode).text}', expected format like 'C5' or 'G4'`,
                        severity: AlphaTexDiagnosticsSeverity.Error,
                        start: p.arguments!.arguments[0].start,
                        end: p.arguments!.arguments[0].end
                    });
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                return ApplyNodeResult.Applied;
            }
            case 'lyrics':
                let lyricsLine = 0;
                let lyricsText = '';
                if (p.arguments!.arguments.length === 2) {
                    lyricsLine = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    lyricsText = (p.arguments!.arguments[1] as AlphaTexTextNode).text;
                } else {
                    lyricsText = (p.arguments!.arguments[0] as AlphaTexTextNode).text;
                }

                // beats are mapped to syllables when the score is finished
                if (!importer.state.beatLyrics.has(beat)) {
                    importer.state.beatLyrics.set(beat, new Lyrics());
                }
                const syllable = AlphaTex1LanguageHandler._parseBeatSyllable(lyricsText);
                importer.state.beatLyrics
                    .get(beat)!
                    .setSyllable(lyricsLine, syllable.getSyllable(0), syllable.getConnector(0));
                return ApplyNodeResult.Applied;
            case 'dd':
                beat.dots = 2;
                return ApplyNodeResult.Applied;
            case 'd':
                beat.dots = 1;
                return ApplyNodeResult.Applied;
            case 'su':
                beat.pickStroke = PickStroke.Up;
                return ApplyNodeResult.Applied;
            case 'sd':
                beat.pickStroke = PickStroke.Down;
                return ApplyNodeResult.Applied;
            case 'tu':
                if (p.arguments!.arguments.length === 2) {
                    beat.tupletNumerator = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    beat.tupletDenominator = (p.arguments!.arguments[1] as AlphaTexNumberLiteral).value;
                } else {
                    const numerator = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                    beat.tupletNumerator = numerator;
                    const denominator = AlphaTex1LanguageHandler._getTupletDenominator(numerator);
                    if (denominator < 0) {
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT209,
                            message: `Unexpected default tuplet value '${numerator}', expected: 3, 5, 6, 7, 9, 10, 11 or 12`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: p.arguments!.arguments[0].start,
                            end: p.arguments!.arguments[0].end
                        });
                        beat.tupletNumerator = -1;
                        beat.tupletDenominator = -1;
                        return ApplyNodeResult.NotAppliedSemanticError;
                    } else {
                        beat.tupletDenominator = denominator;
                    }
                }
                return ApplyNodeResult.Applied;
            case 'tb':
            case 'tbe':
                let tbi = 0;
                let typeAndStyle = true;
                let typeSet = false;
                while (typeAndStyle) {
                    switch (p.arguments!.arguments[tbi].nodeType) {
                        case AlphaTexNodeType.Ident:
                        case AlphaTexNodeType.String:
                            const txt = (p.arguments!.arguments[tbi] as AlphaTexTextNode).text.toLowerCase();
                            if (AlphaTex1EnumMappings.whammyType.has(txt)) {
                                beat.whammyBarType = AlphaTex1EnumMappings.whammyType.get(txt)!;
                                typeSet = true;
                                tbi++;
                            } else if (AlphaTex1EnumMappings.bendStyle.has(txt)) {
                                beat.whammyStyle = AlphaTex1EnumMappings.bendStyle.get(txt)!;
                                tbi++;
                            } else {
                                // will trigger semantic error on type
                                if (typeSet) {
                                    AlphaTex1LanguageHandler._parseEnumValue(
                                        importer,
                                        p.arguments!,
                                        'whammy style',
                                        AlphaTex1EnumMappings.bendStyle,
                                        tbi
                                    );
                                } else {
                                    AlphaTex1LanguageHandler._parseEnumValue(
                                        importer,
                                        p.arguments!,
                                        'whammy type',
                                        AlphaTex1EnumMappings.whammyType,
                                        tbi
                                    );
                                }

                                return ApplyNodeResult.NotAppliedSemanticError;
                            }
                            break;
                        default:
                            typeAndStyle = false;
                            break;
                    }
                }

                const points = this._getBendPoints(importer, p, tbi, tag === 'tbe');
                if (points) {
                    for (const point of points) {
                        beat.addWhammyBarPoint(point);
                    }
                }

                return ApplyNodeResult.Applied;
            case 'bu':
                AlphaTex1LanguageHandler._applyBrush(beat, p, BrushType.BrushUp, 0.25);
                return ApplyNodeResult.Applied;
            case 'bd':
                AlphaTex1LanguageHandler._applyBrush(beat, p, BrushType.BrushDown, 0.25);
                return ApplyNodeResult.Applied;
            case 'au':
                AlphaTex1LanguageHandler._applyBrush(beat, p, BrushType.ArpeggioUp, 1);
                return ApplyNodeResult.Applied;
            case 'ad':
                AlphaTex1LanguageHandler._applyBrush(beat, p, BrushType.ArpeggioDown, 1);
                return ApplyNodeResult.Applied;
            case 'ch':
                const chordName: string = (p.arguments!.arguments[0] as AlphaTexTextNode).text;
                const chordId: string = AlphaTex1LanguageHandler._getChordId(beat.voice.bar.staff, chordName);
                if (!beat.voice.bar.staff.hasChord(chordId)) {
                    const chord: Chord = new Chord();
                    chord.showDiagram = false;
                    chord.name = chordName;
                    beat.voice.bar.staff.addChord(chordId, chord);
                }
                beat.chordId = chordId;
                return ApplyNodeResult.Applied;
            case 'gr':
                if (p.arguments && p.arguments.arguments.length > 0) {
                    const graceType = AlphaTex1LanguageHandler._parseEnumValue(
                        importer,
                        p.arguments!,
                        'whammy style',
                        AlphaTex1EnumMappings.graceType
                    );
                    if (graceType === undefined) {
                        return ApplyNodeResult.NotAppliedSemanticError;
                    }
                    beat.graceType = graceType!;
                } else {
                    beat.graceType = GraceType.BeforeBeat;
                }
                beat.graceSlash = beat.graceType === GraceType.BeforeBeat;
                return ApplyNodeResult.Applied;
            case 'graceslash':
                beat.graceSlash = p.arguments
                    ? AlphaTex1LanguageHandler._booleanLikeValue(p.arguments!.arguments, 0)
                    : true;
                return ApplyNodeResult.Applied;
            case 'size':
                const beatSize = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    p.arguments!,
                    'beat size',
                    AlphaTex1EnumMappings.beatSize
                );
                if (beatSize === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                beat.size = beatSize!;
                return ApplyNodeResult.Applied;
            case 'dy':
                const dyn = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    p.arguments!,
                    'dynamic',
                    AlphaTex1EnumMappings.dynamicValue
                );
                if (dyn === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                beat.dynamics = dyn!;
                beat.showDynamics = true;
                importer.state.currentDynamics = dyn!;
                return ApplyNodeResult.Applied;
            case 'cre':
                beat.crescendo = CrescendoType.Crescendo;
                return ApplyNodeResult.Applied;
            case 'dec':
                beat.crescendo = CrescendoType.Decrescendo;
                return ApplyNodeResult.Applied;
            case 'tempo':
                // NOTE: playbackRatio is calculated on score finish when playback positions are known
                const tempo = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                let tempoLabel = '';
                let isVisible = true;

                if (p.arguments!.arguments.length > 2) {
                    tempoLabel = (p.arguments!.arguments[1] as AlphaTexTextNode).text;
                    const hideText = (p.arguments!.arguments[2] as AlphaTexTextNode).text;
                    if (hideText === 'hide') {
                        isVisible = false;
                    } else {
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT209,
                            message: `Unexpected third tempo property value '${hideText}', expected: 'hide'`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: p.arguments!.arguments[2].start,
                            end: p.arguments!.arguments[2].end
                        });
                        return ApplyNodeResult.NotAppliedSemanticError;
                    }
                } else if (p.arguments!.arguments.length > 1) {
                    tempoLabel = (p.arguments!.arguments[1] as AlphaTexTextNode).text;
                    if (tempoLabel === 'hide') {
                        isVisible = false;
                        tempoLabel = '';
                    }
                }

                const tempoAutomation = new Automation();
                tempoAutomation.isLinear = false;
                tempoAutomation.type = AutomationType.Tempo;
                tempoAutomation.value = tempo;
                tempoAutomation.text = tempoLabel;
                tempoAutomation.isVisible = isVisible;
                beat.automations.push(tempoAutomation);
                beat.voice.bar.masterBar.tempoAutomations.push(tempoAutomation);
                return ApplyNodeResult.Applied;
            case 'volume':
                // NOTE: playbackRatio is calculated on score finish when playback positions are known
                const volumeAutomation: Automation = new Automation();
                volumeAutomation.type = AutomationType.Volume;
                volumeAutomation.value = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                beat.automations.push(volumeAutomation);
                return ApplyNodeResult.Applied;
            case 'balance':
                // NOTE: playbackRatio is calculated on score finish when playback positions are known
                const balanceAutomation: Automation = new Automation();
                balanceAutomation.type = AutomationType.Balance;
                balanceAutomation.value = ModelUtils.clamp(
                    (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value,
                    0,
                    16
                );
                beat.automations.push(balanceAutomation);
                return ApplyNodeResult.Applied;
            case 'tp':
                const tremolo = new TremoloPickingEffect();
                beat.tremoloPicking = tremolo;
                if (p.arguments && p.arguments.arguments.length > 0) {
                    if (p.arguments.arguments.length > 0) {
                        const tremoloMarks = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                        if (
                            tremoloMarks >= TremoloPickingEffect.minMarks &&
                            tremoloMarks <= TremoloPickingEffect.maxMarks
                        ) {
                            tremolo.marks = tremoloMarks;
                        } else {
                            switch (tremoloMarks) {
                                // backwards compatibility
                                case 8:
                                    tremolo.marks = 1;
                                    break;
                                case 16:
                                    tremolo.marks = 2;
                                    break;
                                case 32:
                                    tremolo.marks = 3;
                                    break;
                                default:
                                    importer.addSemanticDiagnostic({
                                        code: AlphaTexDiagnosticCode.AT209,
                                        message: `Unexpected tremolo marks value '${tremoloMarks}, expected: ${TremoloPickingEffect.minMarks}-${TremoloPickingEffect.maxMarks}, or legacy: 8, 16 or 32`,
                                        severity: AlphaTexDiagnosticsSeverity.Error,
                                        start: p.arguments!.arguments[0].start,
                                        end: p.arguments!.arguments[0].end
                                    });
                                    return ApplyNodeResult.NotAppliedSemanticError;
                            }
                        }
                    }
                    if (p.arguments.arguments.length > 1) {
                        const tremoloStyle = AlphaTex1LanguageHandler._parseEnumValue(
                            importer,
                            p.arguments!,
                            'tremolo picking style',
                            AlphaTex1EnumMappings.tremoloPickingStyle,
                            1
                        );
                        if (tremoloStyle === undefined) {
                            return ApplyNodeResult.NotAppliedSemanticError;
                        }
                        tremolo.style = tremoloStyle;
                    }
                }
                return ApplyNodeResult.Applied;
            case 'spd':
                AlphaTex1LanguageHandler._applySustainPedal(importer, beat, SustainPedalMarkerType.Down);
                return ApplyNodeResult.Applied;
            case 'sph':
                AlphaTex1LanguageHandler._applySustainPedal(importer, beat, SustainPedalMarkerType.Hold);
                return ApplyNodeResult.Applied;
            case 'spu':
                AlphaTex1LanguageHandler._applySustainPedal(importer, beat, SustainPedalMarkerType.Up);
                return ApplyNodeResult.Applied;
            case 'spe':
                AlphaTex1LanguageHandler._applySustainPedal(importer, beat, SustainPedalMarkerType.Up, true);
                return ApplyNodeResult.Applied;
            case 'slashed':
                beat.slashed = true;
                return ApplyNodeResult.Applied;
            case 'ds':
                beat.deadSlapped = true;
                if (beat.notes.length === 1 && beat.notes[0].isDead) {
                    beat.removeNote(beat.notes[0]);
                }
                return ApplyNodeResult.Applied;
            case 'glpf':
                beat.golpe = GolpeType.Finger;
                return ApplyNodeResult.Applied;
            case 'glpt':
                beat.golpe = GolpeType.Thumb;
                return ApplyNodeResult.Applied;
            case 'waho':
                beat.wahPedal = WahPedal.Open;
                return ApplyNodeResult.Applied;
            case 'wahc':
                beat.wahPedal = WahPedal.Closed;
                return ApplyNodeResult.Applied;
            case 'barre':
                beat.barreFret = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                beat.barreShape = BarreShape.Full;
                if (p.arguments!.arguments.length > 1) {
                    const barreShape = AlphaTex1LanguageHandler._parseEnumValue(
                        importer,
                        p.arguments!,
                        'barre shape',
                        AlphaTex1EnumMappings.barreShape,
                        1
                    );
                    if (barreShape === undefined) {
                        return ApplyNodeResult.NotAppliedSemanticError;
                    }
                    beat.barreShape = barreShape!;
                }
                return ApplyNodeResult.Applied;
            case 'rasg':
                const rasg = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    p.arguments!,
                    'rasgueado pattern',
                    AlphaTex1EnumMappings.rasgueado
                );
                if (rasg === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                beat.rasgueado = rasg!;
                return ApplyNodeResult.Applied;
            case 'ot':
                const ottava = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    p.arguments!,
                    'ottava',
                    AlphaTex1EnumMappings.ottavia
                );
                if (ottava === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                beat.ottava = ottava!;
                return ApplyNodeResult.Applied;
            case 'legatoorigin':
                beat.isLegatoOrigin = true;
                return AlphaTex1LanguageHandler._parseCurveDirection(importer, p, 0, d => {
                    beat.legatoDirection = d;
                });
            case 'instrument':
                let program = 0;

                switch (p.arguments!.arguments[0].nodeType) {
                    case AlphaTexNodeType.Ident:
                    case AlphaTexNodeType.String:
                        program = AlphaTex1LanguageHandler._parseInstrumentName(importer, p.arguments!);
                        break;

                    case AlphaTexNodeType.Number:
                        program = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                        break;
                }

                if (AlphaTex1LanguageHandler._isTrackStart(beat)) {
                    beat.voice.bar.staff.track.playbackInfo.program = program;
                } else {
                    const instrumentAutomation = new Automation();
                    instrumentAutomation.isLinear = false;
                    instrumentAutomation.type = AutomationType.Instrument;
                    instrumentAutomation.value = program;
                    beat.automations.push(instrumentAutomation);
                }
                return ApplyNodeResult.Applied;
            case 'bank':
                const bank = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                if (AlphaTex1LanguageHandler._isTrackStart(beat)) {
                    beat.voice.bar.staff.track.playbackInfo.bank = bank;
                } else {
                    const bankAutomation = new Automation();
                    bankAutomation.isLinear = false;
                    bankAutomation.type = AutomationType.Bank;
                    bankAutomation.value = bank;
                    beat.automations.push(bankAutomation);
                }
                return ApplyNodeResult.Applied;
            case 'fermata':
                const fermataType = AlphaTex1LanguageHandler._parseEnumValue(
                    importer,
                    p.arguments!,
                    'fermata',
                    AlphaTex1EnumMappings.fermataType
                );
                if (fermataType === undefined) {
                    return ApplyNodeResult.NotAppliedSemanticError;
                }

                const fermata = new Fermata();
                fermata.type = fermataType!;

                if (p.arguments!.arguments.length > 1) {
                    fermata.length = (p.arguments!.arguments[1] as AlphaTexNumberLiteral).value;
                }

                beat.fermata = fermata;
                return ApplyNodeResult.Applied;

            case 'beam':
                const beamMode = (p.arguments!.arguments[0] as AlphaTexTextNode).text;
                switch (beamMode.toLowerCase()) {
                    case 'invert':
                        beat.invertBeamDirection = true;
                        break;
                    case 'up':
                        beat.preferredBeamDirection = BeamDirection.Up;
                        break;
                    case 'down':
                        beat.preferredBeamDirection = BeamDirection.Down;
                        break;
                    case 'auto':
                        beat.beamingMode = BeatBeamingMode.Auto;
                        break;
                    case 'split':
                        beat.beamingMode = BeatBeamingMode.ForceSplitToNext;
                        break;
                    case 'merge':
                        beat.beamingMode = BeatBeamingMode.ForceMergeWithNext;
                        break;
                    case 'splitsecondary':
                        beat.beamingMode = BeatBeamingMode.ForceSplitOnSecondaryToNext;
                        break;
                    default:
                        const allowedValues = ['invert', 'up', 'down', 'auto', 'split', 'merge', 'splitsecondary'];
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT209,
                            message: `Unexpected beam value '${beamMode}', expected: ${allowedValues.join(',')}`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: p.arguments!.arguments[0].start,
                            end: p.arguments!.arguments[0].end
                        });
                        return ApplyNodeResult.NotAppliedSemanticError;
                }
                return ApplyNodeResult.Applied;
            case 'timer':
                beat.showTimer = true;
                return ApplyNodeResult.Applied;
            case 'displayduration': {
                const argument = p.arguments!.arguments[0] as AlphaTexNumberLiteral;
                const value = argument.value;
                if (!Number.isFinite(value) || value <= 0) {
                    importer.addSemanticDiagnostic({
                        code: AlphaTexDiagnosticCode.AT211,
                        message: `Invalid value for displayDuration: ${value}`,
                        start: argument.start,
                        end: argument.end,
                        severity: AlphaTexDiagnosticsSeverity.Error
                    });
                    return ApplyNodeResult.NotAppliedSemanticError;
                }
                beat.overrideDisplayDuration = value;
                return ApplyNodeResult.Applied;
            }
        }

        return ApplyNodeResult.NotAppliedUnrecognizedMarker;
    }

    private static _applySustainPedal(
        importer: IAlphaTexImporter,
        beat: Beat,
        pedalType: SustainPedalMarkerType,
        end: boolean = false
    ) {
        const sustainPedal = new SustainPedalMarker();
        sustainPedal.pedalType = pedalType;
        // exact ratio position will be applied after .finish() when times are known
        // this means we have to at least aling them linearly to mitigate deduplication
        if (end) {
            sustainPedal.ratioPosition = 1;
        } else {
            sustainPedal.ratioPosition = 0.001 * beat.voice.bar.sustainPedals.length;
        }
        importer.state.sustainPedalToBeat.set(sustainPedal, beat);
        beat.voice.bar.sustainPedals.push(sustainPedal);
    }

    private static _applyBrush(beat: Beat, p: AlphaTexPropertyNode, brushType: BrushType, durationFactor: number) {
        beat.brushType = brushType;
        if (p.arguments && p.arguments.arguments.length > 0) {
            beat.brushDuration = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
        } else {
            beat.updateDurations();
            beat.brushDuration = (beat.playbackDuration * durationFactor) / beat.notes.length;
        }
    }

    public applyNoteProperty(importer: IAlphaTexImporter, note: Note, p: AlphaTexPropertyNode): ApplyNodeResult {
        const tag = p.property.text.toLowerCase();
        const result = this._checkArgumentTypes(
            importer,
            [AlphaTex1LanguageDefinitions.noteProperties],
            p,
            tag,
            p.arguments
        );
        if (result !== undefined) {
            return result;
        }

        switch (tag) {
            case 'playbackvelocity':
            case 'playbackvelocitygain':
            case 'playbackstartoffset':
            case 'durationpercent':
            case 'playbackendoffset': {
                const argument = p.arguments!.arguments[0] as AlphaTexNumberLiteral;
                const value = argument.value;
                if (
                    !Number.isFinite(value) ||
                    (tag === 'playbackvelocity' && (value < 0 || value > 127 || value !== Math.floor(value))) ||
                    (tag === 'durationpercent' && value <= 0)
                ) {
                    importer.addSemanticDiagnostic({
                        code: AlphaTexDiagnosticCode.AT211,
                        message: `Invalid value for ${tag}: ${value}`,
                        start: argument.start,
                        end: argument.end,
                        severity: AlphaTexDiagnosticsSeverity.Error
                    });
                    return ApplyNodeResult.NotAppliedSemanticError;
                }

                switch (tag) {
                    case 'playbackvelocity':
                        note.playbackVelocity = value;
                        break;
                    case 'playbackvelocitygain':
                        note.playbackVelocityGain = value;
                        break;
                    case 'playbackstartoffset':
                        note.playbackStartOffset = value;
                        break;
                    case 'durationpercent':
                        note.durationPercent = value;
                        break;
                    case 'playbackendoffset':
                        note.playbackEndOffset = value;
                        break;
                }
                return ApplyNodeResult.Applied;
            }
            case 'b':
            case 'be':
                let tbi = 0;

                let typeAndStyle = true;
                let typeSet = false;
                while (typeAndStyle) {
                    switch (p.arguments!.arguments[tbi].nodeType) {
                        case AlphaTexNodeType.Ident:
                        case AlphaTexNodeType.String:
                            const txt = (p.arguments!.arguments[tbi] as AlphaTexTextNode).text.toLowerCase();
                            if (AlphaTex1EnumMappings.bendType.has(txt)) {
                                note.bendType = AlphaTex1EnumMappings.bendType.get(txt)!;
                                typeSet = true;
                                tbi++;
                            } else if (AlphaTex1EnumMappings.bendStyle.has(txt)) {
                                note.bendStyle = AlphaTex1EnumMappings.bendStyle.get(txt)!;
                                tbi++;
                            } else {
                                // will trigger semantic error on type
                                if (typeSet) {
                                    AlphaTex1LanguageHandler._parseEnumValue(
                                        importer,
                                        p.arguments!,
                                        'bend style',
                                        AlphaTex1EnumMappings.bendStyle,
                                        tbi
                                    );
                                } else {
                                    AlphaTex1LanguageHandler._parseEnumValue(
                                        importer,
                                        p.arguments!,
                                        'bend type',
                                        AlphaTex1EnumMappings.bendType,
                                        tbi
                                    );
                                }

                                return ApplyNodeResult.NotAppliedSemanticError;
                            }
                            break;
                        default:
                            typeAndStyle = false;
                            break;
                    }
                }

                const points = this._getBendPoints(importer, p, tbi, tag === 'be');
                if (points) {
                    for (const point of points) {
                        note.addBendPoint(point);
                    }
                }

                return ApplyNodeResult.Applied;
            case 'nh':
                note.harmonicType = HarmonicType.Natural;
                note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(note.fret);
                return ApplyNodeResult.Applied;
            case 'ah':
                note.harmonicType = HarmonicType.Artificial;
                note.harmonicValue = AlphaTex1LanguageHandler._harmonicValue(p.arguments, note.harmonicValue);
                return ApplyNodeResult.Applied;
            case 'th':
                note.harmonicType = HarmonicType.Tap;
                note.harmonicValue = AlphaTex1LanguageHandler._harmonicValue(p.arguments, note.harmonicValue);
                return ApplyNodeResult.Applied;
            case 'ph':
                note.harmonicType = HarmonicType.Pinch;
                note.harmonicValue = AlphaTex1LanguageHandler._harmonicValue(p.arguments, note.harmonicValue);
                return ApplyNodeResult.Applied;
            case 'sh':
                note.harmonicType = HarmonicType.Semi;
                note.harmonicValue = AlphaTex1LanguageHandler._harmonicValue(p.arguments, note.harmonicValue);
                return ApplyNodeResult.Applied;
            case 'fh':
                note.harmonicType = HarmonicType.Feedback;
                note.harmonicValue = AlphaTex1LanguageHandler._harmonicValue(p.arguments, note.harmonicValue);
                return ApplyNodeResult.Applied;
            case 'tr':
                const trillFret = (p.arguments!.arguments[0] as AlphaTexNumberLiteral).value;
                let trillDuration: Duration = Duration.Sixteenth;
                if (p.arguments!.arguments.length > 1) {
                    const trillDurationValue = (p.arguments!.arguments[1] as AlphaTexNumberLiteral).value;
                    switch (trillDurationValue) {
                        case 2:
                            trillDuration = Duration.Half;
                            break;
                        case 4:
                            trillDuration = Duration.Quarter;
                            break;
                        case 8:
                            trillDuration = Duration.Eighth;
                            break;
                        case 16:
                            trillDuration = Duration.Sixteenth;
                            break;
                        case 32:
                            trillDuration = Duration.ThirtySecond;
                            break;
                        case 64:
                            trillDuration = Duration.SixtyFourth;
                            break;
                        default:
                            importer.addSemanticDiagnostic({
                                code: AlphaTexDiagnosticCode.AT209,
                                message: `Unexpected trill duration value '${trillDurationValue}', expected: 2, 4, 8, 16, 32 or 64`,
                                severity: AlphaTexDiagnosticsSeverity.Error,
                                start: p.arguments!.arguments[1].start,
                                end: p.arguments!.arguments[1].end
                            });
                            return ApplyNodeResult.NotAppliedSemanticError;
                    }
                }
                note.trillValue = trillFret + note.stringTuning;
                note.trillSpeed = trillDuration;
                return ApplyNodeResult.Applied;
            case 'v':
                note.vibrato = VibratoType.Slight;
                return ApplyNodeResult.Applied;
            case 'vw':
                note.vibrato = VibratoType.Wide;
                return ApplyNodeResult.Applied;
            case 'sl':
                if (p.arguments && p.arguments.arguments.length > 0) {
                    importer.state.noteLinks.push({ note, property: p });
                } else {
                    note.slideOutType = SlideOutType.Legato;
                }
                return ApplyNodeResult.Applied;
            case 'ss':
                if (p.arguments && p.arguments.arguments.length > 0) {
                    importer.state.noteLinks.push({ note, property: p });
                } else {
                    note.slideOutType = SlideOutType.Shift;
                }
                return ApplyNodeResult.Applied;
            case 'sib':
                note.slideInType = SlideInType.IntoFromBelow;
                return ApplyNodeResult.Applied;
            case 'sia':
                note.slideInType = SlideInType.IntoFromAbove;
                return ApplyNodeResult.Applied;
            case 'sou':
                note.slideOutType = SlideOutType.OutUp;
                return ApplyNodeResult.Applied;
            case 'sod':
                note.slideOutType = SlideOutType.OutDown;
                return ApplyNodeResult.Applied;
            case 'psd':
                note.slideOutType = SlideOutType.PickSlideDown;
                return ApplyNodeResult.Applied;
            case 'psu':
                note.slideOutType = SlideOutType.PickSlideUp;
                return ApplyNodeResult.Applied;
            case 'h':
                if (p.arguments && p.arguments.arguments.length > 0) {
                    importer.state.noteLinks.push({ note, property: p });
                } else {
                    note.isHammerPullOrigin = true;
                }
                return ApplyNodeResult.Applied;
            case 'lht':
                note.isLeftHandTapped = true;
                return ApplyNodeResult.Applied;
            case 'g':
                note.isGhost = true;
                return ApplyNodeResult.Applied;
            case 'ac':
                note.accentuated = AccentuationType.Normal;
                return ApplyNodeResult.Applied;
            case 'hac':
                note.accentuated = AccentuationType.Heavy;
                return ApplyNodeResult.Applied;
            case 'ten':
                note.accentuated = AccentuationType.Tenuto;
                return ApplyNodeResult.Applied;
            case 'pm':
                note.isPalmMute = true;
                return ApplyNodeResult.Applied;
            case 'st':
                note.staccato = StaccatoType.Staccato;
                return ApplyNodeResult.Applied;
            case 'sti':
                note.staccato = StaccatoType.Staccatissimo;
                return ApplyNodeResult.Applied;
            case 'lr':
                note.isLetRing = true;
                return ApplyNodeResult.Applied;
            case 'x':
                note.isDead = true;
                return ApplyNodeResult.Applied;
            case '-':
            case 't':
                note.isTieDestination = true;
                return AlphaTex1LanguageHandler._parseCurveDirection(importer, p, 0, d => {
                    note.tieDirection = d;
                });
            case 'lf':
                let leftFinger = Fingers.Thumb;
                if (p.arguments && p.arguments.arguments.length > 0) {
                    const customFinger = AlphaTex1LanguageHandler._toFinger(importer, p.arguments);
                    if (customFinger === undefined) {
                        return ApplyNodeResult.NotAppliedSemanticError;
                    }
                    leftFinger = customFinger!;
                }
                note.leftHandFinger = leftFinger;
                return ApplyNodeResult.Applied;
            case 'rf':
                let rightFinger = Fingers.Thumb;
                if (p.arguments && p.arguments.arguments.length > 0) {
                    const customFinger = AlphaTex1LanguageHandler._toFinger(importer, p.arguments);
                    if (customFinger === undefined) {
                        return ApplyNodeResult.NotAppliedSemanticError;
                    }
                    rightFinger = customFinger!;
                }
                note.rightHandFinger = rightFinger;
                return ApplyNodeResult.Applied;
            case 'acc':
                note.accidentalMode = ModelUtils.parseAccidentalMode(
                    (p.arguments!.arguments[0] as AlphaTexTextNode).text
                );
                return ApplyNodeResult.Applied;
            case 'turn':
                note.ornament = NoteOrnament.Turn;
                return ApplyNodeResult.Applied;
            case 'iturn':
                note.ornament = NoteOrnament.InvertedTurn;
                return ApplyNodeResult.Applied;
            case 'umordent':
                note.ornament = NoteOrnament.UpperMordent;
                return ApplyNodeResult.Applied;
            case 'lmordent':
                note.ornament = NoteOrnament.LowerMordent;
                return ApplyNodeResult.Applied;
            case 'string':
                if (p.arguments && p.arguments.arguments.length > 0) {
                    const stringArg = p.arguments.arguments[0] as AlphaTexNumberLiteral;
                    if (!note.isPiano) {
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT221,
                            message: `A string number can only be specified on pitched notes, use the 'fret.string' syntax to specify the string of fretted notes.`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: stringArg.start,
                            end: stringArg.end
                        });
                        return ApplyNodeResult.NotAppliedSemanticError;
                    }

                    const stringCount = Note.getStringCount(note.beat.voice.bar.staff);
                    const stringNumber = stringArg.value;
                    if (stringNumber < 1 || stringNumber > stringCount) {
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT211,
                            message: `Value is out of valid range. Allowed range: 1-${stringCount}, Actual Value: ${stringNumber}`,
                            severity: AlphaTexDiagnosticsSeverity.Error,
                            start: stringArg.start,
                            end: stringArg.end
                        });
                        return ApplyNodeResult.NotAppliedSemanticError;
                    }
                    note.string = stringCount - stringNumber + 1;
                }
                note.showStringNumber = true;
                return ApplyNodeResult.Applied;
            case 'hide':
                note.isVisible = false;
                return ApplyNodeResult.Applied;
            case 'slur':
                const slurId = (p.arguments!.arguments[0] as AlphaTexTextNode).text;
                if (importer.state.slurs.has(slurId)) {
                    const slurOrigin = importer.state.slurs.get(slurId)!;
                    slurOrigin.slurDestination = note;

                    note.slurOrigin = slurOrigin;
                    note.isSlurDestination = true;
                    return AlphaTex1LanguageHandler._parseCurveDirection(importer, p, 1, _ => {
                        importer.addSemanticDiagnostic({
                            code: AlphaTexDiagnosticCode.AT308,
                            message: `The slur direction has no effect on the end of slur '${slurId}', specify it on the start.`,
                            severity: AlphaTexDiagnosticsSeverity.Warning,
                            start: p.arguments!.arguments[1].start,
                            end: p.arguments!.arguments[1].end
                        });
                    });
                }
                importer.state.slurs.set(slurId, note);
                return AlphaTex1LanguageHandler._parseCurveDirection(importer, p, 1, d => {
                    note.slurDirection = d;
                });
            default:
                // fallback to beat
                return this.applyBeatProperty(importer, note.beat, p);
        }

        // biome-ignore lint/correctness/noUnreachable: for cross compilation
        return ApplyNodeResult.NotAppliedUnrecognizedMarker;
    }

    private static _toFinger(importer: IAlphaTexImporter, args: AlphaTexArgumentList): Fingers | undefined {
        const value = (args.arguments[0] as AlphaTexNumberLiteral).value;
        switch (value) {
            case 1:
                return Fingers.Thumb;
            case 2:
                return Fingers.IndexFinger;
            case 3:
                return Fingers.MiddleFinger;
            case 4:
                return Fingers.AnnularFinger;
            case 5:
                return Fingers.LittleFinger;
            default:
                importer.addSemanticDiagnostic({
                    code: AlphaTexDiagnosticCode.AT211,
                    message: `Value is out of valid range. Allowed range: 1-5, Actual Value: ${value}`,
                    start: args!.arguments[0].start,
                    end: args!.arguments[0].end,
                    severity: AlphaTexDiagnosticsSeverity.Error
                });
                return undefined;
        }
    }

    private static _harmonicValue(args: AlphaTexArgumentList | undefined, harmonicValue: number): number {
        if (args) {
            harmonicValue = (args!.arguments[0] as AlphaTexNumberLiteral).value;
        }
        return harmonicValue;
    }

    private _getBendPoints(
        importer: IAlphaTexImporter,
        p: AlphaTexPropertyNode,
        argStartIndex: number,
        exact: boolean
    ): BendPoint[] | undefined {
        let args = p.arguments!.arguments;
        let remainingArgs = args.length - argStartIndex;
        let errorNode: AlphaTexAstNode = p.arguments!;

        // unwrap value list
        if (remainingArgs > 0 && args[argStartIndex].nodeType === AlphaTexNodeType.Arguments) {
            args = (args[argStartIndex] as AlphaTexArgumentList).arguments;
            argStartIndex = 0;
            remainingArgs = args.length;
            errorNode = args[argStartIndex] as AlphaTexAstNode;
        }

        const argsPerItem = exact ? 2 : 1;
        if (remainingArgs % argsPerItem !== 0) {
            const pointCount = Math.ceil(remainingArgs / argsPerItem);
            const neededArgs = pointCount * argsPerItem;
            importer.addSemanticDiagnostic({
                code: AlphaTexDiagnosticCode.AT214,
                message: `The '${p.property.text}' effect needs ${argsPerItem} arguments per item. With ${pointCount} points, ${neededArgs} arguments are needed, only ${remainingArgs} arguments found.`,
                severity: AlphaTexDiagnosticsSeverity.Error,
                start: errorNode!.end,
                end: errorNode!.end
            });
            return undefined;
        }

        const points: BendPoint[] = [];
        let vi = argStartIndex;
        while (vi < args.length) {
            let offset = 0;
            let value = 0;
            if (exact) {
                offset = (args[vi++] as AlphaTexNumberLiteral).value;
                value = (args[vi++] as AlphaTexNumberLiteral).value;
            } else {
                offset = 0;
                value = (args[vi++] as AlphaTexNumberLiteral).value;
            }
            points.push(new BendPoint(offset, value));
        }

        if (points.length > 0) {
            if (points.length > 60) {
                points.splice(60, points.length - 60);
            }

            // set positions
            if (exact) {
                points.sort((a, b) => {
                    return a.offset - b.offset;
                });
            } else {
                const count = points.length;
                const step = (BendPoint.MaxPosition / (count - 1)) | 0;
                let i: number = 0;
                while (i < count) {
                    points[i].offset = Math.min(BendPoint.MaxPosition, i * step);
                    i++;
                }
            }
            return points;
        } else {
            return undefined;
        }
    }

    //
    // string -> enum mappings

    private static _parseEnumValue<TValue extends number>(
        importer: IAlphaTexImporter,
        p: AlphaTexArgumentList,
        name: string,
        lookup: Map<string, TValue>,
        valueIndex: number = 0
    ): TValue | undefined {
        if (valueIndex >= p.arguments.length) {
            return undefined;
        }

        const txt = (p.arguments[valueIndex] as AlphaTexTextNode).text;
        if (lookup.has(txt.toLowerCase())) {
            return lookup.get(txt.toLowerCase())!;
        } else {
            importer.addSemanticDiagnostic({
                code: AlphaTexDiagnosticCode.AT209,
                message: `Unexpected ${name} value '${txt}', expected: ${Array.from(lookup.keys()).join(',')}`,
                severity: AlphaTexDiagnosticsSeverity.Error,
                start: p.arguments[valueIndex].start,
                end: p.arguments[valueIndex].end
            });
            return undefined;
        }
    }

    /** Passes the direction at `index` of the arguments of `p` to `apply`, if it is written. */
    private static _parseCurveDirection(
        importer: IAlphaTexImporter,
        p: AlphaTexPropertyNode,
        index: number,
        apply: (direction: BeamDirection) => void
    ): ApplyNodeResult {
        if (p.arguments && p.arguments.arguments.length > index) {
            const direction = AlphaTex1LanguageHandler._parseEnumValue(
                importer,
                p.arguments!,
                'curve direction',
                AlphaTex1EnumMappings.beamDirection,
                index
            );
            if (direction === undefined) {
                return ApplyNodeResult.NotAppliedSemanticError;
            }
            apply(direction!);
        }
        return ApplyNodeResult.Applied;
    }

    /** The argument list of `first` and the curve direction, each where given; `undefined` without any. */
    private static _curveArguments(
        first: AlphaTexIdentifier | undefined,
        direction: BeamDirection | null
    ): AlphaTexArgumentList | undefined {
        if (direction === null) {
            return first ? Atnf.args([first]) : undefined;
        }
        return Atnf.args([first, Atnf.ident(AlphaTex1EnumMappings.beamDirectionReversed.get(direction!)!)]);
    }

    // used to lookup some default values.
    private static readonly _defaultScore = new Score();
    private static readonly _defaultTrack = new Track();

    public buildScoreMetaDataNodes(score: Score): AlphaTexMetaDataNode[] {
        const nodes: AlphaTexMetaDataNode[] = [];
        AlphaTex1LanguageHandler._buildScoreInfoMeta(nodes, 'album', score, score.album, ScoreSubElement.Album);
        AlphaTex1LanguageHandler._buildScoreInfoMeta(nodes, 'artist', score, score.artist, ScoreSubElement.Artist);
        AlphaTex1LanguageHandler._buildScoreInfoMeta(
            nodes,
            'copyright',
            score,
            score.copyright,
            ScoreSubElement.Copyright
        );
        AlphaTex1LanguageHandler._buildScoreInfoMeta(
            nodes,
            'copyright2',
            score,
            undefined,
            ScoreSubElement.CopyrightSecondLine
        );
        AlphaTex1LanguageHandler._buildScoreInfoMeta(
            nodes,
            'wordsandmusic',
            score,
            undefined,
            ScoreSubElement.WordsAndMusic,
            true
        );
        AlphaTex1LanguageHandler._buildScoreInfoMeta(nodes, 'instructions', score, score.instructions, undefined);
        AlphaTex1LanguageHandler._buildScoreInfoMeta(nodes, 'music', score, score.music, ScoreSubElement.Music);
        AlphaTex1LanguageHandler._buildScoreInfoMeta(nodes, 'notices', score, score.notices, undefined);
        AlphaTex1LanguageHandler._buildScoreInfoMeta(
            nodes,
            'subtitle',
            score,
            score.subTitle,
            ScoreSubElement.SubTitle
        );
        AlphaTex1LanguageHandler._buildScoreInfoMeta(nodes, 'title', score, score.title, ScoreSubElement.Title);
        AlphaTex1LanguageHandler._buildScoreInfoMeta(nodes, 'words', score, score.words, ScoreSubElement.Words);
        AlphaTex1LanguageHandler._buildScoreInfoMeta(nodes, 'tab', score, score.tab, ScoreSubElement.Transcriber);

        if (score.defaultSystemsLayout !== AlphaTex1LanguageHandler._defaultScore.defaultSystemsLayout) {
            nodes.push(Atnf.numberMeta('defaultSystemsLayout', score.defaultSystemsLayout));
        }
        if (score.systemsLayout.length > 0) {
            nodes.push(
                Atnf.meta(
                    'systemsLayout',
                    Atnf.args(score.systemsLayout.map(l => Atnf.number(l) as IAlphaTexArgumentValue))
                )
            );
        }

        AlphaTex1LanguageHandler._buildStyleSheetMetaData(nodes, score.stylesheet);

        if (nodes.length > 0) {
            nodes[0].leadingComments = [
                {
                    text: 'Score Metadata',
                    multiLine: false
                }
            ];
        }

        return nodes;
    }

    private static _buildStyleSheetMetaData(nodes: AlphaTexMetaDataNode[], stylesheet: RenderStylesheet) {
        const firstStyleSheet = nodes.length;

        if (stylesheet.hideDynamics) {
            nodes.push(Atnf.meta('hideDynamics'));
        }
        if (stylesheet.bracketExtendMode !== AlphaTex1LanguageHandler._defaultScore.stylesheet.bracketExtendMode) {
            nodes.push(
                Atnf.identMeta(
                    'bracketExtendMode',
                    AlphaTex1EnumMappings.bracketExtendModeReversed.get(stylesheet.bracketExtendMode)!
                )
            );
        }
        if (stylesheet.useSystemSignSeparator) {
            nodes.push(Atnf.meta('useSystemSignSeparator'));
        }
        if (stylesheet.tuningDisplayMode !== TuningDisplayMode.Score) {
            nodes.push(
                Atnf.identMeta(
                    'tuningDisplayMode',
                    AlphaTex1EnumMappings.tuningDisplayModeReversed.get(stylesheet.tuningDisplayMode)!
                )
            );
        }
        if (stylesheet.lyricsPlacement !== LyricsPlacement.Below) {
            nodes.push(
                Atnf.identMeta(
                    'lyricsPlacement',
                    AlphaTex1EnumMappings.lyricsPlacementReversed.get(stylesheet.lyricsPlacement)!
                )
            );
        }
        if (
            stylesheet.fullBarCenteringMode !== AlphaTex1LanguageHandler._defaultScore.stylesheet.fullBarCenteringMode
        ) {
            nodes.push(
                Atnf.identMeta(
                    'fullBarCenteringMode',
                    AlphaTex1EnumMappings.fullBarCenteringModeReversed.get(stylesheet.fullBarCenteringMode)!
                )
            );
        }
        if (stylesheet.multiTrackMultiBarRest) {
            nodes.push(Atnf.meta('multiBarRest'));
        }
        if (
            stylesheet.singleTrackTrackNamePolicy !==
            AlphaTex1LanguageHandler._defaultScore.stylesheet.singleTrackTrackNamePolicy
        ) {
            nodes.push(
                Atnf.identMeta(
                    'singleTrackTrackNamePolicy',
                    AlphaTex1EnumMappings.trackNamePolicyReversed.get(stylesheet.singleTrackTrackNamePolicy)!
                )
            );
        }
        if (
            stylesheet.multiTrackTrackNamePolicy !==
            AlphaTex1LanguageHandler._defaultScore.stylesheet.multiTrackTrackNamePolicy
        ) {
            nodes.push(
                Atnf.identMeta(
                    'multiTrackTrackNamePolicy',
                    AlphaTex1EnumMappings.trackNamePolicyReversed.get(stylesheet.multiTrackTrackNamePolicy)!
                )
            );
        }
        if (
            stylesheet.firstSystemTrackNameMode !==
            AlphaTex1LanguageHandler._defaultScore.stylesheet.firstSystemTrackNameMode
        ) {
            nodes.push(
                Atnf.identMeta(
                    'firstSystemTrackNameMode',
                    AlphaTex1EnumMappings.trackNameModeReversed.get(stylesheet.firstSystemTrackNameMode)!
                )
            );
        }
        if (
            stylesheet.otherSystemsTrackNameMode !==
            AlphaTex1LanguageHandler._defaultScore.stylesheet.otherSystemsTrackNameMode
        ) {
            nodes.push(
                Atnf.identMeta(
                    'otherSystemsTrackNameMode',
                    AlphaTex1EnumMappings.trackNameModeReversed.get(stylesheet.otherSystemsTrackNameMode)!
                )
            );
        }
        if (
            stylesheet.firstSystemTrackNameOrientation !==
            AlphaTex1LanguageHandler._defaultScore.stylesheet.firstSystemTrackNameOrientation
        ) {
            nodes.push(
                Atnf.identMeta(
                    'firstSystemTrackNameOrientation',
                    AlphaTex1EnumMappings.trackNameOrientationReversed.get(stylesheet.firstSystemTrackNameOrientation)!
                )
            );
        }
        if (
            stylesheet.otherSystemsTrackNameOrientation !==
            AlphaTex1LanguageHandler._defaultScore.stylesheet.otherSystemsTrackNameOrientation
        ) {
            nodes.push(
                Atnf.identMeta(
                    'otherSystemsTrackNameOrientation',
                    AlphaTex1EnumMappings.trackNameOrientationReversed.get(stylesheet.otherSystemsTrackNameOrientation)!
                )
            );
        }

        if (stylesheet.extendBarLines) {
            nodes.push(Atnf.meta('extendBarLines'));
        }

        if (stylesheet.globalDisplayChordDiagramsInScore) {
            nodes.push(Atnf.meta('chordDiagramsInScore'));
        }

        if (stylesheet.hideEmptyStaves) {
            nodes.push(Atnf.meta('hideEmptyStaves'));
        }

        if (stylesheet.hideEmptyStavesInFirstSystem) {
            nodes.push(Atnf.meta('hideEmptyStavesInFirstSystem'));
        }

        if (stylesheet.showSingleStaffBrackets) {
            nodes.push(Atnf.meta('showSingleStaffBrackets'));
        }

        AlphaTex1LanguageHandler._buildStaffDisplayNodes(nodes, stylesheet, undefined, undefined, false);

        // Unsupported:
        // 'globaldisplaychorddiagramsontop',
        // 'pertrackchorddiagramsontop',
        // 'globaldisplaytuning',
        // 'pertrackdisplaytuning',
        // 'pertrackchorddiagramsontop',
        // 'pertrackmultibarrest',

        if (firstStyleSheet < nodes.length) {
            nodes[firstStyleSheet].leadingComments = [
                {
                    multiLine: false,
                    text: 'Score Stylesheet'
                }
            ];
        }
    }

    private static _buildScoreInfoMeta(
        nodes: AlphaTexMetaDataNode[],
        tag: string,
        score: Score,
        value: string | undefined,
        element: ScoreSubElement | undefined,
        writeIfEmpty: boolean = false
    ): void {
        if (value !== undefined && value.length === 0 && !writeIfEmpty) {
            return;
        }

        const args: IAlphaTexArgumentValue[] = [];

        if (value !== undefined) {
            args.push(Atnf.string(value));
        }

        if (element !== undefined) {
            const style =
                score.style && score.style.headerAndFooter.has(element)
                    ? score.style.headerAndFooter.get(element)
                    : undefined;
            const defaultStyle = ScoreStyle.defaultHeaderAndFooter.has(element)
                ? ScoreStyle.defaultHeaderAndFooter.get(element)
                : undefined;
            if (style && (!defaultStyle || !HeaderFooterStyle.equals(defaultStyle, style))) {
                args.push(Atnf.string(style.isVisible === false ? '' : style.template));
                args.push(Atnf.ident(AlphaTex1EnumMappings.textAlignReversed.get(style.textAlign)!));
            }
        }

        // do not write with all defaults
        if (value === undefined && args.length === 0) {
            return;
        } else if (value !== undefined && value.length === 0 && args.length === 1) {
            return;
        }

        nodes.push(Atnf.meta(tag, Atnf.args(args)));
    }

    public buildSyncPointNodes(score: Score): AlphaTexMetaDataNode[] {
        const nodes: AlphaTexMetaDataNode[] = [];

        const flatSyncPoints = score.exportFlatSyncPoints();
        for (const p of flatSyncPoints) {
            nodes.push(
                Atnf.meta(
                    'sync',
                    Atnf.args([
                        Atnf.number(p.barIndex),
                        Atnf.number(p.barOccurence),
                        Atnf.number(p.millisecondOffset),
                        p.barPosition > 0 ? Atnf.number(p.barPosition) : undefined
                    ])
                )
            );
        }

        return nodes;
    }

    public buildBarMetaDataNodes(
        staff: Staff,
        bar: Bar | undefined,
        voice: number,
        isMultiVoice: boolean
    ): AlphaTexMetaDataNode[] {
        const nodes: AlphaTexMetaDataNode[] = [];

        AlphaTex1LanguageHandler._buildStructuralMetaDataNodes(bar, staff, nodes, isMultiVoice, voice);
        if (!bar) {
            return nodes;
        }

        if (voice === 0) {
            // Master Bar meta on first track
            if (staff.index === 0 && staff.track.index === 0) {
                AlphaTex1LanguageHandler._buildMasterBarMetaDataNodes(nodes, bar.masterBar);
            }
        }

        const firstBarMetaIndex = nodes.length;

        if (voice === 0 && bar.index === 0 && staff.index === 0 && staff.track.index === 0) {
            nodes.push(Atnf.identMeta('accidentals', 'auto'));
        }

        if (bar.index === 0 || bar.clef !== bar.previousBar?.clef) {
            nodes.push(Atnf.identMeta('clef', AlphaTex1EnumMappings.clefReversed.get(bar.clef)!));
        }

        if ((bar.index === 0 && bar.clefOttava !== Ottavia.Regular) || bar.clefOttava !== bar.previousBar?.clefOttava) {
            nodes.push(Atnf.identMeta('ottava', AlphaTex1EnumMappings.ottaviaReversed.get(bar.clefOttava)!));
        }

        if ((bar.index === 0 && bar.simileMark !== SimileMark.None) || bar.simileMark !== bar.previousBar?.simileMark) {
            nodes.push(Atnf.identMeta('simile', AlphaTex1EnumMappings.simileMarkReversed.get(bar.simileMark)!));
        }

        if (bar.displayScale !== 1) {
            nodes.push(Atnf.numberMeta('scale', bar.displayScale));
        }

        if (bar.displayWidth > 0) {
            nodes.push(Atnf.numberMeta('width', bar.displayWidth));
        }

        // sustainPedals are on beat level
        for (const sp of bar.sustainPedals) {
            let pedalType = '';
            switch (sp.pedalType) {
                case SustainPedalMarkerType.Down:
                    pedalType = 'spd';
                    break;
                case SustainPedalMarkerType.Hold:
                    pedalType = 'sph';
                    break;
                case SustainPedalMarkerType.Up:
                    pedalType = 'spu';
                    break;
            }
            if (pedalType) {
                nodes.push(Atnf.numberMeta(pedalType, sp.ratioPosition));
            }
        }

        if (bar.barLineLeft !== BarLineStyle.Automatic) {
            nodes.push(Atnf.identMeta('barLineLeft', AlphaTex1EnumMappings.barLineStyleReversed.get(bar.barLineLeft)!));
        }

        if (bar.barLineRight !== BarLineStyle.Automatic) {
            nodes.push(
                Atnf.identMeta('barLineRight', AlphaTex1EnumMappings.barLineStyleReversed.get(bar.barLineRight)!)
            );
        }

        if (
            bar.index === 0 ||
            bar.keySignature !== bar.previousBar!.keySignature ||
            bar.keySignatureType !== bar.previousBar!.keySignatureType
        ) {
            let ks = '';
            if (bar.keySignatureType === KeySignatureType.Minor) {
                ks = AlphaTex1EnumMappings.keySignaturesMinorReversed.get(bar.keySignature)!;
            } else {
                ks = AlphaTex1EnumMappings.keySignaturesMajorReversed.get(bar.keySignature)!;
            }
            nodes.push(Atnf.identMeta('ks', ks));
        }

        if (firstBarMetaIndex < nodes.length) {
            nodes[firstBarMetaIndex].leadingComments = [
                {
                    multiLine: false,
                    text: `Bar ${bar.index + 1} Metadata`
                }
            ];
        }

        AlphaTex1LanguageHandler._buildStaffDisplayNodes(
            nodes,
            undefined,
            undefined,
            bar,
            AlphaTex1LanguageHandler._isImpliedBarNumberDisplay(staff, bar, voice)
        );

        return nodes;
    }
    /**
     * Builds the staff display tags (one per staff type) of the stylesheet, a staff or a bar. Values equal to the
     * defaults (stylesheet) or implied by a custom bar number (bar) are skipped, a bar number display shared by all
     * staff types is written via the shorthand tag.
     */
    private static _buildStaffDisplayNodes(
        nodes: AlphaTexMetaDataNode[],
        stylesheet: RenderStylesheet | undefined,
        staff: Staff | undefined,
        bar: Bar | undefined,
        isImpliedBarNumber: boolean
    ) {
        const element = (
            props: AlphaTexPropertiesNode,
            prefix: string,
            v: ElementDisplay | undefined,
            d: ElementDisplay | undefined
        ) => {
            if (v?.isVisible !== undefined && v!.isVisible !== d?.isVisible) {
                Atnf.prop(props.properties, `${prefix}Visibility`, Atnf.identValue(v!.isVisible! ? 'true' : 'false'));
            }
            if (v?.staffPlacement !== undefined && v!.staffPlacement !== d?.staffPlacement) {
                Atnf.prop(props.properties, `${prefix}Placement`, Atnf.identValue(StaffPlacement[v!.staffPlacement!]));
            }
            if (v?.systemDisplay !== undefined && v!.systemDisplay !== d?.systemDisplay) {
                Atnf.prop(props.properties, `${prefix}Systems`, Atnf.identValue(SystemDisplay[v!.systemDisplay!]));
            }
        };

        const score = Atnf.props([]);
        const tabs = Atnf.props([]);
        const slash = Atnf.props([]);
        const numbered = Atnf.props([]);
        const barNumbers: (BarNumberDisplay | undefined)[] = [];
        if (bar) {
            element(score, 'clef', bar.scoreDisplay?.clef, undefined);
            element(score, 'ks', bar.scoreDisplay?.keySignature, undefined);
            element(score, 'ts', bar.scoreDisplay?.timeSignature, undefined);
            element(tabs, 'clef', bar.tabDisplay?.clef, undefined);
            element(tabs, 'ts', bar.tabDisplay?.timeSignature, undefined);
            element(slash, 'ks', bar.slashDisplay?.keySignature, undefined);
            element(slash, 'ts', bar.slashDisplay?.timeSignature, undefined);
            element(numbered, 'ts', bar.numberedDisplay?.timeSignature, undefined);
            barNumbers.push(bar.scoreDisplay?.barNumber);
            barNumbers.push(bar.tabDisplay?.barNumber);
            barNumbers.push(bar.slashDisplay?.barNumber);
            barNumbers.push(bar.numberedDisplay?.barNumber);
        } else {
            // staves have no defaults, every defined value overrides the stylesheet
            const defaults = staff ? undefined : AlphaTex1LanguageHandler._defaultScore.stylesheet;
            const sc = staff ? staff.scoreConfig : stylesheet!.scoreConfig;
            const tc = staff ? staff.tabConfig : stylesheet!.tabConfig;
            const slc = staff ? staff.slashConfig : stylesheet!.slashConfig;
            const nc = staff ? staff.numberedConfig : stylesheet!.numberedConfig;
            element(score, 'clef', sc?.clef, defaults?.scoreConfig?.clef);
            element(score, 'ks', sc?.keySignature, defaults?.scoreConfig?.keySignature);
            element(score, 'ts', sc?.timeSignature, defaults?.scoreConfig?.timeSignature);
            element(tabs, 'clef', tc?.clef, defaults?.tabConfig?.clef);
            element(tabs, 'ts', tc?.timeSignature, defaults?.tabConfig?.timeSignature);
            element(tabs, 'rests', tc?.rests, defaults?.tabConfig?.rests);
            if (tc?.rhythm !== undefined && tc!.rhythm !== defaults?.tabConfig?.rhythm) {
                Atnf.prop(tabs.properties, 'rhythm', Atnf.identValue(TabRhythmMode[tc!.rhythm!]));
            }
            element(slash, 'ks', slc?.keySignature, defaults?.slashConfig?.keySignature);
            element(slash, 'ts', slc?.timeSignature, defaults?.slashConfig?.timeSignature);
            element(numbered, 'ts', nc?.timeSignature, defaults?.numberedConfig?.timeSignature);
            if (nc?.notes !== undefined && nc!.notes !== defaults?.numberedConfig?.notes) {
                Atnf.prop(numbered.properties, 'notes', Atnf.identValue(NumberedNoteMode[nc!.notes!]));
            }
            barNumbers.push(sc?.barNumber);
            barNumbers.push(tc?.barNumber);
            barNumbers.push(slc?.barNumber);
            barNumbers.push(nc?.barNumber);
        }

        // bar numbers equal to the default (stylesheet) or implied by a custom bar number (bar) are not written,
        // one shared by all staff types is written via the shorthand tag (there is none for staves)
        let defaultBarNumber: BarNumberDisplay | undefined = undefined;
        if (stylesheet) {
            defaultBarNumber = BarNumberDisplay.FirstOfSystem;
        } else if (isImpliedBarNumber) {
            defaultBarNumber = BarNumberDisplay.AllBars;
        }
        const isShared = !staff && barNumbers.filter(b => b === barNumbers[0]).length === barNumbers.length;
        if (isShared && barNumbers[0] !== undefined && barNumbers[0] !== defaultBarNumber) {
            nodes.push(
                Atnf.identMeta(bar ? 'barNumberDisplay' : 'defaultBarNumberDisplay', BarNumberDisplay[barNumbers[0]!])
            );
        }

        const tag = bar ? 'barDisplay' : staff ? 'staffDisplay' : 'defaultStaffDisplay';
        const staffTypes = ['score', 'tabs', 'slash', 'numbered'];
        const all = [score, tabs, slash, numbered];
        for (let i = 0; i < all.length; i++) {
            const barNumber = barNumbers[i];
            if (!isShared && barNumber !== undefined && barNumber !== defaultBarNumber) {
                Atnf.prop(all[i].properties, 'barNumber', Atnf.identValue(BarNumberDisplay[barNumber!]));
            }
            if (all[i].properties.length > 0) {
                nodes.push(Atnf.meta(tag, Atnf.identValue(staffTypes[i]), all[i]));
            }
        }
    }

    private static _buildStaffMetaDataNodes(nodes: AlphaTexMetaDataNode[], staff: Staff) {
        const firstStaffMetaIndex = nodes.length;

        if (staff.capo !== 0) {
            nodes.push(Atnf.numberMeta('capo', staff.capo));
        }
        if (staff.isPercussion) {
            nodes.push(Atnf.identMeta('articulation', 'defaults'));
        } else if (staff.isStringed) {
            const tuning = Atnf.meta(
                'tuning',
                Atnf.args(staff.stringTuning.pitches.map(p => Atnf.ident(p.toString()) as IAlphaTexArgumentValue))
            );
            nodes.push(tuning);

            if (
                staff.track.score.stylesheet.perTrackDisplayTuning &&
                staff.track.score.stylesheet.perTrackDisplayTuning!.has(staff.track.index)
            ) {
                tuning.properties = Atnf.props([['hide', undefined]]);
            }

            if (staff.stringTuning.name.length > 0) {
                tuning.properties ??= Atnf.props([]);
                Atnf.prop(tuning.properties!.properties, 'label', Atnf.stringValue(staff.stringTuning.name));
            }
        }

        if (staff.transpositionPitch !== 0) {
            nodes.push(Atnf.numberMeta('transpose', -staff.transpositionPitch));
        }

        const defaultTransposition =
            staff.isStringed && ModelUtils.displayTranspositionPitches.has(staff.track.playbackInfo.program)
                ? ModelUtils.displayTranspositionPitches.get(staff.track.playbackInfo.program)!
                : 0;
        if (staff.displayTranspositionPitch !== defaultTransposition) {
            nodes.push(Atnf.numberMeta('displaytranspose', -staff.displayTranspositionPitch));
        }

        if (staff.role !== StaffRole.Regular) {
            nodes.push(Atnf.identMeta('staffRole', AlphaTex1EnumMappings.staffRoleReversed.get(staff.role)!));
        }

        if (staff.chords != null) {
            for (const [_, chord] of staff.chords!) {
                nodes.push(AlphaTex1LanguageHandler._buildChordNode(chord));
            }
        }

        if (staff.lyrics !== null) {
            for (const verse of staff.lyrics!) {
                const lyrics = Atnf.meta(
                    'lyrics',
                    verse.startBar !== 0
                        ? Atnf.args([Atnf.number(verse.startBar), Atnf.string(verse.text)])
                        : Atnf.stringValue(verse.text)
                );
                if (verse.voice !== 0) {
                    lyrics.properties = Atnf.props([['voice', Atnf.numberValue(verse.voice)]]);
                }
                nodes.push(lyrics);
            }
        }

        AlphaTex1LanguageHandler._buildStaffDisplayNodes(nodes, undefined, staff, undefined, false);
        if (firstStaffMetaIndex < nodes.length) {
            nodes[firstStaffMetaIndex].leadingComments = [
                {
                    multiLine: false,
                    text: `Staff ${staff.index + 1} Metadata`
                }
            ];
        }
    }

    private static _buildChordNode(chord: Chord): AlphaTexMetaDataNode {
        const chordNode = Atnf.meta(
            'chord',
            Atnf.args([Atnf.string(chord.name)], true),
            Atnf.props([
                chord.firstFret >= 0 ? ['firstfret', Atnf.numberValue(chord.firstFret)] : undefined,
                ['showdiagram', Atnf.identValue(chord.showDiagram ? 'true' : 'false')],
                ['showfingering', Atnf.identValue(chord.showFingering ? 'true' : 'false')],
                ['showname', Atnf.identValue(chord.showName ? 'true' : 'false')],
                chord.barreFrets.length > 0
                    ? ['barre', Atnf.args(chord.barreFrets.map(f => Atnf.number(f) as IAlphaTexArgumentValue))]
                    : undefined
            ])
        );

        for (let i = 0; i < chord.staff.tuning.length; i++) {
            if (i < chord.strings.length && chord.strings[i] >= 0) {
                chordNode.arguments!.arguments.push(Atnf.number(chord.strings[i]));
            } else {
                chordNode.arguments!.arguments.push(Atnf.ident('x'));
            }
        }

        return chordNode;
    }

    /**
     * A custom bar number (`\barNumber`) implies a forced bar number display (`allBars` on all staff types)
     * on the bar it is written on (the first staff of the first track). In this case these values do not need to be exported.
     */
    private static _isImpliedBarNumberDisplay(staff: Staff, bar: Bar, voice: number): boolean {
        const masterBar = bar.masterBar;
        return (
            voice === 0 &&
            staff.index === 0 &&
            staff.track.index === 0 &&
            (masterBar.customBarNumber !== undefined || masterBar.customBarNumberText !== undefined)
        );
    }

    private static _buildMasterBarMetaDataNodes(nodes: AlphaTexMetaDataNode[], masterBar: MasterBar) {
        const firstMetaIndex = nodes.length;

        if (masterBar.alternateEndings !== 0) {
            nodes.push(
                Atnf.meta(
                    'ae',
                    Atnf.args(
                        ModelUtils.getAlternateEndingsList(masterBar.alternateEndings).map(
                            i => Atnf.number(i + 1) as IAlphaTexArgumentValue
                        )
                    )
                )
            );
        }

        if (masterBar.isRepeatStart) {
            nodes.push(Atnf.meta('ro'));
        }

        if (masterBar.isRepeatEnd) {
            nodes.push(Atnf.numberMeta('rc', masterBar.repeatCount));
        }

        if (
            masterBar.index === 0 ||
            masterBar.timeSignatureCommon !== masterBar.previousMasterBar?.timeSignatureCommon ||
            masterBar.timeSignatureNumerator !== masterBar.previousMasterBar.timeSignatureNumerator ||
            masterBar.timeSignatureDenominator !== masterBar.previousMasterBar.timeSignatureDenominator
        ) {
            if (masterBar.timeSignatureCommon) {
                nodes.push(Atnf.identMeta('ts', 'common'));
            } else {
                nodes.push(
                    Atnf.meta(
                        'ts',
                        Atnf.args([
                            Atnf.number(masterBar.timeSignatureNumerator),
                            Atnf.number(masterBar.timeSignatureDenominator)
                        ])
                    )
                );
            }
        }

        if (masterBar.beamingRules) {
            for (const [k, v] of masterBar.beamingRules.groups) {
                const args = Atnf.args([Atnf.number(k)], true);
                for (const i of v) {
                    args!.arguments.push(Atnf.number(i));
                }

                nodes.push(Atnf.meta('beaming', args));
            }
        }

        if (
            (masterBar.index > 0 && masterBar.tripletFeel !== masterBar.previousMasterBar?.tripletFeel) ||
            (masterBar.index === 0 && masterBar.tripletFeel !== TripletFeel.NoTripletFeel)
        ) {
            nodes.push(Atnf.identMeta('tf', AlphaTex1EnumMappings.tripletFeelReversed.get(masterBar.tripletFeel)!));
        }

        if (masterBar.isFreeTime) {
            nodes.push(Atnf.meta('ft'));
        }

        if (masterBar.section != null) {
            nodes.push(
                Atnf.meta(
                    'section',
                    Atnf.args([Atnf.string(masterBar.section.marker), Atnf.string(masterBar.section.text)])
                )
            );
        }

        if (masterBar.isAnacrusis) {
            nodes.push(Atnf.meta('ac'));
        }

        if (masterBar.displayScale !== 1) {
            nodes.push(Atnf.numberMeta('scale', masterBar.displayScale));
        }

        if (masterBar.displayWidth > 0) {
            nodes.push(Atnf.numberMeta('width', masterBar.displayWidth));
        }

        if (masterBar.directions) {
            for (const d of masterBar.directions!) {
                nodes.push(Atnf.identMeta('jump', AlphaTex1EnumMappings.directionReversed.get(d)!));
            }
        }

        for (const a of masterBar.tempoAutomations) {
            // without parentheses a percussion note at the start of the bar is read as label
            nodes.push(
                Atnf.meta(
                    'tempo',
                    Atnf.args(
                        [
                            Atnf.number(a.value),
                            a.text ? Atnf.string(a.text) : undefined,
                            a.ratioPosition > 0 ? Atnf.number(a.ratioPosition) : undefined,
                            !a.isVisible ? Atnf.ident('hide') : undefined
                        ],
                        true
                    )
                )
            );
        }

        if (masterBar.customBarNumber !== undefined) {
            nodes.push(Atnf.numberMeta('barNumber', masterBar.customBarNumber!));
        }

        if (masterBar.customBarNumberText !== undefined) {
            nodes.push(Atnf.meta('barNumber', Atnf.args([Atnf.string(masterBar.barNumberText)])));
        }

        if (firstMetaIndex < nodes.length) {
            nodes[firstMetaIndex].leadingComments = [
                {
                    multiLine: false,
                    text: `Masterbar ${masterBar.index + 1} Metadata`
                }
            ];
        }
    }

    private static _buildStructuralMetaDataNodes(
        bar: Bar | undefined,
        staff: Staff,
        nodes: AlphaTexMetaDataNode[],
        isMultiVoice: boolean,
        voice: number
    ) {
        if (bar === undefined || bar.index === 0) {
            if (voice === 0) {
                if (staff.index === 0) {
                    nodes.push(AlphaTex1LanguageHandler._buildNewTrackNode(staff.track));
                }
                nodes.push(AlphaTex1LanguageHandler._buildNewStaffNode(staff));
                AlphaTex1LanguageHandler._buildStaffMetaDataNodes(nodes, staff);
            }

            if (isMultiVoice) {
                const voiceNode = Atnf.meta('voice');
                voiceNode.trailingComments = [
                    {
                        multiLine: true,
                        text: `Voice ${voice + 1}`
                    }
                ];
                nodes.push(voiceNode);
            }
        }
    }

    private static _buildNewStaffNode(staff: Staff): AlphaTexMetaDataNode {
        const node = Atnf.meta(
            'staff',
            undefined,
            Atnf.props([
                staff.showStandardNotation
                    ? [
                          'score',
                          Atnf.args([
                              staff.standardNotationLineCount !== Staff.DefaultStandardNotationLineCount
                                  ? Atnf.number(staff.standardNotationLineCount)
                                  : undefined
                          ])
                      ]
                    : undefined,
                staff.showTablature ? (['tabs', undefined] as [string, AlphaTexArgumentList | undefined]) : undefined,
                staff.showSlash ? (['slash', undefined] as [string, AlphaTexArgumentList | undefined]) : undefined,
                staff.showNumbered ? (['numbered', undefined] as [string, AlphaTexArgumentList | undefined]) : undefined
            ])
        );

        if (node.properties && node.properties.properties.length > 0) {
            node.properties.properties[0]!.leadingComments = [
                {
                    multiLine: false,
                    text: 'Staff Properties'
                }
            ];
        }

        return node;
    }

    private static _buildNewTrackNode(track: Track): AlphaTexMetaDataNode {
        const node = Atnf.meta(
            'track',
            Atnf.args([Atnf.string(track.name), track.shortName.length > 0 ? Atnf.string(track.shortName) : undefined]),
            Atnf.props([
                track.color.css === null && track.color.rgba !== AlphaTex1LanguageHandler._defaultTrack.color.rgba
                    ? ['color', Atnf.stringValue(track.color.rgba)]
                    : undefined,
                track.defaultSystemsLayout !== AlphaTex1LanguageHandler._defaultTrack.defaultSystemsLayout
                    ? ['defaultSystemsLayout', Atnf.numberValue(track.defaultSystemsLayout)]
                    : undefined,
                track.systemsLayout.length
                    ? [
                          'systemsLayout',
                          Atnf.args(track.systemsLayout.map(d => Atnf.number(d) as IAlphaTexArgumentValue))
                      ]
                    : undefined,
                ['volume', Atnf.numberValue(track.playbackInfo.volume)],
                ['balance', Atnf.numberValue(track.playbackInfo.balance)],
                track.playbackInfo.isMute
                    ? (['mute', undefined] as [string, AlphaTexArgumentList | undefined])
                    : undefined,
                track.playbackInfo.isSolo
                    ? (['solo', undefined] as [string, AlphaTexArgumentList | undefined])
                    : undefined,
                track.score.stylesheet.perTrackMultiBarRest &&
                track.score.stylesheet.perTrackMultiBarRest!.has(track.index)
                    ? (['multiBarRest', undefined] as [string, AlphaTexArgumentList | undefined])
                    : undefined,
                [
                    'instrument',
                    Atnf.identValue(track.isPercussion ? 'percussion' : GeneralMidi.getName(track.playbackInfo.program))
                ],
                track.playbackInfo.bank > 0 ? ['bank', Atnf.numberValue(track.playbackInfo.bank)] : undefined
            ])
        );

        if (node.properties && node.properties.properties.length > 0) {
            node.properties.properties[0]!.leadingComments = [
                {
                    multiLine: false,
                    text: 'Track Properties'
                }
            ];
        }

        return node;
    }

    /**
     * The link ID written on the origin and the destination of a hammer-on or pull-off whose destination is not the
     * one the importer derives without ID. Like the slur IDs (`s<number>`) it is the property name and the link number
     * of the origin note.
     */
    private static _hammerPullLinkId(
        origin: Note,
        settings: Settings,
        linkNumbers: NoteLinkNumbers
    ): AlphaTexArgumentList | undefined {
        const destination = origin.hammerPullDestination;
        return destination && destination !== Note.findHammerPullDestination(origin, settings)
            ? Atnf.stringValue(`h${linkNumbers.numberOf(origin)}`)
            : undefined;
    }

    /**
     * The link ID written on the origin and the target of a legato or shift slide whose target is not the one the
     * importer derives without ID: the property name (`sl` or `ss`) and the link number of the origin note.
     */
    private static _slideLinkId(origin: Note, linkNumbers: NoteLinkNumbers): AlphaTexArgumentList | undefined {
        const target = origin.slideTarget;
        return target && target !== Note.findSlideTarget(origin)
            ? Atnf.stringValue(
                  `${origin.slideOutType === SlideOutType.Shift ? 'ss' : 'sl'}${linkNumbers.numberOf(origin)}`
              )
            : undefined;
    }

    public buildNoteEffects(note: Note, settings: Settings, linkNumbers: NoteLinkNumbers): AlphaTexPropertyNode[] {
        const properties: AlphaTexPropertyNode[] = [];

        const velocity = note.playbackVelocity;
        if (velocity !== null) {
            Atnf.prop(properties, 'playbackVelocity', Atnf.numberValue(velocity));
        }
        if (note.playbackVelocityGain !== 0) {
            Atnf.prop(properties, 'playbackVelocityGain', Atnf.numberValue(note.playbackVelocityGain));
        }
        if (note.playbackStartOffset !== 0) {
            Atnf.prop(properties, 'playbackStartOffset', Atnf.numberValue(note.playbackStartOffset));
        }
        if (note.durationPercent !== 1) {
            Atnf.prop(properties, 'durationPercent', Atnf.numberValue(note.durationPercent));
        }
        if (note.playbackEndOffset !== 0) {
            Atnf.prop(properties, 'playbackEndOffset', Atnf.numberValue(note.playbackEndOffset));
        }

        if (note.hasBend) {
            const beValue = Atnf.args(
                [
                    Atnf.ident(AlphaTex1EnumMappings.bendTypeReversed.get(note.bendType)!),
                    note.bendStyle !== BendStyle.Default
                        ? Atnf.ident(AlphaTex1EnumMappings.bendStyleReversed.get(note.bendStyle)!)
                        : undefined
                ],
                true
            )!;
            for (const p of note.bendPoints!) {
                beValue.arguments.push(Atnf.number(p.offset));
                beValue.arguments.push(Atnf.number(p.value));
            }

            Atnf.prop(properties, 'be', beValue);
        }

        let harmonicType = '';
        switch (note.harmonicType) {
            case HarmonicType.Natural:
                Atnf.prop(properties, 'nh');
                break;
            case HarmonicType.Artificial:
                harmonicType = 'ah';
                break;
            case HarmonicType.Pinch:
                harmonicType = 'ph';
                break;
            case HarmonicType.Tap:
                harmonicType = 'th';
                break;
            case HarmonicType.Semi:
                harmonicType = 'sh';
                break;
            case HarmonicType.Feedback:
                harmonicType = 'fh';
                break;
        }
        if (harmonicType) {
            Atnf.prop(properties, harmonicType, Atnf.numberValue(note.harmonicValue));
        }

        if (note.showStringNumber) {
            if (note.isPiano && !Number.isNaN(note.string)) {
                const stringNumber = Note.getStringCount(note.beat.voice.bar.staff) - note.string + 1;
                Atnf.prop(properties, 'string', Atnf.numberValue(stringNumber));
            } else {
                Atnf.prop(properties, 'string');
            }
        }

        if (note.isTrill) {
            Atnf.prop(
                properties,
                'tr',
                Atnf.args([Atnf.number(note.trillFret), Atnf.number(note.trillSpeed as number)])
            );
        }

        switch (note.vibrato) {
            case VibratoType.Slight:
                Atnf.prop(properties, 'v');
                break;
            case VibratoType.Wide:
                Atnf.prop(properties, 'vw');
                break;
        }

        switch (note.slideInType) {
            case SlideInType.IntoFromBelow:
                Atnf.prop(properties, 'sib');
                break;
            case SlideInType.IntoFromAbove:
                Atnf.prop(properties, 'sia');
                break;
        }

        switch (note.slideOutType) {
            case SlideOutType.Shift:
                Atnf.prop(properties, 'ss', AlphaTex1LanguageHandler._slideLinkId(note, linkNumbers));
                break;
            case SlideOutType.Legato:
                Atnf.prop(properties, 'sl', AlphaTex1LanguageHandler._slideLinkId(note, linkNumbers));
                break;
            case SlideOutType.OutUp:
                Atnf.prop(properties, 'sou');
                break;
            case SlideOutType.OutDown:
                Atnf.prop(properties, 'sod');
                break;
            case SlideOutType.PickSlideDown:
                Atnf.prop(properties, 'psd');
                break;
            case SlideOutType.PickSlideUp:
                Atnf.prop(properties, 'psu');
                break;
        }

        const slideOrigin = note.slideOrigin;
        if (slideOrigin && AlphaTex1LanguageHandler._slideLinkId(slideOrigin, linkNumbers)) {
            Atnf.prop(
                properties,
                slideOrigin.slideOutType === SlideOutType.Shift ? 'ss' : 'sl',
                AlphaTex1LanguageHandler._slideLinkId(slideOrigin, linkNumbers)
            );
        }

        if (note.isHammerPullOrigin) {
            Atnf.prop(properties, 'h', AlphaTex1LanguageHandler._hammerPullLinkId(note, settings, linkNumbers));
        }
        const hammerPullOrigin = note.hammerPullOrigin;
        if (hammerPullOrigin && AlphaTex1LanguageHandler._hammerPullLinkId(hammerPullOrigin, settings, linkNumbers)) {
            Atnf.prop(
                properties,
                'h',
                AlphaTex1LanguageHandler._hammerPullLinkId(hammerPullOrigin, settings, linkNumbers)
            );
        }

        if (note.isLeftHandTapped) {
            Atnf.prop(properties, 'lht');
        }

        if (note.isGhost) {
            Atnf.prop(properties, 'g');
        }

        switch (note.accentuated) {
            case AccentuationType.Normal:
                Atnf.prop(properties, 'ac');
                break;
            case AccentuationType.Heavy:
                Atnf.prop(properties, 'hac');
                break;
            case AccentuationType.Tenuto:
                Atnf.prop(properties, 'ten');
                break;
        }

        if (note.isPalmMute) {
            Atnf.prop(properties, 'pm');
        }

        switch (note.staccato) {
            case StaccatoType.Staccato:
                Atnf.prop(properties, 'st');
                break;
            case StaccatoType.Staccatissimo:
                Atnf.prop(properties, 'sti');
                break;
        }

        if (note.isLetRing) {
            Atnf.prop(properties, 'lr');
        }

        if (note.isDead) {
            Atnf.prop(properties, 'x');
        }

        if (note.isTieDestination) {
            Atnf.prop(properties, 't', AlphaTex1LanguageHandler._curveArguments(undefined, note.tieDirection));
        }
        if (note.leftHandFinger >= Fingers.Thumb) {
            Atnf.prop(properties, 'lf', Atnf.numberValue((note.leftHandFinger as number) + 1));
        }
        if (note.rightHandFinger >= Fingers.Thumb) {
            Atnf.prop(properties, 'rf', Atnf.numberValue((note.rightHandFinger as number) + 1));
        }

        if (!note.isVisible) {
            Atnf.prop(properties, 'hide');
        }

        if (note.isSlurOrigin) {
            const slurId = `s${linkNumbers.numberOf(note)}`;
            Atnf.prop(
                properties,
                'slur',
                AlphaTex1LanguageHandler._curveArguments(Atnf.ident(slurId), note.slurDirection)
            );
        }

        if (note.isSlurDestination) {
            const slurId = `s${linkNumbers.numberOf(note.slurOrigin!)}`;
            Atnf.prop(properties, 'slur', Atnf.identValue(slurId));
        }

        // only the spelling hints which change the rendering are needed
        const accidentalMode = ModelUtils.simplifyAccidentalMode(
            note.beat.voice.bar.keySignature,
            note.displayValue,
            note.accidentalMode
        );
        if (accidentalMode !== NoteAccidentalMode.Default) {
            Atnf.prop(properties, 'acc', Atnf.identValue(ModelUtils.reverseAccidentalModeMapping.get(accidentalMode)!));
        }

        switch (note.ornament) {
            case NoteOrnament.InvertedTurn:
                Atnf.prop(properties, 'iturn');
                break;
            case NoteOrnament.Turn:
                Atnf.prop(properties, 'turn');
                break;
            case NoteOrnament.UpperMordent:
                Atnf.prop(properties, 'umordent');
                break;
            case NoteOrnament.LowerMordent:
                Atnf.prop(properties, 'lmordent');
                break;
        }

        return properties;
    }

    /**
     * Whether the beats of the voice are written to alphaTex. A bar without beats is loaded with a single empty
     * quarter, hence only this one can be left out.
     */
    public static isVoiceWritten(voice: Voice): boolean {
        return (
            voice.beats.length > 1 ||
            ModelUtils.hasAnnotations(voice) ||
            voice.beats.some(b => !b.isEmpty || b.notes.length > 0 || b.displayDuration !== MidiUtils.QuarterTime)
        );
    }

    /**
     * The beat which precedes the given beat in the written alphaTex of its voice. Unwritten voices have no
     * beats, an importer continues with the state of the beat written before them.
     */
    private static _previousWrittenBeat(beat: Beat): Beat | null {
        let previous = beat.findPreviousBeat();
        while (previous !== null && !AlphaTex1LanguageHandler.isVoiceWritten(previous.voice)) {
            previous = previous.findPreviousBeat();
        }
        return previous;
    }

    public buildBeatEffects(beat: Beat): AlphaTexPropertyNode[] {
        const properties: AlphaTexPropertyNode[] = [];

        switch (beat.fade) {
            case FadeType.FadeIn:
                Atnf.prop(properties, 'f');
                break;
            case FadeType.FadeOut:
                Atnf.prop(properties, 'fo');
                break;
            case FadeType.VolumeSwell:
                Atnf.prop(properties, 'vs');
                break;
        }

        if (beat.vibrato === VibratoType.Slight) {
            Atnf.prop(properties, 'v');
        } else if (beat.vibrato === VibratoType.Wide) {
            Atnf.prop(properties, 'vw');
        }

        if (beat.slap) {
            Atnf.prop(properties, 's');
        }

        if (beat.pop) {
            Atnf.prop(properties, 'p');
        }

        if (beat.tap) {
            Atnf.prop(properties, 'tt');
        }

        if (beat.dots >= 2) {
            Atnf.prop(properties, 'dd');
        } else if (beat.dots > 0) {
            Atnf.prop(properties, 'd');
        }

        if (beat.pickStroke === PickStroke.Up) {
            Atnf.prop(properties, 'su');
        } else if (beat.pickStroke === PickStroke.Down) {
            Atnf.prop(properties, 'sd');
        }

        if (beat.hasTuplet) {
            Atnf.prop(
                properties,
                'tu',
                Atnf.args([Atnf.number(beat.tupletNumerator), Atnf.number(beat.tupletDenominator)])
            );
        }

        if (beat.hasWhammyBar) {
            const tbeArgs = Atnf.args(
                [
                    Atnf.ident(AlphaTex1EnumMappings.whammyTypeReversed.get(beat.whammyBarType)!),
                    Atnf.ident(AlphaTex1EnumMappings.bendStyleReversed.get(beat.whammyStyle)!)
                ],
                true
            )!;
            for (const p of beat.whammyBarPoints!) {
                tbeArgs.arguments.push(Atnf.number(p.offset));
                tbeArgs.arguments.push(Atnf.number(p.value));
            }

            Atnf.prop(properties, 'tbe', tbeArgs);
        }

        let brushType = '';
        switch (beat.brushType) {
            case BrushType.BrushUp:
                brushType = 'bu';

                break;
            case BrushType.BrushDown:
                brushType = 'bd';
                break;
            case BrushType.ArpeggioUp:
                brushType = 'au';
                break;
            case BrushType.ArpeggioDown:
                brushType = 'ad';
                break;
        }
        if (brushType) {
            Atnf.prop(properties, brushType, Atnf.numberValue(beat.brushDuration));
        }

        if (beat.chord != null) {
            Atnf.prop(properties, 'ch', Atnf.stringValue(beat.chord.name));
        }

        if (beat.ottava !== Ottavia.Regular) {
            Atnf.prop(properties, 'ot', Atnf.identValue(AlphaTex1EnumMappings.ottaviaReversed.get(beat.ottava)!));
        }

        if (beat.hasRasgueado) {
            Atnf.prop(
                properties,
                'rasg',
                Atnf.identValue(AlphaTex1EnumMappings.rasgueadoReversed.get(beat.rasgueado)!)
            );
        }

        if (beat.text != null) {
            Atnf.prop(properties, 'txt', Atnf.stringValue(beat.text));
        }

        if (beat.graceType !== GraceType.None) {
            Atnf.prop(
                properties,
                'gr',
                beat.graceType === GraceType.BeforeBeat
                    ? undefined
                    : Atnf.identValue(AlphaTex1EnumMappings.graceTypeReversed.get(beat.graceType)!)
            );
            if (beat.graceSlash !== (beat.graceType === GraceType.BeforeBeat)) {
                Atnf.prop(properties, 'graceSlash', Atnf.identValue(beat.graceSlash ? 'true' : 'false'));
            }
        }

        if (beat.size !== BeatSize.Auto) {
            Atnf.prop(properties, 'size', Atnf.identValue(AlphaTex1EnumMappings.beatSizeReversed.get(beat.size)!));
        }

        if (beat.isTremolo) {
            const values: IAlphaTexArgumentValue[] = [Atnf.number(beat.tremoloPicking!.marks)];
            if (beat.tremoloPicking!.style !== TremoloPickingStyle.Default) {
                values.push(Atnf.ident(TremoloPickingStyle[beat.tremoloPicking!.style]));
            }

            Atnf.prop(properties, 'tp', Atnf.args(values));
        }

        switch (beat.crescendo) {
            case CrescendoType.Crescendo:
                Atnf.prop(properties, 'cre');
                break;
            case CrescendoType.Decrescendo:
                Atnf.prop(properties, 'dec');
                break;
        }

        const previousWrittenBeat = AlphaTex1LanguageHandler._previousWrittenBeat(beat);
        if (
            beat.dynamics !== (previousWrittenBeat?.dynamics ?? DynamicValue.F) ||
            (previousWrittenBeat === null ? beat.showDynamics !== false : beat.showDynamics === true)
        ) {
            Atnf.prop(
                properties,
                'dy',
                Atnf.identValue(AlphaTex1EnumMappings.dynamicValueReversed.get(beat.dynamics)!)
            );
        }

        const fermata = beat.fermata;
        if (fermata != null) {
            Atnf.prop(
                properties,
                'fermata',
                Atnf.args([
                    Atnf.ident(AlphaTex1EnumMappings.fermataTypeReversed.get(beat.fermata!.type)!),
                    Atnf.number(beat.fermata!.length)
                ])
            );
        }

        if (beat.isLegatoOrigin) {
            Atnf.prop(
                properties,
                'legatoorigin',
                AlphaTex1LanguageHandler._curveArguments(undefined, beat.legatoDirection)
            );
        }

        for (const automation of beat.automations) {
            switch (automation.type) {
                case AutomationType.Tempo:
                    Atnf.prop(
                        properties,
                        'tempo',
                        Atnf.args([
                            Atnf.number(automation.value),
                            automation.text.length === 0 ? undefined : Atnf.string(automation.text)
                        ])
                    );
                    break;
                case AutomationType.Volume:
                    Atnf.prop(properties, 'volume', Atnf.numberValue(automation.value));
                    break;
                case AutomationType.Instrument:
                    if (!beat.voice.bar.staff.isPercussion) {
                        Atnf.prop(properties, 'instrument', Atnf.identValue(GeneralMidi.getName(automation.value)));
                    }
                    break;
                case AutomationType.Bank:
                    if (!beat.voice.bar.staff.isPercussion) {
                        Atnf.prop(properties, 'bank', Atnf.numberValue(automation.value));
                    }
                    break;
                case AutomationType.Balance:
                    Atnf.prop(properties, 'balance', Atnf.numberValue(automation.value));
                    break;
            }
        }

        switch (beat.wahPedal) {
            case WahPedal.Open:
                Atnf.prop(properties, 'waho');
                break;
            case WahPedal.Closed:
                Atnf.prop(properties, 'wahc');
                break;
        }

        if (beat.isBarre) {
            Atnf.prop(
                properties,
                'barre',
                Atnf.args([
                    Atnf.number(beat.barreFret),
                    Atnf.ident(AlphaTex1EnumMappings.barreShapeReversed.get(beat.barreShape)!)
                ])
            );
        }

        if (beat.slashed) {
            Atnf.prop(properties, 'slashed');
        }

        if (beat.deadSlapped) {
            Atnf.prop(properties, 'ds');
        }

        switch (beat.golpe) {
            case GolpeType.Thumb:
                Atnf.prop(properties, 'glpt');
                break;
            case GolpeType.Finger:
                Atnf.prop(properties, 'glpf');
                break;
        }

        if (beat.invertBeamDirection) {
            Atnf.prop(properties, 'beam', Atnf.identValue('invert'));
        } else if (beat.preferredBeamDirection !== null) {
            Atnf.prop(properties, 'beam', Atnf.identValue(BeamDirection[beat.preferredBeamDirection!]));
        }

        let beamingModeValue = '';
        switch (beat.beamingMode) {
            case BeatBeamingMode.ForceSplitToNext:
                beamingModeValue = 'split';
                break;
            case BeatBeamingMode.ForceMergeWithNext:
                beamingModeValue = 'merge';
                break;
            case BeatBeamingMode.ForceSplitOnSecondaryToNext:
                beamingModeValue = 'splitsecondary';
                break;
        }

        if (beamingModeValue) {
            Atnf.prop(properties, 'beam', Atnf.identValue(beamingModeValue));
        }

        if (beat.showTimer) {
            Atnf.prop(properties, 'timer');
        }

        if (beat.graceType === GraceType.None && ModelUtils.hasCustomDuration(beat)) {
            Atnf.prop(properties, 'displayDuration', Atnf.numberValue(beat.overrideDisplayDuration!));
        }

        return properties;
    }
}

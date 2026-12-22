import { UnsupportedFormatError } from '@coderline/alphatab/importer/UnsupportedFormatError';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import { Automation, AutomationType } from '@coderline/alphatab/model/Automation';
import { Bar, BarLineStyle } from '@coderline/alphatab/model/Bar';
import { Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { Chord } from '@coderline/alphatab/model/Chord';
import { Clef } from '@coderline/alphatab/model/Clef';
import { CrescendoType } from '@coderline/alphatab/model/CrescendoType';
import { Duration } from '@coderline/alphatab/model/Duration';
import { MasterBar } from '@coderline/alphatab/model/MasterBar';
import { Note } from '@coderline/alphatab/model/Note';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import { Score } from '@coderline/alphatab/model/Score';
import type { Staff } from '@coderline/alphatab/model/Staff';
import { Track } from '@coderline/alphatab/model/Track';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { Voice } from '@coderline/alphatab/model/Voice';
import type { Settings } from '@coderline/alphatab/Settings';
import { XmlDocument } from '@coderline/alphatab/xml/XmlDocument';

import type { XmlNode } from '@coderline/alphatab/xml/XmlNode';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { TextAlign } from '@coderline/alphatab/platform/ICanvas';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { Logger } from '@coderline/alphatab/Logger';
import { Fermata, FermataType } from '@coderline/alphatab/model/Fermata';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import type { KeySignature } from '@coderline/alphatab/model/KeySignature';

/**
 * @internal
 */
class DrawObject {
    public noteRange: number = 1;
    public x: number = 0;
    public y: number = 0;
}

/**
 * @internal
 */
enum FrameType {
    None = 0,
    Rectangle = 1,
    Ellipse = 2,
    Circle = 3
}

/**
 * @internal
 */
class TextDrawObject extends DrawObject {
    public align: TextAlign = TextAlign.Left;
    public frame: FrameType = FrameType.None;
    public text: string = '';
    public fontFace: string = '';
    public weight: number = 0;
    public height: number = 0;
}

/**
 * @internal
 */
class GuitarDrawObject extends DrawObject {
    public chord: Chord = new Chord();
}

/**
 * @internal
 */
class SlurDrawObject extends DrawObject {}

/**
 * @internal
 */
class WavyLineDrawObject extends DrawObject {}

/**
 * @internal
 */
class TupletBracketDrawObject extends DrawObject {
    public number: number = 0;
}

/**
 * @internal
 */
class WedgeDrawObject extends DrawObject {
    public decrescendo: boolean = false;
}

/**
 * @internal
 */
class VoltaDrawObject extends DrawObject {
    public allNumbers: boolean = false;
    public firstNumber: number = 0;
    public lastNumber: number = 0;
}

/**
 * @internal
 */
class OctaveClefDrawObject extends DrawObject {
    public octave: number = 1;
}

/**
 * @internal
 */
class TrillDrawObject extends DrawObject {}

/**
 * @internal
 */
class StaffLayout {
    public defaultClef: Clef = Clef.G2;
    public description: string = '';

    public percussion: boolean = false;
    public instrument: number = 0;
    public volume: number = 0;
    public transpose: number = 0;
    public index: number = 0;
}

/**
 * @internal
 */
class Bracket {
    public from: number = 0;
    public to: number = 0;
    public curly: boolean = false;
}

/**
 * @internal
 */
class CapellaVoiceState {
    public currentBarIndex: number = -1;
    public currentBarComplete: boolean = true;
    public currentBarDuration: number = 0;
    public currentPosition: number = 0;
    public voiceStemDir: BeamDirection | null = null;
    public repeatCount: number = 0;
    public repeatEnd: MasterBar | null = null;
}

/**
 * A syllable of a note, applied to its beat once the score is finished.
 * @internal
 * @record
 */
interface CapellaSyllable {
    beat: Beat;
    verse: number;
    text: string;
    connector: LyricsConnector;
}

/**
 * @internal
 */
export class CapellaParser {
    public score!: Score;
    private _trackChannel: number = 0;
    private _beamingMode: BeatBeamingMode = BeatBeamingMode.Auto;
    private _galleryObjects!: Map<string, DrawObject>;

    private _voiceCounts!: Map<number /*track*/, number /*count*/>;
    private _isFirstSystem: boolean = true;
    private _initialTempo: number = -1;
    private _syllables: CapellaSyllable[] = [];

    public parseXml(xml: string, settings: Settings): void {
        this._galleryObjects = new Map<string, DrawObject>();
        this._tieStarts = [];
        this._tieStartIds = new Map<number, boolean>();
        this._voiceCounts = new Map<number, number>();
        this._slurs = new Map<Beat, SlurDrawObject>();
        this._crescendo = new Map<Beat, WedgeDrawObject>();
        this._isFirstSystem = true;
        this._syllables = [];

        const dom: XmlDocument = new XmlDocument();
        try {
            dom.parse(xml);
        } catch (e) {
            throw new UnsupportedFormatError('Could not parse XML', e as Error);
        }

        this._parseDom(dom);

        this._consolidate();

        this.score.finish(settings);
        for (const syllable of this._syllables) {
            const beat = syllable.beat;
            beat.voice.bar.staff
                .getOrAddVerse(beat.voice.index, syllable.verse, beat.voice.bar.index)
                .setSyllableAt(beat, syllable.text, syllable.connector);
        }
    }

    private _consolidate() {
        ModelUtils.consolidate(this.score);

        CapellaParser._applyEffectRange(this._slurs, (_, beat) => {
            beat.isLegatoOrigin = true;
        });

        CapellaParser._applyEffectRange(this._crescendo, (cre, beat) => {
            beat.crescendo = cre.decrescendo ? CrescendoType.Decrescendo : CrescendoType.Crescendo;
        });
    }

    private static _applyEffectRange<T extends DrawObject>(
        effects: Map<Beat, T>,
        applyEffect: (effect: T, beat: Beat) => void
    ) {
        for (const [startBeat, effect] of effects) {
            const noteRange = effect.noteRange;
            let endBeat = startBeat;
            for (let i = 0; i < noteRange; i++) {
                applyEffect(effect, endBeat);
                // advance to next
                if (endBeat.index + 1 < endBeat.voice.beats.length) {
                    endBeat = endBeat.voice.beats[endBeat.index + 1];
                } else if (endBeat.voice.bar.index + 1 < endBeat.voice.bar.staff.bars.length) {
                    const nextBar = endBeat.voice.bar.staff.bars[endBeat.voice.bar.index + 1];
                    if (
                        endBeat.voice.index >= nextBar.voices.length ||
                        nextBar.voices[endBeat.voice.index].beats.length === 0
                    ) {
                        break;
                    }
                    endBeat = nextBar.voices[endBeat.voice.index].beats[0];
                } else {
                    break;
                }
            }
        }
    }

    private _parseDom(dom: XmlDocument): void {
        const root: XmlNode | null = dom.firstElement;
        if (!root) {
            throw new UnsupportedFormatError('No valid XML');
        }
        if (root.localName === 'score') {
            this.score = new Score();
            // parse all children
            for (const n of root.childElements()) {
                switch (n.localName) {
                    case 'info':
                        this._parseInfo(n);
                        break;
                    case 'layout':
                        this._parseLayout(n);
                        break;
                    case 'gallery':
                        this._parseGallery(n);
                        break;
                    case 'pageObjects':
                        this._parsePageObjects(n);
                        break;
                    // barCount ignored
                    case 'systems':
                        this._parseSystems(n);
                        break;
                }
            }
        } else {
            throw new UnsupportedFormatError('Root node of XML was not "score"');
        }
    }

    private _staffLookup: Map<number, Staff> = new Map();
    private _parseLayout(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'staves':
                    this._parseLayoutStaves(c);
                    break;
                case 'brackets':
                    this._parseBrackets(c);
                    break;
            }
        }

        // after the layout is parsed we can build up the
        // track > staff structure for later use

        // curly brackets define which staves go together into a track
        const curlyBrackets = this._brackets.filter(b => !!b.curly);
        curlyBrackets.sort((a, b) => a.from - b.from);

        let currentBracketIndex = 0;
        let currentTrack: Track | null = null;

        for (let i = 0; i < this._staffLayouts.length; i++) {
            const staffLayout = this._staffLayouts[i];
            // advance to next bracket according to the staff index
            while (currentBracketIndex < curlyBrackets.length && i > curlyBrackets[currentBracketIndex].to) {
                currentBracketIndex++;
            }

            if (
                currentTrack &&
                currentBracketIndex < curlyBrackets.length &&
                i > curlyBrackets[currentBracketIndex].from &&
                i <= curlyBrackets[currentBracketIndex].to
            ) {
                // if we still fit into the current bracket, we just add another staff to the
                // track
                currentTrack.ensureStaveCount(currentTrack.staves.length + 1);
            } else {
                currentTrack = new Track();
                currentTrack.ensureStaveCount(1);
                currentTrack.name = staffLayout.description;
                currentTrack.playbackInfo.volume = Math.floor((staffLayout.volume / 128) * 16);
                currentTrack.playbackInfo.program = staffLayout.instrument;
                if (staffLayout.percussion) {
                    currentTrack.playbackInfo.primaryChannel = 9;
                    currentTrack.playbackInfo.secondaryChannel = 9;
                } else {
                    currentTrack.playbackInfo.primaryChannel = this._trackChannel++;
                    currentTrack.playbackInfo.secondaryChannel = this._trackChannel++;
                }
                this.score.addTrack(currentTrack);
            }

            const staff = currentTrack.staves[currentTrack.staves.length - 1];
            staff.isPercussion = staffLayout.percussion;
            staff.transpositionPitch = staffLayout.transpose;
            staff.displayTranspositionPitch = 0;
            staff.showTablature = false; // capella does not have tabs
            this._staffLookup.set(staffLayout.index, staff);
        }
    }

    private _brackets: Bracket[] = [];
    private _parseBrackets(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'bracket':
                    this._parseBracket(c);
                    break;
            }
        }
    }

    private _parseBracket(element: XmlNode) {
        const bracket = new Bracket();
        bracket.from = Number.parseInt(element.getAttribute('from'), 10);
        bracket.to = Number.parseInt(element.getAttribute('to'), 10);
        if (element.attributes.has('curly')) {
            bracket.curly = element.attributes.get('curly') === 'true';
        }
        this._brackets.push(bracket);
    }

    private _parseLayoutStaves(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'staffLayout':
                    this._parseStaffLayout(c);
                    break;
            }
        }
    }

    private _staffLayoutLookup: Map<string, StaffLayout> = new Map();
    private _staffLayouts: StaffLayout[] = [];

    private _parseStaffLayout(element: XmlNode) {
        const layout = new StaffLayout();
        layout.description = element.getAttribute('description');

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'notation':
                    if (c.attributes.has('defaultClef')) {
                        layout.defaultClef = this._parseClef(c.attributes.get('defaultClef')!);
                    }
                    break;

                case 'sound':
                    if (c.attributes.has('percussion')) {
                        layout.percussion = c.attributes.get('percussion') === 'true';
                    }
                    if (c.attributes.has('instr')) {
                        layout.instrument = Number.parseInt(c.attributes.get('instr')!, 10);
                    }
                    if (c.attributes.has('volume')) {
                        layout.volume = Number.parseInt(c.attributes.get('volume')!, 10);
                    }
                    if (c.attributes.has('transpose')) {
                        layout.transpose = Number.parseInt(c.attributes.get('transpose')!, 10);
                    }
                    break;
            }
        }

        this._staffLayoutLookup.set(layout.description, layout);
        layout.index = this._staffLayouts.length;
        this._staffLayouts.push(layout);
    }

    private _parseClef(v: string): Clef {
        switch (v) {
            case 'treble':
                return Clef.G2;
            case 'bass':
                return Clef.F4;
            case 'alto':
                return Clef.C4;
            case 'tenor':
                return Clef.C4;
        }
        return Clef.G2;
    }

    private _parseClefOttava(v: string): Ottavia {
        if (v.endsWith('-')) {
            return Ottavia._8vb;
        }
        if (v.endsWith('+')) {
            return Ottavia._8va;
        }

        return Ottavia.Regular;
    }

    private _parseSystems(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'system':
                    this._parseSystem(c);
                    break;
            }
        }
    }

    private _parseSystem(element: XmlNode) {
        if (element.attributes.has('tempo')) {
            if (this.score.masterBars.length === 0) {
                this._initialTempo = Number.parseInt(element.attributes.get('tempo')!, 10);
            }
        }

        if (element.getAttribute('beamGrouping') === '0') {
            this._beamingMode = BeatBeamingMode.ForceSplitToNext;
        }

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'staves':
                    this._parseStaves(element, c);
                    break;
            }
        }

        this._isFirstSystem = false;
    }

    private _parseStaves(systemElement: XmlNode, element: XmlNode) {
        const firstBarIndex = this.score.masterBars.length;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'staff':
                    this._parseStaff(systemElement, firstBarIndex, c);
                    break;
            }
        }
    }

    private _timeSignature: MasterBar = new MasterBar();
    private _currentStaffLayout!: StaffLayout;

    private _parseStaff(systemElement: XmlNode, firstBarIndex: number, element: XmlNode) {
        const staffId = element.getAttribute('layout');
        this._currentStaffLayout = this._staffLayoutLookup.get(staffId)!;
        this._timeSignature.timeSignatureNumerator = 4;
        this._timeSignature.timeSignatureDenominator = 4;
        this._timeSignature.timeSignatureCommon = false;

        this._parseTime(element.getAttribute('defaultTime'));
        const staff = this._staffLookup.get(this._currentStaffLayout.index)!;

        // there might be systems where this staff is not contained
        // so we create bars until the current staff to ensure the right
        // alignment
        while (staff.bars.length < firstBarIndex) {
            this._addNewBar(staff);
        }

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'voices':
                    this._parseVoices(staffId, staff, systemElement, firstBarIndex, c);
                    break;
            }
        }
    }
    private _parseTime(value: string) {
        switch (value) {
            case 'allaBreve':
            case 'C':
                this._timeSignature.timeSignatureNumerator = 2;
                this._timeSignature.timeSignatureDenominator = 2;
                this._timeSignature.timeSignatureCommon = true;
                break;
            case 'longAllaBreve':
                this._timeSignature.timeSignatureNumerator = 4;
                this._timeSignature.timeSignatureDenominator = 4;
                this._timeSignature.timeSignatureCommon = true;
                break;
            default:
                if (value.indexOf('/') > 0) {
                    const parts = value.split('/');
                    this._timeSignature.timeSignatureNumerator = Number.parseInt(parts[0], 10);
                    this._timeSignature.timeSignatureDenominator = Number.parseInt(parts[1], 10);
                    this._timeSignature.timeSignatureCommon = false;
                }
                break;
        }
    }
    private _parseVoices(staffId: string, staff: Staff, systemElement: XmlNode, firstBarIndex: number, element: XmlNode) {
        let voiceIndex = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'voice':
                    this._parseVoice(staffId, staff, systemElement, voiceIndex, firstBarIndex, c);
                    voiceIndex++;
                    break;
            }
        }
    }

    private _getOrCreateBar(staff: Staff, barIndex: number): Bar {
        if (barIndex < staff.bars.length) {
            return staff.bars[barIndex];
        }
        return this._addNewBar(staff);
    }

    private _addNewBar(staff: Staff) {
        // voice tags always start a new bar
        const currentBar: Bar = new Bar();
        if (staff.bars.length > 0) {
            currentBar.clef = staff.bars[staff.bars.length - 1].clef;
            currentBar.clefOttava = staff.bars[staff.bars.length - 1].clefOttava;
            currentBar.keySignature = staff.bars[staff.bars.length - 1].keySignature;
            currentBar.keySignatureType = staff.bars[staff.bars.length - 1].keySignatureType;
        } else {
            currentBar.clef = this._currentStaffLayout.defaultClef;
        }
        staff.addBar(currentBar);

        // create masterbar if needed
        if (staff.bars.length > this.score.masterBars.length) {
            const master: MasterBar = new MasterBar();
            this.score.addMasterBar(master);
            if (master.index > 0) {
                master.tripletFeel = master.previousMasterBar!.tripletFeel;
            } else if (this._initialTempo > 0) {
                master.tempoAutomations.push(Automation.buildTempoAutomation(false, 0, this._initialTempo, 0));
            }

            master.timeSignatureDenominator = this._timeSignature.timeSignatureDenominator;
            master.timeSignatureNumerator = this._timeSignature.timeSignatureNumerator;
            master.timeSignatureCommon = this._timeSignature.timeSignatureCommon;
        }
        return currentBar;
    }

    private _voiceStates: Map<string, CapellaVoiceState> = new Map();
    private _currentVoiceState: CapellaVoiceState = new CapellaVoiceState();
    private _currentBar!: Bar;
    private _currentVoice!: Voice;

    private _newBar(staff: Staff, voiceIndex: number) {
        this._currentVoiceState.currentBarIndex++;
        this._currentBar = this._getOrCreateBar(staff, this._currentVoiceState.currentBarIndex);
        this._currentVoiceState.currentBarDuration = this._currentBar.masterBar.calculateDuration(false);
        this._currentVoiceState.currentBarComplete = false;
        this._currentVoiceState.currentPosition = 0;
        this._ensureVoice(staff, voiceIndex);
    }

    private _parseVoice(
        staffId: string,
        staff: Staff,
        systemElement: XmlNode,
        voiceIndex: number,
        firstBarIndex: number,
        element: XmlNode
    ) {
        const voiceStateKey = `${staffId}_${voiceIndex}`;
        if (!this._currentVoiceState.currentBarComplete) {
            this._currentBar.masterBar.isAnacrusis = true;
        }

        if (!this._voiceStates.has(voiceStateKey)) {
            this._currentVoiceState = new CapellaVoiceState();
            this._currentVoiceState.currentBarIndex = firstBarIndex - 1;
            this._voiceStates.set(voiceStateKey, this._currentVoiceState);
            this._newBar(staff, voiceIndex);
        } else {
            this._currentVoiceState = this._voiceStates.get(voiceStateKey)!;
            this._currentBar = this._getOrCreateBar(staff, this._currentVoiceState.currentBarIndex);
            this._ensureVoice(staff, voiceIndex);
        }

        // voice tags always start a new bar
        if (element.attributes.has('stemDir')) {
            switch (element.attributes.get('stemDir')!) {
                case 'up':
                    this._currentVoiceState.voiceStemDir = BeamDirection.Up;
                    break;
                case 'down':
                    this._currentVoiceState.voiceStemDir = BeamDirection.Down;
                    break;
                default:
                    this._currentVoiceState.voiceStemDir = null;
                    break;
            }
        } else {
            this._currentVoiceState.voiceStemDir = null;
        }

        const noteObjects = element.findChildElement('noteObjects');

        if (systemElement.attributes.has('tempo')) {
            const automation = new Automation();
            automation.isLinear = true;
            automation.type = AutomationType.Tempo;
            automation.value = Number.parseInt(systemElement.attributes.get('tempo')!, 10);
            automation.ratioPosition =
                this._currentVoiceState.currentPosition / this._currentVoiceState.currentBarDuration;
            this._currentBar.masterBar.tempoAutomations.push(automation);
        }

        if (noteObjects) {
            for (const c of noteObjects.childElements()) {
                if (this._currentVoiceState.currentBarComplete && c.localName !== 'barline') {
                    this._newBar(staff, voiceIndex);
                }

                switch (c.localName) {
                    case 'clefSign':
                        this._currentBar.clef = this._parseClef(c.getAttribute('clef'));
                        this._currentBar.clefOttava = this._parseClefOttava(c.getAttribute('clef'));
                        break;
                    case 'keySign':
                        this._currentBar.keySignature = Number.parseInt(c.getAttribute('fifths'), 10) as KeySignature;
                        break;
                    case 'timeSign':
                        this._parseTime(c.getAttribute('time'));
                        this._currentBar.masterBar.timeSignatureDenominator =
                            this._timeSignature.timeSignatureDenominator;
                        this._currentBar.masterBar.timeSignatureNumerator = this._timeSignature.timeSignatureNumerator;
                        this._currentBar.masterBar.timeSignatureCommon = this._timeSignature.timeSignatureCommon;
                        // NOTE: capella resets the current bar position to 0 whenever a timeSign is placed
                        this._currentVoiceState.currentPosition = 0;
                        this._currentVoiceState.currentBarDuration =
                            this._currentBar.masterBar.calculateDuration(false);
                        break;
                    case 'barline':
                        switch (c.getAttribute('type')) {
                            case 'double':
                                this._currentBar.barLineRight = BarLineStyle.LightLight;
                                if (!this._currentVoiceState.currentBarComplete) {
                                    this._currentBar.masterBar.isAnacrusis = true;
                                }
                                this._currentVoiceState.currentBarComplete = true;
                                break;
                            case 'end':
                                if (!this._currentVoiceState.currentBarComplete) {
                                    this._currentBar.masterBar.isAnacrusis = true;
                                }
                                break;
                            case 'repEnd':
                                this._currentVoiceState.repeatEnd = this._currentBar.masterBar;
                                if (this._currentBar.masterBar.repeatCount < this._currentVoiceState.repeatCount) {
                                    this._currentBar.masterBar.repeatCount = this._currentVoiceState.repeatCount;
                                }
                                this._parseBarDrawObject(c);
                                if (!this._currentVoiceState.currentBarComplete) {
                                    this._currentBar.masterBar.isAnacrusis = true;
                                }
                                this._currentVoiceState.currentBarComplete = true;
                                break;
                            case 'repBegin':
                                this._newBar(staff, voiceIndex); // repeat-start requires instant new bar
                                this._currentBar.masterBar.isRepeatStart = true;
                                this._currentVoiceState.repeatEnd = null;
                                this._currentVoiceState.repeatCount = 0;
                                break;
                            case 'repEndBegin':
                                this._currentVoiceState.repeatEnd = this._currentBar.masterBar;
                                if (this._currentBar.masterBar.repeatCount < this._currentVoiceState.repeatCount) {
                                    this._currentBar.masterBar.repeatCount = this._currentVoiceState.repeatCount;
                                }
                                this._parseBarDrawObject(c);
                                this._newBar(staff, voiceIndex); // end-begin requires instant new bar
                                this._currentBar.masterBar.isRepeatStart = true;
                                break;
                            case 'dashed':
                                if (!this._currentVoiceState.currentBarComplete) {
                                    this._currentBar.masterBar.isAnacrusis = true;
                                }
                                this._currentVoiceState.currentBarComplete = true;
                                break;
                            // case 'single':
                            default:
                                if (!this._currentVoiceState.currentBarComplete) {
                                    this._currentBar.masterBar.isAnacrusis = true;
                                }
                                this._currentVoiceState.currentBarComplete = true;
                                break;
                        }
                        break;
                    case 'chord':
                        const chordBeat = new Beat();
                        this._initFromPreviousBeat(chordBeat, this._currentVoice);
                        chordBeat.beamingMode = this._beamingMode;
                        if (this._currentVoiceState.voiceStemDir) {
                            chordBeat.preferredBeamDirection = this._currentVoiceState.voiceStemDir;
                        }
                        this._parseDuration(chordBeat, c.findChildElement('duration')!);
                        this._currentVoice.addBeat(chordBeat);

                        this._parseChord(chordBeat, c);

                        // the duration depends on the voice and the notes (full-bar rest detection)
                        chordBeat.updateDurations();
                        this._currentVoiceState.currentPosition += chordBeat.playbackDuration;

                        if (this._currentVoiceState.currentPosition >= this._currentVoiceState.currentBarDuration) {
                            this._currentVoiceState.currentBarComplete = true;
                        }
                        break;
                    case 'rest':
                        const restBeat = this._parseRestDurations(c.findChildElement('duration')!);
                        if (restBeat) {
                            this._initFromPreviousBeat(restBeat, this._currentVoice);
                            this._currentVoice.addBeat(restBeat);
                            restBeat.updateDurations();
                            this._currentVoiceState.currentPosition += restBeat.playbackDuration;

                            if (this._currentVoiceState.currentPosition >= this._currentVoiceState.currentBarDuration) {
                                this._currentVoiceState.currentBarComplete = true;
                            }
                        }
                        break;
                }
            }
        }
    }

    private _initFromPreviousBeat(chordBeat: Beat, currentVoice: Voice) {
        const previousBeat = this._getLastBeat(currentVoice);
        if (previousBeat) {
            chordBeat.dynamics = previousBeat.dynamics;
        }
    }

    private _getLastBeat(voice: Voice): Beat | null {
        if (voice.beats.length > 0) {
            return voice.beats[voice.beats.length - 1];
        }
        if (voice.bar.index > 0) {
            const previousBar = voice.bar.staff.bars[voice.bar.index - 1];
            if (voice.index < previousBar.voices.length) {
                const previousVoice = previousBar.voices[voice.index];
                return this._getLastBeat(previousVoice);
            }
        }
        return null;
    }

    private _ensureVoice(staff: Staff, voiceIndex: number) {
        while (this._currentBar.voices.length < voiceIndex + 1) {
            this._currentBar.addVoice(new Voice());
        }

        if (
            !this._voiceCounts.has(staff.track.index) ||
            this._voiceCounts.get(staff.track.index)! < this._currentBar.voices.length
        ) {
            this._voiceCounts.set(staff.track.index, this._currentBar.voices.length);
        }

        this._currentVoice = this._currentBar.voices[voiceIndex];
    }

    private _parseChord(beat: Beat, element: XmlNode) {
        const articulation: Note = new Note();
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'stem':
                    switch (c.getAttribute('dir')) {
                        case 'up':
                            beat.preferredBeamDirection = BeamDirection.Up;
                            break;
                        case 'down':
                            beat.preferredBeamDirection = BeamDirection.Down;
                            break;
                    }
                    break;
                case 'articulation':
                    switch (c.getAttribute('type')) {
                        case 'staccato':
                            articulation.staccato = StaccatoType.Staccato;
                            break;
                        case 'normalAccent':
                            articulation.accentuated = AccentuationType.Normal;
                            break;
                        case 'strongAccent':
                            articulation.accentuated = AccentuationType.Heavy;
                            break;
                    }

                    break;
                case 'lyric':
                    this._parseLyric(beat, c);
                    break;
                case 'drawObjects':
                    this._parseBeatDrawObject(beat, c);
                    break;
                case 'heads':
                    this._parseHeads(beat, articulation, c);
                    break;
                case 'beam':
                    switch (c.getAttribute('group')) {
                        case 'force':
                            beat.beamingMode = BeatBeamingMode.ForceMergeWithNext;
                            break;
                        case 'divide':
                            beat.beamingMode = BeatBeamingMode.ForceSplitToNext;
                            break;
                    }
                    break;
            }
        }
    }

    private _parseHeads(beat: Beat, articulation: Note, element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'head':
                    this._parseHead(beat, articulation, c);
                    break;
            }
        }
    }

    private _tieStarts!: Note[];
    private _tieStartIds!: Map<number, boolean>;
    private _slurs!: Map<Beat, SlurDrawObject>;
    private _crescendo!: Map<Beat, WedgeDrawObject>;

    private _parseHead(beat: Beat, articulation: Note, element: XmlNode) {
        const note = new Note();
        const pitch = ModelUtils.parsePitch(element.getAttribute('pitch'));
        note.octave = pitch!.noteOctave - 1;
        note.tone = pitch!.noteTone;
        note.staccato = articulation.staccato;
        note.accentuated = articulation.accentuated;
        beat.addNote(note);

        // TODO: based on the shape attribute apply effects or
        // right percussion value

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'alter':
                    if (c.attributes.has('step')) {
                        note.tone += Number.parseInt(c.attributes.get('step')!, 10);
                    }
                    break;
                case 'tie':
                    if (c.attributes.has('begin')) {
                        if (!this._tieStartIds.has(note.id)) {
                            this._tieStartIds.set(note.id, true);
                            this._tieStarts.push(note);
                        }
                    } else if (c.attributes.has('end') && this._tieStarts.length > 0 && !note.isTieDestination) {
                        note.isTieDestination = true;
                        note.tieOrigin = this._tieStarts[0];
                        this._tieStarts.splice(0, 1);
                        this._tieStartIds.delete(note.id);
                    }
                    break;
            }
        }
    }

    private _parseBeatDrawObject(beat: Beat, element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'drawObj':
                    const obj = this._parseDrawObj(c);
                    if (obj) {
                        if (obj instanceof TextDrawObject) {
                            if (obj.fontFace.startsWith('capella')) {
                                if (obj.text === 'u') {
                                    beat.fermata = new Fermata();
                                    beat.fermata.type = FermataType.Medium;
                                } else if (obj.text === 'f') {
                                    beat.dynamics = DynamicValue.F;
                                } else if (obj.text === 'j') {
                                    beat.dynamics = DynamicValue.MF;
                                }
                            } else if (
                                this._isFirstSystem &&
                                this.score.title === '' &&
                                obj.align === TextAlign.Center &&
                                obj.height > 16 &&
                                obj.weight > 400
                            ) {
                                // bold large centered text is very likely the title
                                this.score.title = obj.text;
                            } else if (
                                this._isFirstSystem &&
                                this.score.artist === '' &&
                                obj.align === TextAlign.Center &&
                                obj.y < 0
                            ) {
                                this.score.artist = obj.text;
                            } else if (
                                this._isFirstSystem &&
                                this.score.music === '' &&
                                obj.align === TextAlign.Right &&
                                obj.y < 0
                            ) {
                                this.score.music = obj.text;
                            } else if (!obj.text.startsWith('by capella')) {
                                beat.text = obj.text;
                            }
                        } else if (obj instanceof GuitarDrawObject) {
                            // TODO: Chord
                        } else if (obj instanceof WavyLineDrawObject) {
                            beat.vibrato = VibratoType.Slight;
                        } else if (obj instanceof WedgeDrawObject) {
                            beat.crescendo = obj.decrescendo ? CrescendoType.Decrescendo : CrescendoType.Crescendo;
                            obj.noteRange++;
                            this._crescendo.set(beat, obj);
                        } else if (obj instanceof SlurDrawObject) {
                            // NOTE: casting needed for C#
                            const slur = obj as any as SlurDrawObject;
                            this._slurs.set(beat, slur);
                        } else if (obj instanceof VoltaDrawObject) {
                            this._applyVolta(obj);
                        }
                    }
                    break;
            }
        }
    }

    private _parseBarDrawObject(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'drawObj':
                    const obj = this._parseDrawObj(c);
                    if (obj) {
                        if (obj instanceof VoltaDrawObject) {
                            this._applyVolta(obj);
                        }
                    }
                    break;
            }
        }
    }

    private _applyVolta(obj: VoltaDrawObject) {
        if (obj.lastNumber > 0) {
            this._currentVoiceState.repeatCount = obj.lastNumber;
            if (
                this._currentVoiceState.repeatEnd &&
                this._currentVoiceState.repeatEnd.repeatCount < this._currentVoiceState.repeatCount
            ) {
                this._currentVoiceState.repeatEnd.repeatCount = this._currentVoiceState.repeatCount;
            }
        } else if (obj.firstNumber > 0) {
            this._currentVoiceState.repeatCount = obj.firstNumber;
            if (
                this._currentVoiceState.repeatEnd &&
                this._currentVoiceState.repeatEnd.repeatCount < this._currentVoiceState.repeatCount
            ) {
                this._currentVoiceState.repeatEnd.repeatCount = this._currentVoiceState.repeatCount;
            }
        }

        if (obj.lastNumber > 0 && obj.firstNumber > 0) {
            let alternateEndings = 0;
            for (let i = obj.firstNumber; i <= obj.lastNumber; i++) {
                alternateEndings = alternateEndings | (0x01 << (i - 1));
            }
            this._currentBar.masterBar.alternateEndings = alternateEndings;
        } else if (obj.lastNumber > 0) {
            this._currentBar.masterBar.alternateEndings = 0x01 << (obj.lastNumber - 1);
        } else if (obj.firstNumber > 0) {
            this._currentBar.masterBar.alternateEndings = 0x01 << (obj.firstNumber - 1);
        }
    }

    private _parseLyric(beat: Beat, element: XmlNode) {
        let verse = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'verse':
                    const index = Number.parseInt(c.getAttribute('i', ''), 10);
                    this._syllables.push({
                        beat,
                        verse: Number.isNaN(index) || index < 0 ? verse : index,
                        text: c.innerText,
                        connector: c.getAttribute('hyphen') === 'true' ? LyricsConnector.Hyphen : LyricsConnector.None
                    });
                    verse++;
                    break;
            }
        }
    }

    private _parseRestDurations(element: XmlNode): Beat | null {
        const durationBase = element.getAttribute('base');
        if (durationBase.indexOf('/') !== -1) {
            const restBeat = new Beat();
            restBeat.beamingMode = this._beamingMode;
            this._parseDuration(restBeat, element);
            return restBeat;
        }

        // for
        const fullBars = Number.parseInt(durationBase, 10);
        if (fullBars === 1) {
            const restBeat = new Beat();
            restBeat.beamingMode = this._beamingMode;
            restBeat.duration = Duration.Whole;
            return restBeat;
        }
        // TODO: multibar rests
        Logger.warning('Importer', 'Multi-Bar rests are not supported');
        return null;
    }

    private _parseDurationValue(s: string): Duration {
        switch (s) {
            case '2/1':
                return Duration.DoubleWhole;
            case '1/1':
                return Duration.Whole;
            case '1/2':
                return Duration.Half;
            case '1/4':
                return Duration.Quarter;
            case '1/8':
                return Duration.Eighth;
            case '1/16':
                return Duration.Sixteenth;
            case '1/32':
                return Duration.ThirtySecond;
            case '1/64':
                return Duration.SixtyFourth;
            case '1/128':
                return Duration.OneHundredTwentyEighth;
            default:
                Logger.warning('Importer', 'Unsupported duration');
                return Duration.Quarter;
        }
    }

    private _parseDuration(beat: Beat, element: XmlNode) {
        const durationBase = element.getAttribute('base');
        beat.duration = this._parseDurationValue(durationBase);

        if (element.attributes.has('dots')) {
            beat.dots = Number.parseInt(element.attributes.get('dots')!, 10);
        }

        const tuplet = element.findChildElement('tuplet');
        if (tuplet) {
            beat.tupletNumerator = Number.parseInt(tuplet.getAttribute('count'), 10);
            const tripartiteMultiplicator = tuplet.getAttribute('tripartite') === 'true' ? 3 : 1;
            const prolongDiff = tuplet.getAttribute('prolong') === 'true' ? 0 : 1;

            let power = 0;
            while (tripartiteMultiplicator * Math.pow(2, power + prolongDiff) < beat.tupletNumerator) {
                power++;
            }
            beat.tupletDenominator = tripartiteMultiplicator * Math.pow(2, power);
        }
    }

    private _parsePageObjects(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'drawObj':
                    const obj = this._parseDrawObj(c);
                    if (obj) {
                        if (obj instanceof TextDrawObject) {
                            switch (obj.align) {
                                case TextAlign.Center:
                                    if (!this.score.title) {
                                        this.score.title = c.innerText;
                                    } else if (!this.score.subTitle) {
                                        this.score.subTitle = c.innerText;
                                    }
                                    break;
                                case TextAlign.Right:
                                    if (!this.score.artist) {
                                        this.score.artist = c.innerText;
                                    }
                                    break;
                            }
                        }
                    }

                    break;
            }
        }
    }

    private _parseGallery(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'drawObj':
                    const obj = this._parseDrawObj(c);
                    if (obj) {
                        this._galleryObjects.set(c.getAttribute('name'), obj);
                    }
                    break;
            }
        }
    }

    private _parseDrawObj(element: XmlNode): DrawObject | null {
        let obj: DrawObject | null = null;

        let noteRange = 1;

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'text':
                    obj = this._parseText(c);
                    break;
                case 'guitar':
                    obj = this._parseGuitar(c);
                    break;
                case 'slur':
                    obj = this._parseSlur(c);
                    break;
                case 'wavyLine':
                    obj = this._parseWavyLine(c);
                    break;
                case 'bracket':
                    obj = this._parseTupletBracket(c);
                    break;
                case 'wedge':
                    obj = this._parseWedge(c);
                    break;
                case 'volta':
                    obj = this._parseVolta(c);
                    break;
                case 'octaveClef':
                    obj = this._parseOctaveClef(c);
                    break;
                case 'trill':
                    obj = this._parseTrill(c);
                    break;
                case 'basic':
                    if (c.attributes.has('noteRange')) {
                        noteRange = Number.parseInt(c.attributes.get('noteRange')!, 10);
                    }
                    break;
            }
        }

        if (obj) {
            obj.noteRange = noteRange;
        }

        return obj;
    }

    private _parseTrill(_unused: XmlNode): DrawObject | null {
        const obj = new TrillDrawObject();
        return obj;
    }

    private _parseOctaveClef(element: XmlNode): OctaveClefDrawObject {
        const obj = new OctaveClefDrawObject();

        if (element.attributes.has('octave')) {
            obj.octave = Number.parseInt(element.attributes.get('octave')!, 10);
        }

        return obj;
    }

    private _parseVolta(element: XmlNode): VoltaDrawObject {
        const obj = new VoltaDrawObject();

        obj.allNumbers = element.attributes.get('allNumbers') === 'true';
        if (element.attributes.has('firstNumber')) {
            obj.firstNumber = Number.parseInt(element.attributes.get('firstNumber')!, 10);
        }
        if (element.attributes.has('lastNumber')) {
            obj.lastNumber = Number.parseInt(element.attributes.get('lastNumber')!, 10);
        }

        return obj;
    }

    private _parseWedge(element: XmlNode): WedgeDrawObject {
        const obj = new WedgeDrawObject();

        obj.decrescendo = element.attributes.get('decrescendo') === 'true';

        return obj;
    }

    private _parseTupletBracket(element: XmlNode): TupletBracketDrawObject {
        const obj = new TupletBracketDrawObject();

        if (element.attributes.has('number')) {
            obj.number = Number.parseInt(element.attributes.get('number')!, 10);
        }

        return obj;
    }

    private _parseWavyLine(_unused: XmlNode): WavyLineDrawObject {
        const obj = new WavyLineDrawObject();
        return obj;
    }

    private _parseSlur(_unused: XmlNode): SlurDrawObject {
        const obj = new SlurDrawObject();
        return obj;
    }

    private _parseGuitar(element: XmlNode): GuitarDrawObject {
        const obj = new GuitarDrawObject();

        const strings = element.innerText.trim();

        for (let i = 0; i < strings.length; i++) {
            if (strings.charAt(i) === '/') {
                obj.chord.strings.push(0);
            } else {
                obj.chord.strings.push(Number.parseInt(strings.charAt(i), 10));
            }
        }

        return obj;
    }

    private _parseText(element: XmlNode): TextDrawObject {
        const obj = new TextDrawObject();

        if (element.attributes.has('x')) {
            obj.x = Number.parseFloat(element.attributes.get('x')!);
        }
        if (element.attributes.has('x')) {
            obj.y = Number.parseFloat(element.attributes.get('y')!);
        }

        switch (element.getAttribute('align')) {
            case 'left':
                obj.align = TextAlign.Left;
                break;
            case 'center':
                obj.align = TextAlign.Center;
                break;
            case 'right':
                obj.align = TextAlign.Right;
                break;
        }

        switch (element.getAttribute('frame')) {
            case 'rectangle':
                obj.frame = FrameType.Rectangle;
                break;
            case 'ellipse':
                obj.frame = FrameType.Ellipse;
                break;
            case 'circle':
                obj.frame = FrameType.Circle;
                break;
            case 'none':
                obj.frame = FrameType.None;
                break;
        }

        if (element.firstElement) {
            for (const c of element.childElements()) {
                switch (c.localName) {
                    case 'font':
                        obj.fontFace = c.getAttribute('face');

                        if (c.attributes.has('weight')) {
                            obj.weight = Number.parseInt(c.attributes.get('weight')!, 10);
                        }

                        if (c.attributes.has('height')) {
                            obj.height = Number.parseInt(c.attributes.get('height')!, 10);
                        }

                        break;
                    case 'content':
                        obj.text = c.innerText;
                        break;
                }
            }
        } else {
            obj.text = element.innerText;
        }

        return obj;
    }

    private _parseInfo(element: XmlNode): void {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // encodingSoftware ignored
                case 'author':
                    this.score.tab = c.innerText;
                    break;
                // keywords ignored
                case 'comment':
                    this.score.notices = c.innerText;
                    break;
            }
        }
    }
}

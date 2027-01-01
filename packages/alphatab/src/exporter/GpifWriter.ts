import { type GpifInstrumentSet, GpifSoundMapper } from '@coderline/alphatab/exporter/GpifSoundMapper';
import { VersionInfo } from '@coderline/alphatab/generated/VersionInfo';
import { GpifParser } from '@coderline/alphatab/importer/GpifParser';
import { GuitarProLyrics } from '@coderline/alphatab/importer/GuitarProLyrics';
import { Logger } from '@coderline/alphatab/Logger';
import { GeneralMidi } from '@coderline/alphatab/midi/GeneralMidi';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import { type Automation, AutomationType } from '@coderline/alphatab/model/Automation';
import { type Bar, BarLineStyle, SustainPedalMarkerType } from '@coderline/alphatab/model/Bar';
import { BarreShape } from '@coderline/alphatab/model/BarreShape';
import { Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import { Clef } from '@coderline/alphatab/model/Clef';
import { CrescendoType } from '@coderline/alphatab/model/CrescendoType';
import { Direction } from '@coderline/alphatab/model/Direction';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { FadeType } from '@coderline/alphatab/model/FadeType';
import { type Fermata, FermataType } from '@coderline/alphatab/model/Fermata';
import { FingeringAssigner } from '@coderline/alphatab/model/FingeringAssigner';
import { Fingers } from '@coderline/alphatab/model/Fingers';
import { GolpeType } from '@coderline/alphatab/model/GolpeType';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { TechniqueSymbolPlacement } from '@coderline/alphatab/model/InstrumentArticulation';
import type { KeySignature } from '@coderline/alphatab/model/KeySignature';
import { KeySignatureType } from '@coderline/alphatab/model/KeySignatureType';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import type { MasterBar } from '@coderline/alphatab/model/MasterBar';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Note } from '@coderline/alphatab/model/Note';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import type { NoteAccidentalMode } from '@coderline/alphatab/model/NoteAccidentalMode';
import { NoteOrnament } from '@coderline/alphatab/model/NoteOrnament';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PickStroke } from '@coderline/alphatab/model/PickStroke';
import { Rasgueado } from '@coderline/alphatab/model/Rasgueado';
import type { Score } from '@coderline/alphatab/model/Score';
import { SimileMark } from '@coderline/alphatab/model/SimileMark';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { SpelledPitch } from '@coderline/alphatab/model/SpelledPitch';
import type { Staff } from '@coderline/alphatab/model/Staff';
import { Track } from '@coderline/alphatab/model/Track';
import { TripletFeel } from '@coderline/alphatab/model/TripletFeel';
import { Tuning } from '@coderline/alphatab/model/Tuning';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import type { Voice } from '@coderline/alphatab/model/Voice';
import { WahPedal } from '@coderline/alphatab/model/WahPedal';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import { Lazy } from '@coderline/alphatab/util/Lazy';
import { XmlDocument } from '@coderline/alphatab/xml/XmlDocument';
import { XmlNode, XmlNodeType } from '@coderline/alphatab/xml/XmlNode';

/**
 * The sound, volume and balance changes of a track at a position, -1 or null for the parts that do not change.
 * @internal
 */
class GpifWriterTrackChange {
    public barIndex: number;
    /**
     * The position in quarter notes from the start of the bar.
     */
    public position: number;
    public program: number = -1;
    public bank: number = -1;
    public volume: Automation | null = null;
    public balance: Automation | null = null;

    public constructor(barIndex: number, position: number) {
        this.barIndex = barIndex;
        this.position = position;
    }

    public get isAtStart(): boolean {
        return this.barIndex === 0 && this.position <= 0;
    }

    public get changesSound(): boolean {
        return this.program >= 0 || this.bank >= 0;
    }

    /**
     * The sound playing after this change of the given sound.
     */
    public soundAfter(sounds: GpifSoundList, current: GpifSoundEntry): GpifSoundEntry {
        return sounds.get(
            this.program >= 0 ? this.program : current.program,
            this.bank >= 0 ? this.bank : current.bank
        );
    }
}

/**
 * @internal
 */
class GpifSoundEntry {
    public name: string = '';
    public label: string = '';
    public path: string = '';
    public role: string = 'User';
    public program: number = 0;
    public bank: number = 0;
}

/**
 * The `<Sounds>` of a track, one per program and bank, written as they are first used.
 * Names are unique: a further sound with the label of an earlier one is named like Guitar Pro does, `label(1)`.
 * @internal
 */
class GpifSoundList {
    private readonly _track: Track;
    private readonly _soundsNode: XmlNode;
    private readonly _byKey: Map<string, GpifSoundEntry> = new Map<string, GpifSoundEntry>();
    private readonly _labelCount: Map<string, number> = new Map<string, number>();

    public constructor(track: Track, soundsNode: XmlNode) {
        this._track = track;
        this._soundsNode = soundsNode;
    }

    public get(program: number, bank: number): GpifSoundEntry {
        const key = `${program};${bank}`;
        if (this._byKey.has(key)) {
            return this._byKey.get(key)!;
        }

        const sound = new GpifSoundEntry();
        sound.program = program;
        sound.bank = bank;
        sound.label = this._track.isPercussion ? 'Drumkit' : GeneralMidi.getName(program);
        sound.path = GpifSoundMapper.getSoundPath(this._track, program);
        const count = this._labelCount.has(sound.label) ? this._labelCount.get(sound.label)! : 0;
        sound.name = count === 0 ? sound.label : `${sound.label}(${count})`;
        this._labelCount.set(sound.label, count + 1);
        this._byKey.set(key, sound);

        const soundNode = this._soundsNode.addElement('Sound');
        soundNode.addElement('Name').setCData(sound.name);
        soundNode.addElement('Label').setCData(sound.label);
        // Guitar Pro reads the path and role only from text, the names and the automation value only from CDATA
        soundNode.addElement('Path').innerText = sound.path;
        soundNode.addElement('Role').innerText = sound.role;
        const midi = soundNode.addElement('MIDI');
        const lsbMsb = GeneralMidi.bankToLsbMsb(bank);
        midi.addElement('LSB').innerText = lsbMsb[0].toString();
        midi.addElement('MSB').innerText = lsbMsb[1].toString();
        midi.addElement('Program').innerText = program.toString();
        if (this._track.isPercussion) {
            // without an RSE patch Guitar Pro takes the path of the program, a piano for program 0
            soundNode.addElement('RSE').addElement('SoundbankPatch').innerText = GpifSoundMapper.drumKitSoundbankPatch;
        }
        return sound;
    }
}

/**
 * The volume or balance automations in the channel strip of a track. Guitar Pro ignores a single one, so the value the
 * track starts with is written together with the first change after it.
 * @internal
 */
class GpifMixAutomations {
    private readonly _channelStrip: XmlNode;
    private readonly _type: string;
    private _isStartLinear: boolean = false;
    private _isStartWritten: boolean = false;

    /**
     * The value the track starts with.
     */
    public startValue: number;

    public constructor(channelStrip: XmlNode, type: string, startValue: number) {
        this._channelStrip = channelStrip;
        this._type = type;
        this.startValue = startValue;
    }

    /**
     * Writes a change. Changes are written in the order they are played.
     */
    public write(change: GpifWriterTrackChange, ratioPosition: number, automation: Automation): void {
        if (change.isAtStart) {
            this.startValue = automation.value;
            this._isStartLinear = automation.isLinear;
            return;
        }
        if (!this._isStartWritten) {
            this._isStartWritten = true;
            this._write(0, 0, this.startValue, this._isStartLinear);
        }
        this._write(change.barIndex, ratioPosition, automation.value, automation.isLinear);
    }

    private _write(barIndex: number, ratioPosition: number, value: number, isLinear: boolean): void {
        const automations =
            this._channelStrip.findChildElement('Automations') ?? this._channelStrip.addElement('Automations');
        GpifWriter.writeTrackAutomation(automations, this._type, isLinear, barIndex, ratioPosition).addElement(
            'Value'
        ).innerText = (value / 16).toString();
    }
}

/**
 * This class can write a score.gpif XML from a given score model.
 * @internal
 */
export class GpifWriter {
    // tests have shown that Guitar Pro seem to always work with 44100hz for the frame offsets,
    // they are NOT using the sample rate of the input file.
    // Downsampling a 44100hz ogg to 8000hz and using it in as audio track resulted in the same frame offset when placing sync points.
    private static readonly _sampleRate = 44100;

    private _rhythmIdLookup: Map<string, string> = new Map<string, string>();
    private _tuningByStaff: Map<Staff, number[]> = new Map<Staff, number[]>();
    private _instrumentSetNodeByTrack: Map<Track, XmlNode> = new Map<Track, XmlNode>();

    // The ids of the next elements to write. Parents are written directly before their children, so the ids of the
    // children start at the current values.
    private _nextBarId: number = 0;
    private _nextVoiceId: number = 0;
    private _nextBeatId: number = 0;
    private _nextNoteId: number = 0;

    public writeXml(score: Score): string {
        const xmlDocument = new XmlDocument();

        this._rhythmIdLookup = new Map<string, string>();
        this._tuningByStaff = new Map<Staff, number[]>();
        this._instrumentSetNodeByTrack = new Map<Track, XmlNode>();
        this._nextBarId = 0;
        this._nextVoiceId = 0;
        this._nextBeatId = 0;
        this._nextNoteId = 0;

        this._writeDom(xmlDocument, score);

        return xmlDocument.toFormattedString('', true);
    }

    private _writeDom(parent: XmlNode, score: Score) {
        const gpif = parent.addElement('GPIF');

        // just some values at the time this was implemented,
        gpif.addElement('GPVersion').innerText = '8.1.3';
        const gpRevision = gpif.addElement('GPRevision');
        gpRevision.attributes.set('required', '12024');
        gpRevision.attributes.set('recommended', '13000');
        gpRevision.innerText = '13007';
        const encoding = gpif.addElement('Encoding');
        encoding.addElement('EncodingDescription').innerText = 'GP8';

        const alphaTabComment = new XmlNode(XmlNodeType.Comment);
        alphaTabComment.innerText = `Written by alphaTab ${VersionInfo.version} (${VersionInfo.commit})`;
        encoding.addChild(alphaTabComment);

        this._writeScoreNode(gpif, score);
        this._writeMasterTrackNode(gpif, score);
        this._writeBackingTrackNode(gpif, score);
        this._writeAudioTracksNode(gpif, score);
        this._writeTracksNode(gpif, score);
        this._writeMasterBarsNode(gpif, score);
        this._writeAssets(gpif, score);

        const bars = gpif.addElement('Bars');
        const voices = gpif.addElement('Voices');
        const beats = gpif.addElement('Beats');
        const notes = gpif.addElement('Notes');
        const rhythms = gpif.addElement('Rhythms');

        for (const track of score.tracks) {
            const instrumentSet = GpifSoundMapper.buildInstrumentSet(track);
            for (const staff of track.staves) {
                const needsFingering = ModelUtils.staffNotesAreNotStringed(staff);
                const assignersByVoiceIndex = needsFingering ? new Map<number, FingeringAssigner>() : null;
                const stringedTuning = needsFingering ? this._tuningByStaff.get(staff)! : null;
                // Once the assigner sets note.string/note.fret, note.realValue
                // routes through staff.tuning — needs to match the tuning we
                // gave the assigner. The notes are modified, hence the
                // Gp7Exporter passes a copy of the input score.
                const savedPitches = staff.stringTuning.pitches;
                if (needsFingering && stringedTuning !== null && savedPitches.length === 0) {
                    staff.stringTuning.tunings = stringedTuning.slice();
                }

                for (const bar of staff.bars) {
                    const activeVoices = this._writeBarNode(bars, bar);

                    for (const voice of activeVoices) {
                        let assigner: FingeringAssigner | null = null;
                        if (assignersByVoiceIndex !== null && stringedTuning !== null) {
                            if (assignersByVoiceIndex.has(voice.index)) {
                                assigner = assignersByVoiceIndex.get(voice.index)!;
                            } else {
                                assigner = new FingeringAssigner(stringedTuning, staff.capo, staff.transpositionPitch);
                                assignersByVoiceIndex.set(voice.index, assigner);
                            }
                        }

                        const voiceBeats = GpifWriter._fillGaps(voice);
                        this._writeVoiceNode(voices, voiceBeats);

                        for (const beat of voiceBeats) {
                            if (assigner !== null) {
                                assigner.assign(beat);
                            }
                            this._writeBeatNode(beats, beat, rhythms);

                            for (const note of beat.notes) {
                                this._writeNoteNode(notes, note, instrumentSet);
                            }
                        }
                    }
                }
                staff.stringTuning.pitches = savedPitches;
            }
            // the notes can add sounds to the instrument set
            this._writeInstrumentSetNode(this._instrumentSetNodeByTrack.get(track)!, instrumentSet);
        }
    }

    private _writeAssets(parent: XmlNode, score: Score) {
        if (!score.backingTrack?.rawAudioFile) {
            return;
        }

        const assets = parent.addElement('Assets');
        const asset = assets.addElement('Asset');
        asset.attributes.set('id', this._backingTrackAssetId!);

        this.backingTrackAssetFileName = 'Content/Assets/backing-track';
        asset.addElement('OriginalFilePath').setCData(score.backingTrack.originalFilePath);
        asset.addElement('EmbeddedFilePath').setCData(this.backingTrackAssetFileName!);
    }

    private _backingTrackAssetId?: string;
    private _backingTrackFramePadding?: number;
    public backingTrackAssetFileName?: string;

    private _writeBackingTrackNode(parent: XmlNode, score: Score) {
        if (!score.backingTrack?.rawAudioFile) {
            return;
        }

        const backingTrackNode = parent.addElement('BackingTrack');

        const backingTrackAssetId = '0';
        this._backingTrackAssetId = backingTrackAssetId;

        backingTrackNode.addElement('IconId').innerText = '21';
        backingTrackNode.addElement('Color').innerText = '0 0 0';
        backingTrackNode.addElement('Name').setCData('Audio Track');
        backingTrackNode.addElement('ShortName').setCData('a.track');
        backingTrackNode.addElement('PlaybackState').innerText = 'Default';

        const channelStrip = backingTrackNode.addElement('ChannelStrip');
        channelStrip.addElement('Parameters').innerText =
            '0.500000 0.500000 0.500000 0.500000 0.500000 0.500000 0.500000 0.500000 0.500000 0.000000 0.500000 0.500000 0.800000 0.500000 0.500000 0.500000';

        backingTrackNode.addElement('Enabled').innerText = 'true';
        backingTrackNode.addElement('Source').innerText = 'Local';
        backingTrackNode.addElement('AssetId').innerText = backingTrackAssetId;
        backingTrackNode.addElement('YouTubeVideoUrl').innerText = '';
        backingTrackNode.addElement('Filter').innerText = '6';
        backingTrackNode.addElement('FramesPerPixel').innerText = '400';

        const framePadding = this._backingTrackFramePadding !== undefined ? this._backingTrackFramePadding! : 0;
        backingTrackNode.addElement('FramePadding').innerText = `${framePadding}`;
        backingTrackNode.addElement('Semitones').innerText = '0';
        backingTrackNode.addElement('Cents').innerText = '0';
    }

    private _writeNoteNode(parent: XmlNode, note: Note, instrumentSet: GpifInstrumentSet) {
        const noteNode = parent.addElement('Note');
        noteNode.attributes.set('id', (this._nextNoteId++).toString());

        this._writeNoteProperties(noteNode, note);

        if (note.isGhost) {
            noteNode.addElement('AntiAccent').innerText = 'normal';
        }

        if (note.isLetRing) {
            noteNode.addElement('LetRing');
        }

        if (note.isTrill) {
            noteNode.addElement('Trill').innerText = note.trillValue.toString();
        }

        let accentFlags = 0;
        switch (note.staccato) {
            case StaccatoType.Staccato:
                accentFlags |= 0x01;
                break;
            case StaccatoType.Staccatissimo:
                accentFlags |= 0x02;
                break;
        }
        switch (note.accentuated) {
            case AccentuationType.Normal:
                accentFlags |= 0x08;
                break;
            case AccentuationType.Heavy:
                accentFlags |= 0x04;
                break;
            case AccentuationType.Tenuto:
                accentFlags |= 0x10;
                break;
        }

        if (accentFlags > 0) {
            noteNode.addElement('Accent').innerText = accentFlags.toString();
        }

        const isTieOrigin = GpifWriter._isInVoiceOf(note, note.tieDestination);
        const isTieDestination = GpifWriter._isInVoiceOf(note, note.tieOrigin);
        if (isTieOrigin || isTieDestination) {
            const tie = noteNode.addElement('Tie');
            tie.attributes.set('origin', isTieOrigin ? 'true' : 'false');
            tie.attributes.set('destination', isTieDestination ? 'true' : 'false');
        }

        this._writeNotePlayback(noteNode, note);

        switch (note.vibrato) {
            case VibratoType.Slight:
                noteNode.addElement('Vibrato').innerText = 'Slight';
                break;
            case VibratoType.Wide:
                noteNode.addElement('Vibrato').innerText = 'Wide';
                break;
        }

        if (note.isFingering) {
            switch (note.leftHandFinger) {
                case Fingers.Thumb:
                    noteNode.addElement('LeftFingering').innerText = 'P';
                    break;
                case Fingers.IndexFinger:
                    noteNode.addElement('LeftFingering').innerText = 'I';
                    break;
                case Fingers.MiddleFinger:
                    noteNode.addElement('LeftFingering').innerText = 'M';
                    break;
                case Fingers.AnnularFinger:
                    noteNode.addElement('LeftFingering').innerText = 'A';
                    break;
                case Fingers.LittleFinger:
                    noteNode.addElement('LeftFingering').innerText = 'C';
                    break;
            }
            switch (note.rightHandFinger) {
                case Fingers.Thumb:
                    noteNode.addElement('RightFingering').innerText = 'P';
                    break;
                case Fingers.IndexFinger:
                    noteNode.addElement('RightFingering').innerText = 'I';
                    break;
                case Fingers.MiddleFinger:
                    noteNode.addElement('RightFingering').innerText = 'M';
                    break;
                case Fingers.AnnularFinger:
                    noteNode.addElement('RightFingering').innerText = 'A';
                    break;
                case Fingers.LittleFinger:
                    noteNode.addElement('RightFingering').innerText = 'C';
                    break;
            }
        }

        noteNode.addElement('InstrumentArticulation').innerText = GpifSoundMapper.getArticulationIndex(
            instrumentSet,
            note
        ).toString();

        if (note.ornament !== NoteOrnament.None) {
            noteNode.addElement('Ornament').innerText = NoteOrnament[note.ornament];
        }

        if (note.isTrill) {
            // Guitar Pro plays a trill without speed as 64th notes
            const ticks = Math.round((MidiUtils.toTicks(note.trillSpeed) * 480) / MidiUtils.QuarterTime);
            this._writeSimpleXPropertyNode(noteNode.addElement('XProperties'), '688062467', 'Int', ticks.toString());
        }
    }

    /**
     * Writes the audio settings in Guitar Pro's own order and after `Accent`:
     * Guitar Pro resets the relative velocity when it reads an accent afterwards.
     */
    private _writeNotePlayback(noteNode: XmlNode, note: Note) {
        const offset = Math.round((note.playbackStartOffset * 480) / MidiUtils.QuarterTime);

        // In Guitar Pro let ring and a custom duration exclude each other, let ring keeps the full length.
        if (!note.isLetRing) {
            // GPIF shifts both ends together. Fold the remaining release adjustment into
            // the duration ratio, relative to the length the ratio applies to.
            let duration = note.durationPercent;
            const endAdjustment = note.playbackEndOffset - (offset * MidiUtils.QuarterTime) / 480;
            const span = GpifWriter._playbackSpan(note);
            if (endAdjustment !== 0 && span > 0) {
                duration += endAdjustment / span;
            }
            if (duration > 0 && duration !== 1) {
                noteNode.addElement('Duration').innerText = duration.toString();
            }
        }
        if (note.playbackVelocityGain !== 0) {
            noteNode.addElement('RelativeVelocity').innerText = note.playbackVelocityGain.toString();
        }
        if (offset !== 0) {
            noteNode.addElement('Offset').innerText = offset.toString();
        }
        const velocity = note.playbackVelocity;
        if (velocity !== null) {
            noteNode.addElement('Velocity').innerText = velocity.toString();
        }
    }

    /**
     * Whether the note at the other end of a tie is in the same voice. Guitar Pro has no ties between voices, both
     * notes are struck there.
     */
    private static _isInVoiceOf(note: Note, tied: Note | null): boolean {
        return tied !== null && tied.beat.voice.index === note.beat.voice.index;
    }

    /**
     * The nominal playback length the duration ratio of the note applies to: the whole tied note for a tie origin.
     */
    private static _playbackSpan(note: Note): number {
        if (GpifWriter._isInVoiceOf(note, note.tieOrigin)) {
            return note.beat.playbackDuration;
        }
        let last: Note = note;
        while (GpifWriter._isInVoiceOf(note, last.tieDestination)) {
            last = last.tieDestination!;
        }
        return last.beat.absolutePlaybackStart + last.beat.playbackDuration - note.beat.absolutePlaybackStart;
    }

    private _writeNoteProperties(parent: XmlNode, note: Note) {
        const properties = parent.addElement('Properties');

        this._writeConcertPitch(properties, note);
        this._writeTransposedPitch(properties, note);

        if (note.isPercussion) {
            const art = PercussionMapper.getArticulation(note);
            const midi = art !== null ? art.outputMidiNumber : 0;
            this._writeSimplePropertyNode(properties, 'String', 'String', (note.string - 1).toString());
            this._writeSimplePropertyNode(properties, 'Fret', 'Fret', midi.toString());
            this._writeSimplePropertyNode(properties, 'Midi', 'Number', midi.toString());
        } else if (note.isStringed) {
            this._writeSimplePropertyNode(properties, 'String', 'String', (note.string - 1).toString());
            this._writeSimplePropertyNode(properties, 'Fret', 'Fret', note.fret.toString());
            this._writeSimplePropertyNode(properties, 'Midi', 'Number', note.realValueWithoutHarmonic.toString());
            if (note.showStringNumber) {
                this._writeSimplePropertyNode(properties, 'ShowStringNumber', 'Enable', null);
            }
        }

        if (note.isPiano) {
            this._writeSimplePropertyNode(properties, 'Octave', 'Number', note.octave.toString());
            this._writeSimplePropertyNode(properties, 'Tone', 'Step', note.tone.toString());
            this._writeSimplePropertyNode(properties, 'Midi', 'Number', note.realValueWithoutHarmonic.toString());
        }

        if (note.beat.tap) {
            this._writeSimplePropertyNode(properties, 'Tapped', 'Enable', null);
        }

        if (note.harmonicType !== HarmonicType.None) {
            switch (note.harmonicType) {
                case HarmonicType.Natural:
                    this._writeSimplePropertyNode(properties, 'HarmonicType', 'HType', 'Natural');
                    break;
                case HarmonicType.Artificial:
                    this._writeSimplePropertyNode(properties, 'HarmonicType', 'HType', 'Artificial');
                    break;
                case HarmonicType.Pinch:
                    this._writeSimplePropertyNode(properties, 'HarmonicType', 'HType', 'Pinch');
                    break;
                case HarmonicType.Tap:
                    this._writeSimplePropertyNode(properties, 'HarmonicType', 'HType', 'Tap');
                    break;
                case HarmonicType.Semi:
                    this._writeSimplePropertyNode(properties, 'HarmonicType', 'HType', 'Semi');
                    break;
                case HarmonicType.Feedback:
                    this._writeSimplePropertyNode(properties, 'HarmonicType', 'HType', 'Feedback');
                    break;
            }

            if (note.harmonicValue !== 0) {
                this._writeSimplePropertyNode(properties, 'HarmonicFret', 'HFret', note.harmonicValue.toString());
            }
        }

        if (note.isDead) {
            this._writeSimplePropertyNode(properties, 'Muted', 'Enable', null);
        }

        if (note.isPalmMute) {
            this._writeSimplePropertyNode(properties, 'PalmMuted', 'Enable', null);
        }

        if (note.hasBend) {
            this._writeBend(properties, note.bendPoints!);
        }

        if (note.isHammerPullOrigin) {
            this._writeSimplePropertyNode(properties, 'HopoOrigin', 'Enable', null);
        }

        if (note.isHammerPullDestination) {
            this._writeSimplePropertyNode(properties, 'HopoDestination', 'Enable', null);
        }

        if (note.isLeftHandTapped) {
            this._writeSimplePropertyNode(properties, 'LeftHandTapped', 'Enable', null);
        }

        let slideFlags = 0;
        switch (note.slideInType) {
            case SlideInType.IntoFromAbove:
                slideFlags |= 32;
                break;
            case SlideInType.IntoFromBelow:
                slideFlags |= 16;
                break;
        }
        switch (note.slideOutType) {
            case SlideOutType.Shift:
                slideFlags |= 1;
                break;
            case SlideOutType.Legato:
                slideFlags |= 2;
                break;
            case SlideOutType.OutDown:
                slideFlags |= 4;
                break;
            case SlideOutType.OutUp:
                slideFlags |= 8;
                break;
            case SlideOutType.PickSlideDown:
                slideFlags |= 64;
                break;
            case SlideOutType.PickSlideUp:
                slideFlags |= 128;
                break;
        }

        if (slideFlags > 0) {
            this._writeSimplePropertyNode(properties, 'Slide', 'Flags', slideFlags.toString());
        }
    }

    private _writeTransposedPitch(properties: XmlNode, note: Note) {
        if (note.isPercussion) {
            this._writePitch(properties, 'TransposedPitch', 'C', '-1', '');
        } else {
            this._writePitchForValue(
                properties,
                'TransposedPitch',
                note.realValueWithoutHarmonic - note.beat.voice.bar.staff.displayTranspositionPitch,
                note.accidentalMode,
                note.beat.voice.bar.keySignature
            );
        }
    }

    private _writeConcertPitch(properties: XmlNode, note: Note) {
        if (note.isPercussion) {
            this._writePitch(properties, 'ConcertPitch', 'C', '-1', '');
        } else {
            this._writePitchForValue(
                properties,
                'ConcertPitch',
                note.realValueWithoutHarmonic,
                note.accidentalMode,
                note.beat.voice.bar.keySignature
            );
        }
    }

    private static readonly _accidentals: string[] = ['bb', 'b', '', '#', 'x'];

    private _writePitchForValue(
        properties: XmlNode,
        propertyName: string,
        value: number,
        accidentalMode: NoteAccidentalMode,
        keySignature: KeySignature
    ) {
        // Guitar Pro stores the spelled pitch, the octave belongs to the step (B#4 = C5, Cb5 = B4)
        const spelling = ModelUtils.resolveSpelling(keySignature, value, accidentalMode);
        this._writePitch(
            properties,
            propertyName,
            SpelledPitch.stepName(spelling.step),
            (spelling.octave + 1).toString(),
            GpifWriter._accidentals[spelling.alter + 2]
        );
    }

    private _writePitch(properties: XmlNode, propertyName: string, step: string, octave: string, accidental: string) {
        const property = properties.addElement('Property');
        property.attributes.set('name', propertyName);

        const pitch = property.addElement('Pitch');

        pitch.addElement('Step').innerText = step;
        pitch.addElement('Accidental').innerText = accidental;
        pitch.addElement('Octave').innerText = octave;
    }

    private _writeBend(properties: XmlNode, bendPoints: BendPoint[]) {
        this._writeSimplePropertyNode(properties, 'Bended', 'Enable', null);

        const curve = GpifWriter._toGuitarProCurve(bendPoints);
        this._writeBendProperty(properties, 'BendDestinationOffset', this._toBendOffset(curve[3].offset));
        this._writeBendProperty(properties, 'BendDestinationValue', this._toBendValue(curve[3].value));
        this._writeBendProperty(properties, 'BendMiddleOffset1', this._toBendOffset(curve[1].offset));
        this._writeBendProperty(properties, 'BendMiddleOffset2', this._toBendOffset(curve[2].offset));
        this._writeBendProperty(properties, 'BendMiddleValue', this._toBendValue(curve[1].value));
        this._writeBendProperty(properties, 'BendOriginOffset', this._toBendOffset(curve[0].offset));
        this._writeBendProperty(properties, 'BendOriginValue', this._toBendValue(curve[0].value));
    }

    private _writeBendProperty(properties: XmlNode, name: string, value: number) {
        this._writeSimplePropertyNode(properties, name, 'Float', value.toString());
    }

    /**
     * Reduces a bend or whammy curve to the points Guitar Pro stores: origin, start and end of one held value and
     * destination. The held value is the one farthest from the origin, as Guitar Pro converts the curves of older files.
     */
    private static _toGuitarProCurve(points: BendPoint[]): BendPoint[] {
        const origin = points[0];
        const destination = points[points.length - 1];
        if (points.length < 3) {
            const middle = new BendPoint(
                (origin.offset + destination.offset) / 2,
                (origin.value + destination.value) / 2
            );
            return [origin, middle, middle, destination];
        }

        let holdStart = points[1];
        let holdEnd = points[1];
        for (let i = 2; i < points.length - 1; i++) {
            const point = points[i];
            if (Math.abs(point.value - origin.value) > Math.abs(holdStart.value - origin.value)) {
                holdStart = point;
                holdEnd = point;
            } else if (point.value === holdStart.value) {
                holdEnd = point;
            }
        }
        return [origin, holdStart, holdEnd, destination];
    }

    private _toBendValue(value: number) {
        // GPIF: 25 per quarternote
        return value * 25;
    }

    private _toBendOffset(value: number) {
        // GPIF range: 0-100
        return (value / BendPoint.MaxPosition) * 100.0;
    }

    private _writeBeatNode(parent: XmlNode, beat: Beat, rhythms: XmlNode) {
        const beatNode = parent.addElement('Beat');
        beatNode.attributes.set('id', (this._nextBeatId++).toString());

        beatNode.addElement('Dynamic').innerText = DynamicValue[beat.dynamics];
        if (beat.fade !== FadeType.None) {
            beatNode.addElement('Fadding').innerText = FadeType[beat.fade];
        }
        if (beat.isTremolo) {
            switch (beat.tremoloPicking!.marks) {
                case 1:
                    beatNode.addElement('Tremolo').innerText = '1/2';
                    break;
                case 2:
                    beatNode.addElement('Tremolo').innerText = '1/4';
                    break;
                case 3:
                    beatNode.addElement('Tremolo').innerText = '1/8';
                    break;
                // NOTE: guitar pro does not support other tremolos
            }
        }
        if (beat.hasChord) {
            beatNode.addElement('Chord').setCData(beat.chordId!);
        }
        if (beat.crescendo !== CrescendoType.None) {
            beatNode.addElement('Hairpin').innerText = CrescendoType[beat.crescendo];
        }
        switch (beat.brushType) {
            case BrushType.ArpeggioUp:
                beatNode.addElement('Arpeggio').innerText = 'Up';
                break;
            case BrushType.ArpeggioDown:
                beatNode.addElement('Arpeggio').innerText = 'Down';
                break;
        }
        if (beat.text) {
            beatNode.addElement('FreeText').setCData(beat.text);
        }
        switch (beat.graceType) {
            case GraceType.OnBeat:
            case GraceType.BeforeBeat:
                beatNode.addElement('GraceNotes').innerText = GraceType[beat.graceType];
                break;
        }
        if (beat.ottava !== Ottavia.Regular) {
            beatNode.addElement('Ottavia').innerText = Ottavia[beat.ottava].substr(1);
        }
        if (beat.hasWhammyBar) {
            this._writeWhammyNode(beatNode, beat.whammyBarPoints!);
        }

        if (beat.isLegatoOrigin || beat.isLegatoDestination) {
            const legato = beatNode.addElement('Legato');
            legato.attributes.set('origin', beat.isLegatoOrigin ? 'true' : 'false');
            legato.attributes.set('destination', beat.isLegatoDestination ? 'true' : 'false');
        }

        this._writeRhythm(beatNode, beat, rhythms);

        if (beat.preferredBeamDirection !== null) {
            switch (beat.preferredBeamDirection) {
                case BeamDirection.Up:
                    beatNode.addElement('TransposedPitchStemOrientation').innerText = 'Upward';
                    beatNode.addElement('UserTransposedPitchStemOrientation').innerText = 'Upward';
                    break;
                case BeamDirection.Down:
                    beatNode.addElement('TransposedPitchStemOrientation').innerText = 'Downward';
                    beatNode.addElement('UserTransposedPitchStemOrientation').innerText = 'Downward';
                    break;
            }
        }

        beatNode.addElement('ConcertPitchStemOrientation').innerText = 'Undefined';
        if (beat.slashed) {
            beatNode.addElement('Slashed');
        }
        if (beat.deadSlapped) {
            beatNode.addElement('DeadSlapped');
        }
        if (beat.notes.length > 0) {
            beatNode.addElement('Notes').innerText = beat.notes.map((_, i) => this._nextNoteId + i).join(' ');
        }

        if (beat.golpe !== GolpeType.None) {
            beatNode.addElement('Golpe').innerText = GolpeType[beat.golpe];
        }

        if (beat.wahPedal !== WahPedal.None) {
            beatNode.addElement('Wah').innerText = WahPedal[beat.wahPedal];
        }

        if (beat.showTimer) {
            beatNode.addElement('Timer').innerText = Math.round(beat.timer ?? 0).toString();
        }

        this._writeBeatProperties(beatNode, beat);
        this._writeBeatXProperties(beatNode, beat);

        this._writeBeatLyrics(beatNode, beat);
    }

    /**
     * Writes the syllables of the beat as dispatched by Guitar Pro: one line per verse of the first voice of
     * the first staff, the syllable with its connector.
     */
    private _writeBeatLyrics(beatNode: XmlNode, beat: Beat) {
        const staff = beat.voice.bar.staff;
        const verses = staff.lyrics;
        if (verses === null || staff.index !== 0 || beat.voice.index !== 0) {
            return;
        }
        let hasSyllable = false;
        for (const verse of verses) {
            if (
                verse.voice === 0 &&
                (verse.getSyllableAt(beat).length > 0 || verse.getConnectorAt(beat) !== LyricsConnector.None)
            ) {
                hasSyllable = true;
                break;
            }
        }
        if (!hasSyllable) {
            return;
        }

        const lyricsNode = beatNode.addElement('Lyrics');
        for (const verse of verses) {
            if (verse.voice !== 0) {
                continue;
            }
            let text = verse.getSyllableAt(beat);
            switch (verse.getConnectorAt(beat)) {
                case LyricsConnector.Hyphen:
                    text += '-';
                    break;
                case LyricsConnector.Extender:
                    text += '_';
                    break;
            }
            lyricsNode.addElement('Line').setCData(text);
        }
    }

    private _writeBeatXProperties(beatNode: XmlNode, beat: Beat) {
        const beatProperties = beatNode.addElement('XProperties');

        if (beat.brushDuration > 0) {
            this._writeSimpleXPropertyNode(beatProperties, '687935489', 'Int', beat.brushDuration.toString());
        }

        switch (beat.beamingMode) {
            case BeatBeamingMode.ForceSplitToNext:
                this._writeSimpleXPropertyNode(beatProperties, '1124204546', 'Int', '2');
                break;
            case BeatBeamingMode.ForceMergeWithNext:
                this._writeSimpleXPropertyNode(beatProperties, '1124204546', 'Int', '1');
                break;
            case BeatBeamingMode.ForceSplitOnSecondaryToNext:
                this._writeSimpleXPropertyNode(beatProperties, '1124204552', 'Int', '1');
                break;
        }
    }

    private _writeBeatProperties(beatNode: XmlNode, beat: Beat) {
        const beatProperties = beatNode.addElement('Properties');

        switch (beat.brushType) {
            case BrushType.BrushUp:
                this._writeSimplePropertyNode(beatProperties, 'Brush', 'Direction', 'Up');
                break;
            case BrushType.BrushDown:
                this._writeSimplePropertyNode(beatProperties, 'Brush', 'Direction', 'Down');
                break;
        }

        switch (beat.pickStroke) {
            case PickStroke.Up:
                this._writeSimplePropertyNode(beatProperties, 'PickStroke', 'Direction', 'Up');
                break;
            case PickStroke.Down:
                this._writeSimplePropertyNode(beatProperties, 'PickStroke', 'Direction', 'Down');
                break;
        }

        if (beat.slap) {
            this._writeSimplePropertyNode(beatProperties, 'Slapped', 'Enable', null);
        }

        if (beat.pop) {
            this._writeSimplePropertyNode(beatProperties, 'Popped', 'Enable', null);
        }

        switch (beat.vibrato) {
            case VibratoType.Wide:
                this._writeSimplePropertyNode(beatProperties, 'VibratoWTremBar', 'Strength', 'Wide');
                break;
            case VibratoType.Slight:
                this._writeSimplePropertyNode(beatProperties, 'VibratoWTremBar', 'Strength', 'Slight');
                break;
        }

        if (beat.isBarre) {
            this._writeSimplePropertyNode(beatProperties, 'BarreFret', 'Fret', beat.barreFret.toString());
            switch (beat.barreShape) {
                case BarreShape.Full:
                    this._writeSimplePropertyNode(beatProperties, 'BarreString', 'String', '0');
                    break;
                case BarreShape.Half:
                    this._writeSimplePropertyNode(beatProperties, 'BarreString', 'String', '1');
                    break;
            }
        }

        if (beat.rasgueado !== Rasgueado.None) {
            let rasgueado = '';
            switch (beat.rasgueado) {
                case Rasgueado.Ii:
                    rasgueado = 'ii_1';
                    break;
                case Rasgueado.Mi:
                    rasgueado = 'mi_1';
                    break;
                case Rasgueado.MiiTriplet:
                    rasgueado = 'mii_1';
                    break;
                case Rasgueado.MiiAnapaest:
                    rasgueado = 'mii_2';
                    break;
                case Rasgueado.PmpTriplet:
                    rasgueado = 'pmp_1';
                    break;
                case Rasgueado.PmpAnapaest:
                    rasgueado = 'pmp_2';
                    break;
                case Rasgueado.PeiTriplet:
                    rasgueado = 'pei_1';
                    break;
                case Rasgueado.PeiAnapaest:
                    rasgueado = 'pei_2';
                    break;
                case Rasgueado.PaiTriplet:
                    rasgueado = 'pai_1';
                    break;
                case Rasgueado.PaiAnapaest:
                    rasgueado = 'pai_2';
                    break;
                case Rasgueado.AmiTriplet:
                    rasgueado = 'ami_1';
                    break;
                case Rasgueado.AmiAnapaest:
                    rasgueado = 'ami_2';
                    break;
                case Rasgueado.Ppp:
                    rasgueado = 'ppp_1';
                    break;
                case Rasgueado.Amii:
                    rasgueado = 'amii_1';
                    break;
                case Rasgueado.Amip:
                    rasgueado = 'amip_1';
                    break;
                case Rasgueado.Eami:
                    rasgueado = 'eami_1';
                    break;
                case Rasgueado.Eamii:
                    rasgueado = 'eamii_1';
                    break;
                case Rasgueado.Peami:
                    rasgueado = 'peami_1';
                    break;
            }

            this._writeSimplePropertyNode(beatProperties, 'Rasgueado', 'Rasgueado', rasgueado);
        }
    }

    private _writeRhythm(parent: XmlNode, beat: Beat, rhythms: XmlNode) {
        // the rhythm of a grace beat is the playback time of its group, a 32nd note as in new grace notes of Guitar Pro
        const isGrace = beat.graceType !== GraceType.None;
        const duration = isGrace ? Duration.ThirtySecond : beat.duration;
        const dots = isGrace ? 0 : beat.dots;
        const rhythmId = `${duration}_${dots}_${beat.tupletNumerator}_${beat.tupletDenominator}';`;

        let rhythm: string;
        if (!this._rhythmIdLookup.has(rhythmId)) {
            rhythm = this._rhythmIdLookup.size.toString();
            this._rhythmIdLookup.set(rhythmId, rhythm);

            const rhythmNode = rhythms.addElement('Rhythm');
            rhythmNode.attributes.set('id', rhythm);

            if (beat.hasTuplet) {
                const tupletNode = rhythmNode.addElement('PrimaryTuplet');
                tupletNode.attributes.set('num', beat.tupletNumerator.toString());
                tupletNode.attributes.set('den', beat.tupletDenominator.toString());
            }
            if (dots > 0) {
                rhythmNode.addElement('AugmentationDot').attributes.set('count', dots.toString());
            }

            let noteValue = 'Quarter';
            switch (duration) {
                case Duration.QuadrupleWhole:
                    noteValue = 'Long';
                    break;
                case Duration.DoubleWhole:
                    noteValue = 'DoubleWhole';
                    break;
                case Duration.Whole:
                    noteValue = 'Whole';
                    break;
                case Duration.Half:
                    noteValue = 'Half';
                    break;
                case Duration.Quarter:
                    noteValue = 'Quarter';
                    break;
                case Duration.Eighth:
                    noteValue = 'Eighth';
                    break;
                case Duration.Sixteenth:
                    noteValue = '16th';
                    break;
                case Duration.ThirtySecond:
                    noteValue = '32nd';
                    break;
                case Duration.SixtyFourth:
                    noteValue = '64th';
                    break;
                case Duration.OneHundredTwentyEighth:
                    noteValue = '128th';
                    break;
                case Duration.TwoHundredFiftySixth:
                    noteValue = '256th';
                    break;
            }
            rhythmNode.addElement('NoteValue').innerText = noteValue;
        } else {
            rhythm = this._rhythmIdLookup.get(rhythmId)!;
        }

        parent.addElement('Rhythm').attributes.set('ref', rhythm);
    }

    private _writeWhammyNode(parent: XmlNode, whammyBarPoints: BendPoint[]) {
        const whammyNode = parent.addElement('Whammy');
        const curve = GpifWriter._toGuitarProCurve(whammyBarPoints);

        whammyNode.attributes.set('destinationOffset', this._toBendOffset(curve[3].offset).toString());
        whammyNode.attributes.set('destinationValue', this._toBendValue(curve[3].value).toString());

        whammyNode.attributes.set('middleOffset1', this._toBendOffset(curve[1].offset).toString());
        whammyNode.attributes.set('middleOffset2', this._toBendOffset(curve[2].offset).toString());
        whammyNode.attributes.set('middleValue', this._toBendValue(curve[1].value).toString());

        whammyNode.attributes.set('originOffset', this._toBendOffset(curve[0].offset).toString());
        whammyNode.attributes.set('originValue', this._toBendValue(curve[0].value).toString());
    }

    private _writeScoreNode(parent: XmlNode, score: Score) {
        const scoreNode = parent.addElement('Score');

        scoreNode.addElement('Title').setCData(score.title);
        scoreNode.addElement('SubTitle').setCData(score.subTitle);
        scoreNode.addElement('Artist').setCData(score.artist);
        scoreNode.addElement('Album').setCData(score.album);
        scoreNode.addElement('Words').setCData(score.words);
        scoreNode.addElement('Music').setCData(score.music);
        scoreNode.addElement('WordsAndMusic').setCData(score.words === score.music ? score.words : '');
        scoreNode.addElement('Copyright').setCData(score.copyright);
        scoreNode.addElement('Tabber').setCData(score.tab);
        scoreNode.addElement('Instructions').setCData(score.instructions);
        scoreNode.addElement('Notices').setCData(score.notices);
        scoreNode.addElement('FirstPageHeader').setCData('');
        scoreNode.addElement('FirstPageFooter').setCData('');
        scoreNode.addElement('PageHeader').setCData('');
        scoreNode.addElement('PageFooter').setCData('');

        scoreNode.addElement('ScoreSystemsDefaultLayout').innerText = score.defaultSystemsLayout.toString();
        scoreNode.addElement('ScoreSystemsLayout').innerText = score.systemsLayout.join(' ');

        scoreNode.addElement('ScoreZoomPolicy').innerText = 'Value';
        scoreNode.addElement('ScoreZoom').innerText = '1';
        // Activate MultiVoice mode. the content looks strange, but
        // 0> is 'Multi Voice' off (secondary voices are half-transparent/light-ray)
        // 1> is 'Multi Voice' on  (secondary voices are fully-visible/black)
        scoreNode.addElement('MultiVoice').innerText = '1>';
    }

    private _writeMasterTrackNode(parent: XmlNode, score: Score) {
        const masterTrackNode = parent.addElement('MasterTrack');

        masterTrackNode.addElement('Tracks').innerText = score.tracks.map(t => t.index).join(' ');

        const automations = masterTrackNode.addElement('Automations');

        if (score.masterBars.length > 0 && score.masterBars[0].isAnacrusis) {
            masterTrackNode.addElement('Anacrusis');
        }

        if (score.masterBars[0].tempoAutomations.length === 0) {
            const initialTempoAutomation = automations.addElement('Automation');
            initialTempoAutomation.addElement('Type').innerText = 'Tempo';
            initialTempoAutomation.addElement('Linear').innerText = 'false';
            initialTempoAutomation.addElement('Bar').innerText = '0';
            initialTempoAutomation.addElement('Position').innerText = '0';
            initialTempoAutomation.addElement('Visible').innerText = 'true';
            initialTempoAutomation.addElement('Value').innerText = `${score.tempo | 0} 2`;
            if (score.tempoLabel) {
                initialTempoAutomation.addElement('Text').innerText = score.tempoLabel;
            }
        }

        const initialSyncPoint = score.masterBars[0].syncPoints
            ? score.masterBars[0].syncPoints.find(p => p.ratioPosition === 0 && p.syncPointValue!.barOccurence === 0)
            : undefined;

        const millisecondPadding = initialSyncPoint ? initialSyncPoint.syncPointValue!.millisecondOffset : 0;

        this._backingTrackFramePadding = (-1 * ((millisecondPadding / 1000) * GpifWriter._sampleRate)) | 0;

        const modifiedTempoLookup = new Lazy<Map<Automation, BackingTrackSyncPoint>>(() =>
            MidiFileGenerator.buildModifiedTempoLookup(score)
        );

        let barStartTempo = score.tempo;
        for (const mb of score.masterBars) {
            for (const automation of mb.tempoAutomations) {
                const tempoAutomation = automations.addElement('Automation');
                tempoAutomation.addElement('Type').innerText = 'Tempo';
                tempoAutomation.addElement('Linear').innerText = automation.isLinear ? 'true' : 'false';
                tempoAutomation.addElement('Bar').innerText = mb.index.toString();
                tempoAutomation.addElement('Position').innerText = automation.ratioPosition.toString();
                tempoAutomation.addElement('Visible').innerText = automation.isVisible ? 'true' : 'false';
                tempoAutomation.addElement('Value').innerText = `${automation.value | 0} 2`;
                if (automation.text) {
                    tempoAutomation.addElement('Text').innerText = automation.text;
                }
            }

            if (mb.syncPoints) {
                for (const syncPoint of mb.syncPoints) {
                    const syncPointAutomation = automations.addElement('Automation');
                    syncPointAutomation.addElement('Type').innerText = 'SyncPoint';
                    syncPointAutomation.addElement('Linear').innerText = 'false';
                    syncPointAutomation.addElement('Bar').innerText = mb.index.toString();
                    syncPointAutomation.addElement('Position').innerText = syncPoint.ratioPosition.toString();
                    syncPointAutomation.addElement('Visible').innerText = syncPoint.isVisible ? 'true' : 'false';
                    const value = syncPointAutomation.addElement('Value');

                    value.addElement('BarIndex').innerText = mb.index.toString();
                    value.addElement('BarOccurrence').innerText = syncPoint.syncPointValue!.barOccurence.toString();
                    // a sync point of a bar pass that never plays has no segment: the tempo of the score applies
                    const played = modifiedTempoLookup.value.get(syncPoint);
                    const modifiedTempo = played
                        ? played.syncBpm
                        : GpifWriter._tempoAt(mb, syncPoint.ratioPosition, barStartTempo);
                    value.addElement('ModifiedTempo').innerText = modifiedTempo.toString();
                    value.addElement('OriginalTempo').innerText = score.tempo.toString();
                    let frameOffset =
                        ((syncPoint.syncPointValue!.millisecondOffset - millisecondPadding) / 1000) *
                        GpifWriter._sampleRate;
                    frameOffset = Math.floor(frameOffset + 0.5);
                    value.addElement('FrameOffset').innerText = frameOffset.toString();
                }
            }
            barStartTempo = GpifWriter._tempoAt(mb, 1, barStartTempo);
        }
    }

    /** The tempo in effect at `ratioPosition` of `masterBar`, given the tempo in effect at its start. */
    private static _tempoAt(masterBar: MasterBar, ratioPosition: number, startTempo: number): number {
        let tempo = startTempo;
        let position = -1;
        for (const automation of masterBar.tempoAutomations) {
            if (automation.ratioPosition <= ratioPosition && automation.ratioPosition >= position) {
                tempo = automation.value;
                position = automation.ratioPosition;
            }
        }
        return tempo;
    }

    private _writeAudioTracksNode(parent: XmlNode, _score: Score) {
        parent.addElement('AudioTracks');
    }

    private _writeTracksNode(parent: XmlNode, score: Score) {
        const tracksNode = parent.addElement('Tracks');

        for (const track of score.tracks) {
            this._writeTrackNode(tracksNode, track);
        }
    }

    private _writeTrackNode(parent: XmlNode, track: Track) {
        const trackNode = parent.addElement('Track');
        trackNode.attributes.set('id', track.index.toString());

        trackNode.addElement('Name').setCData(track.name);
        trackNode.addElement('ShortName').setCData(track.shortName);
        const color = track.color.css === null ? track.color : new Track().color;
        trackNode.addElement('Color').innerText = `${color.r} ${color.g} ${color.b}`;

        // this typo is on purpose, guitar pro bug to have SystemsDefautLayout instead of SystemsDefaultLayout
        trackNode.addElement('SystemsDefautLayout').innerText = track.defaultSystemsLayout.toString();
        trackNode.addElement('SystemsLayout').innerText = track.systemsLayout.join(' ');

        trackNode.addElement('AutoBrush');
        trackNode.addElement('PalmMute').innerText = '0';

        trackNode.addElement('PlayingStyle').innerText = GeneralMidi.isGuitar(track.playbackInfo.program)
            ? 'StringedPick'
            : 'Default';
        trackNode.addElement('UseOneChannelPerString');

        trackNode.addElement('IconId').innerText = GpifSoundMapper.getIconId(track.playbackInfo).toString();

        this._instrumentSetNodeByTrack.set(track, trackNode.addElement('InstrumentSet'));
        this._writeTransposeNode(trackNode, track);

        const changes = GpifWriter._collectTrackChanges(track);
        this._writeRseNode(trackNode, track, changes);

        trackNode.addElement('ForcedSound').innerText = '-1';

        this._writeMidiConnectionNode(trackNode, track);

        if (track.playbackInfo.isSolo) {
            trackNode.addElement('PlaybackState').innerText = 'Solo';
        } else if (track.playbackInfo.isMute) {
            trackNode.addElement('PlaybackState').innerText = 'Mute';
        } else {
            trackNode.addElement('PlaybackState').innerText = 'Default';
        }

        trackNode.addElement('AudioEngineState').innerText = 'MIDI';

        this._writeLyricsNode(trackNode, track);

        this._writeStavesNode(trackNode, track);

        this._writeSoundsAndAutomations(trackNode, track, changes);
    }

    private _writeSoundsAndAutomations(trackNode: XmlNode, track: Track, changes: GpifWriterTrackChange[]) {
        const soundsNode = trackNode.addElement('Sounds');
        const automationsNode = trackNode.addElement('Automations');

        if (track.staves.length > 0 && track.staves[0].bars.length > 0) {
            // the playback information is the first sound, as in the files Guitar Pro writes
            const sounds = new GpifSoundList(track, soundsNode);
            let current = sounds.get(track.playbackInfo.program, track.playbackInfo.bank);

            // the automation at the start of the first bar names the starting sound; a change at the very
            // start of the track is the sound it starts with
            let firstChange = 0;
            if (changes.length > 0 && changes[0].isAtStart) {
                current = changes[0].soundAfter(sounds, current);
                firstChange = 1;
            }
            GpifWriter._writeSoundAutomation(automationsNode, 0, 0, current);

            for (let i = firstChange; i < changes.length; i++) {
                const change = changes[i];
                if (change.changesSound) {
                    current = change.soundAfter(sounds, current);
                    GpifWriter._writeSoundAutomation(automationsNode, change.barIndex, change.position, current);
                }
            }
        }

        for (const s of track.staves) {
            for (const b of s.bars) {
                for (const sustainPedal of b.sustainPedals) {
                    if (sustainPedal.pedalType !== SustainPedalMarkerType.Hold) {
                        const automation = GpifWriter.writeTrackAutomation(
                            automationsNode,
                            'SustainPedal',
                            false,
                            b.index,
                            sustainPedal.ratioPosition
                        );
                        switch (sustainPedal.pedalType) {
                            case SustainPedalMarkerType.Down:
                                automation.addElement('Value').innerText = '0 1';
                                break;
                            case SustainPedalMarkerType.Up:
                                automation.addElement('Value').innerText = '0 3';
                                break;
                        }
                    }
                }
            }
        }
    }

    private static _writeSoundAutomation(
        automationsNode: XmlNode,
        barIndex: number,
        position: number,
        sound: GpifSoundEntry
    ) {
        const automation = GpifWriter.writeTrackAutomation(automationsNode, 'Sound', false, barIndex, position);
        automation.addElement('Value').setCData(`${sound.path};${sound.name};${sound.role}`);
    }

    public static writeTrackAutomation(
        automationsNode: XmlNode,
        type: string,
        isLinear: boolean,
        barIndex: number,
        position: number
    ): XmlNode {
        const automation = automationsNode.addElement('Automation');
        automation.addElement('Type').innerText = type;
        automation.addElement('Linear').innerText = isLinear ? 'true' : 'false';
        automation.addElement('Bar').innerText = barIndex.toString();
        automation.addElement('Position').innerText = position.toString();
        automation.addElement('Visible').innerText = 'true';
        return automation;
    }

    /**
     * The sound, volume and balance changes of all staves and voices of the track in the order they are played,
     * one per position.
     */
    private static _collectTrackChanges(track: Track): GpifWriterTrackChange[] {
        const changes: GpifWriterTrackChange[] = [];
        const changesByPosition = new Map<string, GpifWriterTrackChange>();
        for (const staff of track.staves) {
            for (const bar of staff.bars) {
                for (const voice of bar.voices) {
                    for (const beat of voice.beats) {
                        for (const automation of beat.automations) {
                            if (
                                automation.type === AutomationType.Tempo ||
                                automation.type === AutomationType.SyncPoint
                            ) {
                                continue;
                            }
                            const position = GpifWriter._changePosition(beat);
                            const key = `${bar.index}:${position}`;
                            let change: GpifWriterTrackChange;
                            if (changesByPosition.has(key)) {
                                change = changesByPosition.get(key)!;
                            } else {
                                change = new GpifWriterTrackChange(bar.index, position);
                                changesByPosition.set(key, change);
                                changes.push(change);
                            }
                            switch (automation.type) {
                                case AutomationType.Instrument:
                                    change.program = automation.value;
                                    break;
                                case AutomationType.Bank:
                                    change.bank = automation.value;
                                    break;
                                case AutomationType.Volume:
                                    change.volume = automation;
                                    break;
                                case AutomationType.Balance:
                                    change.balance = automation;
                                    break;
                            }
                        }
                    }
                }
            }
        }
        changes.sort((a, b) => (a.barIndex !== b.barIndex ? a.barIndex - b.barIndex : a.position - b.position));
        return changes;
    }

    /**
     * The position of a change on a beat in quarter notes from the bar start, for a grace note before a beat
     * the one Guitar Pro gives it.
     */
    private static _changePosition(beat: Beat): number {
        const group = beat.graceGroup;
        if (beat.graceType === GraceType.BeforeBeat && group && group.isComplete) {
            const main = group.beats[group.beats.length - 1].nextBeat;
            if (main && main.voice === beat.voice) {
                const position = GpifParser.graceSoundChangePosition(
                    main.playbackStart / MidiUtils.QuarterTime,
                    beat.graceIndex,
                    group.beats.length
                );
                if (position >= 0) {
                    return position;
                }
            }
        }
        return beat.playbackStart / MidiUtils.QuarterTime;
    }

    private _writeMidiConnectionNode(trackNode: XmlNode, track: Track) {
        const midiConnection = trackNode.addElement('MidiConnection');
        midiConnection.addElement('Port').innerText = track.playbackInfo.port.toString();
        midiConnection.addElement('PrimaryChannel').innerText = track.playbackInfo.primaryChannel.toString();
        midiConnection.addElement('SecondaryChannel').innerText = track.playbackInfo.secondaryChannel.toString();
        midiConnection.addElement('ForeOneChannelPerString').innerText = 'false';
    }

    private _writeRseNode(trackNode: XmlNode, track: Track, changes: GpifWriterTrackChange[]) {
        const rse = trackNode.addElement('RSE');

        const channelStrip = rse.addElement('ChannelStrip');
        channelStrip.attributes.set('version', 'E56');

        const channelStripParameters = channelStrip.addElement('Parameters');
        const info = track.playbackInfo;
        const balance = new GpifMixAutomations(channelStrip, 'DSPParam_11', info.balance);
        const volume = new GpifMixAutomations(channelStrip, 'DSPParam_12', info.volume);
        for (const change of changes) {
            const barDuration = track.score.masterBars[change.barIndex].calculateDuration(false);
            const ratioPosition = (change.position * MidiUtils.QuarterTime) / barDuration;
            if (change.balance) {
                balance.write(change, ratioPosition, change.balance);
            }
            if (change.volume) {
                volume.write(change, ratioPosition, change.volume);
            }
        }
        channelStripParameters.innerText = `0.5 0.5 0.5 0.5 0.5 0.5 0.5 0.5 0.5 1 0.5 ${balance.startValue / 16} ${
            volume.startValue / 16
        } 0.5 0.5 0.5`;
    }

    private _writeStavesNode(trackNode: XmlNode, track: Track) {
        const staves = trackNode.addElement('Staves');
        for (const staff of track.staves) {
            this._writeStaffNode(staves, staff);
        }
    }

    private _writeStaffNode(parent: XmlNode, staff: Staff) {
        const staffNode = parent.addElement('Staff');
        const properties = staffNode.addElement('Properties');

        this._writeSimplePropertyNode(properties, 'CapoFret', 'Fret', staff.capo.toString());
        this._writeSimplePropertyNode(properties, 'FretCount', 'Number', '24');

        // GP7/8 requires every staff to carry a stringed tuning.
        let tuning = staff.tuning;
        let tuningName = staff.tuningName;
        if (tuning.length === 0) {
            if (staff.isPercussion) {
                tuning = [0, 0, 0, 0, 0, 0];
                tuningName = '';
            } else if (ModelUtils.staffNotesAreNotStringed(staff)) {
                const staffTuning = staff.index === 0 ? Tuning.getDefaultTuningFor(6) : Tuning.getDefaultTuningFor(5);
                tuning = staffTuning!.tunings;
                tuningName = staffTuning!.name;
            }
        }
        this._tuningByStaff.set(staff, tuning);
        const isTuningFlat = GpifWriter._isTuningFlat(staff, tuning);

        if (tuning.length > 0) {
            const tuningProperty = properties.addElement('Property');
            tuningProperty.attributes.set('name', 'Tuning');
            tuningProperty.addElement('Pitches').innerText = tuning.slice().reverse().join(' ');
            tuningProperty.addElement('Label').setCData(tuningName);
            tuningProperty.addElement('LabelVisible').innerText = tuningName ? 'true' : 'false';
            if (isTuningFlat) {
                tuningProperty.addElement('Flat');
            }

            if (staff.isPercussion) {
                tuningProperty.addElement('Instrument').innerText = 'Undefined';
            } else {
                switch (tuning.length) {
                    case 3:
                        tuningProperty.addElement('Instrument').innerText = 'Shamisen';
                        break;
                    case 4:
                        if (staff.track.playbackInfo.program === 105) {
                            tuningProperty.addElement('Instrument').innerText = 'Banjo';
                        } else if (staff.track.playbackInfo.program === 42) {
                            tuningProperty.addElement('Instrument').innerText = 'Cello';
                        } else if (staff.track.playbackInfo.program === 43) {
                            tuningProperty.addElement('Instrument').innerText = 'Contrabass';
                        } else if (staff.track.playbackInfo.program === 40) {
                            tuningProperty.addElement('Instrument').innerText = 'Violin';
                        } else if (staff.track.playbackInfo.program === 41) {
                            tuningProperty.addElement('Instrument').innerText = 'Viola';
                        } else {
                            tuningProperty.addElement('Instrument').innerText = 'Bass';
                        }
                        break;
                    case 5:
                        if (staff.track.playbackInfo.program === 105) {
                            tuningProperty.addElement('Instrument').innerText = 'Banjo';
                        } else {
                            tuningProperty.addElement('Instrument').innerText = 'Bass';
                        }
                        break;
                    case 6:
                        if (staff.track.playbackInfo.program === 105) {
                            tuningProperty.addElement('Instrument').innerText = 'Banjo';
                        } else if (GeneralMidi.isBass(staff.track.playbackInfo.program)) {
                            tuningProperty.addElement('Instrument').innerText = 'Bass';
                        } else {
                            tuningProperty.addElement('Instrument').innerText = 'Guitar';
                        }
                        break;
                    case 7:
                        if (GeneralMidi.isBass(staff.track.playbackInfo.program)) {
                            tuningProperty.addElement('Instrument').innerText = 'Bass';
                        } else {
                            tuningProperty.addElement('Instrument').innerText = 'Guitar';
                        }
                        break;
                    default:
                        tuningProperty.addElement('Instrument').innerText = 'Guitar';
                        break;
                }
            }
        }

        this._writeSimplePropertyNode(properties, 'PartialCapoFret', 'Fret', '0');
        this._writeSimplePropertyNode(
            properties,
            'PartialCapoStringFlags',
            'Bitset',
            staff.tuning.map(_ => '0').join('')
        );

        if (isTuningFlat) {
            this._writeSimplePropertyNode(properties, 'TuningFlat', 'Enable', null);
        }

        this._writeDiagramCollection(properties, staff, 'DiagramCollection');
        this._writeDiagramCollection(properties, staff, 'DiagramWorkingSet');
    }

    /**
     * Guitar Pro stores one sharp or flat preference per tuning.
     * Sharps are written if every string with an accidental is spelled with a sharp, otherwise flats.
     */
    private static _isTuningFlat(staff: Staff, tuning: number[]): boolean {
        const stringTuning = staff.stringTuning;
        if (tuning !== stringTuning.tunings) {
            return true;
        }
        let hasSharp = false;
        for (const pitch of stringTuning.pitches) {
            const alter = pitch.alter;
            if (alter < 0) {
                return true;
            }
            if (alter > 0) {
                hasSharp = true;
            }
        }
        return !hasSharp;
    }

    private _writeDiagramCollection(properties: XmlNode, staff: Staff, name: string) {
        const diagramCollectionProperty = properties.addElement('Property');
        diagramCollectionProperty.attributes.set('name', name);
        const diagramCollectionItems = diagramCollectionProperty.addElement('Items');

        const sc = staff.chords;
        if (sc) {
            for (const [id, chord] of sc) {
                const diagramCollectionItem = diagramCollectionItems.addElement('Item');
                diagramCollectionItem.attributes.set('id', id);
                diagramCollectionItem.attributes.set('name', chord.name);

                const diagram = diagramCollectionItem.addElement('Diagram');
                diagram.attributes.set('stringCount', chord.strings.length.toString());
                diagram.attributes.set('fretCount', '5');
                diagram.attributes.set('baseFret', (chord.firstFret - 1).toString());
                diagram.attributes.set('barStates', chord.strings.map(_ => '1').join(' '));

                const frets: number[] = [];
                const fretToStrings = new Map<number, number[]>();

                for (let i = 0; i < chord.strings.length; i++) {
                    const chordFret = chord.strings[i];
                    if (chordFret !== -1) {
                        const fretNode = diagram.addElement('Fret');
                        const chordString = chord.strings.length - 1 - i;
                        fretNode.attributes.set('string', chordString.toString());
                        fretNode.attributes.set('fret', (chordFret - chord.firstFret + 1).toString());
                        if (!fretToStrings.has(chordFret)) {
                            fretToStrings.set(chordFret, []);
                            frets.push(chordFret);
                        }
                        fretToStrings.get(chordFret)!.push(chordString);
                    }
                }

                frets.sort((a, b) => a - b);

                // try to rebuild the barre frets
                const fingering = diagram.addElement('Fingering');
                if (chord.barreFrets.length > 0) {
                    const fingers = [
                        Fingers.LittleFinger,
                        Fingers.AnnularFinger,
                        Fingers.MiddleFinger,
                        Fingers.IndexFinger
                    ];

                    for (const fret of frets) {
                        const fretStrings = fretToStrings.get(fret)!;
                        if (fretStrings.length > 1 && chord.barreFrets.indexOf(fret) >= 0) {
                            const finger = fingers.length > 0 ? fingers.pop() : Fingers.IndexFinger;
                            for (const fretString of fretStrings) {
                                const position = fingering.addElement('Position');
                                switch (finger) {
                                    case Fingers.LittleFinger:
                                        position.attributes.set('finger', 'Pinky');
                                        break;
                                    case Fingers.AnnularFinger:
                                        position.attributes.set('finger', 'Ring');
                                        break;
                                    case Fingers.MiddleFinger:
                                        position.attributes.set('finger', 'Middle');
                                        break;
                                    case Fingers.IndexFinger:
                                        position.attributes.set('finger', 'Index');
                                        break;
                                }
                                position.attributes.set('fret', (fret - chord.firstFret + 1).toString());
                                position.attributes.set('string', fretString.toString());
                            }
                        }
                    }
                }

                const showName = diagram.addElement('Property');
                showName.attributes.set('name', 'ShowName');
                showName.attributes.set('type', 'bool');
                showName.attributes.set('value', chord.showName ? 'true' : 'false');

                const showDiagram = diagram.addElement('Property');
                showDiagram.attributes.set('name', 'ShowDiagram');
                showDiagram.attributes.set('type', 'bool');
                showDiagram.attributes.set('value', chord.showDiagram ? 'true' : 'false');

                const showFingering = diagram.addElement('Property');
                showFingering.attributes.set('name', 'ShowFingering');
                showFingering.attributes.set('type', 'bool');
                showFingering.attributes.set('value', chord.showFingering ? 'true' : 'false');

                // TODO Chord details
                const chordNode = diagram.addElement('Chord');
                const keyNoteNode = chordNode.addElement('KeyNote');
                keyNoteNode.attributes.set('step', 'C');
                keyNoteNode.attributes.set('accidental', 'Natural');

                const bassNoteNode = chordNode.addElement('BassNote');
                bassNoteNode.attributes.set('step', 'C');
                bassNoteNode.attributes.set('accidental', 'Natural');

                const degree1Node = chordNode.addElement('Degree');
                degree1Node.attributes.set('interval', 'Third');
                degree1Node.attributes.set('alteration', 'Major');
                degree1Node.attributes.set('omitted', 'false');

                const degree2Node = chordNode.addElement('Degree');
                degree2Node.attributes.set('interval', 'Fifth');
                degree2Node.attributes.set('alteration', 'Perfect');
                degree2Node.attributes.set('omitted', 'false');
            }
        }
    }

    private _writeSimplePropertyNode(
        parent: XmlNode,
        propertyName: string,
        propertyValueTagName: string,
        propertyValue: string | null
    ) {
        const prop = parent.addElement('Property');
        prop.attributes.set('name', propertyName);
        const propertyValueTag = prop.addElement(propertyValueTagName);
        if (propertyValue !== null) {
            propertyValueTag.innerText = propertyValue;
        }
        return prop;
    }

    private _writeSimpleXPropertyNode(
        parent: XmlNode,
        propertyId: string,
        propertyValueTagName: string,
        propertyValue: string | null
    ) {
        const prop = parent.addElement('XProperty');
        prop.attributes.set('id', propertyId);
        const propertyValueTag = prop.addElement(propertyValueTagName);
        if (propertyValue !== null) {
            propertyValueTag.innerText = propertyValue;
        }
        return prop;
    }

    private _writeLyricsNode(trackNode: XmlNode, track: Track) {
        const lyrics = trackNode.addElement('Lyrics');
        lyrics.attributes.set('dispatched', 'true');

        const verses = track.staves[0].lyrics;
        if (verses !== null) {
            for (const verse of verses) {
                if (verse.voice === 0) {
                    const line = lyrics.addElement('Line');
                    line.addElement('Text').setCData(GuitarProLyrics.fromLyricSyntax(verse.text));
                    line.addElement('Offset').innerText = Math.max(0, verse.startBar).toString();
                }
            }
        }
    }

    private _writeTransposeNode(trackNode: XmlNode, track: Track) {
        const transpose = trackNode.addElement('Transpose');

        const octaveTranspose = Math.floor(track.staves[0].displayTranspositionPitch / 12);
        const chromaticTranspose = track.staves[0].displayTranspositionPitch - octaveTranspose * 12;

        transpose.addElement('Chromatic').innerText = chromaticTranspose.toString();
        transpose.addElement('Octave').innerText = octaveTranspose.toString();
    }

    private _writeInstrumentSetNode(instrumentSetNode: XmlNode, instrumentSet: GpifInstrumentSet) {
        instrumentSetNode.addElement('Name').innerText = instrumentSet.name;
        instrumentSetNode.addElement('Type').innerText = instrumentSet.type;
        instrumentSetNode.addElement('LineCount').innerText = instrumentSet.lineCount.toString();

        const elementsNode = instrumentSetNode.addElement('Elements');
        for (const element of instrumentSet.elements) {
            const elementNode = elementsNode.addElement('Element');
            elementNode.addElement('Name').innerText = element.name;
            elementNode.addElement('Type').innerText = element.type;
            elementNode.addElement('SoundbankName').innerText = element.soundbankName;

            const articulationsNode = elementNode.addElement('Articulations');
            for (const articulation of element.articulations) {
                const articulationNode = articulationsNode.addElement('Articulation');

                articulationNode.addElement('Name').innerText = articulation.name;
                articulationNode.addElement('StaffLine').innerText = articulation.staffLine.toString();
                articulationNode.addElement('Noteheads').innerText = [
                    this._mapNoteHead(articulation.noteHeads[0]),
                    this._mapNoteHead(articulation.noteHeads[1]),
                    this._mapNoteHead(articulation.noteHeads[2])
                ].join(' ');
                switch (articulation.techniqueSymbolPlacement) {
                    case TechniqueSymbolPlacement.Below:
                        articulationNode.addElement('TechniquePlacement').innerText = 'below';
                        break;
                    case TechniqueSymbolPlacement.Outside:
                        articulationNode.addElement('TechniquePlacement').innerText = 'outside';
                        break;
                    case TechniqueSymbolPlacement.Inside:
                        articulationNode.addElement('TechniquePlacement').innerText = 'inside';
                        break;
                    case TechniqueSymbolPlacement.Above:
                        articulationNode.addElement('TechniquePlacement').innerText = 'above';
                        break;
                }
                articulationNode.addElement('TechniqueSymbol').innerText = this._mapMusicSymbol(
                    articulation.techniqueSymbol
                );
                articulationNode.addElement('InputMidiNumbers').innerText = articulation.inputMidiNumbers
                    .map(n => n.toString())
                    .join(' ');
                articulationNode.addElement('OutputRSESound').innerText = articulation.outputRSESound;
                articulationNode.addElement('OutputMidiNumber').innerText = articulation.outputMidiNumber.toString();
            }
        }
    }

    private _mapNoteHead(symbol: MusicFontSymbol): string {
        // Guitar Pro crashes on empty names
        return this._mapMusicSymbol(symbol === MusicFontSymbol.None ? MusicFontSymbol.NoteheadNull : symbol);
    }

    private _mapMusicSymbol(symbol: MusicFontSymbol): string {
        if (symbol === MusicFontSymbol.None) {
            return '';
        }
        const s = MusicFontSymbol[symbol];
        return s.substring(0, 1).toLowerCase() + s.substring(1);
    }

    private _writeMasterBarsNode(parent: XmlNode, score: Score) {
        const masterBars = parent.addElement('MasterBars');
        for (const masterBar of score.masterBars) {
            this._writeMasterBarNode(masterBars, masterBar);
        }
    }

    private _writeMasterBarNode(parent: XmlNode, masterBar: MasterBar) {
        const masterBarNode = parent.addElement('MasterBar');

        const key = masterBarNode.addElement('Key');

        let keySignature = masterBar.score.tracks[0].staves[0].bars[masterBar.index].keySignature;
        const keySignatureType = masterBar.score.tracks[0].staves[0].bars[masterBar.index].keySignatureType;

        // reverse transpose
        const transposeIndex = ModelUtils.flooredDivision(
            masterBar.score.tracks[0].staves[0].displayTranspositionPitch,
            12
        );
        keySignature = ModelUtils.transposeKey(keySignature, -transposeIndex);

        key.addElement('AccidentalCount').innerText = (keySignature as number).toString();
        key.addElement('Mode').innerText = KeySignatureType[keySignatureType];
        key.addElement('Sharps').innerText = 'Sharps';

        masterBarNode.addElement('Time').innerText =
            `${masterBar.timeSignatureNumerator}/${masterBar.timeSignatureDenominator}`;

        if (masterBar.actualBeamingRules) {
            this._writeBarXProperties(masterBarNode, masterBar);
        }

        if (masterBar.isFreeTime) {
            masterBarNode.addElement('FreeTime');
        }

        const bars: string[] = [];
        let firstBarId = 0;
        for (const tracks of masterBar.score.tracks) {
            for (const staves of tracks.staves) {
                bars.push((firstBarId + staves.bars[masterBar.index].index).toString());
                firstBarId += staves.bars.length;
            }
        }

        masterBarNode.addElement('Bars').innerText = bars.join(' ');

        // Guitar Pro has double bars only for all tracks together
        const isDoubleBar =
            masterBar.isDoubleBar ||
            masterBar.score.tracks.every(t =>
                t.staves.every(s => s.bars[masterBar.index].barLineRight === BarLineStyle.LightLight)
            );
        if (isDoubleBar) {
            masterBarNode.addElement('DoubleBar');
        }
        if (masterBar.isSectionStart) {
            const section = masterBarNode.addElement('Section');
            section.addElement('Letter').setCData(masterBar.section!.marker);
            section.addElement('Text').setCData(masterBar.section!.text);
        }

        if (masterBar.isRepeatStart || masterBar.isRepeatEnd) {
            const repeat = masterBarNode.addElement('Repeat');
            repeat.attributes.set('start', masterBar.isRepeatStart ? 'true' : 'false');
            repeat.attributes.set('end', masterBar.isRepeatEnd ? 'true' : 'false');
            if (masterBar.isRepeatEnd) {
                repeat.attributes.set('count', masterBar.repeatCount.toString());
            }
        }

        if (masterBar.alternateEndings !== 0) {
            const alternateEndings: number[] = [];
            for (let bit = 0; bit < 32; bit++) {
                if ((masterBar.alternateEndings & (1 << bit)) !== 0) {
                    alternateEndings.push(bit + 1);
                }
            }

            masterBarNode.addElement('AlternateEndings').innerText = alternateEndings.join(' ');
        }

        if (masterBar.tripletFeel !== TripletFeel.NoTripletFeel) {
            masterBarNode.addElement('TripletFeel').innerText = TripletFeel[masterBar.tripletFeel];
        }

        if (masterBar.directions && masterBar.directions.size > 0) {
            const directions = masterBarNode.addElement('Directions');

            for (const d of masterBar.directions) {
                switch (d) {
                    case Direction.TargetFine:
                        directions.addElement('Target').innerText = 'Fine';
                        break;
                    case Direction.TargetSegno:
                        directions.addElement('Target').innerText = 'Segno';
                        break;
                    case Direction.TargetSegnoSegno:
                        directions.addElement('Target').innerText = 'SegnoSegno';
                        break;
                    case Direction.TargetCoda:
                        directions.addElement('Target').innerText = 'Coda';
                        break;
                    case Direction.TargetDoubleCoda:
                        directions.addElement('Target').innerText = 'DoubleCoda';
                        break;

                    case Direction.JumpDaCapo:
                        directions.addElement('Jump').innerText = 'DaCapo';
                        break;
                    case Direction.JumpDaCapoAlCoda:
                        directions.addElement('Jump').innerText = 'DaCapoAlCoda';
                        break;
                    case Direction.JumpDaCapoAlDoubleCoda:
                        directions.addElement('Jump').innerText = 'DaCapoAlDoubleCoda';
                        break;
                    case Direction.JumpDaCapoAlFine:
                        directions.addElement('Jump').innerText = 'DaCapoAlFine';
                        break;

                    case Direction.JumpDalSegno:
                        directions.addElement('Jump').innerText = 'DaSegno';
                        break;
                    case Direction.JumpDalSegnoAlCoda:
                        directions.addElement('Jump').innerText = 'DaSegnoAlCoda';
                        break;
                    case Direction.JumpDalSegnoAlDoubleCoda:
                        directions.addElement('Jump').innerText = 'DaSegnoAlDoubleCoda';
                        break;
                    case Direction.JumpDalSegnoAlFine:
                        directions.addElement('Jump').innerText = 'DaSegnoAlFine';
                        break;

                    case Direction.JumpDalSegnoSegno:
                        directions.addElement('Jump').innerText = 'DaSegnoSegno';
                        break;
                    case Direction.JumpDalSegnoSegnoAlCoda:
                        directions.addElement('Jump').innerText = 'DaSegnoSegnoAlCoda';
                        break;
                    case Direction.JumpDalSegnoSegnoAlDoubleCoda:
                        directions.addElement('Jump').innerText = 'DaSegnoSegnoAlDoubleCoda';
                        break;
                    case Direction.JumpDalSegnoSegnoAlFine:
                        directions.addElement('Jump').innerText = 'DaSegnoSegnoAlFine';
                        break;

                    case Direction.JumpDaCoda:
                        directions.addElement('Jump').innerText = 'DaCoda';
                        break;
                    case Direction.JumpDaDoubleCoda:
                        directions.addElement('Jump').innerText = 'DaDoubleCoda';
                        break;
                }
            }
        }

        this._writeFermatas(masterBarNode, masterBar);
    }

    private _writeBarXProperties(masterBarNode: XmlNode, masterBar: MasterBar) {
        const properties = masterBarNode.addElement('XProperties');

        const beamingRules = masterBar.actualBeamingRules;
        if (beamingRules) {
            // prefer 8th note rule (that's what GP mostly has)
            const rule = beamingRules!.findRule(Duration.Eighth);

            // NOTE: it's not clear if guitar pro supports quarter rules
            // for that case we better convert this to an "8th" note rule.
            let durationProp = rule[0] as number;
            let groupSizeFactor = 1;
            if (rule[0] === Duration.Quarter) {
                durationProp = 8;
                groupSizeFactor = 2;
            }

            this._writeSimpleXPropertyNode(properties, '1124139010', 'Int', durationProp.toString());

            const startGroupid = 1124139264;
            let i = 0;
            while (startGroupid < 1124139295 && i < rule[1].length) {
                this._writeSimpleXPropertyNode(
                    properties,
                    (startGroupid + i).toString(),
                    'Int',
                    (rule[1][i] * groupSizeFactor).toString()
                );
                i++;
            }
        }
    }

    private _writeFermatas(parent: XmlNode, masterBar: MasterBar) {
        const fermataCount = masterBar.fermata?.size ?? 0;
        if (fermataCount === 0) {
            return;
        }

        if (fermataCount > 0) {
            const fermatas = parent.addElement('Fermatas');
            for (const [offset, fermata] of masterBar.fermata!) {
                this._writeFermata(fermatas, offset, fermata);
            }
        }
    }
    private _writeFermata(parent: XmlNode, offset: number, fermata: Fermata) {
        let numerator = -1;
        let denominator = 1;
        if (offset > 0) {
            while (denominator < 10) {
                // Offset = (numerator / denominator) * QuarterTime
                // (Offset / QuarterTime) * denominator = numerator

                numerator = (offset / MidiUtils.QuarterTime) * denominator;

                // found a full digit match
                if (numerator === Math.floor(numerator)) {
                    break;
                }

                numerator = -1;
                denominator++;
            }
        } else {
            numerator = 0;
            denominator = 1;
        }

        if (numerator === -1) {
            // No split found
            return;
        }

        const fermataNode = parent.addElement('Fermata');

        fermataNode.addElement('Type').innerText = FermataType[fermata.type];
        fermataNode.addElement('Length').innerText = fermata.length.toString();
        fermataNode.addElement('Offset').innerText = `${numerator}/${denominator}`;
    }

    private _writeBarNode(parent: XmlNode, bar: Bar): Voice[] {
        const barNode = parent.addElement('Bar');
        barNode.attributes.set('id', (this._nextBarId++).toString());

        // Guitar Pro's format requires exactly 4 voice slots per bar. Preserve
        // voice positions when they fit (index < 4); non-empty voices at index
        // >= 4 (produced e.g. by MusicXML with sparse voice numbers) get placed
        // into the first free slot. Empty voices at index < 4 keep their slot
        // as '-1' so their beats are never written (avoids orphan <Beat> nodes).
        const activeVoices: Voice[] = [];
        const slots: string[] = ['-1', '-1', '-1', '-1'];
        const overflowVoices: Voice[] = [];
        for (let i = 0; i < bar.voices.length; i++) {
            const v = bar.voices[i];
            if (i < 4) {
                if (GpifWriter._isVoiceWritten(v)) {
                    slots[i] = (this._nextVoiceId + activeVoices.length).toString();
                    activeVoices.push(v);
                }
            } else if (GpifWriter._isVoiceWritten(v)) {
                overflowVoices.push(v);
            }
        }
        let dropped = 0;
        for (const v of overflowVoices) {
            const freeSlot = slots.indexOf('-1');
            if (freeSlot >= 0) {
                slots[freeSlot] = (this._nextVoiceId + activeVoices.length).toString();
                activeVoices.push(v);
            } else {
                dropped++;
            }
        }
        if (dropped > 0) {
            Logger.warning(
                'GpifWriter',
                `Bar ${bar.index + 1} has ${activeVoices.length + dropped} non-empty voices; Guitar Pro supports max 4. Dropping ${dropped}.`
            );
        }
        barNode.addElement('Voices').innerText = slots.join(' ');
        barNode.addElement('Clef').innerText = Clef[bar.clef];
        if (bar.clefOttava !== Ottavia.Regular) {
            barNode.addElement('Ottavia').innerText = Ottavia[bar.clefOttava].substr(1);
        }
        if (bar.simileMark !== SimileMark.None) {
            barNode.addElement('SimileMark').innerText = SimileMark[bar.simileMark];
        }
        return activeVoices;
    }

    /**
     * Voices of empty beats are written for their texts, as rests. Hidden notes would become visible, and the single
     * beat of an unused bar would become a rest which does not fill it.
     */
    private static _isVoiceWritten(voice: Voice): boolean {
        return (
            !voice.isEmpty ||
            (ModelUtils.hasAnnotations(voice) &&
                voice.beats.every(b => b.notes.length === 0) &&
                (voice.beats.length > 1 || voice.beats[0].isFullBarRest))
        );
    }

    private _writeVoiceNode(parent: XmlNode, voiceBeats: Beat[]) {
        const voiceNode = parent.addElement('Voice');
        voiceNode.attributes.set('id', (this._nextVoiceId++).toString());
        voiceNode.addElement('Beats').innerText = voiceBeats.map((_, i) => this._nextBeatId + i).join(' ');
    }

    /**
     * The beats of the voice with rests in place of the gaps. In Guitar Pro the beats of a voice follow each other,
     * a pause exists only as rests.
     */
    private static _fillGaps(voice: Voice): Beat[] {
        const beats: Beat[] = [];
        for (const beat of voice.beats) {
            if (beat.isEmpty && beat.notes.length === 0 && ModelUtils.hasCustomDuration(beat)) {
                GpifWriter._addGapRests(beats, beat);
            } else {
                beats.push(beat);
            }
        }
        return beats;
    }

    private static readonly _gapTuplets: number[][] = [
        [1, 1],
        [3, 2],
        [5, 4],
        [7, 4],
        [9, 8],
        [11, 8],
        [13, 8]
    ];

    /**
     * Fills the whole quarters of the gap with plain rests and the parts of a quarter around them with the first
     * tuplet which has rests for both ends.
     */
    private static _addGapRests(beats: Beat[], gap: Beat) {
        const quarter = MidiUtils.QuarterTime;
        const gapEnd = Math.round(gap.displayStart + gap.displayDuration);
        let start = Math.round(gap.displayStart);
        while (start < gapEnd) {
            const quarterStart = start - (start % quarter);
            let end = gapEnd - (gapEnd % quarter);
            if (start > quarterStart || end === start) {
                end = Math.min(gapEnd, quarterStart + quarter);
            }

            let tuplet = GpifWriter._gapTuplets[0];
            for (const t of GpifWriter._gapTuplets) {
                if (
                    GpifWriter._isRestPosition(start - quarterStart, t) &&
                    GpifWriter._isRestPosition(end - quarterStart, t)
                ) {
                    tuplet = t;
                    break;
                }
            }
            const offset = tuplet[0] === 1 ? 0 : quarterStart;
            GpifWriter._addRests(
                beats,
                gap,
                GpifWriter._toRestPosition(start - offset, tuplet),
                GpifWriter._toRestPosition(end - offset, tuplet),
                tuplet
            );
            start = end;
        }
    }

    /**
     * The closest position on the grid of 256th notes, in the ticks the notes of the tuplet have without it.
     */
    private static _toRestPosition(ticks: number, tuplet: number[]): number {
        const shortest = MidiUtils.toTicks(Duration.TwoHundredFiftySixth);
        return Math.round((ticks * tuplet[0]) / tuplet[1] / shortest) * shortest;
    }

    private static _isRestPosition(ticks: number, tuplet: number[]): boolean {
        // positions of tuplets are not always whole ticks
        return Math.abs((ticks * tuplet[0]) / tuplet[1] - GpifWriter._toRestPosition(ticks, tuplet)) <= 1;
    }

    /**
     * Adds rests from start to end, each at a multiple of its own length.
     */
    private static _addRests(beats: Beat[], gap: Beat, start: number, end: number, tuplet: number[]) {
        let position = start;
        while (position < end) {
            let duration = Duration.Whole;
            while (position % MidiUtils.toTicks(duration) !== 0 || position + MidiUtils.toTicks(duration) > end) {
                duration = (duration * 2) as Duration;
            }
            const rest = new Beat();
            rest.voice = gap.voice;
            rest.dynamics = gap.dynamics;
            rest.duration = duration;
            if (tuplet[0] > 1) {
                rest.tupletNumerator = tuplet[0];
                rest.tupletDenominator = tuplet[1];
            }
            beats.push(rest);
            position += MidiUtils.toTicks(duration);
        }
    }
}

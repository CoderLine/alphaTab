import { GuitarProLyrics } from '@coderline/alphatab/importer/GuitarProLyrics';
import { ScoreImporter } from '@coderline/alphatab/importer/ScoreImporter';
import { UnsupportedFormatError } from '@coderline/alphatab/importer/UnsupportedFormatError';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { type IReadable, OverflowError } from '@coderline/alphatab/io/IReadable';
import type { IWriteable } from '@coderline/alphatab/io/IWriteable';
import { Logger } from '@coderline/alphatab/Logger';
import { GeneralMidi } from '@coderline/alphatab/midi/GeneralMidi';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import { AccidentalType } from '@coderline/alphatab/model/AccidentalType';
import { Automation, AutomationType } from '@coderline/alphatab/model/Automation';
import { Bar, BarLineStyle } from '@coderline/alphatab/model/Bar';
import { Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import { Chord } from '@coderline/alphatab/model/Chord';
import { Clef } from '@coderline/alphatab/model/Clef';
import { Color } from '@coderline/alphatab/model/Color';
import { Direction } from '@coderline/alphatab/model/Direction';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { FadeType } from '@coderline/alphatab/model/FadeType';
import { Fingers } from '@coderline/alphatab/model/Fingers';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import type { KeySignature } from '@coderline/alphatab/model/KeySignature';
import type { KeySignatureType } from '@coderline/alphatab/model/KeySignatureType';
import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import type { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { MasterBar } from '@coderline/alphatab/model/MasterBar';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { Note } from '@coderline/alphatab/model/Note';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import { NoteAccidentalMode } from '@coderline/alphatab/model/NoteAccidentalMode';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PickStroke } from '@coderline/alphatab/model/PickStroke';
import { PlaybackInformation } from '@coderline/alphatab/model/PlaybackInformation';
import { Rasgueado } from '@coderline/alphatab/model/Rasgueado';
import { Score, ScoreSubElement } from '@coderline/alphatab/model/Score';
import { Section } from '@coderline/alphatab/model/Section';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import type { Staff } from '@coderline/alphatab/model/Staff';
import { Track } from '@coderline/alphatab/model/Track';
import { TremoloPickingEffect } from '@coderline/alphatab/model/TremoloPickingEffect';
import { TripletFeel } from '@coderline/alphatab/model/TripletFeel';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { Voice } from '@coderline/alphatab/model/Voice';
import { WahPedal } from '@coderline/alphatab/model/WahPedal';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * @internal
 */
export class Gp3To5Importer extends ScoreImporter {
    private static readonly _versionString: string = 'FICHIER GUITAR PRO ';

    // NOTE: General Midi only defines percussion instruments from 35-81
    // Guitar Pro 5 allowed GS extensions (27-34 and 82-87)
    // GP7-8 do not have all these definitions anymore, this lookup ensures some fallback
    // (even if they are not correct)
    // we can support this properly in future when we allow custom alphaTex articulation definitions
    // then we don't need to rely on GP specifics anymore but handle things on export/import
    private static readonly _gp5PercussionInstrumentMap = new Map<number, number>([
        // High Q -> GS "High Q / Filter Snap"
        [27, 42],
        // Slap
        [28, 60],
        // Scratch Push
        [29, 29],
        // Scratch Pull
        [30, 30],
        // Square Click
        [32, 31]
    ]);

    private _versionNumber: number = 0;
    private _score!: Score;
    private _globalTripletFeel: TripletFeel = TripletFeel.NoTripletFeel;
    private _lyricsTrack: number = 0;
    private _lyrics: Lyrics[] = [];
    private _barCount: number = 0;
    private _trackCount: number = 0;
    /**
     * For 4 ports, 16 channels of information
     */
    private _midiChannelInfo: Gp3To5MidiChannelInfo[][] = [];
    private _doubleBars: Set<number> = new Set<number>();
    private _clefsPerTrack: Map<number, Clef> = new Map<number, Clef>();
    private _keySignatures: Map<number, [KeySignature, KeySignatureType]> = new Map<
        number,
        [KeySignature, KeySignatureType]
    >();
    private _beatTextSyllablesByTrack: Map<number, Lyrics> = new Map<number, Lyrics>();
    private _beatTextSyllables: Gp3To5BeatTextSyllable[] = [];
    private _detachedBeat: Beat = new Beat();

    private _directionLookup: Map<number, Direction[]> = new Map<number, Direction[]>();
    private _initialTempo: Automation | undefined;
    private _stringEncoding = '';

    public get name(): string {
        return 'Guitar Pro 3-5';
    }

    public readScore(): Score {
        this._directionLookup.clear();
        this._beatTextSyllables = [];

        // backwards compat: if users provide a custom encoding use it, otherwise use the new special ANSI encoding setting
        if (this.settings.importer.encoding !== 'utf-8') {
            this._stringEncoding = this.settings.importer.encoding;
        } else {
            this._stringEncoding = this.settings.importer.gp3To5encoding;
        }

        this._readVersion();
        this._score = new Score();
        // these files store the volume of the notes, no markings; Guitar Pro 8 hides their dynamics, too
        this._score.stylesheet.hideDynamics = true;
        // basic song info
        this._readScoreInformation();
        // triplet feel before Gp5
        if (this._versionNumber < 500) {
            this._globalTripletFeel = GpBinaryHelpers.gpReadBool(this.data)
                ? TripletFeel.Triplet8th
                : TripletFeel.NoTripletFeel;
        }
        // beat lyrics
        if (this._versionNumber >= 400) {
            this._readLyrics();
        }
        // rse master settings since GP5.1
        if (this._versionNumber >= 510) {
            // master volume (4)
            // master effect (4)
            // master equalizer (10)
            // master equalizer preset (1)
            this.data.skip(19);
        }
        // page setup since GP5
        this._initialTempo = Automation.buildTempoAutomation(false, 0, 0, 0);
        if (this._versionNumber >= 500) {
            this._readPageSetup();
            this._initialTempo.text = GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );
        }
        // tempo stuff
        this._initialTempo.value = IOHelper.readInt32LE(this.data);
        if (this._versionNumber >= 510) {
            GpBinaryHelpers.gpReadBool(this.data); // hide tempo?
        }
        // keysignature and octave
        IOHelper.readInt32LE(this.data);
        if (this._versionNumber >= 400) {
            this.data.readByte();
        }
        this._readPlaybackInfos();
        // repetition stuff
        if (this._versionNumber >= 500) {
            this._readDirection(Direction.TargetCoda);
            this._readDirection(Direction.TargetDoubleCoda);
            this._readDirection(Direction.TargetSegno);
            this._readDirection(Direction.TargetSegnoSegno);
            this._readDirection(Direction.TargetFine);

            this._readDirection(Direction.JumpDaCapo);
            this._readDirection(Direction.JumpDaCapoAlCoda);
            this._readDirection(Direction.JumpDaCapoAlDoubleCoda);
            this._readDirection(Direction.JumpDaCapoAlFine);

            this._readDirection(Direction.JumpDalSegno);
            this._readDirection(Direction.JumpDalSegnoAlCoda);
            this._readDirection(Direction.JumpDalSegnoAlDoubleCoda);
            this._readDirection(Direction.JumpDalSegnoAlFine);

            this._readDirection(Direction.JumpDalSegnoSegno);
            this._readDirection(Direction.JumpDalSegnoSegnoAlCoda);
            this._readDirection(Direction.JumpDalSegnoSegnoAlDoubleCoda);
            this._readDirection(Direction.JumpDalSegnoSegnoAlFine);

            this._readDirection(Direction.JumpDaCoda);
            this._readDirection(Direction.JumpDaDoubleCoda);

            // unknown (4)
            this.data.skip(4);
        }
        // contents
        this._barCount = IOHelper.readInt32LE(this.data);
        this._ensureLoopBoundary(this._barCount, Gp3To5Importer._maxBarCount, 'bar count');

        this._trackCount = IOHelper.readInt32LE(this.data);
        this._ensureLoopBoundary(this._trackCount, Gp3To5Importer._maxTrackCount, 'track count');

        this._readMasterBars();
        this._readTracks();
        this._readBars();

        // To be more in line with the GP7 structure we create an
        // initial tempo automation on the first masterbar
        if (this._score.masterBars.length > 0) {
            const automation = Automation.buildTempoAutomation(false, 0, this._score.tempo, 2);
            automation.text = this._score.tempoLabel;
            this._score.masterBars[0].tempoAutomations.push(automation);
        }

        ModelUtils.consolidate(this._score);
        this._score.finish(this.settings);
        if (this._lyricsTrack >= 0) {
            this._score.tracks[this._lyricsTrack].staves[0].lyrics = GuitarProLyrics.withoutTrailingEmpty(this._lyrics);
        }
        for (const s of this._beatTextSyllables) {
            const beat = s.beat;
            beat.voice.bar.staff
                .getOrAddVerse(beat.voice.index, 0, beat.voice.bar.index)
                .setSyllableAt(beat, s.text, s.connector);
        }
        return this._score;
    }

    private _readDirection(direction: Direction) {
        let directionIndex = IOHelper.readInt16LE(this.data);
        // direction not set
        if (directionIndex === -1) {
            return;
        }

        // indexes are 1-based in file
        directionIndex--;

        let directionsList: Direction[];
        if (this._directionLookup.has(directionIndex)) {
            directionsList = this._directionLookup.get(directionIndex)!;
        } else {
            directionsList = [];
            this._directionLookup.set(directionIndex, directionsList);
        }
        directionsList.push(direction);
    }

    private _readVersion(): void {
        let version: string = GpBinaryHelpers.gpReadStringByteLength(this.data, 30, this._stringEncoding);
        if (!version.startsWith(Gp3To5Importer._versionString)) {
            throw new UnsupportedFormatError('Unsupported format');
        }
        version = version.substr(Gp3To5Importer._versionString.length + 1);
        const dot: number = version.indexOf(String.fromCharCode(46));
        this._versionNumber =
            100 * Number.parseInt(version.substr(0, dot), 10) + Number.parseInt(version.substr(dot + 1), 10);
        Logger.debug(this.name, `Guitar Pro version ${version} detected`);
    }

    private _readScoreInformation(): void {
        this._score.title = GpBinaryHelpers.gpReadStringIntUnused(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
        this._score.subTitle = GpBinaryHelpers.gpReadStringIntUnused(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
        this._score.artist = GpBinaryHelpers.gpReadStringIntUnused(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
        this._score.album = GpBinaryHelpers.gpReadStringIntUnused(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
        this._score.words = GpBinaryHelpers.gpReadStringIntUnused(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
        this._score.music =
            this._versionNumber >= 500
                ? GpBinaryHelpers.gpReadStringIntUnused(
                      this.data,
                      this._stringEncoding,
                      this.settings.importer.maxDecodingBufferSize
                  )
                : this._score.words;
        this._score.copyright = GpBinaryHelpers.gpReadStringIntUnused(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
        this._score.tab = GpBinaryHelpers.gpReadStringIntUnused(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
        this._score.instructions = GpBinaryHelpers.gpReadStringIntUnused(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
        const noticeLines: number = IOHelper.readInt32LE(this.data);
        this._ensureLoopBoundary(noticeLines, Gp3To5Importer._maxNoticeLines, 'notice line count');
        let notice: string = '';
        for (let i = 0; i < noticeLines; i++) {
            if (i > 0) {
                notice += '\r\n';
            }
            notice += GpBinaryHelpers.gpReadStringIntUnused(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            )?.toString();
        }
        this._score.notices = notice;
    }

    // very generous thresholds for values which control loop boundaries
    // prevents DoS or resource exhaustion for corrupt files or files with malicious intent
    // not configurable, as realistically GP3-5 files will not exceed these values,

    // I don't hink anyone is that verbose in the small GP5 box where you can add notices
    private static readonly _maxNoticeLines = 1000;

    // I haven't encountered such a long song in the wild. beyond 1000 bars something is clearly off
    private static readonly _maxBarCount = 1000;

    // I think GP5 itself limits already to ~10. 100 tracks is just unrealistic, proof me wrong
    private static readonly _maxTrackCount = 100;

    // nobody reallistically writes that many beats in one bar either.
    private static readonly _maxBeatCount = 100;

    // I think GP5 already limits this to way less, very generous to allow 4 times more than likely the UI supports
    private static readonly _maxBendPointCount = BendPoint.MaxPosition * 4;

    private _ensureLoopBoundary(value: number, maximumValue: number, label: string) {
        if (value > maximumValue) {
            throw new OverflowError(
                `'${label}' with value ${value} has exceeded the internal safety threshold of ${maximumValue}`
            );
        }
    }

    private _readLyrics(): void {
        this._lyrics = [];
        this._lyricsTrack = IOHelper.readInt32LE(this.data) - 1;
        for (let i = 0; i < 5; i++) {
            const lyrics: Lyrics = new Lyrics();
            lyrics.startBar = IOHelper.readInt32LE(this.data) - 1;
            lyrics.text = GuitarProLyrics.toLyricSyntax(
                GpBinaryHelpers.gpReadStringInt(
                    this.data,
                    this._stringEncoding,
                    this.settings.importer.maxDecodingBufferSize
                )
            );
            this._lyrics.push(lyrics);
        }
    }

    private _readPageSetup(): void {
        // Page Width (4)
        // Page Heigth (4)
        // Padding Left (4)
        // Padding Right (4)
        // Padding Top (4)
        // Padding Bottom (4)
        // Size Proportion(4)
        this.data.skip(28);

        const flags = IOHelper.readInt16LE(this.data);
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Title).isVisible =
            (flags & (0x01 << 0)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Title).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );

        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.SubTitle).isVisible =
            (flags & (0x01 << 1)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.SubTitle).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );

        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Artist).isVisible =
            (flags & (0x01 << 2)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Artist).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );

        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Album).isVisible =
            (flags & (0x01 << 3)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Album).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );

        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Words).isVisible =
            (flags & (0x01 << 4)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Words).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );

        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Music).isVisible =
            (flags & (0x01 << 5)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Music).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );

        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.WordsAndMusic).isVisible =
            (flags & (0x01 << 6)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.WordsAndMusic).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );

        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Copyright).isVisible =
            (flags & (0x01 << 7)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.Copyright).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );

        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.CopyrightSecondLine).isVisible =
            (flags & (0x01 << 7)) !== 0;
        ModelUtils.getOrCreateHeaderFooterStyle(this._score, ScoreSubElement.CopyrightSecondLine).template =
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );
        // page number format
        GpBinaryHelpers.gpReadStringIntByte(
            this.data,
            this._stringEncoding,
            this.settings.importer.maxDecodingBufferSize
        );
    }

    private _readPlaybackInfos(): void {
        this._midiChannelInfo = [];
        for (let port = 0; port < 4; port++) {
            const portInfo: Gp3To5MidiChannelInfo[] = [];
            this._midiChannelInfo.push(portInfo);

            for (let channel = 0; channel < 16; channel++) {
                const info: Gp3To5MidiChannelInfo = {
                    program: IOHelper.readInt32LE(this.data),
                    volume: this.data.readByte(),
                    balance: this.data.readByte(),
                    chorus: this.data.readByte(),
                    reverb: this.data.readByte(),
                    phase: this.data.readByte(),
                    tremolo: this.data.readByte()
                };
                // gp3 backwards compatibiliy (blanks)
                this.data.skip(2);
                portInfo.push(info);
            }
        }
    }

    private _readMasterBars(): void {
        for (let i = 0; i < this._barCount; i++) {
            this._readMasterBar();
        }
    }

    private _readMasterBar(): void {
        let previousMasterBar: MasterBar | null = null;
        if (this._score.masterBars.length > 0) {
            previousMasterBar = this._score.masterBars[this._score.masterBars.length - 1];
        }
        const newMasterBar: MasterBar = new MasterBar();
        if (!previousMasterBar && this._initialTempo!.value > 0) {
            newMasterBar.tempoAutomations.push(this._initialTempo!);
        }

        const flags: number = this.data.readByte();
        // time signature
        if ((flags & 0x01) !== 0) {
            newMasterBar.timeSignatureNumerator = this.data.readByte();
        } else if (previousMasterBar) {
            newMasterBar.timeSignatureNumerator = previousMasterBar.timeSignatureNumerator;
        }
        if ((flags & 0x02) !== 0) {
            newMasterBar.timeSignatureDenominator = this.data.readByte();
        } else if (previousMasterBar) {
            newMasterBar.timeSignatureDenominator = previousMasterBar.timeSignatureDenominator;
        }
        // repeatings
        newMasterBar.isRepeatStart = (flags & 0x04) !== 0;
        if ((flags & 0x08) !== 0) {
            newMasterBar.repeatCount = this.data.readByte() + (this._versionNumber >= 500 ? 0 : 1);
        }
        // alternate endings (pre GP5)
        if ((flags & 0x10) !== 0 && this._versionNumber < 500) {
            let currentMasterBar: MasterBar | null = previousMasterBar;
            // get the already existing alternatives to ignore them
            let existentAlternatives: number = 0;
            while (currentMasterBar) {
                // found another repeat ending?
                // an ending right after it still belongs to the same repeat
                if (
                    currentMasterBar.isRepeatEnd &&
                    currentMasterBar !== previousMasterBar &&
                    currentMasterBar.nextMasterBar!.alternateEndings === 0
                ) {
                    break;
                }
                // found the opening?
                if (currentMasterBar.isRepeatStart) {
                    break;
                }
                existentAlternatives = existentAlternatives | currentMasterBar.alternateEndings;
                currentMasterBar = currentMasterBar.previousMasterBar;
            }
            // now calculate the alternative for this bar
            let repeatAlternative: number = 0;
            const repeatMask: number = this.data.readByte();
            for (let i = 0; i < 8; i++) {
                // only add the repeating if it is not existing
                const repeating: number = 1 << i;
                if (repeatMask > i && (existentAlternatives & repeating) === 0) {
                    repeatAlternative = repeatAlternative | repeating;
                }
            }
            newMasterBar.alternateEndings = repeatAlternative;
        }
        // marker
        if ((flags & 0x20) !== 0) {
            const section: Section = new Section();
            section.text = GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );
            section.marker = '';
            GpBinaryHelpers.gpReadColor(this.data, false);
            newMasterBar.section = section;
        }
        // keysignature
        if ((flags & 0x40) !== 0) {
            this._keySignatures.set(this._score.masterBars.length, [
                IOHelper.readSInt8(this.data) as KeySignature,
                this.data.readByte() as KeySignatureType
            ]);
        }
        if (this._versionNumber >= 500 && (flags & 0x03) !== 0) {
            this.data.skip(4);
        }
        // better alternate ending mask in GP5
        if (this._versionNumber >= 500) {
            newMasterBar.alternateEndings = this.data.readByte();
        }
        // tripletfeel
        if (this._versionNumber >= 500) {
            const tripletFeel: number = this.data.readByte();
            switch (tripletFeel) {
                case 1:
                    newMasterBar.tripletFeel = TripletFeel.Triplet8th;
                    break;
                case 2:
                    newMasterBar.tripletFeel = TripletFeel.Triplet16th;
                    break;
            }
            this.data.readByte();
        } else {
            newMasterBar.tripletFeel = this._globalTripletFeel;
        }
        const isDoubleBar = (flags & 0x80) !== 0;
        newMasterBar.isDoubleBar = isDoubleBar;

        const barIndexForDirection = this._score.masterBars.length;
        if (this._directionLookup.has(barIndexForDirection)) {
            for (const direction of this._directionLookup.get(barIndexForDirection)!) {
                newMasterBar.addDirection(direction);
            }
        }

        this._score.addMasterBar(newMasterBar);

        if (isDoubleBar) {
            this._doubleBars.add(newMasterBar.index);
        }
    }

    private _readTracks(): void {
        for (let i = 0; i < this._trackCount; i++) {
            this._readTrack();
        }
    }

    /**
     * Guitar Pro 3-6 changes to a bass clef if any string tuning is below B1
     */
    private static readonly _bassClefTuningThreshold = ModelUtils.parsePitch('B1')!.pitch.value;

    private _readTrack(): void {
        const newTrack: Track = new Track();
        newTrack.ensureStaveCount(1);
        this._score.addTrack(newTrack);
        const mainStaff: Staff = newTrack.staves[0];

        // Track Flags:
        // 1   - Percussion Track
        // 2   - 12 Stringed Track
        // 4   - Unknown
        // 8   - Is Visible on Multi Track
        // 16  - Unknown
        // 32  - Unknown
        // 64  - Unknown
        // 128 - Show Tuning

        const flags: number = this.data.readByte();
        newTrack.name = GpBinaryHelpers.gpReadStringByteLength(this.data, 40, this._stringEncoding);
        if ((flags & 0x01) !== 0) {
            mainStaff.isPercussion = true;
            // GP3/4 have no tablature flag, GP5 reads it from the staff flags below
            mainStaff.showTablature = false;
        }
        if (this._versionNumber >= 500) {
            newTrack.isVisibleOnMultiTrack = (flags & 0x08) !== 0;
        }

        if (this._score.stylesheet.perTrackDisplayTuning === null) {
            this._score.stylesheet.perTrackDisplayTuning = new Map<number, boolean>();
        }
        this._score.stylesheet.perTrackDisplayTuning!.set(newTrack.index, (flags & 0x80) !== 0);

        //
        const stringCount: number = IOHelper.readInt32LE(this.data);
        const tuning: number[] = [];
        for (let i = 0; i < 7; i++) {
            const stringTuning: number = IOHelper.readInt32LE(this.data);
            if (stringCount > i) {
                tuning.push(stringTuning);
            }
        }
        mainStaff.stringTuning.tunings = tuning;

        const port: number = IOHelper.readInt32LE(this.data) - 1;
        const channel: number = IOHelper.readInt32LE(this.data) - 1;
        const effectChannel: number = IOHelper.readInt32LE(this.data) - 1;
        this.data.skip(4); // Fretcount

        const trackPlaybackInfo = new PlaybackInformation();
        if (
            port >= 0 &&
            port < this._midiChannelInfo.length &&
            channel >= 0 &&
            channel < this._midiChannelInfo[port].length
        ) {
            const mainMidiChannelInfo = this._midiChannelInfo[port][channel];
            trackPlaybackInfo.volume = mainMidiChannelInfo.volume;
            trackPlaybackInfo.balance = mainMidiChannelInfo.balance;
            trackPlaybackInfo.port = port;
            trackPlaybackInfo.program = mainMidiChannelInfo.program;
            trackPlaybackInfo.primaryChannel = channel;
        } else {
            Logger.debug(
                this.name,
                `Track ${newTrack.index + 1} has an invalid MIDI port ${port + 1} or channel ${channel + 1}, using defaults`
            );
        }
        if (mainStaff.isPercussion) {
            // the channel program of a drum track is no drum kit in Guitar Pro
            trackPlaybackInfo.program = 0;
        }
        trackPlaybackInfo.secondaryChannel = effectChannel;
        trackPlaybackInfo.isSolo = (flags & 0x10) !== 0;
        trackPlaybackInfo.isMute = (flags & 0x20) !== 0;

        if (GeneralMidi.isGuitar(trackPlaybackInfo.program)) {
            mainStaff.displayTranspositionPitch = -12;
        }
        newTrack.playbackInfo = trackPlaybackInfo;

        mainStaff.capo = IOHelper.readInt32LE(this.data);
        newTrack.color = GpBinaryHelpers.gpReadColor(this.data, false);
        if (this._versionNumber >= 500) {
            const staffFlags = this.data.readByte();
            mainStaff.showTablature = (staffFlags & 0x01) !== 0;
            mainStaff.showStandardNotation = (staffFlags & 0x02) !== 0;

            const showChordDiagramListOnTopOfScore = (staffFlags & 0x64) !== 0;

            if (this._score.stylesheet.perTrackChordDiagramsOnTop === null) {
                this._score.stylesheet.perTrackChordDiagramsOnTop = new Map<number, boolean>();
            }
            this._score.stylesheet.perTrackChordDiagramsOnTop!.set(newTrack.index, showChordDiagramListOnTopOfScore);

            // MIDI: Automatic
            //  0x01 -> always set (unknown)
            //  0x02 -> auto let ring
            //  0x04 -> auto brush
            this.data.readByte();

            // RSE: Auto-Accentuation on the Beat
            // 0 - None
            // 1 - Very Soft
            // 2 - Soft
            // 3 - Medium
            // 4 - Strong
            // 5 - Very Strong
            this.data.readByte();

            newTrack.playbackInfo.bank = this.data.readByte();

            // RSE: Human Playing (1 byte, 0-100%)
            this.data.readByte();

            // `12` for all tunings which have bass clefs
            const clefMode = IOHelper.readInt32LE(this.data);
            if (clefMode === 12 || tuning[tuning.length - 1] < Gp3To5Importer._bassClefTuningThreshold) {
                this._clefsPerTrack.set(newTrack.index, Clef.F4);
            } else {
                this._clefsPerTrack.set(newTrack.index, Clef.G2);
            }

            // Unknown, no UI setting seem to affect this
            IOHelper.readInt32LE(this.data);

            // Unknown, no UI setting seem to affect this
            // typically: 100
            IOHelper.readInt32LE(this.data);

            // Unknown, no UI setting seem to affect this
            // typically: 1 2 3 4 5 6 7 8 9 10
            this.data.skip(10);

            // Unknown, no UI setting seem to affect this
            // typically: 255
            this.data.readByte();

            // Unknown, no UI setting seem to affect this
            // typically: 3
            this.data.readByte();

            this._readRseBank();

            // this.data.skip(42);
            if (this._versionNumber >= 510) {
                // RSE: 3-band EQ
                // 1 byte Low
                // 1 byte Mid
                // 1 byte High
                // 1 byte PRE
                this.data.skip(4);

                // RSE: effect name
                GpBinaryHelpers.gpReadStringIntByte(
                    this.data,
                    this._stringEncoding,
                    this.settings.importer.maxDecodingBufferSize
                );

                // RSE: effect category
                GpBinaryHelpers.gpReadStringIntByte(
                    this.data,
                    this._stringEncoding,
                    this.settings.importer.maxDecodingBufferSize
                );
            }
        } else {
            if (tuning[tuning.length - 1] < Gp3To5Importer._bassClefTuningThreshold) {
                this._clefsPerTrack.set(newTrack.index, Clef.F4);
            } else {
                this._clefsPerTrack.set(newTrack.index, Clef.G2);
            }
        }
    }

    private _readBars(): void {
        for (let i = 0; i < this._barCount; i++) {
            for (let t = 0; t < this._trackCount; t++) {
                this._readBar(this._score.tracks[t]);
            }
        }
    }

    private _readBar(track: Track): void {
        const newBar: Bar = new Bar();
        const mainStaff: Staff = track.staves[0];
        if (mainStaff.isPercussion) {
            newBar.clef = Clef.Neutral;
        } else if (this._clefsPerTrack.has(track.index)) {
            newBar.clef = this._clefsPerTrack.get(track.index)!;
        }
        mainStaff.addBar(newBar);

        if (this._keySignatures.has(newBar.index)) {
            const newKeySignature = this._keySignatures.get(newBar.index)!;
            newBar.keySignature = newKeySignature[0];
            newBar.keySignatureType = newKeySignature[1];
        } else if (newBar.index > 0) {
            newBar.keySignature = newBar.previousBar!.keySignature;
            newBar.keySignatureType = newBar.previousBar!.keySignatureType;
        }

        if (this._doubleBars.has(newBar.index)) {
            newBar.barLineRight = BarLineStyle.LightLight;
        }

        let voiceCount: number = 1;
        if (this._versionNumber >= 500) {
            this.data.readByte();
            voiceCount = 2;
        }
        for (let v = 0; v < voiceCount; v++) {
            this._readVoice(track, newBar, v);
        }
    }

    private _readVoice(track: Track, bar: Bar, voiceIndex: number): void {
        const beatCount: number = IOHelper.readInt32LE(this.data);
        if (beatCount === 0) {
            return;
        }
        this._ensureLoopBoundary(beatCount, Gp3To5Importer._maxBeatCount, 'beat count');

        // Guitar Pro writes a single empty beat for an empty second voice, TuxGuitar one per time signature numerator.
        if (voiceIndex > 0 && this._skipEmptyVoice(track, bar, beatCount)) {
            return;
        }

        while (bar.voices.length <= voiceIndex) {
            bar.addVoice(new Voice());
        }
        const newVoice = bar.voices[voiceIndex];
        for (let i = 0; i < beatCount; i++) {
            this._readBeat(track, bar, newVoice, new Beat());
        }

        if (newVoice.beats.length === 1 && newVoice.beats[0].isEmpty) {
            Gp3To5Importer._resetPlaceholderRhythm(newVoice.beats[0]);
        }
    }

    /**
     * Guitar Pro keeps an arbitrary rhythm on the single empty beat of an empty voice.
     * This gives it the default rhythm of a beat.
     */
    private static _resetPlaceholderRhythm(beat: Beat) {
        beat.duration = Duration.Quarter;
        beat.dots = 0;
        beat.tupletNumerator = -1;
        beat.tupletDenominator = -1;
    }

    /**
     * Attempts to skip a voice consisting only of empty beats.
     * Anything an empty beat carries is dropped, an empty beat has no content.
     * @returns true if the voice was skipped, false if the stream was rewound to the start of the voice and it has to be read fully.
     */
    private _skipEmptyVoice(track: Track, bar: Bar, beatCount: number): boolean {
        const startOfVoice = this.data.position;
        const beat = this._detachedBeat;
        for (let i = 0; i < beatCount; i++) {
            this._readBeat(track, bar, null, beat);
            if (!beat.isEmpty) {
                this.data.position = startOfVoice;
                return false;
            }
        }
        return true;
    }

    /**
     * Reads a beat into the given one and adds it to the voice.
     * Without voice the beat is read detached: all data is consumed, but nothing is registered in the model
     * and the beat only has a valid {@link Beat.isEmpty}.
     */
    private _readBeat(track: Track, bar: Bar, voice: Voice | null, newBeat: Beat): void {
        const flags: number = this.data.readByte();
        if ((flags & 0x01) !== 0) {
            newBeat.dots = 1;
        }
        if ((flags & 0x40) !== 0) {
            const type: number = this.data.readByte();
            newBeat.isEmpty = (type & 0x02) === 0;
        } else {
            newBeat.isEmpty = false;
        }
        if (voice !== null) {
            voice.addBeat(newBeat);
            // tied drum notes look for their origin while reading, before the beats of the voice are linked
            newBeat.previousBeat = newBeat.index > 0 ? voice.beats[newBeat.index - 1] : null;
        }
        const duration: number = IOHelper.readSInt8(this.data);
        switch (duration) {
            case -2:
                newBeat.duration = Duration.Whole;
                break;
            case -1:
                newBeat.duration = Duration.Half;
                break;
            case 0:
                newBeat.duration = Duration.Quarter;
                break;
            case 1:
                newBeat.duration = Duration.Eighth;
                break;
            case 2:
                newBeat.duration = Duration.Sixteenth;
                break;
            case 3:
                newBeat.duration = Duration.ThirtySecond;
                break;
            case 4:
                newBeat.duration = Duration.SixtyFourth;
                break;
            default:
                newBeat.duration = Duration.Quarter;
                break;
        }
        if ((flags & 0x20) !== 0) {
            newBeat.tupletNumerator = IOHelper.readInt32LE(this.data);
            switch (newBeat.tupletNumerator) {
                case 1:
                    newBeat.tupletDenominator = 1;
                    break;
                case 3:
                    newBeat.tupletDenominator = 2;
                    break;
                case 5:
                case 6:
                case 7:
                    newBeat.tupletDenominator = 4;
                    break;
                case 9:
                case 10:
                case 11:
                case 12:
                case 13:
                    newBeat.tupletDenominator = 8;
                    break;
                case 2:
                case 4:
                case 8:
                    break;
                default:
                    newBeat.tupletNumerator = 1;
                    newBeat.tupletDenominator = 1;
                    break;
            }
        }
        if ((flags & 0x02) !== 0) {
            this._readChord(bar, voice, newBeat);
        }

        const beatTextAsLyrics =
            voice !== null && this.settings.importer.beatTextAsLyrics && track.index !== this._lyricsTrack; // detect if not lyrics track

        if ((flags & 0x04) !== 0) {
            const text = GpBinaryHelpers.gpReadStringIntUnused(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );
            if (beatTextAsLyrics) {
                // the syllables go to this and the next singable beats, empty syllables are dropped
                const parsed = new Lyrics();
                parsed.text = GuitarProLyrics.toLyricSyntax(text.trim());
                const syllables = new Lyrics();
                for (let i = 0; i < parsed.syllableCount; i++) {
                    if (parsed.getSyllable(i).length > 0) {
                        syllables.setSyllable(syllables.syllableCount, parsed.getSyllable(i), parsed.getConnector(i));
                    }
                }
                this._beatTextSyllablesByTrack.set(track.index, syllables);
            } else {
                newBeat.text = text;
            }
        }

        let allNoteEffects = 0;
        if ((flags & 0x08) !== 0) {
            allNoteEffects = this._readBeatEffects(voice, newBeat);
        }
        if ((flags & 0x10) !== 0) {
            this._readMixTableChange(bar, voice, newBeat);
        }
        const stringFlags: number = this.data.readByte();
        for (let i = 6; i >= 0; i--) {
            if ((stringFlags & (1 << i)) !== 0 && 6 - i < bar.staff.tuning.length) {
                const note = this._readNote(bar, voice, newBeat, 6 - i);
                if (note !== null) {
                    Gp3To5Importer._applyGp3NoteEffects(note, allNoteEffects);
                }
            }
        }
        if (this._versionNumber >= 500) {
            // not 100% sure about the bits here but they look good in all test files.

            const flags2 = IOHelper.readInt16LE(this.data);

            // beam flags indicate how to handle beams connected to the previous beat,
            // so we have to set the beaming mode on the previous beat!

            // 1 - Break Beams
            if ((flags2 & 0x01) !== 0) {
                if (voice !== null && newBeat.index > 0) {
                    voice.beats[newBeat.index - 1].beamingMode = BeatBeamingMode.ForceSplitToNext;
                }
            }

            // 2 - Force beams down
            // this bit also set if we 'invert' a down-stem, but bit 8 will force the direction to up as both bits are set
            if ((flags2 & 0x02) !== 0) {
                newBeat.preferredBeamDirection = BeamDirection.Down;
            }

            // 4 - Force Beams
            if ((flags2 & 0x04) !== 0) {
                if (voice !== null && newBeat.index > 0) {
                    voice.beats[newBeat.index - 1].beamingMode = BeatBeamingMode.ForceMergeWithNext;
                }
            }

            // 8 - Force beams up
            if ((flags2 & 0x08) !== 0) {
                newBeat.preferredBeamDirection = BeamDirection.Up;
            }

            // 16 - Ottava 8va
            if ((flags2 & 0x10) !== 0) {
                newBeat.ottava = Ottavia._8va;
            }

            // 32 - Ottava 8vb
            if ((flags2 & 0x20) !== 0) {
                newBeat.ottava = Ottavia._8vb;
            }

            // 64 - Ottava 15ma
            if ((flags2 & 0x40) !== 0) {
                newBeat.ottava = Ottavia._15ma;
            }

            // 128 - Unknown, upper bit of first byte, maybe a placeholder.

            // 256 - Ottava 15mb
            if ((flags2 & 0x100) !== 0) {
                newBeat.ottava = Ottavia._15mb;
            }

            // 512 - Unknown
            // 1024 - Unknown

            // 2048 - Break Secondary Beams info set? -> read another byte for flag
            if ((flags2 & 0x800) !== 0) {
                const breakSecondaryBeams = this.data.readByte() !== 0;
                if (voice !== null && newBeat.index > 0 && breakSecondaryBeams) {
                    voice.beats[newBeat.index - 1].beamingMode = BeatBeamingMode.ForceSplitOnSecondaryToNext;
                }
            }

            // 4096 - Unknown
            // 8096 - Force Tuplet Bracket
        }

        if (beatTextAsLyrics && !newBeat.isRest && this._beatTextSyllablesByTrack.has(track.index)) {
            const syllables = this._beatTextSyllablesByTrack.get(track.index)!;
            if (syllables.syllableCount > 0) {
                this._beatTextSyllables.push({
                    beat: newBeat,
                    text: syllables.getSyllable(0),
                    connector: syllables.getConnector(0)
                });
                syllables.removeSyllables(0, 1);
            }
        }
    }

    private _readChord(bar: Bar, voice: Voice | null, beat: Beat): void {
        const chord: Chord = new Chord();
        const chordId: string = ModelUtils.newGuid();
        if (this._versionNumber >= 500) {
            this.data.skip(17);
            chord.name = GpBinaryHelpers.gpReadStringByteLength(this.data, 21, this._stringEncoding);
            this.data.skip(4);
            chord.firstFret = IOHelper.readInt32LE(this.data);
            for (let i = 0; i < 7; i++) {
                const fret: number = IOHelper.readInt32LE(this.data);
                if (i < bar.staff.tuning.length) {
                    chord.strings.push(fret);
                }
            }
            const numberOfBarres: number = this.data.readByte();
            const barreFrets: Uint8Array = new Uint8Array(5);
            this.data.read(barreFrets, 0, barreFrets.length);
            for (let i = 0; i < numberOfBarres; i++) {
                chord.barreFrets.push(barreFrets[i]);
            }
            this.data.skip(26);
        } else {
            if (this.data.readByte() !== 0) {
                // gp4
                if (this._versionNumber >= 400) {
                    // Sharp (1)
                    // Unused (3)
                    // Root (1)
                    // Major/Minor (1)
                    // Nin,Eleven or Thirteen (1)
                    // Bass (4)
                    // Diminished/Augmented (4)
                    // Add (1)
                    this.data.skip(16);
                    chord.name = GpBinaryHelpers.gpReadStringByteLength(this.data, 21, this._stringEncoding);
                    // Unused (2)
                    // Fifth (1)
                    // Ninth (1)
                    // Eleventh (1)
                    this.data.skip(4);
                    chord.firstFret = IOHelper.readInt32LE(this.data);
                    for (let i = 0; i < 7; i++) {
                        const fret: number = IOHelper.readInt32LE(this.data);
                        if (i < bar.staff.tuning.length) {
                            chord.strings.push(fret);
                        }
                    }
                    const numberOfBarres: number = this.data.readByte();
                    const barreFrets: Uint8Array = new Uint8Array(5);
                    this.data.read(barreFrets, 0, barreFrets.length);
                    for (let i = 0; i < numberOfBarres; i++) {
                        chord.barreFrets.push(barreFrets[i]);
                    }
                    // Barree end (5)
                    // Omission1,3,5,7,9,11,13 (7)
                    // Unused (1)
                    // Fingering (7)
                    // Show Diagram Fingering (1)
                    // ??
                    this.data.skip(26);
                } else {
                    // unknown
                    this.data.skip(25);
                    chord.name = GpBinaryHelpers.gpReadStringByteLength(this.data, 34, this._stringEncoding);
                    chord.firstFret = IOHelper.readInt32LE(this.data);
                    for (let i = 0; i < 6; i++) {
                        const fret: number = IOHelper.readInt32LE(this.data);
                        if (i < bar.staff.tuning.length) {
                            chord.strings.push(fret);
                        }
                    }
                    // unknown
                    this.data.skip(36);
                }
            } else {
                const strings: number = this._versionNumber >= 406 ? 7 : 6;
                chord.name = GpBinaryHelpers.gpReadStringIntByte(
                    this.data,
                    this._stringEncoding,
                    this.settings.importer.maxDecodingBufferSize
                );
                chord.firstFret = IOHelper.readInt32LE(this.data);
                if (chord.firstFret > 0) {
                    for (let i = 0; i < strings; i++) {
                        const fret: number = IOHelper.readInt32LE(this.data);
                        if (i < bar.staff.tuning.length) {
                            chord.strings.push(fret);
                        }
                    }
                }
            }
        }
        if (voice !== null && chord.name) {
            beat.chordId = chordId;
            bar.staff.addChord(beat.chordId, chord);
        }
    }

    /**
     * @returns The flags of the effects Guitar Pro 3 stores on the beat for all its notes, 0 in newer versions.
     */
    private _readBeatEffects(voice: Voice | null, beat: Beat): number {
        const flags: number = this.data.readByte();
        let flags2: number = 0;
        if (this._versionNumber >= 400) {
            flags2 = this.data.readByte();
        }
        if ((flags & 0x10) !== 0) {
            beat.fade = FadeType.FadeIn;
        }
        if ((flags & 0x02) !== 0) {
            beat.vibrato = VibratoType.Wide;
        }
        if ((flags2 & 0x01) !== 0) {
            beat.rasgueado = Rasgueado.Ii;
        }
        if ((flags & 0x20) !== 0 && this._versionNumber >= 400) {
            const slapPop: number = IOHelper.readSInt8(this.data);
            switch (slapPop) {
                case 1:
                    beat.tap = true;
                    break;
                case 2:
                    beat.slap = true;
                    break;
                case 3:
                    beat.pop = true;
                    break;
            }
        } else if ((flags & 0x20) !== 0) {
            const slapPop: number = IOHelper.readSInt8(this.data);
            switch (slapPop) {
                case 1:
                    beat.tap = true;
                    break;
                case 2:
                    beat.slap = true;
                    break;
                case 3:
                    beat.pop = true;
                    break;
            }
            this.data.skip(4);
        }
        if ((flags2 & 0x04) !== 0) {
            this._readTremoloBarEffect(voice, beat);
        }
        if ((flags & 0x40) !== 0) {
            let strokeUp: number = 0;
            let strokeDown: number = 0;
            if (this._versionNumber < 500) {
                strokeDown = this.data.readByte();
                strokeUp = this.data.readByte();
            } else {
                strokeUp = this.data.readByte();
                strokeDown = this.data.readByte();
            }
            if (strokeUp > 0) {
                beat.brushType = BrushType.BrushUp;
                beat.brushDuration = Gp3To5Importer._toStrokeValue(strokeUp);
            } else if (strokeDown > 0) {
                beat.brushType = BrushType.BrushDown;
                beat.brushDuration = Gp3To5Importer._toStrokeValue(strokeDown);
            }
        }
        if ((flags2 & 0x02) !== 0) {
            switch (IOHelper.readSInt8(this.data)) {
                case 0:
                    beat.pickStroke = PickStroke.None;
                    break;
                case 1:
                    beat.pickStroke = PickStroke.Up;
                    break;
                case 2:
                    beat.pickStroke = PickStroke.Down;
                    break;
            }
        }

        return this._versionNumber < 400 ? flags & 0x0d : 0;
    }

    private static _applyGp3NoteEffects(note: Note, flags: number): void {
        if ((flags & 0x01) !== 0) {
            note.vibrato = VibratoType.Slight;
        }
        if ((flags & 0x0c) !== 0) {
            note.harmonicType = (flags & 0x04) !== 0 ? HarmonicType.Natural : HarmonicType.Artificial;
            note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(note.fret);
        }
    }

    private _readTremoloBarEffect(voice: Voice | null, beat: Beat): void {
        this.data.readByte(); // type

        IOHelper.readInt32LE(this.data); // value

        const pointCount: number = IOHelper.readInt32LE(this.data);
        this._ensureLoopBoundary(pointCount, Gp3To5Importer._maxBendPointCount, 'tremolo bar point count');
        if (pointCount > 0) {
            for (let i = 0; i < pointCount; i++) {
                const point: BendPoint = new BendPoint(0, 0);
                point.offset = IOHelper.readInt32LE(this.data); // 0...60

                point.value = (IOHelper.readInt32LE(this.data) / Gp3To5Importer._bendStep) | 0; // 0..12 (amount of quarters)

                GpBinaryHelpers.gpReadBool(this.data); // vibrato

                if (voice !== null) {
                    beat.addWhammyBarPoint(point);
                }
            }
        }
    }

    /**
     * Guitar Pro stores -1 for a hand without fingering.
     */
    private static _toFinger(value: number): Fingers {
        switch (value) {
            case 0:
                return Fingers.Thumb;
            case 1:
                return Fingers.IndexFinger;
            case 2:
                return Fingers.MiddleFinger;
            case 3:
                return Fingers.AnnularFinger;
            case 4:
                return Fingers.LittleFinger;
            default:
                return Fingers.Unknown;
        }
    }

    private static _toStrokeValue(value: number): number {
        switch (value) {
            case 1:
                return 30;
            case 2:
                return 30;
            case 3:
                return 60;
            case 4:
                return 120;
            case 5:
                return 240;
            case 6:
                return 480;
            default:
                return 0;
        }
    }

    private _readRseBank() {
        // RSE Banks on disk are having filenames like this: 033_2_002.ini
        // 033 is the RSE instrument (selected in the instrument list)
        // 2 seem to be some sort of style variation. e.g. bass has multiple variations (1,2), guitars have only 1, percussion has only 0
        //   likely for organizational purposes
        // 002 is the effective soundbank (selected in the soundbank dropdown)

        // RSE Instrument
        this.data.skip(4); // IOHelper.readInt32LE(this.data);

        // RSE Style/Variation
        this.data.skip(4); //IOHelper.readInt32LE(this.data);

        // RSE Soundbank
        this.data.skip(4); //IOHelper.readInt32LE(this.data);

        // Unknown, no UI setting seem to affect this
        // typically: -1
        this.data.skip(4); //IOHelper.readInt32LE(this.data);
    }

    private _readMixTableChange(bar: Bar, voice: Voice | null, beat: Beat): void {
        const tableChange: MixTableChange = new MixTableChange();
        tableChange.instrument = IOHelper.readSInt8(this.data);
        // NOTE: The UI shows a Midi Bank selection, but this information is not stored in the file
        // when reopening the file the bank is always 0

        if (this._versionNumber >= 500) {
            this._readRseBank();
        }
        tableChange.volume = IOHelper.readSInt8(this.data);
        tableChange.balance = IOHelper.readSInt8(this.data);
        const chorus: number = IOHelper.readSInt8(this.data);
        const reverb: number = IOHelper.readSInt8(this.data);
        const phaser: number = IOHelper.readSInt8(this.data);
        const tremolo: number = IOHelper.readSInt8(this.data);
        if (this._versionNumber >= 500) {
            tableChange.tempoName = GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );
        }
        tableChange.tempo = IOHelper.readInt32LE(this.data);

        // durations (in quarter notes)
        if (tableChange.volume >= 0) {
            this.data.readByte();
        }
        if (tableChange.balance >= 0) {
            this.data.readByte();
        }
        if (chorus >= 0) {
            this.data.readByte();
        }
        if (reverb >= 0) {
            this.data.readByte();
        }
        if (phaser >= 0) {
            this.data.readByte();
        }
        if (tremolo >= 0) {
            this.data.readByte();
        }
        if (tableChange.tempo >= 0) {
            tableChange.duration = IOHelper.readSInt8(this.data);
            if (this._versionNumber >= 510) {
                this.data.readByte(); // hideTempo (bool)
            }
        }

        if (this._versionNumber >= 400) {
            this.data.readByte(); // mixTableFlags
        }

        if (this._versionNumber >= 500) {
            const wahType = IOHelper.readSInt8(this.data);
            // const showWahWah = (mixTableFlags & 0x80) !== 0;
            // -1 Off (when there is a mixtable but no wah-wah)
            // 0-100 pedal position, Guitar Pro 5 shows the upper half as closed
            if (wahType > 50) {
                beat.wahPedal = WahPedal.Closed;
            } else if (wahType >= 0) {
                beat.wahPedal = WahPedal.Open;
            }
        }
        // unknown
        if (this._versionNumber >= 510) {
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );
            GpBinaryHelpers.gpReadStringIntByte(
                this.data,
                this._stringEncoding,
                this.settings.importer.maxDecodingBufferSize
            );
        }
        if (voice === null) {
            return;
        }
        if (tableChange.volume >= 0) {
            const volumeAutomation: Automation = new Automation();
            volumeAutomation.type = AutomationType.Volume;
            volumeAutomation.value = tableChange.volume;
            beat.automations.push(volumeAutomation);
        }
        if (tableChange.balance >= 0) {
            const balanceAutomation: Automation = new Automation();
            balanceAutomation.type = AutomationType.Balance;
            balanceAutomation.value = tableChange.balance;
            beat.automations.push(balanceAutomation);
        }
        // the program of a drum track is no drum kit in Guitar Pro
        if (tableChange.instrument >= 0 && !bar.staff.isPercussion) {
            if (beat.index === 0 && bar.index === 0) {
                // Guitar Pro plays a change on the first beat from the start: it is the starting sound
                bar.staff.track.playbackInfo.program = tableChange.instrument;
            } else {
                const instrumentAutomation: Automation = new Automation();
                instrumentAutomation.type = AutomationType.Instrument;
                instrumentAutomation.value = tableChange.instrument;
                beat.automations.push(instrumentAutomation);
            }
        }
        if (tableChange.tempo >= 0) {
            const tempoAutomation: Automation = new Automation();
            tempoAutomation.type = AutomationType.Tempo;
            tempoAutomation.value = tableChange.tempo;
            beat.automations.push(tempoAutomation);

            if (
                !bar.masterBar.tempoAutomations.some(
                    a => a.ratioPosition === tempoAutomation.ratioPosition && a.value === tempoAutomation.value
                )
            ) {
                bar.masterBar.tempoAutomations.push(tempoAutomation);
            }
        }
    }

    /**
     * Reads a note and adds it to the beat. Notes stored without a fret are read but not added,
     * as Guitar Pro does not show them. Without voice the note is read detached and nothing is added.
     */
    private _readNote(bar: Bar, voice: Voice | null, beat: Beat, stringIndex: number): Note | null {
        const newNote: Note = new Note();
        newNote.string = bar.staff.tuning.length - stringIndex;
        const flags: number = this.data.readByte();
        if ((flags & 0x02) !== 0) {
            newNote.accentuated = AccentuationType.Heavy;
        } else if ((flags & 0x40) !== 0) {
            newNote.accentuated = AccentuationType.Normal;
        }
        newNote.isGhost = (flags & 0x04) !== 0;
        if ((flags & 0x20) !== 0) {
            const noteType: number = this.data.readByte();
            if (noteType === 3) {
                newNote.isDead = true;
            } else if (noteType === 2) {
                newNote.isTieDestination = true;
            }
        }
        if ((flags & 0x01) !== 0 && this._versionNumber < 500) {
            this.data.readByte(); // duration

            this.data.readByte(); // tuplet
        }
        if ((flags & 0x10) !== 0) {
            const dynamicNumber: number = IOHelper.readSInt8(this.data);
            newNote.dynamics = this._toDynamicValue(dynamicNumber);
            beat.dynamics = newNote.dynamics;
        }
        const hasFret = (flags & 0x20) !== 0;
        if (hasFret) {
            this._readFret(bar.staff, newNote);
        }
        if ((flags & 0x80) !== 0) {
            newNote.leftHandFinger = Gp3To5Importer._toFinger(IOHelper.readSInt8(this.data));
            newNote.rightHandFinger = Gp3To5Importer._toFinger(IOHelper.readSInt8(this.data));
        }
        let swapAccidentals = false;
        if (this._versionNumber >= 500) {
            if ((flags & 0x01) !== 0) {
                newNote.durationPercent = IOHelper.readFloat64LE(this.data);
            }
            const flags2: number = this.data.readByte();
            swapAccidentals = (flags2 & 0x02) !== 0;
        }
        if (voice !== null) {
            beat.addNote(newNote);
        }
        if ((flags & 0x08) !== 0) {
            this._readNoteEffects(bar, voice, beat, newNote);
        }
        if (voice === null) {
            return null;
        }
        if (!hasFret) {
            beat.removeNote(newNote);
            return null;
        }

        if (bar.staff.isPercussion) {
            Gp3To5Importer._assignPercussionArticulation(bar.staff, newNote);
        }
        if (swapAccidentals) {
            const accidental = ModelUtils.computeAccidental(
                bar.keySignature,
                NoteAccidentalMode.Default,
                newNote.realValueWithoutHarmonic,
                false
            );

            if (accidental === AccidentalType.Sharp) {
                newNote.accidentalMode = NoteAccidentalMode.ForceFlat;
            } else if (accidental === AccidentalType.Flat) {
                newNote.accidentalMode = NoteAccidentalMode.ForceSharp;
            }
            // Note: forcing no sign to sharp not supported
        }
        return newNote;
    }

    private _toDynamicValue(value: number): DynamicValue {
        switch (value) {
            case 1:
                return DynamicValue.PPP;
            case 2:
                return DynamicValue.PP;
            case 3:
                return DynamicValue.P;
            case 4:
                return DynamicValue.MP;
            case 5:
                return DynamicValue.MF;
            case 6:
                return DynamicValue.F;
            case 7:
                return DynamicValue.FF;
            case 8:
                return DynamicValue.FFF;
            default:
                return DynamicValue.F;
        }
    }

    private _readNoteEffects(bar: Bar, voice: Voice | null, beat: Beat, note: Note): void {
        const flags: number = this.data.readByte();
        let flags2: number = 0;
        if (this._versionNumber >= 400) {
            flags2 = this.data.readByte();
        }
        if ((flags & 0x01) !== 0) {
            this._readBend(note);
        }
        if ((flags & 0x10) !== 0) {
            this._readGrace(bar, voice, beat, note);
        }
        if ((flags2 & 0x04) !== 0) {
            this._readTremoloPicking(beat);
        }
        if ((flags2 & 0x08) !== 0) {
            this._readSlide(note);
        } else if (this._versionNumber < 400) {
            if ((flags & 0x04) !== 0) {
                note.slideOutType = SlideOutType.Shift;
            }
        }
        if ((flags2 & 0x10) !== 0) {
            this._readArtificialHarmonic(note);
        }
        if ((flags2 & 0x20) !== 0) {
            this._readTrill(note);
        }
        note.isLetRing = (flags & 0x08) !== 0;
        note.isHammerPullOrigin = (flags & 0x02) !== 0;
        if ((flags2 & 0x40) !== 0) {
            note.vibrato = VibratoType.Slight;
        }
        note.isPalmMute = (flags2 & 0x02) !== 0;
        note.staccato = (flags2 & 0x01) !== 0 ? StaccatoType.Staccato : StaccatoType.None;
    }

    private static readonly _bendStep: number = 25;

    private _readBend(note: Note): void {
        this.data.readByte(); // type

        IOHelper.readInt32LE(this.data); // value

        const pointCount: number = IOHelper.readInt32LE(this.data);

        this._ensureLoopBoundary(pointCount, Gp3To5Importer._maxBendPointCount, 'note bend point count');
        if (pointCount > 0) {
            for (let i = 0; i < pointCount; i++) {
                const point: BendPoint = new BendPoint(0, 0);
                point.offset = IOHelper.readInt32LE(this.data); // 0...60

                point.value = (IOHelper.readInt32LE(this.data) / Gp3To5Importer._bendStep) | 0; // 0..12 (amount of quarters)

                GpBinaryHelpers.gpReadBool(this.data); // vibrato

                note.addBendPoint(point);
            }
        }
    }

    /**
     * Converts the fret of a note on a percussion staff, which Guitar Pro uses as the drum key, into the articulation.
     */
    private static _fretToPercussionArticulation(staff: Staff, note: Note): void {
        const midi = Gp3To5Importer._gp5PercussionInstrumentMap.has(note.fret)
            ? Gp3To5Importer._gp5PercussionInstrumentMap.get(note.fret)!
            : note.fret;
        // Guitar Pro 4 shows notes with a key it does not know on the middle line
        const articulation = PercussionMapper.getOrCreateArticulationById(midi, 4);
        note.percussionArticulation = staff.track.getOrRegisterPercussionArticulation(articulation);
        note.fret = Number.NaN;
    }

    /**
     * Tied drum notes continue the drum of the previous note on their string. The key stored for them has no meaning:
     * it is 0 or left over from the note the tie has replaced. Without a drum to continue, the note is neither
     * shown nor played.
     */
    private static _assignPercussionArticulation(staff: Staff, note: Note): void {
        if (note.isTieDestination) {
            const origin = Note.findTieOrigin(note);
            if (origin !== null && origin.playbackVelocity !== 0) {
                note.tieOrigin = origin;
                note.percussionArticulation = origin.percussionArticulation;
                note.fret = Number.NaN;
                return;
            }
            note.isTieDestination = false;
            note.isVisible = false;
            note.playbackVelocity = 0;
        }
        Gp3To5Importer._fretToPercussionArticulation(staff, note);
    }

    private _readFret(staff: Staff, note: Note): void {
        const fret = IOHelper.readSInt8(this.data);
        // Guitar Pro shows a negative fret on a stringed staff as a dead note
        if (fret < 0 && !staff.isPercussion) {
            note.isDead = true;
            note.fret = 0;
        } else {
            note.fret = fret;
        }
    }

    /**
     * Reads the grace note of a note. The grace notes of the notes of one beat form one grace chord before the beat,
     * as Guitar Pro reads them; its first grace note defines duration, dynamics and grace type of the chord.
     */
    private _readGrace(bar: Bar, voice: Voice | null, beat: Beat, note: Note): void {
        const graceNote: Note = new Note();
        graceNote.string = note.string;
        this._readFret(bar.staff, graceNote);
        const dynamics = this._toDynamicValue(IOHelper.readSInt8(this.data));
        const transition: number = IOHelper.readSInt8(this.data);
        switch (transition) {
            case 0:
                break;
            case 1:
                graceNote.slideOutType = SlideOutType.Legato;
                graceNote.slideTarget = note;
                note.slideOrigin = graceNote;
                break;
            case 2:
                break;
            case 3:
                graceNote.isHammerPullOrigin = true;
                graceNote.hammerPullDestination = note;
                note.hammerPullOrigin = graceNote;
                break;
        }
        graceNote.dynamics = dynamics;
        this.data.skip(1); // duration

        let graceType = GraceType.BeforeBeat;
        if (this._versionNumber >= 500) {
            const flags: number = this.data.readByte();
            if ((flags & 0x01) !== 0) {
                graceNote.isDead = true;
            }
            graceType = (flags & 0x02) !== 0 ? GraceType.OnBeat : GraceType.BeforeBeat;
        }
        if (voice === null) {
            return;
        }
        if (bar.staff.isPercussion) {
            Gp3To5Importer._fretToPercussionArticulation(bar.staff, graceNote);
        }

        const previous = beat.index > 0 ? voice.beats[beat.index - 1] : null;
        const isNewChord = previous === null || previous.graceType === GraceType.None;
        const graceBeat: Beat = isNewChord ? new Beat() : previous!;
        if (isNewChord) {
            graceBeat.duration = Duration.Eighth;
            graceBeat.dynamics = dynamics;
            graceBeat.graceType = graceType;
            graceBeat.graceSlash = graceType === GraceType.BeforeBeat;
            voice.addGraceBeat(graceBeat);
        }
        graceBeat.addNote(graceNote);
    }

    private _readTremoloPicking(beat: Beat): void {
        const effect = new TremoloPickingEffect();
        beat.tremoloPicking = effect;
        effect.marks = this.data.readByte();
    }

    private _readSlide(note: Note): void {
        if (this._versionNumber >= 500) {
            const type: number = IOHelper.readSInt8(this.data);
            if ((type & 1) !== 0) {
                note.slideOutType = SlideOutType.Shift;
            } else if ((type & 2) !== 0) {
                note.slideOutType = SlideOutType.Legato;
            } else if ((type & 4) !== 0) {
                note.slideOutType = SlideOutType.OutDown;
            } else if ((type & 8) !== 0) {
                note.slideOutType = SlideOutType.OutUp;
            }
            if ((type & 16) !== 0) {
                note.slideInType = SlideInType.IntoFromBelow;
            } else if ((type & 32) !== 0) {
                note.slideInType = SlideInType.IntoFromAbove;
            }
        } else {
            const type: number = IOHelper.readSInt8(this.data);
            switch (type) {
                case 1:
                    note.slideOutType = SlideOutType.Shift;
                    break;
                case 2:
                    note.slideOutType = SlideOutType.Legato;
                    break;
                case 3:
                    note.slideOutType = SlideOutType.OutDown;
                    break;
                case 4:
                    note.slideOutType = SlideOutType.OutUp;
                    break;
                case -1:
                    note.slideInType = SlideInType.IntoFromBelow;
                    break;
                case -2:
                    note.slideInType = SlideInType.IntoFromAbove;
                    break;
            }
        }
    }

    private _readArtificialHarmonic(note: Note): void {
        const type: number = this.data.readByte();
        if (this._versionNumber >= 500) {
            switch (type) {
                case 1:
                    note.harmonicType = HarmonicType.Natural;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(note.fret);
                    break;
                case 2:
                    // C (0), D (2), E (4), F (5), G (7),A (9),B (11)
                    const harmonicTone: number = this.data.readByte();
                    // b (255/-1), none (0), # (1)
                    let harmonicKey: number = this.data.readByte();
                    if (harmonicKey === 255) {
                        harmonicKey = -1;
                    }
                    // Loco (0), 8va (1), 15ma (2)
                    const harmonicOctaveOffset: number = this.data.readByte();

                    const harmonicPitch = harmonicTone + harmonicKey; // 0-11 pitch class
                    const playedPitch = (note.fret + note.stringTuning) % 12; // 0-11 pitch class

                    let targetHarmonic = harmonicPitch + harmonicOctaveOffset * 12;

                    // Adjust to ensure harmonic is higher than played note (single octave should be enough with 0-11 played pitch)
                    if (targetHarmonic < playedPitch) {
                        targetHarmonic += 12;
                    }

                    const deltaFrets = targetHarmonic - playedPitch;
                    note.harmonicType = HarmonicType.Artificial;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(deltaFrets);

                    break;
                case 3:
                    note.harmonicType = HarmonicType.Tap;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(this.data.readByte());
                    break;
                case 4:
                    note.harmonicType = HarmonicType.Pinch;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(12);
                    break;
                case 5:
                    note.harmonicType = HarmonicType.Semi;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(12);
                    break;
            }
        } else if (this._versionNumber >= 400) {
            switch (type) {
                case 1:
                    note.harmonicType = HarmonicType.Natural;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(note.fret);
                    break;
                case 3:
                    note.harmonicType = HarmonicType.Tap;
                    // GP4 help: The tapped harmonic is an artificial harmonic obtained by tapping quickly on the string 12 frets higher.
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(12);
                    break;
                case 4:
                    note.harmonicType = HarmonicType.Pinch;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(12);
                    break;
                case 5:
                    note.harmonicType = HarmonicType.Semi;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(12);
                    break;
                case 15: // artificial + 5
                    note.harmonicType = HarmonicType.Artificial;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(5);
                    break;
                case 17: // artificial + 7
                    note.harmonicType = HarmonicType.Artificial;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(7);
                    break;
                case 22: // artificial + 12
                    note.harmonicType = HarmonicType.Artificial;
                    note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(12);
                    break;
            }
        }
    }

    private _readTrill(note: Note): void {
        note.trillValue = this.data.readByte() + note.stringTuning;
        switch (this.data.readByte()) {
            case 1:
                note.trillSpeed = Duration.Sixteenth;
                break;
            case 2:
                note.trillSpeed = Duration.ThirtySecond;
                break;
            case 3:
                note.trillSpeed = Duration.SixtyFourth;
                break;
        }
    }
}

/**
 * @internal
 */
export class GpBinaryHelpers {
    public static gpReadColor(data: IReadable, readAlpha: boolean = false): Color {
        const r: number = data.readByte();
        const g: number = data.readByte();
        const b: number = data.readByte();
        let a: number = 255;
        if (readAlpha) {
            a = data.readByte();
        } else {
            data.skip(1);
        }
        return new Color(r, g, b, a);
    }

    public static gpReadBool(data: IReadable): boolean {
        return data.readByte() !== 0;
    }

    /**
     * Skips an integer (4byte) and reads a string using
     * a bytesize
     */
    public static gpReadStringIntUnused(data: IReadable, encoding: string, maxDecodingBufferSize: number): string {
        data.skip(4);
        return GpBinaryHelpers.gpReadString(data, data.readByte(), encoding, maxDecodingBufferSize);
    }

    /**
     * Reads an integer as size, and then the string itself
     */
    public static gpReadStringInt(data: IReadable, encoding: string, maxDecodingBufferSize: number): string {
        return GpBinaryHelpers.gpReadString(data, IOHelper.readInt32LE(data), encoding, maxDecodingBufferSize);
    }

    /**
     * Reads an integer as size, skips a byte and reads the string itself
     */
    public static gpReadStringIntByte(data: IReadable, encoding: string, maxDecodingBufferSize: number): string {
        const length: number = IOHelper.readInt32LE(data) - 1;
        data.readByte();
        return GpBinaryHelpers.gpReadString(data, length, encoding, maxDecodingBufferSize);
    }

    public static gpReadString(
        data: IReadable,
        length: number,
        encoding: string,
        maxDecodingBufferSize: number
    ): string {
        if (length > maxDecodingBufferSize) {
            throw new OverflowError(`Detected string exceeding maxDecodingBufferSize at offset ${data.position}`);
        }
        const b: Uint8Array = new Uint8Array(length);
        data.read(b, 0, b.length);
        return IOHelper.toString(b, encoding);
    }

    public static gpWriteString(data: IWriteable, s: string): void {
        const encoded = IOHelper.stringToBytes(s);
        data.writeByte(s.length);
        data.write(encoded, 0, encoded.length);
    }

    /**
     * Reads a byte as size and the string itself.
     * Additionally it is ensured the specified amount of bytes is read.
     * @param data the data to read from.
     * @param length the amount of bytes to read
     * @param encoding The encoding to use to decode the byte into a string
     * @returns
     */
    public static gpReadStringByteLength(data: IReadable, length: number, encoding: string): string {
        // Fixed-width string field: 1 length byte + `length` data bytes, decoded
        // up to min(stringLength, length). Always consumes 1 + length bytes.
        const stringLength = data.readByte();
        const fieldBytes = new Uint8Array(length);
        data.read(fieldBytes, 0, length);
        const effectiveLength = Math.min(stringLength, length);
        return IOHelper.toString(fieldBytes.subarray(0, effectiveLength), encoding);
    }
}

/**
 * A mixtablechange describes several track changes.
 * @internal
 */
class MixTableChange {
    public volume: number = -1;
    public balance: number = -1;
    public instrument: number = -1;
    public tempoName: string = '';
    public tempo: number = -1;
    public duration: number = -1;
}

/**
 * The midi channel information
 * @internal
 * @record
 */
interface Gp3To5MidiChannelInfo {
    program: number;
    volume: number;
    balance: number;
    chorus: number;
    reverb: number;
    phase: number;
    tremolo: number;
}

/**
 * A syllable of a beat text read as lyrics, applied to its beat once the score is finished.
 * @internal
 * @record
 */
interface Gp3To5BeatTextSyllable {
    beat: Beat;
    text: string;
    connector: LyricsConnector;
}

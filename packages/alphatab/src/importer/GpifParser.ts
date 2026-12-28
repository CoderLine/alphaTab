import { GuitarProLyrics } from '@coderline/alphatab/importer/GuitarProLyrics';
import { UnsupportedFormatError } from '@coderline/alphatab/importer/UnsupportedFormatError';
import { Logger } from '@coderline/alphatab/Logger';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import { Automation, AutomationType, SyncPointData } from '@coderline/alphatab/model/Automation';
import { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import { Bar, BarLineStyle, SustainPedalMarker, SustainPedalMarkerType } from '@coderline/alphatab/model/Bar';
import { BarreShape } from '@coderline/alphatab/model/BarreShape';
import { Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import { Chord } from '@coderline/alphatab/model/Chord';
import { Clef } from '@coderline/alphatab/model/Clef';
import { Color } from '@coderline/alphatab/model/Color';
import { CrescendoType } from '@coderline/alphatab/model/CrescendoType';
import { Direction } from '@coderline/alphatab/model/Direction';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { FadeType } from '@coderline/alphatab/model/FadeType';
import { Fermata, FermataType } from '@coderline/alphatab/model/Fermata';
import { FingeringAssigner } from '@coderline/alphatab/model/FingeringAssigner';
import { Fingers } from '@coderline/alphatab/model/Fingers';
import { GolpeType } from '@coderline/alphatab/model/GolpeType';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { InstrumentArticulation, TechniqueSymbolPlacement } from '@coderline/alphatab/model/InstrumentArticulation';
import { KeySignature } from '@coderline/alphatab/model/KeySignature';
import { KeySignatureType } from '@coderline/alphatab/model/KeySignatureType';
import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { BeamingRules, MasterBar } from '@coderline/alphatab/model/MasterBar';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { Note } from '@coderline/alphatab/model/Note';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import { NoteAccidentalMode } from '@coderline/alphatab/model/NoteAccidentalMode';
import { NoteOrnament } from '@coderline/alphatab/model/NoteOrnament';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PickStroke } from '@coderline/alphatab/model/PickStroke';
import { Rasgueado } from '@coderline/alphatab/model/Rasgueado';
import { Score } from '@coderline/alphatab/model/Score';
import { Section } from '@coderline/alphatab/model/Section';
import { SimileMark } from '@coderline/alphatab/model/SimileMark';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { SpelledPitch } from '@coderline/alphatab/model/SpelledPitch';
import type { Staff } from '@coderline/alphatab/model/Staff';
import { Track } from '@coderline/alphatab/model/Track';
import { TremoloPickingEffect } from '@coderline/alphatab/model/TremoloPickingEffect';
import { TripletFeel } from '@coderline/alphatab/model/TripletFeel';
import { Tuning } from '@coderline/alphatab/model/Tuning';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { Voice } from '@coderline/alphatab/model/Voice';
import { WahPedal } from '@coderline/alphatab/model/WahPedal';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import type { Settings } from '@coderline/alphatab/Settings';
import { XmlDocument } from '@coderline/alphatab/xml/XmlDocument';
import type { XmlNode } from '@coderline/alphatab/xml/XmlNode';

/**
 * @internal
 */
class GpifSound {
    public name: string = '';
    public path: string = '';
    public role: string = '';
    public get uniqueId(): string {
        return `${this.path};${this.name};${this.role}`;
    }

    public program: number = 0;
    public bank: number = 0;
}

/**
 * A Sound automation of a track: the sound it plays from a position in a bar on.
 * @internal
 */
class GpifSoundChange {
    public barIndex: number = 0;
    /**
     * The position in quarter notes from the start of the bar.
     */
    public position: number = 0;
    public sound: GpifSound;
    public text: string = '';
    public isVisible: boolean = true;

    public constructor(sound: GpifSound) {
        this.sound = sound;
    }
}

/**
 * A volume or balance change of a track at a position in a bar.
 * @internal
 */
class GpifMixChange {
    public barIndex: number;
    public automation: Automation;

    public constructor(barIndex: number, automation: Automation) {
        this.barIndex = barIndex;
        this.automation = automation;
    }
}

/**
 * The volume and balance changes of a track, each in the order of the file, which is the order they are played.
 * @internal
 */
class GpifMixChanges {
    public volume: GpifMixChange[] = [];
    public balance: GpifMixChange[] = [];
}

/**
 * This class can parse a score.gpif xml file into the model structure
 * @internal
 */
export class GpifParser {
    private static readonly _invalidId: string = '-1';

    /**
     * GPX range: 0-100
     * Internal range: 0 - 60
     */
    private static readonly _bendPointPositionFactor: number = BendPoint.MaxPosition / 100.0;

    /**
     * GPIF: 25 per quarternote
     * Internal Range: 1 per quarter note
     */
    private static readonly _bendPointValueFactor: number = 1 / 25.0;

    /**
     * Positions of the track pan and volume within the RSE channel strip parameters.
     * GPIF range: 0-1
     * Internal range: 0-16
     */
    private static readonly _channelStripPanIndex: number = 11;
    private static readonly _channelStripVolumeIndex: number = 12;
    private static readonly _mixValueRange: number = 16;

    // tests have shown that Guitar Pro seem to always work with 44100hz for the frame offsets,
    // they are NOT using the sample rate of the input file.
    // Downsampling a 44100hz ogg to 8000hz and using it in as audio track resulted in the same frame offset when placing sync points.
    private static readonly _sampleRate = 44100;

    /**
     * The ticks per quarter note of the Guitar Pro timeline, and the ticks the grace notes before a beat share
     * in it right before their beat.
     */
    private static readonly _ticksPerQuarter = 480;
    private static readonly _graceGroupTicks = 15;

    public score!: Score;
    private _backingTrackAssetId: string | undefined;

    private _masterTrackAutomations!: Map<number, Automation[]>;
    private _soundChangesByTrackId!: Map<string, GpifSoundChange[]>;
    private _mixChangesByTrackId!: Map<string, GpifMixChanges>;
    private _sustainPedalsPerTrackIdAndBarIndex!: Map<string, Map<number, SustainPedalMarker[]>>;
    private _tracksMapping!: string[];
    private _tracksById!: Map<string, Track>;
    private _masterBars!: MasterBar[];
    private _barsOfMasterBar!: Array<string[]>;
    // Every reference to an ID is an own element of the model, hence the nodes are kept and read per reference.
    // The readers from the bars down run per reference. They loop by index, as for-of allocates per step until the
    // JIT compiler has optimized the loop.
    private _barNodesById!: Map<string, XmlNode>;
    private _voiceNodesById!: Map<string, XmlNode>;
    private _beatNodesById!: Map<string, XmlNode>;
    private _noteNodesById!: Map<string, XmlNode>;
    private _rhythmNodesById!: Map<string, XmlNode>;
    private _lyricsByTrack!: Map<string, Lyrics[]>;
    private _soundsByTrack!: Map<string, Map<string, GpifSound>>;
    private _hasAnacrusis: boolean = false;
    private _articulationByName!: Map<string, InstrumentArticulation>;
    private _backingTrackPadding: number = 0;

    /** Marks the input as a Guitar Pro 6 file. Also auto-detected from the GPIF header. */
    public isGp6: boolean = false;

    private _doubleBars: Set<MasterBar> = new Set<MasterBar>();
    private _keySignatures: Map<number, [KeySignature, KeySignatureType]> = new Map<
        number,
        [KeySignature, KeySignatureType]
    >();

    public loadAsset?: (fileName: string) => Uint8Array | undefined;

    public parseXml(xml: string, settings: Settings): void {
        this._masterTrackAutomations = new Map<number, Automation[]>();
        this._soundChangesByTrackId = new Map<string, GpifSoundChange[]>();
        this._mixChangesByTrackId = new Map<string, GpifMixChanges>();
        this._sustainPedalsPerTrackIdAndBarIndex = new Map<string, Map<number, SustainPedalMarker[]>>();
        this._tracksMapping = [];
        this._tracksById = new Map<string, Track>();
        this._masterBars = [];
        this._barsOfMasterBar = [];
        this._barNodesById = new Map<string, XmlNode>();
        this._voiceNodesById = new Map<string, XmlNode>();
        this._beatNodesById = new Map<string, XmlNode>();
        this._noteNodesById = new Map<string, XmlNode>();
        this._rhythmNodesById = new Map<string, XmlNode>();
        this._lyricsByTrack = new Map<string, Lyrics[]>();
        this._soundsByTrack = new Map<string, Map<string, GpifSound>>();

        const dom: XmlDocument = new XmlDocument();
        try {
            dom.parse(xml);
        } catch (e) {
            throw new UnsupportedFormatError('Could not parse XML', e as Error);
        }

        this._parseDom(dom);
        this._buildModel();
        // GPIF has no notation visibility, drum tablature is shown only when a PartConfiguration asks for it
        for (const track of this.score.tracks) {
            for (const staff of track.staves) {
                if (staff.isPercussion) {
                    staff.showTablature = false;
                }
            }
        }
        ModelUtils.consolidate(this.score);
        if (this.isGp6) {
            this._assignFingeringForGp6();
        }
        this.score.finish(settings);
        for (const trackId of this._tracksMapping) {
            if (trackId) {
                const track = this._tracksById.get(trackId)!;
                this._applyLyrics(trackId, track);
                this._applySoundChanges(trackId, track);
                if (this._mixChangesByTrackId.has(trackId)) {
                    const mixChanges = this._mixChangesByTrackId.get(trackId)!;
                    this._applyMixChanges(track, mixChanges.volume);
                    this._applyMixChanges(track, mixChanges.balance);
                }
            }
        }
    }

    /**
     * Guitar Pro stores the lyric text of a track and the syllables of the beats as dispatched from it. The
     * syllables of the beats become verses while the score is finished; the text of a verse is kept where it
     * sings the same syllables, and used as it is when the beats have none.
     */
    private _applyLyrics(trackId: string, track: Track): void {
        const texts = this._lyricsByTrack.has(trackId)
            ? GuitarProLyrics.withoutTrailingEmpty(this._lyricsByTrack.get(trackId)!)
            : null;
        if (texts === null) {
            return;
        }
        const staff = track.staves[0];
        const verses = staff.lyrics;
        if (verses === null) {
            staff.lyrics = texts;
            return;
        }
        let rank = 0;
        for (let i = 0; i < verses.length && rank < texts.length; i++) {
            if (verses[i].voice !== 0) {
                continue;
            }
            if (texts[rank].singsSameSyllables(verses[i], staff)) {
                verses[i] = texts[rank];
            }
            rank++;
        }
    }

    private _parseDom(dom: XmlDocument): void {
        const root: XmlNode | null = dom.firstElement;
        // the XML uses IDs for referring elements within the file. Therefore we do the parsing in 2 steps:
        // - at first we read the score, master bars and tracks and index the nodes of the other elements by ID
        // - after that we read the bars with everything below them along the references of the master bars
        if (root && root.localName === 'GPIF') {
            this.score = new Score();
            // parse all children
            for (const n of root.childElements()) {
                switch (n.localName) {
                    case 'GPVersion':
                        if (n.innerText === '6') {
                            this.isGp6 = true;
                        }
                        break;
                    case 'Encoding':
                        if (n.findChildElement('EncodingDescription')?.innerText === 'GP6') {
                            this.isGp6 = true;
                        }
                        break;
                    case 'Score':
                        this._parseScoreNode(n);
                        break;
                    case 'MasterTrack':
                        this._parseMasterTrackNode(n);
                        break;
                    case 'BackingTrack':
                        this._parseBackingTrackNode(n);
                        break;
                    case 'Tracks':
                        this._parseTracksNode(n);
                        break;
                    case 'MasterBars':
                        this._parseMasterBarsNode(n);
                        break;
                    case 'Bars':
                        GpifParser._indexById(n, this._barNodesById);
                        break;
                    case 'Voices':
                        GpifParser._indexById(n, this._voiceNodesById);
                        break;
                    case 'Beats':
                        GpifParser._indexById(n, this._beatNodesById);
                        break;
                    case 'Notes':
                        GpifParser._indexById(n, this._noteNodesById);
                        break;
                    case 'Rhythms':
                        GpifParser._indexById(n, this._rhythmNodesById);
                        break;
                    case 'Assets':
                        this._parseAssets(n);
                        break;
                }
            }
        } else {
            throw new UnsupportedFormatError('Root node of XML was not GPIF');
        }
    }

    private _parseAssets(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'Asset':
                    if (c.getAttribute('id') === this._backingTrackAssetId) {
                        this._parseBackingTrackAsset(c);
                    }
                    break;
            }
        }
    }
    private _parseBackingTrackAsset(element: XmlNode) {
        let embeddedFilePath = '';
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'OriginalFilePath':
                    this.score.backingTrack!.originalFilePath = c.innerText;
                    break;
                case 'EmbeddedFilePath':
                    embeddedFilePath = c.innerText;
                    break;
            }
        }

        const loadAsset = this.loadAsset;
        if (loadAsset) {
            const assetData = loadAsset(embeddedFilePath);
            if (assetData) {
                this.score.backingTrack!.rawAudioFile = assetData;
            } else {
                this.score.backingTrack = undefined;
            }
        }
    }

    //
    // <Score>...</Score>
    //
    private _parseScoreNode(element: XmlNode): void {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'Title':
                    this.score.title = c.innerText;
                    break;
                case 'SubTitle':
                    this.score.subTitle = c.innerText;
                    break;
                case 'Artist':
                    this.score.artist = c.innerText;
                    break;
                case 'Album':
                    this.score.album = c.innerText;
                    break;
                case 'Words':
                    this.score.words = c.innerText;
                    break;
                case 'Music':
                    this.score.music = c.innerText;
                    break;
                case 'WordsAndMusic':
                    const wordsAndMusic: string = c.innerText;
                    if (wordsAndMusic !== '') {
                        if (wordsAndMusic && !this.score.words) {
                            this.score.words = wordsAndMusic;
                        }
                        if (wordsAndMusic && !this.score.music) {
                            this.score.music = wordsAndMusic;
                        }
                    }
                    break;
                case 'Copyright':
                    this.score.copyright = c.innerText;
                    break;
                case 'Tabber':
                    this.score.tab = c.innerText;
                    break;
                case 'Instructions':
                    this.score.instructions = c.innerText;
                    break;
                case 'Notices':
                    this.score.notices = c.innerText;
                    break;
                case 'ScoreSystemsDefaultLayout':
                    this.score.defaultSystemsLayout = GpifParser._parseIntSafe(c.innerText, 4);
                    break;
                case 'ScoreSystemsLayout':
                    this.score.systemsLayout = GpifParser._splitSafe(c.innerText).map(i =>
                        GpifParser._parseIntSafe(i, 4)
                    );
                    break;
            }
        }
    }

    private static _parseIntSafe(text: string | undefined, fallback: number) {
        if (!text) {
            return fallback;
        }

        const i = Number.parseInt(text, 10);
        if (!Number.isNaN(i)) {
            return i;
        }
        return fallback;
    }

    private static _parseFloatSafe(text: string | undefined, fallback: number) {
        if (!text) {
            return fallback;
        }

        const i = Number.parseFloat(text);
        if (!Number.isNaN(i)) {
            return i;
        }
        return fallback;
    }

    private static _splitSafe(text: string | undefined, separator: string = ' '): string[] {
        if (!text) {
            return [];
        }

        const parts: string[] = [];
        const rawParts = text.split(separator);
        for (let i = 0; i < rawParts.length; i++) {
            const trimmed = rawParts[i].trim();
            if (trimmed.length > 0) {
                parts.push(trimmed);
            }
        }
        return parts;
    }

    //
    // <BackingTrack>...</BackingTrack>
    //
    private _parseBackingTrackNode(node: XmlNode): void {
        const backingTrack = new BackingTrack();
        let enabled = false;
        let source = '';
        let assetId = '';
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Enabled':
                    enabled = c.innerText === 'true';
                    break;
                case 'Source':
                    source = c.innerText;
                    break;
                case 'AssetId':
                    assetId = c.innerText;
                    break;
                case 'FramePadding':
                    this._backingTrackPadding =
                        (GpifParser._parseIntSafe(c.innerText, 0) / GpifParser._sampleRate) * 1000;
                    break;
            }
        }

        // only local (contained backing tracks are supported)
        // remote / youtube links seem to come in future releases according to the gpif tags.
        if (enabled && source === 'Local') {
            this.score.backingTrack = backingTrack;
            this._backingTrackAssetId = assetId; // when the Asset tag is parsed this ID is used to load the raw data
        }
    }

    //
    // <MasterTrack>...</MasterTrack>
    //
    private _parseMasterTrackNode(node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Automations':
                    this._parseAutomations(c, this._masterTrackAutomations, null, null, null, null);
                    break;
                case 'Tracks':
                    this._tracksMapping = GpifParser._splitSafe(c.innerText);
                    break;
                case 'Anacrusis':
                    this._hasAnacrusis = true;
                    break;
            }
        }
    }

    private _parseAutomations(
        node: XmlNode,
        automations: Map<number, Automation[]>,
        sounds: Map<string, GpifSound> | null,
        soundChanges: GpifSoundChange[] | null,
        sustainPedals: Map<number, SustainPedalMarker[]> | null,
        mixChanges: GpifMixChanges | null
    ): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Automation':
                    this._parseAutomation(c, automations, sounds, soundChanges, sustainPedals, mixChanges);
                    break;
            }
        }
    }

    private _parseAutomation(
        node: XmlNode,
        automations: Map<number, Automation[]>,
        sounds: Map<string, GpifSound> | null,
        soundChanges: GpifSoundChange[] | null,
        sustainPedals: Map<number, SustainPedalMarker[]> | null,
        mixChanges: GpifMixChanges | null
    ): void {
        let type: string | null = null;
        let isLinear: boolean = false;
        let barIndex: number = -1;
        let ratioPosition: number = 0;
        let numberValue: number = 0;
        let textValue: string | null = null;
        let reference: number = 0;
        let text: string | null = null;
        let syncPointValue: SyncPointData | undefined = undefined;
        let isVisible = true;

        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Type':
                    type = c.innerText;
                    break;
                case 'Linear':
                    isLinear = c.innerText.toLowerCase() === 'true';
                    break;
                case 'Bar':
                    barIndex = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'Position':
                    ratioPosition = GpifParser._parseFloatSafe(c.innerText, 0);
                    break;
                case 'Value':
                    if (c.isCData) {
                        textValue = c.innerText;
                    } else if (c.firstElement && type === 'SyncPoint') {
                        syncPointValue = new SyncPointData();
                        for (const vc of c.childElements()) {
                            switch (vc.localName) {
                                case 'BarIndex':
                                    barIndex = GpifParser._parseIntSafe(vc.innerText, 0);
                                    break;
                                case 'BarOccurrence':
                                    syncPointValue.barOccurence = GpifParser._parseIntSafe(vc.innerText, 0);
                                    break;
                                case 'FrameOffset':
                                    const frameOffset = GpifParser._parseFloatSafe(vc.innerText, 0);
                                    syncPointValue.millisecondOffset = (frameOffset / GpifParser._sampleRate) * 1000;
                                    break;
                            }
                        }
                    } else {
                        const parts: string[] = GpifParser._splitSafe(c.innerText);
                        // Issue 391: Some GPX files might have
                        // single floating point value.
                        if (parts.length === 1) {
                            numberValue = GpifParser._parseFloatSafe(parts[0], 0);
                            reference = 1;
                        } else {
                            numberValue = GpifParser._parseFloatSafe(parts[0], 0);
                            reference = GpifParser._parseIntSafe(parts[1], 0);
                        }
                    }
                    break;
                case 'Text':
                    text = c.innerText;
                    break;
                case 'Visible':
                    isVisible = c.innerText.toLowerCase() === 'true';
                    break;
            }
        }
        if (!type) {
            return;
        }
        const newAutomations: Automation[] = [];
        switch (type) {
            case 'Tempo':
                newAutomations.push(
                    Automation.buildTempoAutomation(isLinear, ratioPosition, numberValue, reference, isVisible)
                );
                break;
            case 'SyncPoint':
                const syncPoint = new Automation();
                syncPoint.type = AutomationType.SyncPoint;
                syncPoint.isLinear = isLinear;
                syncPoint.ratioPosition = ratioPosition;
                syncPoint.syncPointValue = syncPointValue;
                syncPoint.isVisible = isVisible;
                newAutomations.push(syncPoint);
                break;
            case 'Sound':
                // the value names the sound as path;name;role, the position is in quarter notes
                if (textValue && sounds && soundChanges && sounds.has(textValue) && barIndex >= 0) {
                    const soundChange = new GpifSoundChange(sounds.get(textValue)!);
                    soundChange.barIndex = barIndex;
                    soundChange.position = ratioPosition;
                    soundChange.isVisible = isVisible;
                    if (text) {
                        soundChange.text = text;
                    }
                    soundChanges.push(soundChange);
                }
                break;
            case 'DSPParam_11':
            case 'DSPParam_12':
                if (mixChanges && barIndex >= 0) {
                    const mixChange = new Automation();
                    mixChange.isLinear = isLinear;
                    mixChange.ratioPosition = ratioPosition;
                    mixChange.value = numberValue * GpifParser._mixValueRange;
                    if (type === 'DSPParam_11') {
                        mixChange.type = AutomationType.Balance;
                        mixChanges.balance.push(new GpifMixChange(barIndex, mixChange));
                    } else {
                        mixChange.type = AutomationType.Volume;
                        mixChanges.volume.push(new GpifMixChange(barIndex, mixChange));
                    }
                }
                break;
            case 'SustainPedal':
                // we expect sustain pedals only on track automations
                if (sustainPedals) {
                    let v: SustainPedalMarker[];
                    if (sustainPedals.has(barIndex)) {
                        v = sustainPedals.get(barIndex)!;
                    } else {
                        v = [];
                        sustainPedals.set(barIndex, v);
                    }

                    const sustain = new SustainPedalMarker();
                    sustain.ratioPosition = ratioPosition;
                    switch (reference) {
                        case 1:
                            sustain.pedalType = SustainPedalMarkerType.Down;
                            break;
                        case 3:
                            sustain.pedalType = SustainPedalMarkerType.Up;
                            break;
                    }

                    v.push(sustain);
                }

                break;
        }
        if (newAutomations.length) {
            if (text) {
                for (const a of newAutomations) {
                    a.text = text;
                }
            }

            if (barIndex >= 0) {
                if (!automations.has(barIndex)) {
                    automations.set(barIndex, []);
                }
                for (const a of newAutomations) {
                    automations.get(barIndex)!.push(a);
                }
            }
        }
    }

    //
    // <Tracks>...</Tracks>
    //
    private _parseTracksNode(node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Track':
                    this._parseTrack(c);
                    break;
            }
        }
    }

    private _parseTrack(node: XmlNode): void {
        this._articulationByName = new Map<string, InstrumentArticulation>();

        const track: Track = new Track();
        track.ensureStaveCount(1);
        const trackId: string = node.getAttribute('id');

        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Name':
                    track.name = c.innerText;
                    break;
                case 'Color':
                    const parts: string[] = GpifParser._splitSafe(c.innerText);
                    if (parts.length >= 3) {
                        const r: number = GpifParser._parseIntSafe(parts[0], 0);
                        const g: number = GpifParser._parseIntSafe(parts[1], 0);
                        const b: number = GpifParser._parseIntSafe(parts[2], 0);
                        track.color = new Color(r, g, b, 0xff);
                    }
                    break;
                case 'Instrument':
                    const instrumentName: string = c.getAttribute('ref');
                    if (instrumentName.endsWith('-gs') || instrumentName.endsWith('GrandStaff')) {
                        track.ensureStaveCount(2);
                        track.staves[1].showStandardNotation = true;
                    }
                    break;
                case 'InstrumentSet':
                    this._parseInstrumentSet(track, c);
                    break;
                case 'NotationPatch':
                    this._parseNotationPatch(track, c);
                    break;
                case 'ShortName':
                    track.shortName = c.innerText;
                    break;
                case 'SystemsDefautLayout': // not a typo by alphaTab, this is a typo in the GPIF files.
                    track.defaultSystemsLayout = GpifParser._parseIntSafe(c.innerText, 4);
                    break;
                case 'SystemsLayout':
                    track.systemsLayout = GpifParser._splitSafe(c.innerText).map(i => GpifParser._parseIntSafe(i, 4));
                    break;
                case 'Lyrics':
                    this._parseLyrics(trackId, c);
                    break;
                case 'Properties':
                    this._parseTrackProperties(track, c);
                    break;
                case 'GeneralMidi':
                case 'MidiConnection':
                case 'MIDISettings':
                    this._parseGeneralMidi(track, c);
                    break;
                case 'Sounds':
                    this._parseSounds(trackId, track, c);
                    break;
                case 'PlaybackState':
                    const state: string = c.innerText;
                    track.playbackInfo.isSolo = state === 'Solo';
                    track.playbackInfo.isMute = state === 'Mute';
                    break;
                case 'PartSounding':
                    this._parsePartSounding(trackId, track, c);
                    break;
                case 'Staves':
                    this._parseStaves(track, c);
                    break;
                case 'Transpose':
                    this._parseTranspose(trackId, track, c);
                    break;
                case 'RSE':
                    this._parseRSE(trackId, track, c);
                    break;
                case 'Automations':
                    this._parseTrackAutomations(trackId, track, c);
                    break;
            }
        }
        this._tracksById.set(trackId, track);
    }

    private _parseTrackAutomations(trackId: string, track: Track, c: XmlNode) {
        const soundChanges: GpifSoundChange[] = [];
        this._soundChangesByTrackId.set(trackId, soundChanges);

        const sustainPedals = new Map<number, SustainPedalMarker[]>();
        this._sustainPedalsPerTrackIdAndBarIndex.set(trackId, sustainPedals);

        const sounds = this._soundsByTrack.has(trackId) ? this._soundsByTrack.get(trackId)! : null;
        this._parseAutomations(c, new Map<number, Automation[]>(), sounds, soundChanges, sustainPedals, null);

        // Guitar Pro starts a track with the sound of its automation at the start of the first bar,
        // which is not necessarily the first sound of the list.
        let startIndex = -1;
        for (let i = 0; i < soundChanges.length; i++) {
            const change = soundChanges[i];
            if (
                change.barIndex === 0 &&
                change.position <= 0 &&
                (startIndex === -1 || change.position < soundChanges[startIndex].position)
            ) {
                startIndex = i;
            }
        }
        if (startIndex >= 0) {
            const start = soundChanges[startIndex];
            track.playbackInfo.program = start.sound.program;
            track.playbackInfo.bank = start.sound.bank;
            soundChanges.splice(startIndex, 1);
        }
    }

    /**
     * Adds the sound changes of a track as instrument automations to the beats at their positions, with a bank
     * automation where the bank differs from the one in effect. Needs the finished score for the beat positions.
     */
    private _applySoundChanges(trackId: string, track: Track): void {
        // the program of a drum sound is no drum kit in Guitar Pro: kits have 0, single percussion
        // instruments the key of their General MIDI percussion sound
        const isPercussion = track.isPercussion;
        if (isPercussion) {
            track.playbackInfo.program = 0;
        }
        if (!this._soundChangesByTrackId.has(trackId)) {
            return;
        }
        const changes = this._soundChangesByTrackId.get(trackId)!.slice();
        changes.sort((a, b) => (a.barIndex !== b.barIndex ? a.barIndex - b.barIndex : a.position - b.position));
        let bank = track.playbackInfo.bank;
        for (const change of changes) {
            const beat = GpifParser._changeBeat(track, change.barIndex, change.position * MidiUtils.QuarterTime);
            if (!beat) {
                continue;
            }
            const ratioPosition = beat.playbackStart / beat.voice.bar.masterBar.calculateDuration(false);

            if (change.sound.bank !== bank) {
                bank = change.sound.bank;
                const bankChange = new Automation();
                bankChange.type = AutomationType.Bank;
                bankChange.value = bank;
                bankChange.ratioPosition = ratioPosition;
                bankChange.isVisible = change.isVisible;
                bankChange.text = change.text;
                beat.automations.push(bankChange);
            }

            const programChange = Automation.buildInstrumentAutomation(
                false,
                ratioPosition,
                isPercussion ? 0 : change.sound.program
            );
            programChange.isVisible = change.isVisible;
            programChange.text = change.text;
            beat.automations.push(programChange);
        }
    }

    /**
     * Adds the volume or the balance changes of a track to the beats at their positions. Guitar Pro ignores a single
     * change; of several, one at the start of the first bar is the starting value.
     */
    private _applyMixChanges(track: Track, changes: GpifMixChange[]): void {
        if (changes.length < 2) {
            return;
        }
        let previousBeat: Beat | null = null;
        for (const change of changes) {
            if (change.barIndex >= this.score.masterBars.length) {
                break;
            }
            const automation = change.automation;
            if (change.barIndex === 0 && automation.ratioPosition <= 0) {
                if (automation.type === AutomationType.Volume) {
                    track.playbackInfo.volume = automation.value;
                } else {
                    track.playbackInfo.balance = automation.value;
                }
                if (!automation.isLinear) {
                    continue;
                }
            }

            const barDuration = this.score.masterBars[change.barIndex].calculateDuration(false);
            const beat = GpifParser._changeBeat(track, change.barIndex, automation.ratioPosition * barDuration);
            if (!beat) {
                break;
            }
            if (beat === previousBeat) {
                // no beat starts between the two changes: only the later one is heard
                beat.automations.pop();
            }
            automation.ratioPosition = beat.playbackStart / beat.voice.bar.masterBar.calculateDuration(false);
            beat.automations.push(automation);
            previousBeat = beat;
        }
    }

    /**
     * The first beat played at or after the given tick of a bar, on any staff and voice of the track: a change at this
     * position is heard from it on. Null if no beat follows. A position before a beat with grace notes before the beat
     * belongs to the last of these grace notes whose position (see {@link graceSoundChangePosition}) is at or before
     * it, else to the first one.
     */
    private static _changeBeat(track: Track, barIndex: number, tick: number): Beat | null {
        if (track.staves.length === 0 || barIndex >= track.staves[0].bars.length) {
            return null;
        }
        // Guitar Pro writes positions with 6 significant digits
        tick = Math.round(tick);
        let atOrAfter: Beat | null = null;
        for (const staff of track.staves) {
            for (const voice of staff.bars[barIndex].voices) {
                if (voice.isEmpty) {
                    continue;
                }
                for (const beat of voice.beats) {
                    if (
                        beat.graceType === GraceType.None &&
                        beat.playbackStart >= tick &&
                        (!atOrAfter || beat.playbackStart < atOrAfter.playbackStart)
                    ) {
                        atOrAfter = beat;
                    }
                }
            }
        }

        if (!atOrAfter) {
            // an empty bar has only the beat at its start
            return tick <= 0
                ? track.staves[0].bars[barIndex].voices[0].beats[0]
                : GpifParser._changeBeat(track, barIndex + 1, 0);
        }

        if (atOrAfter.playbackStart > tick && atOrAfter.graceGroup && atOrAfter.graceGroup.beats.length > 0) {
            const graces = atOrAfter.graceGroup.beats;
            const beatPosition = atOrAfter.playbackStart / MidiUtils.QuarterTime;
            // whole ticks compare the positions exactly
            const ticks = Math.round((tick / MidiUtils.QuarterTime) * GpifParser._ticksPerQuarter);
            let grace = graces[0];
            for (let i = 1; i < graces.length; i++) {
                const graceTicks = Math.round(
                    GpifParser.graceSoundChangePosition(beatPosition, i, graces.length) * GpifParser._ticksPerQuarter
                );
                if (graceTicks <= ticks) {
                    grace = graces[i];
                }
            }
            return grace;
        }
        return atOrAfter;
    }

    /**
     * The position Guitar Pro gives a sound change on a grace note before a beat, in quarter notes from the bar
     * start: the grace notes of a group share the 15 ticks (of 480 per quarter) before their beat evenly.
     * @param beatPosition The position of the beat the grace notes are played before.
     * @param graceIndex The index of the grace note in its group.
     * @param graceCount The number of grace notes in the group.
     */
    public static graceSoundChangePosition(beatPosition: number, graceIndex: number, graceCount: number): number {
        const offset = Math.floor((graceIndex * GpifParser._graceGroupTicks) / graceCount) - GpifParser._graceGroupTicks;
        return beatPosition + offset / GpifParser._ticksPerQuarter;
    }

    private _parseNotationPatch(track: Track, node: XmlNode) {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'LineCount':
                    const lineCount = GpifParser._parseIntSafe(c.innerText, 5);
                    for (const staff of track.staves) {
                        staff.standardNotationLineCount = lineCount;
                    }
                    break;
                case 'Elements':
                    this._parseElements(track, c, false);
                    break;
            }
        }
    }

    private _parseInstrumentSet(track: Track, node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Type':
                    if (c.innerText === 'drumKit') {
                        for (const staff of track.staves) {
                            staff.isPercussion = true;
                        }
                    }
                    break;
                case 'Elements':
                    this._parseElements(track, c, true);
                    break;
                case 'LineCount':
                    const lineCount = GpifParser._parseIntSafe(c.innerText, 5);
                    for (const staff of track.staves) {
                        staff.standardNotationLineCount = lineCount;
                    }
                    break;
            }
        }
    }
    private _parseElements(track: Track, node: XmlNode, isInstrumentSet: boolean) {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Element':
                    this._parseElement(track, c, isInstrumentSet);
                    break;
            }
        }
    }

    private _parseElement(track: Track, node: XmlNode, isInstrumentSet: boolean) {
        const name = node.findChildElement('Name')?.innerText ?? '';

        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Name':
                case 'Articulations':
                    this._parseArticulations(track, c, isInstrumentSet, name);
                    break;
            }
        }
    }
    private _parseArticulations(track: Track, node: XmlNode, isInstrumentSet: boolean, elementName: string) {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Articulation':
                    this._parseArticulation(track, c, isInstrumentSet, elementName);
                    break;
            }
        }
    }

    private _parseArticulation(track: Track, node: XmlNode, isInstrumentSet: boolean, elementName: string) {
        const articulation = new InstrumentArticulation();
        articulation.outputMidiNumber = -1;
        // NOTE: in the past we used the type here, but it is not unique enough. e.g. there are multiple kinds of "ride" ('Ride' vs 'Ride Cymbal 2')
        // we have to use the name as element identifier
        // using a wrong type leads to wrong "NotationPatch" updates
        articulation.elementType = elementName;
        let name = '';
        for (const c of node.childElements()) {
            const txt = c.innerText;
            switch (c.localName) {
                case 'Name':
                    name = c.innerText;
                    articulation.name = name;
                    break;
                case 'InputMidiNumbers':
                    articulation.id = GpifParser._parseIntSafe(txt.split(' ')[0], 0);
                    break;
                case 'OutputMidiNumber':
                    articulation.outputMidiNumber = GpifParser._parseIntSafe(txt, 0);
                    break;
                case 'TechniqueSymbol':
                    articulation.techniqueSymbol = GpifParser.parseTechniqueSymbol(txt);
                    break;
                case 'TechniquePlacement':
                    articulation.techniqueSymbolPlacement = GpifParser.parseTechniqueSymbolPlacement(txt);
                    break;
                case 'Noteheads':
                    const noteHeadsTxt = GpifParser._splitSafe(txt);
                    if (noteHeadsTxt.length >= 1) {
                        articulation.noteHeadDefault = GpifParser.parseNoteHead(noteHeadsTxt[0]);
                    }
                    if (noteHeadsTxt.length >= 2) {
                        articulation.noteHeadHalf = GpifParser.parseNoteHead(noteHeadsTxt[1]);
                    }
                    if (noteHeadsTxt.length >= 3) {
                        articulation.noteHeadWhole = GpifParser.parseNoteHead(noteHeadsTxt[2]);
                    }

                    if (articulation.noteHeadHalf === MusicFontSymbol.None) {
                        articulation.noteHeadHalf = articulation.noteHeadDefault;
                    }

                    if (articulation.noteHeadWhole === MusicFontSymbol.None) {
                        articulation.noteHeadWhole = articulation.noteHeadDefault;
                    }

                    break;
                case 'StaffLine':
                    articulation.staffLine = GpifParser._parseIntSafe(txt, 0);
                    break;
            }
        }

        const fullName = `${elementName}.${name}`;
        if (isInstrumentSet) {
            track.percussionArticulations.push(articulation);
            this._articulationByName.set(fullName, articulation);
        } else if (this._articulationByName.has(fullName)) {
            // notation patch
            this._articulationByName.get(fullName)!.staffLine = articulation.staffLine;
        }
    }

    /**
     * @internal
     */
    public static parseTechniqueSymbol(txt: string): MusicFontSymbol {
        switch (txt) {
            case 'pictEdgeOfCymbal':
                return MusicFontSymbol.PictEdgeOfCymbal;
            case 'articStaccatoAbove':
                return MusicFontSymbol.ArticStaccatoAbove;
            case 'noteheadParenthesis':
                return MusicFontSymbol.NoteheadParenthesis;
            case 'stringsUpBow':
                return MusicFontSymbol.StringsUpBow;
            case 'stringsDownBow':
                return MusicFontSymbol.StringsDownBow;
            case 'guitarGolpe':
                return MusicFontSymbol.GuitarGolpe;
            default:
                return MusicFontSymbol.None;
        }
    }

    /**
     * @internal
     */
    public static parseTechniqueSymbolPlacement(txt: string): TechniqueSymbolPlacement {
        switch (txt) {
            case 'outside':
                return TechniqueSymbolPlacement.Outside;
            case 'inside':
                return TechniqueSymbolPlacement.Inside;
            case 'above':
                return TechniqueSymbolPlacement.Above;
            case 'below':
                return TechniqueSymbolPlacement.Below;
            default:
                return TechniqueSymbolPlacement.Outside;
        }
    }

    /**
     * @internal
     */
    public static parseNoteHead(txt: string): MusicFontSymbol {
        switch (txt) {
            case 'noteheadDoubleWholeSquare':
                return MusicFontSymbol.NoteheadDoubleWholeSquare;
            case 'noteheadDoubleWhole':
                return MusicFontSymbol.NoteheadDoubleWhole;
            case 'noteheadWhole':
                return MusicFontSymbol.NoteheadWhole;
            case 'noteheadHalf':
                return MusicFontSymbol.NoteheadHalf;
            case 'noteheadBlack':
                return MusicFontSymbol.NoteheadBlack;
            case 'noteheadNull':
                return MusicFontSymbol.NoteheadNull;
            case 'noteheadXOrnate':
                return MusicFontSymbol.NoteheadXOrnate;
            case 'noteheadTriangleUpWhole':
                return MusicFontSymbol.NoteheadTriangleUpWhole;
            case 'noteheadTriangleUpHalf':
                return MusicFontSymbol.NoteheadTriangleUpHalf;
            case 'noteheadTriangleUpBlack':
                return MusicFontSymbol.NoteheadTriangleUpBlack;
            case 'noteheadDiamondBlackWide':
                return MusicFontSymbol.NoteheadDiamondBlackWide;
            case 'noteheadDiamondWhite':
                return MusicFontSymbol.NoteheadDiamondWhite;
            case 'noteheadDiamondWhiteWide':
                return MusicFontSymbol.NoteheadDiamondWhiteWide;
            case 'noteheadCircleX':
                return MusicFontSymbol.NoteheadCircleX;
            case 'noteheadXWhole':
                return MusicFontSymbol.NoteheadXWhole;
            case 'noteheadXHalf':
                return MusicFontSymbol.NoteheadXHalf;
            case 'noteheadXBlack':
                return MusicFontSymbol.NoteheadXBlack;
            case 'noteheadParenthesis':
                return MusicFontSymbol.NoteheadParenthesis;
            case 'noteheadSlashedBlack2':
                return MusicFontSymbol.NoteheadSlashedBlack2;
            case 'noteheadCircleSlash':
                return MusicFontSymbol.NoteheadCircleSlash;
            case 'noteheadHeavyX':
                return MusicFontSymbol.NoteheadHeavyX;
            case 'noteheadHeavyXHat':
                return MusicFontSymbol.NoteheadHeavyXHat;
            default:
                Logger.warning('GPIF', 'Unknown notehead symbol', txt);
                return MusicFontSymbol.None;
        }
    }

    private _parseStaves(track: Track, node: XmlNode): void {
        let staffIndex: number = 0;
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Staff':
                    track.ensureStaveCount(staffIndex + 1);
                    const staff: Staff = track.staves[staffIndex];
                    this._parseStaff(staff, c);
                    staffIndex++;
                    break;
            }
        }
    }

    private _parseStaff(staff: Staff, node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Properties':
                    this._parseStaffProperties(staff, c);
                    break;
            }
        }
    }

    private _parseStaffProperties(staff: Staff, node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Property':
                    this._parseStaffProperty(staff, c);
                    break;
            }
        }
    }

    private _parseStaffProperty(staff: Staff, node: XmlNode): void {
        const propertyName: string = node.getAttribute('name');
        switch (propertyName) {
            case 'Tuning':
                const staffPitches = GpifParser._parseTuningPitches(node);
                if (staffPitches !== null) {
                    staff.stringTuning.pitches = staffPitches;
                }
                const label = node.findChildElement('Label');
                if (label !== null) {
                    staff.stringTuning.name = label.innerText;
                }
                break;
            case 'DiagramCollection':
            case 'ChordCollection':
                this._parseDiagramCollectionForStaff(staff, node);
                break;
            case 'CapoFret':
                const capo: number = GpifParser._parseIntSafe(node.findChildElement('Fret')?.innerText, 0);
                staff.capo = capo;
                break;
        }
    }

    private _parseLyrics(trackId: string, node: XmlNode): void {
        const tracks: Lyrics[] = [];
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Line':
                    tracks.push(this._parseLyricsLine(c));
                    break;
            }
        }
        this._lyricsByTrack.set(trackId, tracks);
    }

    private _parseLyricsLine(node: XmlNode): Lyrics {
        const lyrics: Lyrics = new Lyrics();
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Offset':
                    lyrics.startBar = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'Text':
                    lyrics.text = GuitarProLyrics.toLyricSyntax(c.innerText);
                    break;
            }
        }
        return lyrics;
    }

    private _parseDiagramCollectionForTrack(track: Track, node: XmlNode): void {
        const items = node.findChildElement('Items');
        if (items) {
            for (const c of items.childElements()) {
                switch (c.localName) {
                    case 'Item':
                        this._parseDiagramItemForTrack(track, c);
                        break;
                }
            }
        }
    }

    private _parseDiagramCollectionForStaff(staff: Staff, node: XmlNode): void {
        const items = node.findChildElement('Items');
        if (items) {
            for (const c of items.childElements()) {
                switch (c.localName) {
                    case 'Item':
                        this._parseDiagramItemForStaff(staff, c);
                        break;
                }
            }
        }
    }

    private _parseDiagramItemForTrack(track: Track, node: XmlNode): void {
        const chord: Chord = new Chord();
        const chordId: string = node.getAttribute('id');
        for (const staff of track.staves) {
            staff.addChord(chordId, chord);
        }
        this._parseDiagramItemForChord(chord, node);
    }

    private _parseDiagramItemForStaff(staff: Staff, node: XmlNode): void {
        const chord: Chord = new Chord();
        const chordId: string = node.getAttribute('id');
        staff.addChord(chordId, chord);
        this._parseDiagramItemForChord(chord, node);
    }

    private _parseDiagramItemForChord(chord: Chord, node: XmlNode): void {
        chord.name = node.getAttribute('name');

        const diagram = node.findChildElement('Diagram');
        if (!diagram) {
            chord.showDiagram = false;
            chord.showFingering = false;
            return;
        }
        const stringCount: number = GpifParser._parseIntSafe(diagram.getAttribute('stringCount'), 6);
        const baseFret: number = GpifParser._parseIntSafe(diagram.getAttribute('baseFret'), 0);
        chord.firstFret = baseFret + 1;
        for (let i = 0; i < stringCount; i++) {
            chord.strings.push(-1);
        }
        for (const c of diagram.childElements()) {
            switch (c.localName) {
                case 'Fret':
                    const guitarString: number = GpifParser._parseIntSafe(c.getAttribute('string'), 0);
                    chord.strings[stringCount - guitarString - 1] =
                        baseFret + GpifParser._parseIntSafe(c.getAttribute('fret'), 0);
                    break;
                case 'Fingering':
                    const existingFingers: Map<Fingers, boolean> = new Map<Fingers, boolean>();
                    for (const p of c.childElements()) {
                        switch (p.localName) {
                            case 'Position':
                                let finger: Fingers = Fingers.Unknown;
                                const fret: number = baseFret + GpifParser._parseIntSafe(p.getAttribute('fret'), 0);
                                switch (p.getAttribute('finger')) {
                                    case 'Index':
                                        finger = Fingers.IndexFinger;
                                        break;
                                    case 'Middle':
                                        finger = Fingers.MiddleFinger;
                                        break;
                                    case 'Rank':
                                        finger = Fingers.AnnularFinger;
                                        break;
                                    case 'Pinky':
                                        finger = Fingers.LittleFinger;
                                        break;
                                    case 'Thumb':
                                        finger = Fingers.Thumb;
                                        break;
                                    case 'None':
                                        break;
                                }
                                if (finger !== Fingers.Unknown) {
                                    if (existingFingers.has(finger)) {
                                        chord.barreFrets.push(fret);
                                    } else {
                                        existingFingers.set(finger, true);
                                    }
                                }
                                break;
                        }
                    }
                    break;
                case 'Property':
                    switch (c.getAttribute('name')) {
                        case 'ShowName':
                            chord.showName = c.getAttribute('value') === 'true';
                            break;
                        case 'ShowDiagram':
                            chord.showDiagram = c.getAttribute('value') === 'true';
                            break;
                        case 'ShowFingering':
                            chord.showFingering = c.getAttribute('value') === 'true';
                            break;
                    }
                    break;
            }
        }
    }

    private _parseTrackProperties(track: Track, node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Property':
                    this._parseTrackProperty(track, c);
                    break;
            }
        }
    }

    /**
     * Parses the strings of a tuning property, they are spelled with sharps unless the tuning is marked as flat.
     * @returns The pitches of the strings or null if the property has no pitches.
     */
    private static _parseTuningPitches(node: XmlNode): SpelledPitch[] | null {
        let values: number[] | null = null;
        let preferFlat = false;
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Pitches':
                    const tuningParts: string[] = GpifParser._splitSafe(c.innerText);
                    values = new Array<number>(tuningParts.length);
                    for (let i = 0; i < values.length; i++) {
                        values[values.length - 1 - i] = GpifParser._parseIntSafe(tuningParts[i], 0);
                    }
                    break;
                case 'Flat':
                    preferFlat = true;
                    break;
            }
        }
        return values === null ? null : values.map(v => SpelledPitch.fromValue(v, preferFlat));
    }

    private _parseTrackProperty(track: Track, node: XmlNode): void {
        const propertyName: string = node.getAttribute('name');
        switch (propertyName) {
            case 'Tuning':
                const trackPitches = GpifParser._parseTuningPitches(node) ?? [];
                for (const staff of track.staves) {
                    staff.stringTuning.pitches = trackPitches.slice();
                }
                break;
            case 'DiagramCollection':
            case 'ChordCollection':
                this._parseDiagramCollectionForTrack(track, node);
                break;
            case 'CapoFret':
                const capo: number = GpifParser._parseIntSafe(node.findChildElement('Fret')?.innerText, 0);
                for (const staff of track.staves) {
                    staff.capo = capo;
                }
                break;
        }
    }

    private _parseGeneralMidi(track: Track, node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Program':
                    track.playbackInfo.program = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'Port':
                    track.playbackInfo.port = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'PrimaryChannel':
                    track.playbackInfo.primaryChannel = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'SecondaryChannel':
                    track.playbackInfo.secondaryChannel = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
            }
        }
        const isPercussion: boolean = node.getAttribute('table') === 'Percussion';
        if (isPercussion) {
            for (const staff of track.staves) {
                staff.isPercussion = true;
            }
        }
    }

    private _parseSounds(trackId: string, track: Track, node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Sound':
                    this._parseSound(trackId, track, c);
                    break;
            }
        }
    }

    private _parseSound(trackId: string, track: Track, node: XmlNode): void {
        const sound = new GpifSound();
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Name':
                    sound.name = c.innerText;
                    break;
                case 'Path':
                    sound.path = c.innerText;
                    break;
                case 'Role':
                    sound.role = c.innerText;
                    break;
                case 'MIDI':
                    this._parseSoundMidi(sound, c);
                    break;
            }
        }

        if (!this._soundsByTrack.has(trackId)) {
            this._soundsByTrack.set(trackId, new Map<string, GpifSound>());

            // apply first sound
            track.playbackInfo.program = sound.program;
            track.playbackInfo.bank = sound.bank;
        }

        this._soundsByTrack.get(trackId)!.set(sound.uniqueId, sound);
    }

    private _parseSoundMidi(sound: GpifSound, node: XmlNode): void {
        let bankMsb = 0;
        let bankLsb = 0;
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Program':
                    sound.program = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'MSB': // coarse
                    bankMsb = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'LSB': // Fine
                    bankLsb = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
            }
        }

        sound.bank = ((bankMsb & 0x7f) << 7) | bankLsb;
    }

    private _parsePartSounding(trackId: string, track: Track, node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'TranspositionPitch':
                    for (const staff of track.staves) {
                        staff.displayTranspositionPitch = GpifParser._parseIntSafe(c.innerText, 0);
                    }
                    break;
                case 'NominalKey':
                    const transposeIndex = Math.max(0, Tuning.noteNames.indexOf(c.innerText));
                    this._transposeKeySignaturePerTrack.set(trackId, transposeIndex);
                    break;
            }
        }
    }

    private _transposeKeySignaturePerTrack: Map<string, number> = new Map<string, number>();

    private _parseTranspose(trackId: string, track: Track, node: XmlNode): void {
        let octave: number = 0;
        let chromatic: number = 0;
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Chromatic':
                    chromatic = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'Octave':
                    octave = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
            }
        }

        const pitch = octave * 12 + chromatic;
        for (const staff of track.staves) {
            staff.displayTranspositionPitch = pitch;
        }

        // the chromatic transpose also causes an alternative key signature to be adjusted
        // In Guitar Pro this feature is hidden in the track properties (more -> Transposition tonality -> 'C played as:' ).
        const transposeIndex = ModelUtils.flooredDivision(pitch, 12);
        this._transposeKeySignaturePerTrack.set(trackId, transposeIndex);
    }

    private _parseRSE(trackId: string, track: Track, node: XmlNode): void {
        const channelStrip = node.findChildElement('ChannelStrip');
        const automations = channelStrip?.findChildElement('Automations');
        if (automations) {
            const mixChanges = new GpifMixChanges();
            this._mixChangesByTrackId.set(trackId, mixChanges);
            this._parseAutomations(automations, new Map<number, Automation[]>(), null, null, null, mixChanges);
        }

        const mixer = channelStrip?.findChildElement('Parameters');
        if (!mixer) {
            return;
        }

        const values = GpifParser._splitSafe(mixer.innerText);
        if (values.length > GpifParser._channelStripPanIndex) {
            track.playbackInfo.balance = GpifParser._parseChannelStripValue(
                values,
                GpifParser._channelStripPanIndex,
                0.5
            );
            track.playbackInfo.volume = GpifParser._parseChannelStripValue(
                values,
                GpifParser._channelStripVolumeIndex,
                0.9
            );
        }
    }

    private static _parseChannelStripValue(values: string[], index: number, fallback: number): number {
        const normalized = index < values.length ? GpifParser._parseFloatSafe(values[index], fallback) : fallback;
        return normalized * GpifParser._mixValueRange;
    }

    //
    // <MasterBars>...</MasterBars>
    //
    private _parseMasterBarsNode(node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'MasterBar':
                    this._parseMasterBar(c);
                    break;
            }
        }
    }

    private _parseMasterBar(node: XmlNode): void {
        const masterBar: MasterBar = new MasterBar();
        if (this._masterBars.length === 0 && this._hasAnacrusis) {
            masterBar.isAnacrusis = true;
        }
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Time':
                    const timeParts: string[] = c.innerText.split('/');
                    masterBar.timeSignatureNumerator = GpifParser._parseIntSafe(timeParts[0], 4);
                    masterBar.timeSignatureDenominator = GpifParser._parseIntSafe(timeParts[1], 4);
                    break;
                case 'FreeTime':
                    masterBar.isFreeTime = true;
                    break;
                case 'DoubleBar':
                    masterBar.isDoubleBar = true;
                    this._doubleBars.add(masterBar);
                    break;
                case 'Section':
                    masterBar.section = new Section();
                    masterBar.section.marker = c.findChildElement('Letter')?.innerText ?? '';
                    masterBar.section.text = c.findChildElement('Text')?.innerText ?? '';
                    break;
                case 'Repeat':
                    if (c.getAttribute('start').toLowerCase() === 'true') {
                        masterBar.isRepeatStart = true;
                    }
                    if (c.getAttribute('end').toLowerCase() === 'true' && c.getAttribute('count')) {
                        masterBar.repeatCount = GpifParser._parseIntSafe(c.getAttribute('count'), 1);
                    }
                    break;
                case 'AlternateEndings':
                    const alternateEndings: string[] = GpifParser._splitSafe(c.innerText);
                    let i: number = 0;
                    for (let k = 0; k < alternateEndings.length; k++) {
                        i = i | (1 << (-1 + GpifParser._parseIntSafe(alternateEndings[k], 0)));
                    }
                    masterBar.alternateEndings = i;
                    break;
                case 'Bars':
                    this._barsOfMasterBar.push(GpifParser._splitSafe(c.innerText));
                    break;
                case 'TripletFeel':
                    switch (c.innerText) {
                        case 'NoTripletFeel':
                            masterBar.tripletFeel = TripletFeel.NoTripletFeel;
                            break;
                        case 'Triplet8th':
                            masterBar.tripletFeel = TripletFeel.Triplet8th;
                            break;
                        case 'Triplet16th':
                            masterBar.tripletFeel = TripletFeel.Triplet16th;
                            break;
                        case 'Dotted8th':
                            masterBar.tripletFeel = TripletFeel.Dotted8th;
                            break;
                        case 'Dotted16th':
                            masterBar.tripletFeel = TripletFeel.Dotted16th;
                            break;
                        case 'Scottish8th':
                            masterBar.tripletFeel = TripletFeel.Scottish8th;
                            break;
                        case 'Scottish16th':
                            masterBar.tripletFeel = TripletFeel.Scottish16th;
                            break;
                    }
                    break;
                case 'Key':
                    const keySignature = GpifParser._parseIntSafe(
                        c.findChildElement('AccidentalCount')?.innerText,
                        0
                    ) as KeySignature;
                    const mode = c.findChildElement('Mode');
                    let keySignatureType = KeySignatureType.Major;
                    if (mode) {
                        switch (mode.innerText.toLowerCase()) {
                            case 'major':
                                keySignatureType = KeySignatureType.Major;
                                break;
                            case 'minor':
                                keySignatureType = KeySignatureType.Minor;
                                break;
                        }
                    }

                    this._keySignatures.set(this._masterBars.length, [keySignature, keySignatureType]);
                    break;
                case 'Fermatas':
                    this._parseFermatas(masterBar, c);
                    break;
                case 'XProperties':
                    this._parseMasterBarXProperties(masterBar, c);
                    break;
                case 'Directions':
                    this._parseDirections(masterBar, c);
                    break;
            }
        }
        this._masterBars.push(masterBar);
    }

    private _parseDirections(masterBar: MasterBar, node: XmlNode) {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Target':
                    switch (c.innerText) {
                        case 'Coda':
                            masterBar.addDirection(Direction.TargetCoda);
                            break;
                        case 'DoubleCoda':
                            masterBar.addDirection(Direction.TargetDoubleCoda);
                            break;
                        case 'Segno':
                            masterBar.addDirection(Direction.TargetSegno);
                            break;
                        case 'SegnoSegno':
                            masterBar.addDirection(Direction.TargetSegnoSegno);
                            break;
                        case 'Fine':
                            masterBar.addDirection(Direction.TargetFine);
                            break;
                    }
                    break;
                case 'Jump':
                    switch (c.innerText) {
                        case 'DaCapo':
                            masterBar.addDirection(Direction.JumpDaCapo);
                            break;
                        case 'DaCapoAlCoda':
                            masterBar.addDirection(Direction.JumpDaCapoAlCoda);
                            break;
                        case 'DaCapoAlDoubleCoda':
                            masterBar.addDirection(Direction.JumpDaCapoAlDoubleCoda);
                            break;
                        case 'DaCapoAlFine':
                            masterBar.addDirection(Direction.JumpDaCapoAlFine);
                            break;

                        // Note: no typo on our side, GPIF has wrongly "DaSegno" instead of "DalSegno"
                        case 'DaSegno':
                            masterBar.addDirection(Direction.JumpDalSegno);
                            break;
                        case 'DaSegnoAlCoda':
                            masterBar.addDirection(Direction.JumpDalSegnoAlCoda);
                            break;
                        case 'DaSegnoAlDoubleCoda':
                            masterBar.addDirection(Direction.JumpDalSegnoAlDoubleCoda);
                            break;
                        case 'DaSegnoAlFine':
                            masterBar.addDirection(Direction.JumpDalSegnoAlFine);
                            break;

                        case 'DaSegnoSegno':
                            masterBar.addDirection(Direction.JumpDalSegnoSegno);
                            break;
                        case 'DaSegnoSegnoAlCoda':
                            masterBar.addDirection(Direction.JumpDalSegnoSegnoAlCoda);
                            break;
                        case 'DaSegnoSegnoAlDoubleCoda':
                            masterBar.addDirection(Direction.JumpDalSegnoSegnoAlDoubleCoda);
                            break;
                        case 'DaSegnoSegnoAlFine':
                            masterBar.addDirection(Direction.JumpDalSegnoSegnoAlFine);
                            break;

                        case 'DaCoda':
                            masterBar.addDirection(Direction.JumpDaCoda);
                            break;
                        case 'DaDoubleCoda':
                            masterBar.addDirection(Direction.JumpDaDoubleCoda);
                            break;
                    }
                    break;
            }
        }
    }

    private _parseFermatas(masterBar: MasterBar, node: XmlNode): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Fermata':
                    this._parseFermata(masterBar, c);
                    break;
            }
        }
    }

    private _parseFermata(masterBar: MasterBar, node: XmlNode): void {
        let offset: number = 0;
        const fermata: Fermata = new Fermata();
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Type':
                    switch (c.innerText) {
                        case 'Short':
                            fermata.type = FermataType.Short;
                            break;
                        case 'Medium':
                            fermata.type = FermataType.Medium;
                            break;
                        case 'Long':
                            fermata.type = FermataType.Long;
                            break;
                    }
                    break;
                case 'Length':
                    fermata.length = GpifParser._parseFloatSafe(c.innerText, 0);
                    break;
                case 'Offset':
                    const parts: string[] = c.innerText.split('/');
                    if (parts.length === 2) {
                        const numerator: number = GpifParser._parseIntSafe(parts[0], 4);
                        const denominator: number = GpifParser._parseIntSafe(parts[1], 4);
                        offset = ((numerator / denominator) * MidiUtils.QuarterTime) | 0;
                    }
                    break;
            }
        }
        masterBar.addFermata(offset, fermata);
    }

    private static _indexById(node: XmlNode, nodesById: Map<string, XmlNode>): void {
        const elements = node.childElements();
        for (let i = 0; i < elements.length; i++) {
            const c = elements[i];
            nodesById.set(c.getAttribute('id'), c);
        }
    }

    //
    // <Bar>...</Bar>
    //
    private _parseBar(node: XmlNode, staff: Staff): Bar {
        const bar: Bar = new Bar();
        staff.addBar(bar);
        const elements = node.childElements();
        for (let i = 0; i < elements.length; i++) {
            const c = elements[i];
            switch (c.localName) {
                case 'Voices':
                    this._parseVoices(c, bar, staff);
                    break;
                case 'Clef':
                    switch (c.innerText) {
                        case 'P':
                        case 'Neutral':
                            bar.clef = Clef.Neutral;
                            break;
                        case 'G2':
                            bar.clef = Clef.G2;
                            break;
                        case 'F4':
                            bar.clef = Clef.F4;
                            break;
                        case 'C4':
                            bar.clef = Clef.C4;
                            break;
                        case 'C3':
                            bar.clef = Clef.C3;
                            break;
                    }
                    break;
                case 'Ottavia':
                    switch (c.innerText) {
                        case '8va':
                            bar.clefOttava = Ottavia._8va;
                            break;
                        case '15ma':
                            bar.clefOttava = Ottavia._15ma;
                            break;
                        case '8vb':
                            bar.clefOttava = Ottavia._8vb;
                            break;
                        case '15mb':
                            bar.clefOttava = Ottavia._15mb;
                            break;
                    }
                    break;
                case 'SimileMark':
                    switch (c.innerText) {
                        case 'Simple':
                            bar.simileMark = SimileMark.Simple;
                            break;
                        case 'FirstOfDouble':
                            bar.simileMark = SimileMark.FirstOfDouble;
                            break;
                        case 'SecondOfDouble':
                            bar.simileMark = SimileMark.SecondOfDouble;
                            break;
                    }
                    break;
                case 'XProperties':
                    this._parseBarXProperties(c, bar);
                    break;
            }
        }
        return bar;
    }

    private _parseVoices(node: XmlNode, bar: Bar, staff: Staff): void {
        const voiceIds = GpifParser._splitSafe(node.innerText);
        for (let i = 0; i < voiceIds.length; i++) {
            if (voiceIds[i] !== GpifParser._invalidId) {
                while (bar.voices.length < i) {
                    bar.addVoice(new Voice());
                }
                this._parseVoice(this._voiceNodesById.get(voiceIds[i])!, bar, staff);
            }
        }
    }

    //
    // <Voice>...</Voice>
    //
    private _parseVoice(node: XmlNode, bar: Bar, staff: Staff): void {
        const voice: Voice = new Voice();
        bar.addVoice(voice);
        const elements = node.childElements();
        for (let i = 0; i < elements.length; i++) {
            const c = elements[i];
            switch (c.localName) {
                case 'Beats':
                    const beatIds = GpifParser._splitSafe(c.innerText);
                    for (let j = 0; j < beatIds.length; j++) {
                        if (beatIds[j] !== GpifParser._invalidId) {
                            this._parseBeat(this._beatNodesById.get(beatIds[j])!, voice, staff);
                        }
                    }
                    break;
            }
        }
    }

    //
    // <Beat>...</Beat>
    //
    private _parseBeat(node: XmlNode, voice: Voice, staff: Staff): void {
        const beat: Beat = new Beat();
        const elements = node.childElements();
        for (let i = 0; i < elements.length; i++) {
            const c = elements[i];
            switch (c.localName) {
                case 'Notes':
                    const noteIds = GpifParser._splitSafe(c.innerText);
                    for (let j = 0; j < noteIds.length; j++) {
                        if (noteIds[j] !== GpifParser._invalidId) {
                            this._parseNote(this._noteNodesById.get(noteIds[j])!, beat, staff);
                        }
                    }
                    break;
                case 'Rhythm':
                    this._parseRhythm(this._rhythmNodesById.get(c.getAttribute('ref'))!, beat);
                    break;
                case 'Fadding':
                    switch (c.innerText) {
                        case 'FadeIn':
                            beat.fade = FadeType.FadeIn;
                            break;
                        case 'FadeOut':
                            beat.fade = FadeType.FadeOut;
                            break;
                        case 'VolumeSwell':
                            beat.fade = FadeType.VolumeSwell;
                            break;
                    }
                    break;
                case 'Tremolo':
                    const tremolo = new TremoloPickingEffect();
                    beat.tremoloPicking = tremolo;
                    switch (c.innerText) {
                        case '1/2':
                            tremolo.marks = 1;
                            break;
                        case '1/4':
                            tremolo.marks = 2;
                            break;
                        case '1/8':
                            tremolo.marks = 3;
                            break;
                    }
                    break;
                case 'Chord':
                    beat.chordId = c.innerText;
                    break;
                case 'Hairpin':
                    switch (c.innerText) {
                        case 'Crescendo':
                            beat.crescendo = CrescendoType.Crescendo;
                            break;
                        case 'Decrescendo':
                            beat.crescendo = CrescendoType.Decrescendo;
                            break;
                    }
                    break;
                case 'Arpeggio':
                    if (c.innerText === 'Up') {
                        beat.brushType = BrushType.ArpeggioUp;
                    } else {
                        beat.brushType = BrushType.ArpeggioDown;
                    }
                    break;
                case 'Properties':
                    this._parseBeatProperties(c, beat);
                    break;
                case 'XProperties':
                    this._parseBeatXProperties(c, beat);
                    break;
                case 'FreeText':
                    beat.text = c.innerText;
                    break;
                case 'TransposedPitchStemOrientation':
                    switch (c.innerText) {
                        case 'Upward':
                            beat.preferredBeamDirection = BeamDirection.Up;
                            break;
                        case 'Downward':
                            beat.preferredBeamDirection = BeamDirection.Down;
                            break;
                    }
                    break;
                case 'Dynamic':
                    switch (c.innerText) {
                        case 'PPP':
                            beat.dynamics = DynamicValue.PPP;
                            break;
                        case 'PP':
                            beat.dynamics = DynamicValue.PP;
                            break;
                        case 'P':
                            beat.dynamics = DynamicValue.P;
                            break;
                        case 'MP':
                            beat.dynamics = DynamicValue.MP;
                            break;
                        case 'MF':
                            beat.dynamics = DynamicValue.MF;
                            break;
                        case 'F':
                            beat.dynamics = DynamicValue.F;
                            break;
                        case 'FF':
                            beat.dynamics = DynamicValue.FF;
                            break;
                        case 'FFF':
                            beat.dynamics = DynamicValue.FFF;
                            break;
                    }
                    break;
                case 'GraceNotes':
                    switch (c.innerText) {
                        case 'OnBeat':
                            beat.graceType = GraceType.OnBeat;
                            break;
                        case 'BeforeBeat':
                            beat.graceType = GraceType.BeforeBeat;
                            beat.graceSlash = true;
                            break;
                    }
                    break;
                case 'Legato':
                    if (c.getAttribute('origin') === 'true') {
                        beat.isLegatoOrigin = true;
                    }
                    break;
                case 'Whammy':
                    const whammyOrigin: BendPoint = new BendPoint(0, 0);
                    whammyOrigin.value = this._toBendValue(
                        GpifParser._parseFloatSafe(c.getAttribute('originValue'), 0)
                    );
                    whammyOrigin.offset = this._toBendOffset(
                        GpifParser._parseFloatSafe(c.getAttribute('originOffset'), 0)
                    );
                    beat.addWhammyBarPoint(whammyOrigin);
                    const whammyMiddle1: BendPoint = new BendPoint(0, 0);
                    whammyMiddle1.value = this._toBendMiddleValue(
                        GpifParser._parseFloatSafe(c.getAttribute('middleValue'), 0),
                        whammyOrigin
                    );
                    whammyMiddle1.offset = this._toBendOffset(
                        GpifParser._parseFloatSafe(c.getAttribute('middleOffset1'), 0)
                    );
                    beat.addWhammyBarPoint(whammyMiddle1);
                    const whammyMiddle2: BendPoint = new BendPoint(0, 0);
                    whammyMiddle2.value = this._toBendMiddleValue(
                        GpifParser._parseFloatSafe(c.getAttribute('middleValue'), 0),
                        whammyOrigin
                    );
                    whammyMiddle2.offset = this._toBendOffset(
                        GpifParser._parseFloatSafe(c.getAttribute('middleOffset2'), 0)
                    );
                    beat.addWhammyBarPoint(whammyMiddle2);
                    const whammyDestination: BendPoint = new BendPoint(0, 0);
                    whammyDestination.value = this._toBendValue(
                        GpifParser._parseFloatSafe(c.getAttribute('destinationValue'), 0)
                    );
                    whammyDestination.offset = this._toBendOffset(
                        GpifParser._parseFloatSafe(c.getAttribute('destinationOffset'), 0)
                    );
                    beat.addWhammyBarPoint(whammyDestination);
                    break;
                case 'Ottavia':
                    switch (c.innerText) {
                        case '8va':
                            beat.ottava = Ottavia._8va;
                            break;
                        case '8vb':
                            beat.ottava = Ottavia._8vb;
                            break;
                        case '15ma':
                            beat.ottava = Ottavia._15ma;
                            break;
                        case '15mb':
                            beat.ottava = Ottavia._15mb;
                            break;
                    }
                    break;
                case 'Lyrics':
                    beat.pendingLyrics = this._parseBeatLyrics(c);
                    break;
                case 'Slashed':
                    beat.slashed = true;
                    break;
                case 'DeadSlapped':
                    beat.deadSlapped = true;
                    break;
                case 'Golpe':
                    switch (c.innerText) {
                        case 'Finger':
                            beat.golpe = GolpeType.Finger;
                            break;
                        case 'Thumb':
                            beat.golpe = GolpeType.Thumb;
                            break;
                    }
                    break;
                case 'Wah':
                    switch (c.innerText) {
                        case 'Open':
                            beat.wahPedal = WahPedal.Open;
                            break;
                        case 'Closed':
                            beat.wahPedal = WahPedal.Closed;
                            break;
                    }
                    break;
                case 'UserTransposedPitchStemOrientation':
                    switch (c.innerText) {
                        case 'Downward':
                            beat.preferredBeamDirection = BeamDirection.Down;
                            break;
                        case 'Upward':
                            beat.preferredBeamDirection = BeamDirection.Up;
                            break;
                    }
                    break;
                case 'Timer':
                    beat.showTimer = true;
                    beat.timer = GpifParser._parseIntSafe(c.innerText, -1);
                    if (beat.timer < 0) {
                        beat.timer = null;
                    }
                    break;
            }
        }
        if (staff.isPercussion) {
            GpifParser._fitPercussionStrings(beat, staff.tuning.length);
        }
        voice.addBeat(beat);
        if (beat.graceType !== GraceType.None) {
            // the rhythm of a grace beat is the playback time of its group, Guitar Pro draws the values by the number
            beat.dots = 0;
            voice.setDefaultGraceDurations();
        }
    }

    private _parseBeatLyrics(node: XmlNode): string[] {
        const lines: string[] = [];

        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'Line':
                    lines.push(GuitarProLyrics.toLyricSyntax(c.innerText));
                    break;
            }
        }

        return lines;
    }

    private _parseBeatXProperties(node: XmlNode, beat: Beat): void {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'XProperty':
                    const id: string = c.getAttribute('id');
                    let value: number = 0;
                    switch (id) {
                        case '1124204546':
                            value = GpifParser._parseIntSafe(c.findChildElement('Int')?.innerText, 0);
                            switch (value) {
                                case 1:
                                    beat.beamingMode = BeatBeamingMode.ForceMergeWithNext;
                                    break;
                                case 2:
                                    beat.beamingMode = BeatBeamingMode.ForceSplitToNext;
                                    break;
                            }
                            break;
                        case '1124204552':
                            value = GpifParser._parseIntSafe(c.findChildElement('Int')?.innerText, 0);
                            switch (value) {
                                case 1:
                                    if (beat.beamingMode !== BeatBeamingMode.ForceSplitToNext) {
                                        beat.beamingMode = BeatBeamingMode.ForceSplitOnSecondaryToNext;
                                    }
                                    break;
                            }
                            break;
                        case '1124204545':
                            value = GpifParser._parseIntSafe(c.findChildElement('Int')?.innerText, 0);
                            beat.invertBeamDirection = value === 1;
                            break;
                        case '687935489':
                            value = GpifParser._parseIntSafe(c.findChildElement('Int')?.innerText, 0);
                            beat.brushDuration = value;
                            break;
                    }
                    break;
            }
        }
    }

    /**
     * Guitar Pro has a slider for the trill speed and stores any length between the note values, often one or two
     * ticks off. The closest note value is used.
     */
    private static _parseTrillSpeed(xProperties: XmlNode | null): Duration {
        // the length of one trill note, with 480 ticks per quarter note
        let ticks = 0;
        if (xProperties) {
            for (const c of xProperties.childElements()) {
                if (c.getAttribute('id') === '688062467') {
                    ticks = GpifParser._parseIntSafe(c.findChildElement('Int')?.innerText, 0);
                }
            }
        }
        if (ticks <= 0) {
            return Duration.Sixteenth;
        }
        let speed = Duration.Half as number;
        while (speed < (Duration.SixtyFourth as number) && speed * ticks * Math.SQRT2 < 480 * 4) {
            speed *= 2;
        }
        return speed as Duration;
    }

    private _parseBarXProperties(node: XmlNode, bar: Bar) {
        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'XProperty':
                    const id: string = c.getAttribute('id');
                    switch (id) {
                        case '1124139520':
                            const childNode = c.findChildElement('Double') ?? c.findChildElement('Float');
                            bar.displayScale = GpifParser._parseFloatSafe(childNode?.innerText, 1);
                            break;
                    }
                    break;
            }
        }
    }

    private _parseMasterBarXProperties(masterBar: MasterBar, node: XmlNode) {
        let beamingRuleDuration: number = Number.NaN;
        let beamingRuleGroups: number[] | undefined = undefined;

        for (const c of node.childElements()) {
            switch (c.localName) {
                case 'XProperty':
                    const id: string = c.getAttribute('id');
                    switch (id) {
                        case '1124073984':
                            masterBar.displayScale = GpifParser._parseFloatSafe(
                                c.findChildElement('Double')?.innerText,
                                1
                            );
                            break;
                        case '1124139010':
                            beamingRuleDuration = GpifParser._parseIntSafe(
                                c.findChildElement('Int')?.innerText,
                                Number.NaN
                            );
                            break;
                        default:
                            const idNumeric = GpifParser._parseIntSafe(id, 0);
                            if (idNumeric >= 1124139264 && idNumeric <= 1124139295) {
                                const groupIndex = idNumeric - 1124139264;
                                const groupSize = GpifParser._parseIntSafe(
                                    c.findChildElement('Int')?.innerText,
                                    Number.NaN
                                );

                                if (beamingRuleGroups === undefined) {
                                    beamingRuleGroups = [];
                                }
                                while (beamingRuleGroups.length < groupIndex + 1) {
                                    beamingRuleGroups.push(0);
                                }
                                beamingRuleGroups[groupIndex] = groupSize;
                            }
                            break;
                    }
                    break;
            }
        }

        if (!Number.isNaN(beamingRuleDuration) && beamingRuleGroups) {
            const rules = new BeamingRules();
            rules.groups.set(beamingRuleDuration as Duration, beamingRuleGroups);
            masterBar.beamingRules = rules;
        }
    }

    private _parseBeatProperties(node: XmlNode, beat: Beat): void {
        let isWhammy: boolean = false;
        let whammyOrigin: BendPoint | null = null;
        let whammyMiddleValue: number | null = null;
        let whammyMiddleOffset1: number | null = null;
        let whammyMiddleOffset2: number | null = null;
        let whammyDestination: BendPoint | null = null;
        const elements = node.childElements();
        for (let i = 0; i < elements.length; i++) {
            const c = elements[i];
            switch (c.localName) {
                case 'Property':
                    const name: string = c.getAttribute('name');
                    switch (name) {
                        case 'Brush':
                            if (c.findChildElement('Direction')?.innerText === 'Up') {
                                beat.brushType = BrushType.BrushUp;
                            } else {
                                beat.brushType = BrushType.BrushDown;
                            }
                            break;
                        case 'PickStroke':
                            if (c.findChildElement('Direction')?.innerText === 'Up') {
                                beat.pickStroke = PickStroke.Up;
                            } else {
                                beat.pickStroke = PickStroke.Down;
                            }
                            break;
                        case 'Slapped':
                            if (c.findChildElement('Enable')) {
                                beat.slap = true;
                            }
                            break;
                        case 'Popped':
                            if (c.findChildElement('Enable')) {
                                beat.pop = true;
                            }
                            break;
                        case 'VibratoWTremBar':
                            switch (c.findChildElement('Strength')?.innerText) {
                                case 'Wide':
                                    beat.vibrato = VibratoType.Wide;
                                    break;
                                case 'Slight':
                                    beat.vibrato = VibratoType.Slight;
                                    break;
                            }
                            break;
                        case 'WhammyBar':
                            isWhammy = true;
                            break;
                        case 'WhammyBarExtend':
                            // not clear what this is used for
                            break;
                        case 'WhammyBarOriginValue':
                            if (!whammyOrigin) {
                                whammyOrigin = new BendPoint(0, 0);
                            }
                            whammyOrigin.value = this._toBendValue(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'WhammyBarOriginOffset':
                            if (!whammyOrigin) {
                                whammyOrigin = new BendPoint(0, 0);
                            }
                            whammyOrigin.offset = this._toBendOffset(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'WhammyBarMiddleValue':
                            whammyMiddleValue = GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0);
                            break;
                        case 'WhammyBarMiddleOffset1':
                            whammyMiddleOffset1 = this._toBendOffset(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'WhammyBarMiddleOffset2':
                            whammyMiddleOffset2 = this._toBendOffset(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'WhammyBarDestinationValue':
                            if (!whammyDestination) {
                                whammyDestination = new BendPoint(BendPoint.MaxPosition, 0);
                            }
                            whammyDestination.value = this._toBendValue(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'WhammyBarDestinationOffset':
                            if (!whammyDestination) {
                                whammyDestination = new BendPoint(0, 0);
                            }
                            whammyDestination.offset = this._toBendOffset(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'BarreFret':
                            beat.barreFret = GpifParser._parseIntSafe(c.findChildElement('Fret')?.innerText, 0);
                            break;
                        case 'BarreString':
                            switch (c.findChildElement('String')?.innerText) {
                                case '0':
                                    beat.barreShape = BarreShape.Full;
                                    break;
                                case '1':
                                    beat.barreShape = BarreShape.Half;
                                    break;
                            }
                            break;
                        case 'Rasgueado':
                            switch (c.findChildElement('Rasgueado')?.innerText) {
                                case 'ii_1':
                                    beat.rasgueado = Rasgueado.Ii;
                                    break;
                                case 'mi_1':
                                    beat.rasgueado = Rasgueado.Mi;
                                    break;
                                case 'mii_1':
                                    beat.rasgueado = Rasgueado.MiiTriplet;
                                    break;
                                case 'mii_2':
                                    beat.rasgueado = Rasgueado.MiiAnapaest;
                                    break;
                                case 'pmp_1':
                                    beat.rasgueado = Rasgueado.PmpTriplet;
                                    break;
                                case 'pmp_2':
                                    beat.rasgueado = Rasgueado.PmpAnapaest;
                                    break;
                                case 'pei_1':
                                    beat.rasgueado = Rasgueado.PeiTriplet;
                                    break;
                                case 'pei_2':
                                    beat.rasgueado = Rasgueado.PeiAnapaest;
                                    break;
                                case 'pai_1':
                                    beat.rasgueado = Rasgueado.PaiTriplet;
                                    break;
                                case 'pai_2':
                                    beat.rasgueado = Rasgueado.PaiAnapaest;
                                    break;
                                case 'ami_1':
                                    beat.rasgueado = Rasgueado.AmiTriplet;
                                    break;
                                case 'ami_2':
                                    beat.rasgueado = Rasgueado.AmiAnapaest;
                                    break;
                                case 'ppp_1':
                                    beat.rasgueado = Rasgueado.Ppp;
                                    break;
                                case 'amii_1':
                                    beat.rasgueado = Rasgueado.Amii;
                                    break;
                                case 'amip_1':
                                    beat.rasgueado = Rasgueado.Amip;
                                    break;
                                case 'eami_1':
                                    beat.rasgueado = Rasgueado.Eami;
                                    break;
                                case 'eamii_1':
                                    beat.rasgueado = Rasgueado.Eamii;
                                    break;
                                case 'peami_1':
                                    beat.rasgueado = Rasgueado.Peami;
                                    break;
                            }
                            break;
                    }
                    break;
            }
        }
        if (isWhammy) {
            if (!whammyOrigin) {
                whammyOrigin = new BendPoint(0, 0);
            }
            if (!whammyDestination) {
                whammyDestination = new BendPoint(BendPoint.MaxPosition, 0);
            }
            beat.addWhammyBarPoint(whammyOrigin);
            if (whammyMiddleValue !== null) {
                const middle = this._toBendMiddleValue(whammyMiddleValue, whammyOrigin);
                if (whammyMiddleOffset1) {
                    beat.addWhammyBarPoint(new BendPoint(whammyMiddleOffset1, middle));
                }
                if (whammyMiddleOffset2) {
                    beat.addWhammyBarPoint(new BendPoint(whammyMiddleOffset2, middle));
                }
                if (!whammyMiddleOffset1 && !whammyMiddleOffset2) {
                    beat.addWhammyBarPoint(new BendPoint((BendPoint.MaxPosition / 2) | 0, middle));
                }
            }
            beat.addWhammyBarPoint(whammyDestination);
        }
    }

    //
    // <Note>...</Note>
    //
    private _parseNote(node: XmlNode, beat: Beat, staff: Staff): void {
        const note: Note = new Note();
        const elements = node.childElements();
        for (let i = 0; i < elements.length; i++) {
            const c = elements[i];
            switch (c.localName) {
                case 'Properties':
                    this._parseNoteProperties(c, note, beat);
                    break;
                case 'Velocity': {
                    // a MIDI velocity is a whole number, other values say nothing about the volume
                    const velocity = c.innerText.includes('.') ? -1 : GpifParser._parseIntSafe(c.innerText, -1);
                    if (velocity >= 0 && velocity <= 127) {
                        note.playbackVelocity = velocity;
                    }
                    break;
                }
                case 'RelativeVelocity': {
                    const gain = GpifParser._parseFloatSafe(c.innerText, 0);
                    if (Number.isFinite(gain)) {
                        note.playbackVelocityGain = gain;
                    }
                    break;
                }
                case 'Offset': {
                    // GP8 shifts both ends of a note and uses 480 ticks per quarter note.
                    const offset = (GpifParser._parseIntSafe(c.innerText, 0) * MidiUtils.QuarterTime) / 480;
                    note.playbackStartOffset = offset;
                    note.playbackEndOffset = offset;
                    break;
                }
                case 'Duration': {
                    const ratio = GpifParser._parseFloatSafe(c.innerText, 1);
                    if (Number.isFinite(ratio) && ratio > 0) {
                        note.durationPercent = ratio;
                    }
                    break;
                }
                case 'AntiAccent':
                    if (c.innerText.toLowerCase() === 'normal') {
                        note.isGhost = true;
                    }
                    break;
                case 'LetRing':
                    note.isLetRing = true;
                    break;
                case 'Trill':
                    note.trillValue = GpifParser._parseIntSafe(c.innerText, -1);
                    note.trillSpeed = GpifParser._parseTrillSpeed(node.findChildElement('XProperties'));
                    break;
                case 'Accent':
                    const accentFlags: number = GpifParser._parseIntSafe(c.innerText, 0);
                    if ((accentFlags & 0x01) !== 0) {
                        note.staccato = StaccatoType.Staccato;
                    }
                    if ((accentFlags & 0x02) !== 0) {
                        note.staccato = StaccatoType.Staccatissimo;
                    }
                    if ((accentFlags & 0x04) !== 0) {
                        note.accentuated = AccentuationType.Heavy;
                    }
                    if ((accentFlags & 0x08) !== 0) {
                        note.accentuated = AccentuationType.Normal;
                    }
                    if ((accentFlags & 0x10) !== 0) {
                        note.accentuated = AccentuationType.Tenuto;
                    }
                    break;
                case 'Tie':
                    if (c.getAttribute('destination').toLowerCase() === 'true') {
                        note.isTieDestination = true;
                    }
                    break;
                case 'Vibrato':
                    switch (c.innerText) {
                        case 'Slight':
                            note.vibrato = VibratoType.Slight;
                            break;
                        case 'Wide':
                            note.vibrato = VibratoType.Wide;
                            break;
                    }
                    break;
                case 'LeftFingering':
                    switch (c.innerText) {
                        case 'P':
                            note.leftHandFinger = Fingers.Thumb;
                            break;
                        case 'I':
                            note.leftHandFinger = Fingers.IndexFinger;
                            break;
                        case 'M':
                            note.leftHandFinger = Fingers.MiddleFinger;
                            break;
                        case 'A':
                            note.leftHandFinger = Fingers.AnnularFinger;
                            break;
                        case 'C':
                            note.leftHandFinger = Fingers.LittleFinger;
                            break;
                    }
                    break;
                case 'RightFingering':
                    switch (c.innerText) {
                        case 'P':
                            note.rightHandFinger = Fingers.Thumb;
                            break;
                        case 'I':
                            note.rightHandFinger = Fingers.IndexFinger;
                            break;
                        case 'M':
                            note.rightHandFinger = Fingers.MiddleFinger;
                            break;
                        case 'A':
                            note.rightHandFinger = Fingers.AnnularFinger;
                            break;
                        case 'C':
                            note.rightHandFinger = Fingers.LittleFinger;
                            break;
                    }
                    break;
                case 'InstrumentArticulation':
                    note.percussionArticulation = GpifParser._parseIntSafe(c.innerText, 0);
                    break;
                case 'Ornament':
                    switch (c.innerText) {
                        case 'Turn':
                            note.ornament = NoteOrnament.Turn;
                            break;
                        case 'InvertedTurn':
                            note.ornament = NoteOrnament.InvertedTurn;
                            break;
                        case 'UpperMordent':
                            note.ornament = NoteOrnament.UpperMordent;
                            break;
                        case 'LowerMordent':
                            note.ornament = NoteOrnament.LowerMordent;
                            break;
                    }
                    break;
            }
        }
        if (staff.isPercussion) {
            note.fret = Number.NaN;
        } else {
            note.percussionArticulation = Number.NaN;
        }
        beat.addNote(note);
        // Normalise `percussionArticulation` to the track-local index.
        if (staff.isPercussion && note.percussionArticulation >= 0) {
            const trackArticulations = staff.track.percussionArticulations;
            let known: InstrumentArticulation | null = null;
            if (note.percussionArticulation < trackArticulations.length) {
                known = trackArticulations[note.percussionArticulation];
            } else {
                known = PercussionMapper.getArticulationById(note.percussionArticulation);
            }
            if (known !== null) {
                note.percussionArticulation = staff.track.getOrRegisterPercussionArticulation(known);
            }
        }
    }

    private _parseNoteProperties(node: XmlNode, note: Note, beat: Beat): void {
        let isBended: boolean = false;
        let bendOrigin: BendPoint | null = null;
        let bendMiddleValue: number | null = null;
        let bendMiddleOffset1: number | null = null;
        let bendMiddleOffset2: number | null = null;
        let bendDestination: BendPoint | null = null;

        // GP6 had percussion as element+variation
        let element: number = -1;
        let variation: number = -1;
        let hasTransposedPitch = false;
        const elements = node.childElements();
        for (let i = 0; i < elements.length; i++) {
            const c = elements[i];
            switch (c.localName) {
                case 'Property':
                    const name: string = c.getAttribute('name');
                    switch (name) {
                        case 'ShowStringNumber':
                            if (c.findChildElement('Enable')) {
                                note.showStringNumber = true;
                            }
                            break;
                        case 'String':
                            note.string = GpifParser._parseIntSafe(c.findChildElement('String')?.innerText, 0) + 1;
                            break;
                        case 'Fret':
                            note.fret = GpifParser._parseIntSafe(c.findChildElement('Fret')?.innerText, 0);
                            break;
                        case 'Element':
                            element = GpifParser._parseIntSafe(c.findChildElement('Element')?.innerText, 0);
                            break;
                        case 'Variation':
                            variation = GpifParser._parseIntSafe(c.findChildElement('Variation')?.innerText, 0);
                            break;
                        case 'Tapped':
                            beat.tap = true;
                            break;
                        case 'HarmonicType':
                            const htype = c.findChildElement('HType');
                            if (htype) {
                                switch (htype.innerText.toLowerCase()) {
                                    case 'noharmonic':
                                        note.harmonicType = HarmonicType.None;
                                        break;
                                    case 'natural':
                                        note.harmonicType = HarmonicType.Natural;
                                        break;
                                    case 'artificial':
                                        note.harmonicType = HarmonicType.Artificial;
                                        break;
                                    case 'pinch':
                                        note.harmonicType = HarmonicType.Pinch;
                                        break;
                                    case 'tap':
                                        note.harmonicType = HarmonicType.Tap;
                                        break;
                                    case 'semi':
                                        note.harmonicType = HarmonicType.Semi;
                                        break;
                                    case 'feedback':
                                        note.harmonicType = HarmonicType.Feedback;
                                        break;
                                }
                            }
                            break;
                        case 'HarmonicFret':
                            const hfret = c.findChildElement('HFret');
                            if (hfret) {
                                note.harmonicValue = GpifParser._parseFloatSafe(hfret.innerText, 0);
                            }
                            break;
                        case 'Muted':
                            if (c.findChildElement('Enable')) {
                                note.isDead = true;
                            }
                            break;
                        case 'PalmMuted':
                            if (c.findChildElement('Enable')) {
                                note.isPalmMute = true;
                            }
                            break;
                        case 'Octave':
                            note.octave = GpifParser._parseIntSafe(c.findChildElement('Number')?.innerText, 0);
                            // when exporting GP6 from GP7 the tone might be missing
                            if (Number.isNaN(note.tone)) {
                                note.tone = 0;
                            }
                            break;
                        case 'Tone':
                            note.tone = GpifParser._parseIntSafe(c.findChildElement('Step')?.innerText, 0);
                            break;
                        case 'ConcertPitch':
                            if (!hasTransposedPitch) {
                                this._parseConcertPitch(c, note);
                            }
                            break;
                        case 'TransposedPitch':
                            // clear potential value from concert pitch
                            note.accidentalMode = NoteAccidentalMode.Default;
                            this._parseConcertPitch(c, note);
                            hasTransposedPitch = true;
                            break;
                        case 'Bended':
                            isBended = true;
                            break;
                        case 'BendOriginValue':
                            if (!bendOrigin) {
                                bendOrigin = new BendPoint(0, 0);
                            }
                            bendOrigin.value = this._toBendValue(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'BendOriginOffset':
                            if (!bendOrigin) {
                                bendOrigin = new BendPoint(0, 0);
                            }
                            bendOrigin.offset = this._toBendOffset(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'BendMiddleValue':
                            bendMiddleValue = GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0);
                            break;
                        case 'BendMiddleOffset1':
                            bendMiddleOffset1 = this._toBendOffset(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'BendMiddleOffset2':
                            bendMiddleOffset2 = this._toBendOffset(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'BendDestinationValue':
                            if (!bendDestination) {
                                bendDestination = new BendPoint(BendPoint.MaxPosition, 0);
                            }
                            bendDestination.value = this._toBendValue(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'BendDestinationOffset':
                            if (!bendDestination) {
                                bendDestination = new BendPoint(0, 0);
                            }
                            bendDestination.offset = this._toBendOffset(
                                GpifParser._parseFloatSafe(c.findChildElement('Float')?.innerText, 0)
                            );
                            break;
                        case 'HopoOrigin':
                            if (c.findChildElement('Enable')) {
                                note.isHammerPullOrigin = true;
                            }
                            break;
                        case 'HopoDestination':
                            // Guitar Pro ignores this flag when reading: it links the origin to the note on the same
                            // string on the next beat, which is what the model derives for an origin without destination
                            break;
                        case 'LeftHandTapped':
                            note.isLeftHandTapped = true;
                            break;
                        case 'Slide':
                            const slideFlags: number = GpifParser._parseIntSafe(
                                c.findChildElement('Flags')?.innerText,
                                0
                            );
                            if ((slideFlags & 1) !== 0) {
                                note.slideOutType = SlideOutType.Shift;
                            } else if ((slideFlags & 2) !== 0) {
                                note.slideOutType = SlideOutType.Legato;
                            } else if ((slideFlags & 4) !== 0) {
                                note.slideOutType = SlideOutType.OutDown;
                            } else if ((slideFlags & 8) !== 0) {
                                note.slideOutType = SlideOutType.OutUp;
                            }
                            if ((slideFlags & 16) !== 0) {
                                note.slideInType = SlideInType.IntoFromBelow;
                            } else if ((slideFlags & 32) !== 0) {
                                note.slideInType = SlideInType.IntoFromAbove;
                            }
                            if ((slideFlags & 64) !== 0) {
                                note.slideOutType = SlideOutType.PickSlideDown;
                            } else if ((slideFlags & 128) !== 0) {
                                note.slideOutType = SlideOutType.PickSlideUp;
                            }
                            break;
                    }
                    break;
            }
        }

        if (isBended) {
            if (!bendOrigin) {
                bendOrigin = new BendPoint(0, 0);
            }
            if (!bendDestination) {
                bendDestination = new BendPoint(BendPoint.MaxPosition, 0);
            }
            note.addBendPoint(bendOrigin);
            if (bendMiddleValue !== null) {
                const middle = this._toBendMiddleValue(bendMiddleValue, bendOrigin);
                if (bendMiddleOffset1) {
                    note.addBendPoint(new BendPoint(bendMiddleOffset1, middle));
                }
                if (bendMiddleOffset2) {
                    note.addBendPoint(new BendPoint(bendMiddleOffset2, middle));
                }
                if (!bendMiddleOffset1 && !bendMiddleOffset2) {
                    note.addBendPoint(new BendPoint((BendPoint.MaxPosition / 2) | 0, middle));
                }
            }
            note.addBendPoint(bendDestination);
        }

        // Temporary MIDI id; normalised to a track-local index in `_parseNote`.
        if (element !== -1 && variation !== -1) {
            note.percussionArticulation = PercussionMapper.articulationFromElementVariation(element, variation);
        }
    }

    private _parseConcertPitch(node: XmlNode, note: Note) {
        switch (node.findChildElement('Pitch')?.findChildElement('Accidental')?.innerText) {
            case '':
                note.accidentalMode = NoteAccidentalMode.ForceNatural;
                break;
            case 'x':
                note.accidentalMode = NoteAccidentalMode.ForceDoubleSharp;
                break;
            case '#':
                note.accidentalMode = NoteAccidentalMode.ForceSharp;
                break;
            case 'b':
                note.accidentalMode = NoteAccidentalMode.ForceFlat;
                break;
            case 'bb':
                note.accidentalMode = NoteAccidentalMode.ForceDoubleFlat;
                break;
        }
    }

    private _toBendValue(gpxValue: number): number {
        return (gpxValue * GpifParser._bendPointValueFactor) | 0;
    }

    /**
     * The middle value of a curve in whole quarter tones. A value between two of them becomes the one closer to the
     * origin: it must not look like the destination value, which a curve reaches where it is first held.
     */
    private _toBendMiddleValue(gpxValue: number, origin: BendPoint): number {
        const value = gpxValue * GpifParser._bendPointValueFactor;
        return (value > origin.value ? Math.floor(value) : Math.ceil(value)) | 0;
    }

    private _toBendOffset(gpxOffset: number): number {
        return gpxOffset * GpifParser._bendPointPositionFactor;
    }

    private _parseRhythm(node: XmlNode, beat: Beat): void {
        const elements = node.childElements();
        for (let i = 0; i < elements.length; i++) {
            const c = elements[i];
            switch (c.localName) {
                case 'NoteValue':
                    switch (c.innerText) {
                        case 'Long':
                            beat.duration = Duration.QuadrupleWhole;
                            break;
                        case 'DoubleWhole':
                            beat.duration = Duration.DoubleWhole;
                            break;
                        case 'Whole':
                            beat.duration = Duration.Whole;
                            break;
                        case 'Half':
                            beat.duration = Duration.Half;
                            break;
                        case 'Quarter':
                            beat.duration = Duration.Quarter;
                            break;
                        case 'Eighth':
                            beat.duration = Duration.Eighth;
                            break;
                        case '16th':
                            beat.duration = Duration.Sixteenth;
                            break;
                        case '32nd':
                            beat.duration = Duration.ThirtySecond;
                            break;
                        case '64th':
                            beat.duration = Duration.SixtyFourth;
                            break;
                        case '128th':
                            beat.duration = Duration.OneHundredTwentyEighth;
                            break;
                        case '256th':
                            beat.duration = Duration.TwoHundredFiftySixth;
                            break;
                    }
                    break;
                case 'PrimaryTuplet':
                    beat.tupletNumerator = GpifParser._parseIntSafe(c.getAttribute('num'), -1);
                    beat.tupletDenominator = GpifParser._parseIntSafe(c.getAttribute('den'), -1);
                    break;
                case 'AugmentationDot':
                    beat.dots = GpifParser._parseIntSafe(c.getAttribute('count'), 0);
                    break;
            }
        }
    }

    private _keyFor(trackId: string, base: [KeySignature, KeySignatureType]): [KeySignature, KeySignatureType] {
        if (!this._transposeKeySignaturePerTrack.has(trackId)) {
            return base;
        }
        return [ModelUtils.transposeKey(base[0], this._transposeKeySignaturePerTrack.get(trackId)!), base[1]];
    }

    /**
     * Moves percussion notes with a string outside of the staff onto a string of the staff:
     * the nearest one if no other note of the beat uses it, otherwise the highest unused one.
     */
    private static _fitPercussionStrings(beat: Beat, stringCount: number): void {
        if (stringCount === 0) {
            return;
        }
        for (let i = 0; i < beat.notes.length; i++) {
            const note = beat.notes[i];
            if (Number.isNaN(note.string) || (note.string >= 1 && note.string <= stringCount)) {
                continue;
            }
            if (beat.noteStringLookup.has(note.string) && beat.noteStringLookup.get(note.string) === note) {
                beat.noteStringLookup.delete(note.string);
            }
            let fitted = Math.max(1, Math.min(stringCount, note.string));
            if (beat.noteStringLookup.has(fitted)) {
                for (let s = stringCount; s >= 1; s--) {
                    if (!beat.noteStringLookup.has(s)) {
                        fitted = s;
                        break;
                    }
                }
            }
            note.string = fitted;
            beat.noteStringLookup.set(fitted, note);
        }
    }

    private _assignFingeringForGp6(): void {
        for (const track of this.score.tracks) {
            for (const staff of track.staves) {
                const isPercussion = staff.isPercussion;
                const isPitchedOnly =
                    !isPercussion &&
                    staff.stringTuning.tunings.length === 0 &&
                    ModelUtils.staffNotesAreNotStringed(staff);
                if (!isPercussion && !isPitchedOnly) {
                    continue;
                }

                if (isPercussion) {
                    staff.stringTuning.tunings = [0, 0, 0, 0, 0, 0];
                } else {
                    const fallback = staff.index === 0 ? Tuning.getDefaultTuningFor(6) : Tuning.getDefaultTuningFor(5);
                    if (fallback !== null) {
                        staff.stringTuning.tunings = fallback.tunings.slice();
                        staff.stringTuning.name = fallback.name;
                    }
                }

                const assignersByVoiceIndex = new Map<number, FingeringAssigner>();
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        let assigner: FingeringAssigner | undefined = assignersByVoiceIndex.get(voice.index);
                        if (assigner === undefined) {
                            assigner = new FingeringAssigner(
                                staff.stringTuning.tunings,
                                staff.capo,
                                staff.transpositionPitch
                            );
                            assignersByVoiceIndex.set(voice.index, assigner);
                        }
                        for (const beat of voice.beats) {
                            assigner.assign(beat);
                        }
                    }
                }
            }
        }
    }

    private _buildModel(): void {
        // build score
        for (let i = 0, j = this._masterBars.length; i < j; i++) {
            const masterBar: MasterBar = this._masterBars[i];
            this.score.addMasterBar(masterBar);
        }

        // Its a bit wierd. but the last bar might be flagged as "DoubleBar"
        // we have to clear this
        const lastMasterBar = this._masterBars[this._masterBars.length - 1];
        if (this._doubleBars.has(lastMasterBar)) {
            this._doubleBars.delete(lastMasterBar);
            lastMasterBar.isDoubleBar = false;
        }

        // add tracks to score
        const trackIndexToTrackId: string[] = [];
        for (const trackId of this._tracksMapping) {
            if (!trackId) {
                continue;
            }
            const track: Track = this._tracksById.get(trackId)!;
            this.score.addTrack(track);
            trackIndexToTrackId.push(trackId);
        }

        // process all masterbars
        let keySignature: [KeySignature, KeySignatureType];

        for (const barIds of this._barsOfMasterBar) {
            // add all bars of masterbar vertically to all tracks
            let staffIndex = 0;
            let trackIndex = 0;

            keySignature = this._keyFor(trackIndexToTrackId[0], [KeySignature.C, KeySignatureType.Major]);

            for (
                let barIndex: number = 0;
                barIndex < barIds.length && trackIndex < this.score.tracks.length;
                barIndex++
            ) {
                const barId: string = barIds[barIndex];
                if (barId === GpifParser._invalidId) {
                    trackIndex++;
                    continue;
                }
                const track: Track = this.score.tracks[trackIndex];
                const staff: Staff = track.staves[staffIndex];
                const bar: Bar = this._parseBar(this._barNodesById.get(barId)!, staff);

                const masterBarIndex = staff.bars.length - 1;
                if (this._keySignatures.has(masterBarIndex)) {
                    keySignature = this._keyFor(
                        trackIndexToTrackId[trackIndex],
                        this._keySignatures.get(masterBarIndex)!
                    );
                }

                bar.keySignature = keySignature[0];
                bar.keySignatureType = keySignature[1];

                if (this._doubleBars.has(bar.masterBar)) {
                    bar.barLineRight = BarLineStyle.LightLight;
                }

                staffIndex++;
                if (staffIndex >= track.staves.length) {
                    trackIndex++;
                    staffIndex = 0;
                }

                keySignature =
                    trackIndex < trackIndexToTrackId.length
                        ? this._keyFor(trackIndexToTrackId[trackIndex], [KeySignature.C, KeySignatureType.Major])
                        : [KeySignature.C, KeySignatureType.Major];
            }
        }

        // clear out percussion articulations where not needed
        // and add sustain pedals
        for (const trackId of this._tracksMapping) {
            if (!trackId) {
                continue;
            }
            const track: Track = this._tracksById.get(trackId)!;

            let hasPercussion = false;
            for (const staff of track.staves) {
                if (staff.isPercussion) {
                    hasPercussion = true;
                    break;
                }
            }
            if (!hasPercussion) {
                track.percussionArticulations = [];
            }

            if (this._sustainPedalsPerTrackIdAndBarIndex.has(trackId)) {
                const sustainPedals = this._sustainPedalsPerTrackIdAndBarIndex.get(trackId)!;
                for (const [barNumber, markers] of sustainPedals) {
                    if (track.staves.length > 0 && barNumber < track.staves[0].bars.length) {
                        const bar = track.staves[0].bars[barNumber];
                        bar.sustainPedals = markers;
                    }
                }
            }
        }

        // build masterbar automations
        for (const [barNumber, automations] of this._masterTrackAutomations) {
            if (barNumber < 0 || barNumber >= this.score.masterBars.length) {
                // automation references a bar that is not in the score's masterBars list
                continue;
            }
            const masterBar: MasterBar = this.score.masterBars[barNumber];
            for (let i = 0, j = automations.length; i < j; i++) {
                const automation: Automation = automations[i];
                switch (automation.type) {
                    case AutomationType.Tempo:
                        masterBar.tempoAutomations.push(automation);
                        break;
                    case AutomationType.SyncPoint:
                        automation.syncPointValue!.millisecondOffset -= this._backingTrackPadding;
                        masterBar.addSyncPoint(automation);
                        break;
                }
            }
        }
    }
}

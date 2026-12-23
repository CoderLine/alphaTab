import { MusicXmlNoteLinks, MusicXmlNoteLinkType } from '@coderline/alphatab/importer/MusicXmlNoteLinks';
import { MusicXmlSpanApplier } from '@coderline/alphatab/importer/MusicXmlSpanApplier';
import {
    type MusicXmlSpanEvent,
    MusicXmlSpanKind,
    type MusicXmlSpanPlacement,
    MusicXmlSpanReader,
    MusicXmlSpanTracker
} from '@coderline/alphatab/importer/MusicXmlSpans';
import { ScoreImporter } from '@coderline/alphatab/importer/ScoreImporter';
import { UnsupportedFormatError } from '@coderline/alphatab/importer/UnsupportedFormatError';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { Logger } from '@coderline/alphatab/Logger';
import { GeneralMidi } from '@coderline/alphatab/midi/GeneralMidi';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import { Automation, AutomationType } from '@coderline/alphatab/model/Automation';
import { Bar, BarLineStyle } from '@coderline/alphatab/model/Bar';
import { Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { BeatSize } from '@coderline/alphatab/model/BeatSize';
import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import { Chord } from '@coderline/alphatab/model/Chord';
import { Clef } from '@coderline/alphatab/model/Clef';
import { Direction } from '@coderline/alphatab/model/Direction';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { FermataType, Fermata } from '@coderline/alphatab/model/Fermata';
import { Fingers } from '@coderline/alphatab/model/Fingers';
import { GolpeType } from '@coderline/alphatab/model/GolpeType';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { InstrumentArticulation } from '@coderline/alphatab/model/InstrumentArticulation';
import { InstrumentArticulationCloner } from '@coderline/alphatab/generated/model/InstrumentArticulationCloner';
import { KeySignature } from '@coderline/alphatab/model/KeySignature';
import { KeySignatureType } from '@coderline/alphatab/model/KeySignatureType';
import { MasterBar } from '@coderline/alphatab/model/MasterBar';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { Note, NoteStyle } from '@coderline/alphatab/model/Note';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import { NoteAccidentalMode } from '@coderline/alphatab/model/NoteAccidentalMode';
import { NoteOrnament } from '@coderline/alphatab/model/NoteOrnament';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PickStroke } from '@coderline/alphatab/model/PickStroke';
import { BarNumberDisplay, LyricsPlacement } from '@coderline/alphatab/model/RenderStylesheet';
import { Score } from '@coderline/alphatab/model/Score';
import { Section } from '@coderline/alphatab/model/Section';
import { SimileMark } from '@coderline/alphatab/model/SimileMark';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { SpelledPitch } from '@coderline/alphatab/model/SpelledPitch';
import { Staff } from '@coderline/alphatab/model/Staff';
import { StaffRole } from '@coderline/alphatab/model/StaffRole';
import { Track } from '@coderline/alphatab/model/Track';
import { TremoloPickingEffect, TremoloPickingStyle } from '@coderline/alphatab/model/TremoloPickingEffect';
import { TripletFeel } from '@coderline/alphatab/model/TripletFeel';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { Voice } from '@coderline/alphatab/model/Voice';
import { AccidentalHelper } from '@coderline/alphatab/rendering/utils/AccidentalHelper';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { XmlDocument } from '@coderline/alphatab/xml/XmlDocument';
import type { XmlNode } from '@coderline/alphatab/xml/XmlNode';
import type { ZipEntry } from '@coderline/alphatab/zip/ZipEntry';
import { ZipReader } from '@coderline/alphatab/zip/ZipReader';

/**
 * The pitch a note of a MusicXML harmonic describes.
 * @internal
 */
enum MusicXmlHarmonicPitch {
    None = 0,
    Base = 1,
    Touching = 2,
    Sounding = 3
}

/**
 * @internal
 * @record
 */
interface MusicXmlHarmonic {
    type: HarmonicType;
    pitch: MusicXmlHarmonicPitch;
    /**
     * Groups the notes of one harmonic when a chord holds several of them (number-level, MusicXML 4.1).
     */
    group: string;
}

/**
 * The note which represents a MusicXML harmonic in the current beat.
 * @internal
 * @record
 */
interface MusicXmlHarmonicGroup {
    note: Note;
    type: HarmonicType;
    isBasePitch: boolean;
    hasTouchingPitch: boolean;
}

/**
 * A lyric of a note, applied to its beat once the score is finished.
 * @internal
 * @record
 */
interface MusicXmlLyric {
    beat: Beat;
    line: number;
    text: string;
    connector: LyricsConnector;
}

/**
 * A text or chord waiting for the beat at its position.
 * @internal
 * @record
 */
interface MusicXmlLabel {
    /**
     * The staff of the label, -1 if the file names none.
     */
    staffIndex: number;
    barIndex: number;
    ticks: number;
    text: string;
    chord: Chord | null;
}

/**
 * @internal
 */
class StaffContext {
    /**
     * The dynamics of a direction, shown on the next note of the staff (and of the voice, if given).
     */
    public pendingDynamics: DynamicValue | null = null;
    public pendingDynamicsVoice: string = '';
    public lastDynamics: DynamicValue | null = null;
    public transpose: number = 0;
    public isExplicitlyBeamed = false;
    public hasPercussionNotes = false;
    public hasPitchedNotes = false;
}

/**
 * @internal
 */
class InstrumentArticulationWithPlaybackInfo extends InstrumentArticulation {
    /**
     * The midi channel number to use when playing the note (-1 if using the default track channels).
     */
    public outputMidiChannel: number = -1;

    /**
     * The midi channel program to use when playing the note (-1 if using the default track program).
     */
    public outputMidiProgram: number = -1;

    /**
     * The midi bank to use when playing the note (-1 if using the default track bank).
     */
    public outputMidiBank: number = -1;

    /**
     * The volume to use when playing the note (-1 if using the default track volume).
     */
    public outputVolume: number = -1;

    /**
     * The balance to use when playing the note (-1 if using the default track balance).
     */
    public outputBalance: number = -1;

    /**
     * Whether this instrument was declared as an unpitched/percussion sound via `<midi-unpitched>`.
     */
    public isUnpitched: boolean = false;
}

/**
 * @internal
 */
class TrackInfo {
    public track: Track;
    public firstArticulation?: InstrumentArticulationWithPlaybackInfo;
    public instruments: Map<string, InstrumentArticulationWithPlaybackInfo> = new Map<
        string,
        InstrumentArticulationWithPlaybackInfo
    >();

    private _instrumentIdToArticulationIndex: Map<string, number> = new Map<string, number>();

    /**
     * The spans of directions and measure styles (e.g. let ring), span numbers are unique within a part.
     */
    public spans: MusicXmlSpanTracker = new MusicXmlSpanTracker();
    public noteLinks: MusicXmlNoteLinks = new MusicXmlNoteLinks();
    public pendingLabels: MusicXmlLabel[] = [];
    /**
     * The sound changes which start with the next beat of the part.
     */
    public pendingSoundChanges: Automation[] = [];
    /**
     * The alternate endings started but not stopped yet.
     */
    public openEndings: number = 0;

    private _lyricsLine = 0;
    private _lyricsLines: Map<string, number> = new Map<string, number>();

    public constructor(track: Track) {
        this.track = track;
    }

    public getLyricLine(number: string) {
        if (this._lyricsLines.has(number)) {
            return this._lyricsLines.get(number)!;
        }
        const line = this._lyricsLine;
        this._lyricsLines.set(number, line);
        this._lyricsLine++;
        return line;
    }

    private static _defaultNoteArticulation: InstrumentArticulation = InstrumentArticulation.create(
        0,
        'Default',
        '',
        0,
        0,
        MusicFontSymbol.NoteheadBlack,
        MusicFontSymbol.NoteheadHalf,
        MusicFontSymbol.NoteheadWhole
    );

    public getOrCreateArticulation(instrumentId: string, note: Note) {
        const noteValue = note.octave * 12 + note.tone;
        const lookup = `${instrumentId}_${noteValue}`;
        if (this._instrumentIdToArticulationIndex.has(lookup)) {
            return this._instrumentIdToArticulationIndex.get(lookup)!;
        }

        let articulation: InstrumentArticulation;
        if (this.instruments.has(instrumentId)) {
            articulation = this.instruments.get(instrumentId)!;
        } else {
            articulation = TrackInfo._defaultNoteArticulation;
        }
        const index = this.track.percussionArticulations.length;

        const bar = note.beat.voice.bar;

        // the calculation in the AccidentalHelper assumes a standard 5-line staff.
        let musicXmlStaffSteps: number;
        if (noteValue === 0) {
            // no display pitch defined?
            musicXmlStaffSteps = 4; // middle of bar
        } else {
            const spelling = ModelUtils.resolveSpelling(bar.keySignature, noteValue, NoteAccidentalMode.Default);
            musicXmlStaffSteps = AccidentalHelper.calculateNoteSteps(bar.clef, spelling);
        }

        // to translate this into the "staffLine" semantics we need to subtract additionally the steps "missing" from the absent lines
        const actualSteps = note.beat.voice.bar.staff.standardNotationLineCount * 2 - 1;
        const fiveLineSteps = 5 * 2 - 1;
        const stepDifference = fiveLineSteps - actualSteps;

        const staffLine = musicXmlStaffSteps - stepDifference;

        const newArticulation = InstrumentArticulationCloner.clone(articulation);
        newArticulation.staffLine = staffLine;

        this._instrumentIdToArticulationIndex.set(lookup, index);
        this.track.percussionArticulations.push(newArticulation);
        return index;
    }

    public isUnpitchedInstrument(instrumentId: string): boolean {
        return this.instruments.has(instrumentId) && this.instruments.get(instrumentId)!.isUnpitched;
    }
}

/**
 * Tracks how raw MusicXML voice numbers on a staff map into alphaTab's local
 * (dense, 0-based) voice slots. Collapses MuseScore's sparse `staff*4+local`
 * convention (staff 2 → voices 5..8) into dense per-staff indices.
 * @internal
 */
class StaffVoicePacking {
    // raw MusicXML voice string -> assigned local voice index on this staff
    public readonly mapping: Map<string, number> = new Map<string, number>();
    // raw voice strings kept in ascending numeric order (localIndex == index in this array)
    public readonly sortedRawVoices: string[] = [];
}

/**
 * @internal
 */
export class MusicXmlImporter extends ScoreImporter {
    private _score!: Score;
    private _idToTrackInfo: Map<string, TrackInfo> = new Map<string, TrackInfo>();
    private _indexToTrackInfo: Map<number, TrackInfo> = new Map<number, TrackInfo>();
    private _staffToContext: Map<Staff, StaffContext> = new Map<Staff, StaffContext>();
    private _staffVoicePacking: Map<Staff, StaffVoicePacking> = new Map<Staff, StaffVoicePacking>();

    /**
     * The `measure-numbering` holds until it is changed, for all parts (`print` outside of a part)
     * or for a single part.
     */
    private _barNumberDisplayAllParts?: BarNumberDisplay;
    private _barNumberDisplayByTrack: Map<Track, BarNumberDisplay> = new Map<Track, BarNumberDisplay>();
    /**
     * The bar number the next (non-implicit) master bar gets by sequential counting.
     * Used to only store custom bar numbers where the measure number differs from it.
     */
    private _nextBarNumber: number = 1;
    private _lyricsCount: number = 0;
    private _lyricsAboveCount: number = 0;
    private _lyrics: MusicXmlLyric[] = [];
    private _lyricsLineCount: number = 0;

    private _divisionsPerQuarterNote: number = 1;
    /**
     * Whether the exporter writes the stop of octave shifts before the last shifted note instead of after it.
     */
    private _octaveShiftEndsBeforeLastNote: boolean = false;
    private _isGuitarPro: boolean = false;

    // the systems layout data of the file, see _applySystemsLayout. Values in tenths, NaN if not written.
    private _isBeforeVersion2: boolean = false;
    /**
     * `supports element="print" attribute="new-system" type="yes"`: the file writes every system break.
     */
    private _declaresAllSystemBreaks: boolean = false;
    /**
     * `supports element="print" attribute="new-system" type="no"`: the file writes no system breaks.
     */
    private _declaresNoSystemBreaks: boolean = false;
    private _pageContentWidth: number = Number.NaN;
    private _systemLeftMargin: number = 0;
    private _systemRightMargin: number = 0;
    /**
     * Per master bar, the width of the first part that writes one.
     */
    private _measureWidths: number[] = [];
    private _measureWidthCount: number = 0;
    /**
     * Per master bar, the smallest `default-x` of its notes except whole-measure rests.
     */
    private _contentStarts: number[] = [];
    private _systemBreaks: Set<number> = new Set<number>();
    private _printSystemLeftMargins: Map<number, number> = new Map<number, number>();
    private _printSystemRightMargins: Map<number, number> = new Map<number, number>();
    /**
     * The bar count of each `multiple-rest`, by its first bar.
     */
    private _multipleRests: Map<number, number> = new Map<number, number>();

    /**
     * The share a last system that fills the row is stored with: the layout reads scales summing up to 1 or more as
     * relative to each other and does not stretch a last system.
     */
    private static readonly _fullLastSystemShare: number = 0.9999;

    public get name(): string {
        return 'MusicXML';
    }

    public readScore(): Score {
        const xml: string = this._extractMusicXml();
        const dom: XmlDocument = new XmlDocument();
        try {
            dom.parse(xml);
        } catch (e) {
            throw new UnsupportedFormatError('Unsupported format', e as Error);
        }
        this._score = new Score();
        this._nextBarNumber = 1;
        this._score.stylesheet.hideDynamics = true;

        this._parseDom(dom);
        this._applySpans();
        this._applyDynamics();
        this._applyLyricsPlacement();
        ModelUtils.consolidate(this._score);
        this._applySystemsLayout();
        this._score.finish(this.settings);
        this._applyLyrics();
        this._score.rebuildRepeatGroups();

        return this._score;
    }

    /**
     * Applies the spans of all parts once all beats are known: a span can cover beats which appear before
     * its start or after its stop in the document (other voices or staves). Must run before the model is finished
     * as the note effects are linked there.
     */
    private _applySpans() {
        const voiceIndexOf = (staff: Staff, voice: string) => {
            if (this._staffVoicePacking.has(staff)) {
                const mapping = this._staffVoicePacking.get(staff)!.mapping;
                if (mapping.has(voice)) {
                    return mapping.get(voice)!;
                }
            }
            return -1;
        };
        for (const info of this._indexToTrackInfo.values()) {
            this._applyLabelsToLastBeat(info);
            for (const staff of info.track.staves) {
                // drum parts can have any clef
                const context = this._getStaffContext(staff);
                if (context.hasPercussionNotes && !context.hasPitchedNotes) {
                    staff.isPercussion = true;
                    staff.showTablature = false;
                }
            }
            new MusicXmlSpanApplier(
                info.track,
                this._score.masterBars,
                this._beats,
                voiceIndexOf,
                this._octaveShiftEndsBeforeLastNote
            ).apply(info.spans.finish());
            info.noteLinks.apply(this.settings);
        }
    }

    /**
     * Writes the systems of the file to the model: the system and page breaks as line breaks of all tracks, the bars
     * per system as systems layout of the score and all tracks, and the bar widths as display scales.
     * Without breaks, without page and widths of all bars, and without the declaration that the file writes all
     * system breaks, the model defaults are kept. All master bars, bars and simile marks must exist.
     */
    private _applySystemsLayout() {
        const count = this._measureWidths.length;
        const breaks = this._systemBreaks;
        const isPageUsable = !Number.isNaN(this._pageContentWidth) && !this._declaresNoSystemBreaks;
        if (
            count === 0 ||
            (breaks.size === 0 &&
                !this._declaresAllSystemBreaks &&
                !(isPageUsable && this._measureWidthCount === count))
        ) {
            return;
        }

        // the bars within a multiple-rest are drawn as one with the first bar
        let sumWidths = this._measureWidths;
        if (this._multipleRests.size > 0) {
            sumWidths = sumWidths.slice();
            for (const [firstBar, barCount] of this._multipleRests) {
                const end = Math.min(count, firstBar + barCount);
                for (let i = firstBar + 1; i < end; i++) {
                    if (!Number.isNaN(sumWidths[i])) {
                        sumWidths[i] = 0;
                    }
                }
            }
        }

        const starts: number[] = [];
        if (breaks.size === 0) {
            if (isPageUsable && this._measureWidthCount === count) {
                this._fillSystemsByWidths(sumWidths, 0, count, starts);
            } else {
                starts.push(0);
            }
        } else {
            const isDeclared =
                !this._declaresNoSystemBreaks && (this._declaresAllSystemBreaks || this._isBeforeVersion2);
            let segmentStart = 0;
            for (let i = 1; i <= count; i++) {
                if (i < count && !breaks.has(i)) {
                    continue;
                }
                if (isDeclared) {
                    starts.push(segmentStart);
                } else if (isPageUsable && this._hasMeasureWidths(segmentStart, i)) {
                    this._fillSystemsByWidths(sumWidths, segmentStart, i, starts);
                } else {
                    this._splitSystemsEvenly(segmentStart, i, starts);
                }
                segmentStart = i;
            }
            for (const track of this._score.tracks) {
                for (const barIndex of breaks) {
                    track.addLineBreaks(barIndex);
                }
            }
        }

        const systemsLayout: number[] = [];
        let largestRightEnd = Number.NaN;
        for (let s = 0; s < starts.length; s++) {
            const start = starts[s];
            const end = s + 1 < starts.length ? starts[s + 1] : count;
            systemsLayout.push(end - start);
            if (!this._hasMeasureWidths(start, end)) {
                continue;
            }

            let smallestContent = Number.NaN;
            let totalContent = 0;
            let totalHeader = 0;
            let totalWidth = 0;
            for (let i = start; i < end; i++) {
                const content = this._contentWidth(i);
                if (Number.isNaN(smallestContent) || content < smallestContent) {
                    smallestContent = content;
                }
                totalContent += content;
                totalHeader += this._measureWidths[i] - content;
                totalWidth += sumWidths[i];
            }

            const leftMargin = this._systemMargin(this._printSystemLeftMargins, start, this._systemLeftMargin);
            if (s + 1 < starts.length) {
                const rightEnd = leftMargin + totalWidth;
                if (Number.isNaN(largestRightEnd) || rightEnd > largestRightEnd) {
                    largestRightEnd = rightEnd;
                }
                for (let i = start; i < end; i++) {
                    this._setDisplayScale(i, this._contentWidth(i) / smallestContent);
                }
            } else if (isPageUsable) {
                // a last system ending where the other systems end fills the row, one ending earlier takes its share
                let rowEnd = this._pageContentWidth - this._systemRightMargin;
                if (!Number.isNaN(largestRightEnd) && largestRightEnd < rowEnd) {
                    rowEnd = largestRightEnd;
                }
                const rowWidth = rowEnd - leftMargin;
                const share =
                    totalWidth < rowWidth - MusicXmlImporter._widthTolerance(end - start)
                        ? totalContent / (rowWidth - totalHeader)
                        : MusicXmlImporter._fullLastSystemShare;
                for (let i = start; i < end; i++) {
                    this._setDisplayScale(i, (share * this._contentWidth(i)) / totalContent);
                }
            }
        }

        this._score.systemsLayout = systemsLayout;
        for (const track of this._score.tracks) {
            track.systemsLayout = systemsLayout.slice();
        }
    }

    /**
     * Adds the starts of the systems the bars of the given range fill in order on the page width.
     * @param sumWidths The widths the bars add to the width of their system.
     */
    private _fillSystemsByWidths(sumWidths: number[], start: number, end: number, starts: number[]) {
        let systemStart = start;
        starts.push(systemStart);
        let available = this._availableSystemWidth(systemStart);
        let total = sumWidths[start];
        let barCount = 1;
        for (let i = start + 1; i < end; i++) {
            const width = sumWidths[i];
            if (total + width <= available + MusicXmlImporter._widthTolerance(barCount + 1)) {
                total += width;
                barCount++;
                continue;
            }
            const newStart = this._latestSystemStart(i, systemStart);
            if (newStart === systemStart) {
                total += width;
                barCount++;
                continue;
            }
            systemStart = newStart;
            starts.push(systemStart);
            available = this._availableSystemWidth(systemStart);
            total = 0;
            for (let k = systemStart; k <= i; k++) {
                total += sumWidths[k];
            }
            barCount = i - systemStart + 1;
        }
    }

    /**
     * Adds the starts of the systems of {@link Score.defaultSystemsLayout} bars the given range is split into,
     * as equal in size as possible, larger ones first.
     */
    private _splitSystemsEvenly(start: number, end: number, starts: number[]) {
        const barCount = end - start;
        const systemCount = Math.ceil(barCount / this._score.defaultSystemsLayout);
        const smallSize = Math.floor(barCount / systemCount);
        const largeCount = barCount - smallSize * systemCount;
        starts.push(start);
        let position = start;
        for (let s = 1; s < systemCount; s++) {
            position += s <= largeCount ? smallSize + 1 : smallSize;
            const previousStart = starts[starts.length - 1];
            const newStart = this._latestSystemStart(position, previousStart);
            if (newStart > previousStart) {
                starts.push(newStart);
            }
        }
    }

    /**
     * The latest bar from the given one back to the start of the current system which can start a system: the second
     * bar of a double simile stays with its first bar. Returns the start of the current system if there is none.
     */
    private _latestSystemStart(barIndex: number, systemStart: number): number {
        let start = barIndex;
        while (start > systemStart && this._isSecondOfDoubleSimile(start)) {
            start--;
        }
        return start;
    }

    private _isSecondOfDoubleSimile(barIndex: number): boolean {
        for (const track of this._score.tracks) {
            for (const staff of track.staves) {
                if (staff.bars[barIndex].simileMark === SimileMark.SecondOfDouble) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * The tolerance for comparing sums of widths written in whole tenths: half a tenth for each of the given bar
     * widths and the 5 page and system values.
     */
    private static _widthTolerance(barCount: number): number {
        return (barCount + 5) / 2;
    }

    private _hasMeasureWidths(start: number, end: number): boolean {
        for (let i = start; i < end; i++) {
            if (Number.isNaN(this._measureWidths[i])) {
                return false;
            }
        }
        return true;
    }

    /**
     * The width of a bar without the space before its first note, which holds the system header and signature changes.
     */
    private _contentWidth(barIndex: number): number {
        const width = this._measureWidths[barIndex];
        const contentStart = this._contentStarts[barIndex];
        return contentStart >= 0 && contentStart < width ? width - contentStart : width;
    }

    private _systemMargin(printMargins: Map<number, number>, barIndex: number, defaultMargin: number): number {
        if (printMargins.has(barIndex)) {
            const margin = printMargins.get(barIndex)!;
            if (!Number.isNaN(margin)) {
                return margin;
            }
        }
        return defaultMargin;
    }

    private _availableSystemWidth(systemStart: number): number {
        return (
            this._pageContentWidth -
            this._systemMargin(this._printSystemLeftMargins, systemStart, this._systemLeftMargin) -
            this._systemMargin(this._printSystemRightMargins, systemStart, this._systemRightMargin)
        );
    }

    private _setDisplayScale(barIndex: number, scale: number) {
        this._score.masterBars[barIndex].displayScale = scale;
        for (const track of this._score.tracks) {
            for (const staff of track.staves) {
                staff.bars[barIndex].displayScale = scale;
            }
        }
    }

    private _extractMusicXml(): string {
        const zip = new ZipReader(this.data, this.settings.importer.maxDecodingBufferSize);
        let entries: ZipEntry[];
        try {
            entries = zip.read();
        } catch {
            entries = [];
        }

        // no compressed MusicXML, try raw
        if (entries.length === 0) {
            this.data.reset();
            return IOHelper.toString(this.data.readAll(), this.settings.importer.encoding);
        }

        const container = entries.find(e => e.fullName === 'META-INF/container.xml');
        if (!container) {
            throw new UnsupportedFormatError('No compressed MusicXML');
        }

        const containerDom = new XmlDocument();
        try {
            containerDom.parse(IOHelper.toString(container.data, this.settings.importer.encoding));
        } catch (e) {
            throw new UnsupportedFormatError('Malformed container.xml, could not parse as XML', e as Error);
        }

        const root: XmlNode | null = containerDom.firstElement;
        if (!root || root.localName !== 'container') {
            throw new UnsupportedFormatError("Malformed container.xml, root element not 'container'");
        }

        const rootFiles = root.findChildElement('rootfiles');
        if (!rootFiles) {
            throw new UnsupportedFormatError("Malformed container.xml, 'container/rootfiles' not found");
        }

        let uncompressedFileFullPath: string = '';
        for (const c of rootFiles.childElements()) {
            if (c.localName === 'rootfile') {
                // The MusicXML root must be described in the first <rootfile> element.
                // https://www.w3.org/2021/06/musicxml40/tutorial/compressed-mxl-files/
                uncompressedFileFullPath = c.getAttribute('full-path');
                break;
            }
        }

        if (!uncompressedFileFullPath) {
            throw new UnsupportedFormatError('Unsupported compressed MusicXML, missing rootfile');
        }

        const file = entries.find(e => e.fullName === uncompressedFileFullPath);
        if (!file) {
            throw new UnsupportedFormatError(
                `Malformed container.xml, '${uncompressedFileFullPath}' not contained in zip`
            );
        }

        return IOHelper.toString(file.data, this.settings.importer.encoding);
    }

    private _parseDom(dom: XmlDocument): void {
        const root: XmlNode | null = dom.firstElement;
        if (!root) {
            throw new UnsupportedFormatError('Unsupported format');
        }
        this._isBeforeVersion2 = Number.parseFloat(root.getAttribute('version', '1.0')) < 2;
        switch (root.localName) {
            case 'score-partwise':
                this._parsePartwise(root);
                break;
            case 'score-timewise':
                this._parseTimewise(root);
                break;
            default:
                throw new UnsupportedFormatError('Unsupported format');
        }
    }

    private _parsePartwise(element: XmlNode): void {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'credit':
                    this._parseCredit(c);
                    break;
                case 'defaults':
                    this._parseDefaults(c);
                    break;
                case 'identification':
                    this._parseIdentification(c);
                    break;
                // case 'movement-number': Ignored
                case 'movement-title':
                    this._parseMovementTitle(c);
                    break;
                case 'part':
                    this._parsePartwisePart(c);
                    break;
                case 'part-list':
                    this._parsePartList(c);
                    break;
                case 'work':
                    this._parseWork(c);
                    break;
            }
        }
    }

    private _parseTimewise(element: XmlNode): void {
        let index = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'credit':
                    this._parseCredit(c);
                    break;
                case 'defaults':
                    this._parseDefaults(c);
                    break;
                case 'identification':
                    this._parseIdentification(c);
                    break;
                // case 'movement-number': Ignored
                case 'movement-title':
                    this._parseMovementTitle(c);
                    break;
                case 'part-list':
                    this._parsePartList(c);
                    break;
                case 'work':
                    this._parseWork(c);
                    break;
                case 'measure':
                    this._parseTimewiseMeasure(c, index);
                    index++;
                    break;
            }
        }
    }

    private _parseCredit(element: XmlNode) {
        // credit texts are absolutely positioned texts which we don't support
        // but it is very common to place song information in there,
        // we do our best to parse information into our song details

        // only consider first page info
        if (element.getAttribute('page', '1') !== '1') {
            return;
        }

        const creditTypes: string[] = [];
        let firstWords: XmlNode | null = null;

        let fullText = '';

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'credit-type':
                    creditTypes.push(c.innerText);
                    break;
                // case 'link': Ignored
                // case 'bookmark': Ignored
                // case 'credit-image': Not supported
                case 'credit-words':
                    if (firstWords === null) {
                        firstWords = c;
                    }
                    fullText += c.innerText;
                    break;
                // case 'credit-symbol' Not supported
            }
        }

        // we have types defined? awesome, no need to guess
        if (creditTypes.length > 0) {
            for (const type of creditTypes) {
                switch (type) {
                    case 'title':
                        this._score.title = MusicXmlImporter._sanitizeDisplay(fullText);
                        break;
                    case 'subtitle':
                        this._score.subTitle = MusicXmlImporter._sanitizeDisplay(fullText);
                        break;
                    case 'composer':
                        this._score.artist = MusicXmlImporter._sanitizeDisplay(fullText);
                        break;
                    case 'arranger':
                        this._score.artist = MusicXmlImporter._sanitizeDisplay(fullText);
                        break;
                    case 'lyricist':
                        this._score.words = MusicXmlImporter._sanitizeDisplay(fullText);
                        break;
                    case 'rights':
                        this._score.copyright = MusicXmlImporter._sanitizeDisplay(fullText);
                        break;
                    case 'part name':
                        break;
                }
            }
        } else if (firstWords) {
            // here comes the hard part, guessing the credits.

            // position (relative to bottom(!) left)
            //const defaultX = parseInt(firstWords.getAttribute('default-x', '0'));
            //const defaultY = parseInt(firstWords.getAttribute('default-y', '0'));

            //const fontSize = parseInt(firstWords.getAttribute('font-size', '0'));
            const justify = firstWords.getAttribute('font-size', '0');
            const valign = firstWords.getAttribute('font-size', 'top');
            const halign = firstWords.getAttribute('halign', 'left');

            // titles are typically centered on top, use it there if
            // there is no info about it yet
            if (valign === 'top') {
                // indicator for copyright? so be it
                if (
                    fullText.includes('copyright') ||
                    fullText.includes('Copyright') ||
                    fullText.includes('©') ||
                    fullText.includes('(c)') ||
                    fullText.includes('(C)')
                ) {
                    this._score.copyright = MusicXmlImporter._sanitizeDisplay(fullText);
                    return;
                }

                // title and subtitle are typically centered,
                // use the typical alphaTab placement as reference for valid props
                if (halign === 'center' || justify === 'center') {
                    if (this._score.title.length === 0) {
                        this._score.title = MusicXmlImporter._sanitizeDisplay(fullText);
                        return;
                    }

                    if (this._score.subTitle.length === 0) {
                        this._score.subTitle = MusicXmlImporter._sanitizeDisplay(fullText);
                        return;
                    }

                    if (this._score.album.length === 0) {
                        this._score.album = MusicXmlImporter._sanitizeDisplay(fullText);
                        return;
                    }
                } else if (halign === 'right' || justify === 'right') {
                    // in alphaTab only `music` is right
                    if (this._score.music.length === 0) {
                        this._score.music = MusicXmlImporter._sanitizeDisplay(fullText);
                        return;
                    }
                }

                // from here we simply fallback to filling any remaining information (first one wins approach)
                if (this._score.artist.length === 0) {
                    this._score.artist = MusicXmlImporter._sanitizeDisplay(fullText);
                    return;
                }

                if (this._score.words.length === 0) {
                    this._score.words = MusicXmlImporter._sanitizeDisplay(fullText);
                    return;
                }
            }
        }
    }

    private static _sanitizeDisplay(text: string): string {
        return text.replaceAll('\r', '').replaceAll('\n', ' ').replaceAll('\t', '  ');
    }

    // visual aspects of credits are ignored
    // #parseCredit(element: XmlNode) { }

    // apart from the page and system widths, the visual aspects of music notation are ignored.
    // with https://github.com/CoderLine/alphaTab/issues/1949 we could use some more information
    // but we also need the "real" page layout (or parchment) for some alignment aspects.
    // also for some styling stuff we need the settings as part of the renderstylesheet.
    private _parseDefaults(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'scaling': Ignored
                // case 'concert-score': Ignored
                case 'page-layout':
                    this._parsePageLayout(c);
                    break;
                case 'system-layout': {
                    const margins = c.findChildElement('system-margins');
                    if (margins !== null) {
                        const left = MusicXmlImporter._parseChildNumber(margins, 'left-margin');
                        const right = MusicXmlImporter._parseChildNumber(margins, 'right-margin');
                        this._systemLeftMargin = Number.isNaN(left) ? 0 : left;
                        this._systemRightMargin = Number.isNaN(right) ? 0 : right;
                    }
                    break;
                }
                // case 'staff-layout': Ignored
                // case 'appearance': Ignored
                // case 'music-font': Ignored
                // case 'word-font': Ignored
                // case 'lyric-font': Ignored
                // case 'lyric-language': Ignored
            }
        }
    }

    /**
     * Reads the width of the page without the page margins of both pages or odd pages, else of the first margins.
     */
    private _parsePageLayout(element: XmlNode) {
        let pageWidth = Number.NaN;
        let firstMargins: XmlNode | null = null;
        let margins: XmlNode | null = null;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'page-width':
                    pageWidth = Number.parseFloat(c.innerText);
                    break;
                case 'page-margins': {
                    if (firstMargins === null) {
                        firstMargins = c;
                    }
                    const type = c.getAttribute('type', '');
                    if (margins === null && (type === 'both' || type === 'odd')) {
                        margins = c;
                    }
                    break;
                }
            }
        }
        if (margins === null) {
            margins = firstMargins;
        }
        if (margins !== null) {
            this._pageContentWidth =
                pageWidth -
                MusicXmlImporter._parseChildNumber(margins, 'left-margin') -
                MusicXmlImporter._parseChildNumber(margins, 'right-margin');
        }
    }

    /**
     * The number in the first child element with the given name, `NaN` if there is none.
     */
    private static _parseChildNumber(element: XmlNode, name: string): number {
        const c = element.findChildElement(name);
        return c !== null ? Number.parseFloat(c.innerText) : Number.NaN;
    }

    private _parseIdentification(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'creator':
                    if (c.attributes.has('type')) {
                        switch (c.attributes.get('type')!) {
                            case 'composer':
                                this._score.artist = MusicXmlImporter._sanitizeDisplay(c.innerText);
                                break;
                            case 'lyricist':
                                this._score.words = MusicXmlImporter._sanitizeDisplay(c.innerText);
                                break;
                            case 'arranger':
                                this._score.music = MusicXmlImporter._sanitizeDisplay(c.innerText);
                                break;
                        }
                    } else {
                        this._score.artist = MusicXmlImporter._sanitizeDisplay(c.innerText);
                    }
                    break;
                case 'rights':
                    if (this._score.copyright.length > 0) {
                        this._score.copyright += ', ';
                    }
                    this._score.copyright += c.innerText;
                    if (c.attributes.has('type')) {
                        this._score.copyright += ` (${c.attributes.get('type')})`;
                    }
                    break;
                case 'encoding':
                    this._parseEncoding(c);
                    break;
                // case 'source': Ignored
                // case 'relation': Ignored
                // case 'miscellaneous': Ignored
            }
        }
    }
    private _parseEncoding(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'encoding-date': Ignored
                case 'encoder':
                    if (this._score.tab.length > 0) {
                        this._score.tab += ', ';
                    }
                    this._score.tab += c.innerText;
                    if (c.attributes.has('type')) {
                        this._score.tab += ` (${c.attributes.get('type')})`;
                    }
                    break;
                case 'software':
                    // Finale and Sibelius write the end of octave shifts before the last shifted note
                    // (see MusicXML test suite 33da, MuseScore import)
                    const software = c.innerText.toLowerCase();
                    if (
                        software.indexOf('finale') >= 0 ||
                        software.indexOf('sibelius') >= 0 ||
                        software.indexOf('dolet') >= 0
                    ) {
                        this._octaveShiftEndsBeforeLastNote = true;
                    }
                    if (software.indexOf('guitar pro') >= 0) {
                        this._isGuitarPro = true;
                    }
                    break;
                case 'encoding-description':
                    this._score.notices += MusicXmlImporter._sanitizeDisplay(c.innerText);
                    break;
                case 'supports':
                    this._parseSupports(c);
                    break;
            }
        }
    }

    private _parseSupports(element: XmlNode) {
        if (element.getAttribute('element', '') !== 'print' || element.getAttribute('attribute', '') !== 'new-system') {
            return;
        }
        switch (element.getAttribute('type', '')) {
            case 'yes':
                if (element.getAttribute('value', 'yes') === 'yes') {
                    this._declaresAllSystemBreaks = true;
                }
                break;
            case 'no':
                this._declaresNoSystemBreaks = true;
                break;
        }
    }

    private _parseMovementTitle(element: XmlNode) {
        if (this._score.title.length === 0) {
            // we have no "work title", then use the "movement title" as main title
            this._score.title = MusicXmlImporter._sanitizeDisplay(element.innerText);
        } else {
            // we have a "work title", then use the "movement title" as subtitle
            this._score.subTitle = MusicXmlImporter._sanitizeDisplay(element.innerText);
        }
    }

    private _parsePartList(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'part-group': Ignore
                // We currently ignore information from part-group
                // The Track > Staff structure is handled by the <staff /> element on measure level
                // we only support automatic placement of brackets/braces, not explicit.
                case 'score-part':
                    this._parseScorePart(c);
                    break;
            }
        }
    }

    private _parseScorePart(element: XmlNode) {
        const track = new Track();
        track.ensureStaveCount(1);
        this._score.addTrack(track);

        const id = element.attributes.get('id')!;
        const trackInfo = new TrackInfo(track);
        this._idToTrackInfo.set(id, trackInfo);
        this._indexToTrackInfo.set(track.index, trackInfo);

        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'identification': Ignored, no part-wise information.
                // case 'part-link': Not supported
                case 'part-name':
                    track.name = MusicXmlImporter._sanitizeDisplay(c.innerText);
                    break;
                case 'part-name-display':
                    track.name = this._parsePartDisplayAsText(c);
                    break;
                case 'part-abbreviation':
                    track.shortName = MusicXmlImporter._sanitizeDisplay(c.innerText);
                    break;
                case 'part-abbreviation-display':
                    track.shortName = this._parsePartDisplayAsText(c);
                    break;
                // case 'group': Ignored
                case 'score-instrument':
                    this._parseScoreInstrument(c, trackInfo);
                    break;
                // case 'player': Ignored
                case 'midi-device':
                    if (c.attributes.has('port')) {
                        track.playbackInfo.port = Number.parseInt(c.attributes.get('port')!, 10);
                    }
                    break;
                case 'midi-instrument':
                    this._parseScorePartMidiInstrument(c, trackInfo);
                    break;
            }
        }

        if (trackInfo.firstArticulation) {
            if (trackInfo.firstArticulation.outputMidiProgram >= 0) {
                track.playbackInfo.program = trackInfo.firstArticulation.outputMidiProgram;
            }
            if (trackInfo.firstArticulation.outputMidiBank >= 0) {
                track.playbackInfo.bank = trackInfo.firstArticulation.outputMidiBank;
            }
            if (trackInfo.firstArticulation.outputBalance >= 0) {
                track.playbackInfo.balance = trackInfo.firstArticulation.outputBalance;
            }
            if (trackInfo.firstArticulation.outputVolume >= 0) {
                track.playbackInfo.volume = trackInfo.firstArticulation.outputVolume;
            }
            if (trackInfo.firstArticulation.outputMidiChannel >= 0) {
                track.playbackInfo.primaryChannel = trackInfo.firstArticulation.outputMidiChannel;
                track.playbackInfo.secondaryChannel = trackInfo.firstArticulation.outputMidiChannel;
            }
        }
    }

    private _parseScoreInstrument(element: XmlNode, trackInfo: TrackInfo) {
        const articulation = new InstrumentArticulationWithPlaybackInfo();
        articulation.name = element.findChildElement('instrument-name')?.innerText ?? '';
        articulation.noteHeadDefault = MusicFontSymbol.NoteheadBlack;
        articulation.noteHeadHalf = MusicFontSymbol.NoteheadHalf;
        articulation.noteHeadWhole = MusicFontSymbol.NoteheadWhole;
        if (!trackInfo.firstArticulation) {
            trackInfo.firstArticulation = articulation;
        }
        trackInfo.instruments.set(element.getAttribute('id', ''), articulation);
    }

    private _parseScorePartMidiInstrument(element: XmlNode, trackInfo: TrackInfo) {
        const id = element.getAttribute('id', '');
        if (!trackInfo.instruments.has(id)) {
            return;
        }
        const articulation = trackInfo.instruments.get(id)!;

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'midi-channel':
                    articulation.outputMidiChannel = Number.parseInt(c.innerText, 10) - 1;
                    break;
                // case 'midi-name': Ignored
                case 'midi-bank':
                    articulation.outputMidiBank = Number.parseInt(c.innerText, 10) - 1;
                    break;
                case 'midi-program':
                    articulation.outputMidiProgram = Number.parseInt(c.innerText, 10) - 1;
                    break;
                case 'midi-unpitched':
                    articulation.outputMidiNumber = Number.parseInt(c.innerText, 10) - 1;
                    articulation.isUnpitched = true;
                    break;
                case 'volume':
                    articulation.outputVolume = MusicXmlImporter._interpolatePercent(Number.parseFloat(c.innerText));
                    break;
                case 'pan':
                    articulation.outputBalance = MusicXmlImporter._interpolatePan(Number.parseFloat(c.innerText));
                    break;
                // case 'elevation': Ignored
            }
        }

        articulation.id = PercussionMapper.tryMatchKnownArticulation(articulation);
        if (articulation.id < 0) {
            articulation.id = 0;
        }
    }

    private static _interpolatePercent(value: number) {
        return MusicXmlImporter._interpolate(0, 100, 0, 16, value) | 0;
    }

    private static _interpolatePan(value: number) {
        return MusicXmlImporter._interpolate(-90, 90, 0, 16, value) | 0;
    }

    private static _interpolate(
        inputStart: number,
        inputEnd: number,
        outputStart: number,
        outputEnd: number,
        value: number
    ): number {
        const t = (value - inputStart) / (inputEnd - inputStart);
        return outputStart + (outputEnd - outputStart) * t;
    }

    private _parsePartDisplayAsText(element: XmlNode): string {
        let text = '';
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'display-text':
                    text += c.innerText;
                    break;
                case 'accidental-text':
                    // to our best to have a plain text accidental using the unicode blocks
                    // we don't have a SmuFL Text font in place there to use MusicFontSymbols
                    switch (c.innerText) {
                        case 'sharp':
                            text += '♯';
                            break;
                        case 'natural':
                            text += '♮';
                            break;
                        case 'flat':
                            text += '♭';
                            break;
                        case 'double-sharp':
                            text += '𝄪';
                            break;
                        case 'sharp-sharp':
                            text += '♯♯';
                            break;
                        case 'flat-flat':
                            text += '𝄫';
                            break;
                        case 'natural-sharp':
                            text += '♮♯';
                            break;
                        case 'natural-flat':
                            text += '♮♭';
                            break;
                        // case 'quarter-flat': Not supported
                        // case 'quarter-sharp': Not supported
                        // case 'three-quarters-flat': Not supported
                        // case 'three-quarters-sharp': Not supported
                        case 'sharp-down':
                            text += '𝄱';
                            break;
                        case 'sharp-up':
                            text += '𝄰';
                            break;
                        case 'natural-down':
                            text += '𝄯';
                            break;
                        case 'natural-up':
                            text += '𝄮';
                            break;
                        case 'flat-down':
                            text += '𝄭';
                            break;
                        case 'flat-up':
                            text += '𝄬';
                            break;
                        // case 'double-sharp-down': Not supported
                        // case 'double-sharp-up': Not supported
                        // case 'flat-flat-down': Not supported
                        // case 'flat-flat-up': Not supported
                        case 'arrow-down':
                            text += '↓';
                            break;
                        case 'arrow-up':
                            text += '↑';
                            break;
                        case 'triple-sharp':
                            text += '♯𝄪';
                            break;
                        case 'triple-flat':
                            text += '𝄬𝄬𝄬';
                            break;
                        // case 'slash-quarter-sharp': Not supported
                        // case 'slash-sharp': Not supported
                        // case 'slash-flat': Not supported
                        // case 'double-slash-flat': Not supported
                        case 'sharp-1':
                            text += '♯¹';
                            break;
                        case 'sharp-2':
                            text += '♯²';
                            break;
                        case 'sharp-3':
                            text += '♯³';
                            break;
                        case 'sharp-4':
                            text += '♯⁴';
                            break;
                        case 'sharp-5':
                            text += '♯⁵';
                            break;
                        case 'flat-1':
                            text += '♭¹';
                            break;
                        case 'flat-2':
                            text += '♭²';
                            break;
                        case 'flat-3':
                            text += '♭³';
                            break;
                        case 'flat-4':
                            text += '♭⁴';
                            break;
                        case 'flat-5':
                            text += '♭⁵';
                            break;
                        // case 'sori': Not supported
                        // case 'kokon': Not supported
                        // case 'other': Not supported
                    }

                    break;
            }
        }
        return MusicXmlImporter._sanitizeDisplay(text);
    }

    private _parseWork(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'work-number': Ignored
                // case 'opus': Ignored
                case 'work-title':
                    this._score.title = MusicXmlImporter._sanitizeDisplay(c.innerText);
                    break;
            }
        }
    }

    private _parsePartwisePart(element: XmlNode) {
        const id = element.attributes.get('id');
        if (!id || !this._idToTrackInfo.has(id)) {
            return;
        }
        const track = this._idToTrackInfo.get(id)!.track;
        let index = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'measure':
                    this._parsePartwiseMeasure(c, track, index);
                    index++;
                    break;
            }
        }
    }

    private _parsePartwiseMeasure(element: XmlNode, track: Track, index: number) {
        const masterBar = this._getOrCreateMasterBar(element, index, element.getAttribute('number'));
        this._parseMeasureWidth(element, index);
        const implicit = element.attributes.get('implicit') === 'yes';
        this._parsePartMeasure(element, masterBar, track, implicit);
    }

    private _parseTimewiseMeasure(element: XmlNode, index: number) {
        const masterBar = this._getOrCreateMasterBar(element, index, element.getAttribute('number'));
        this._parseMeasureWidth(element, index);
        const implicit = element.attributes.get('implicit') === 'yes';

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'part':
                    this._parseTimewisePart(c, masterBar, implicit);
                    break;
                case 'print':
                    this._parsePrint(c, masterBar, undefined);
                    break;
            }
        }
    }

    private _parseMeasureWidth(element: XmlNode, index: number) {
        if (!Number.isNaN(this._measureWidths[index])) {
            return;
        }
        const width = Number.parseFloat(element.getAttribute('width', ''));
        if (width > 0) {
            this._measureWidths[index] = width;
            this._measureWidthCount++;
        }
    }

    private _getOrCreateMasterBar(element: XmlNode, index: number, measureNumber: string) {
        const implicit = element.attributes.get('implicit') === 'yes';
        while (this._score.masterBars.length <= index) {
            const newMasterBar = new MasterBar();
            if (implicit) {
                newMasterBar.isAnacrusis = true;
            } else {
                // only store custom numbers which differ from the sequential counting
                // (same counting as Score.finish: implicit bars do not count, custom texts do)
                const number = Number.parseInt(measureNumber, 10);
                if (!Number.isNaN(number)) {
                    if (number !== this._nextBarNumber) {
                        newMasterBar.customBarNumber = number;
                    }
                    this._nextBarNumber = number + 1;
                } else {
                    newMasterBar.customBarNumberText = measureNumber;
                    this._nextBarNumber++;
                }
            }

            this._score.addMasterBar(newMasterBar);
            this._measureWidths.push(Number.NaN);
            this._contentStarts.push(Number.NaN);
            if (newMasterBar.index > 0) {
                newMasterBar.timeSignatureDenominator = newMasterBar.previousMasterBar!.timeSignatureDenominator;
                newMasterBar.timeSignatureNumerator = newMasterBar.previousMasterBar!.timeSignatureNumerator;
                newMasterBar.tripletFeel = newMasterBar.previousMasterBar!.tripletFeel;
            }
        }

        const masterBar = this._score.masterBars[index];
        return masterBar;
    }

    private _parseTimewisePart(element: XmlNode, masterBar: MasterBar, implicit: boolean) {
        const id = element.attributes.get('id');
        if (!id || !this._idToTrackInfo.has(id)) {
            return;
        }

        const track = this._idToTrackInfo.get(id)!.track;
        this._parsePartMeasure(element, masterBar, track, implicit);
    }

    // current measure state

    /**
     * The current musical position within the bar.
     */
    private _musicalPosition: number = 0;

    /**
     * The last known beat which was parsed. Might be used
     * to access the current voice/staff (e.g. on rests when we don't have notes)
     */
    private _lastBeat: Beat | null = null;

    /**
     * The grace beats which are not followed by a note yet.
     */
    private _openGraceBeats: Beat[] = [];

    /**
     * The harmonic groups of the last created beat, by their group number.
     */
    private _harmonicGroups = new Map<string, MusicXmlHarmonicGroup>();

    private _parsePartMeasure(element: XmlNode, masterBar: MasterBar, track: Track, implicit: boolean) {
        this._musicalPosition = 0;
        this._lastBeat = null;

        // bars within an alternate ending
        const info = this._indexToTrackInfo.get(track.index)!;
        masterBar.alternateEndings = masterBar.alternateEndings | info.openEndings;

        const barLines: XmlNode[] = [];

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'note':
                    this._parseNote(c, masterBar, track);
                    break;
                case 'backup':
                    this._parseBackup(c);
                    break;
                case 'forward':
                    this._parseForward(c);
                    break;
                case 'direction':
                    this._parseDirection(c, masterBar, track);
                    break;
                case 'attributes':
                    this._parseAttributes(c, masterBar, track);
                    break;
                case 'harmony':
                    this._parseHarmony(c, masterBar, track);
                    break;
                // case 'figured-bass': Not supported
                case 'print':
                    this._parsePrint(c, masterBar, track);
                    break;
                case 'sound':
                    this._parseSound(c, masterBar, track);
                    break;
                // case 'listening': Ignored
                case 'barline':
                    barLines.push(c); // delayed
                    break;
                // case 'grouping': Ignored
                // case 'link': Not supported
                // case 'bookmark': Not supported
            }
        }

        this._finishOpenGraceBeats();
        this._applyChordArticulations();
        this._applyLabelsToMeasure(masterBar, track);

        // parse barline at end of bar (to apply style to all bars of all staves)
        for (const barLine of barLines) {
            this._parseBarLine(barLine, masterBar, track);
        }

        // initial empty staff and voice (if no other elements created something already)
        const staff = this._getOrCreateStaff(track, 0);
        const bar = this._getOrCreateBar(staff, masterBar);

        if (implicit) {
            bar.barNumberDisplay = BarNumberDisplay.Hide;
        } else if (this._barNumberDisplayByTrack.has(track)) {
            bar.barNumberDisplay = this._barNumberDisplayByTrack.get(track)!;
        } else {
            bar.barNumberDisplay = this._barNumberDisplayAllParts;
        }

        // clear measure attribute
        this._keyAllStaves = null;
    }

    private _parsePrint(element: XmlNode, masterBar: MasterBar, track: Track | undefined) {
        if (
            masterBar.index > 0 &&
            (element.getAttribute('new-system', 'no') === 'yes' || element.getAttribute('new-page', 'no') === 'yes')
        ) {
            this._systemBreaks.add(masterBar.index);
        }

        let newDisplay: BarNumberDisplay | undefined = undefined;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'system-layout':
                    this._parsePrintSystemLayout(c, masterBar.index);
                    break;
                case 'measure-numbering':
                    switch (c.innerText) {
                        case 'none':
                            newDisplay = BarNumberDisplay.Hide;
                            break;
                        case 'measure':
                            newDisplay = BarNumberDisplay.AllBars;
                            break;
                        case 'system':
                            newDisplay = BarNumberDisplay.FirstOfSystem;
                            break;
                    }
                    break;
            }
        }

        if (newDisplay === undefined) {
            return;
        }
        if (track === undefined) {
            this._barNumberDisplayAllParts = newDisplay;
            this._barNumberDisplayByTrack.clear();
        } else {
            this._barNumberDisplayByTrack.set(track, newDisplay);
        }
    }

    /**
     * Reads the system margins of the system starting at the given bar, the first part writing them wins.
     */
    private _parsePrintSystemLayout(element: XmlNode, barIndex: number) {
        const margins = element.findChildElement('system-margins');
        if (margins === null || this._printSystemLeftMargins.has(barIndex)) {
            return;
        }
        this._printSystemLeftMargins.set(barIndex, MusicXmlImporter._parseChildNumber(margins, 'left-margin'));
        this._printSystemRightMargins.set(barIndex, MusicXmlImporter._parseChildNumber(margins, 'right-margin'));
    }

    private _parseBarLine(element: XmlNode, masterBar: MasterBar, track: Track) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'bar-style':
                    this._parseBarStyle(c, masterBar, track, element.getAttribute('location', 'right'));
                    break;
                // case 'footnote' Ignored
                // case 'level' Ignored
                // case 'wavy-line' Ignored
                // case 'segno': Ignored (use directions)
                // case 'coda': Ignored (use directions)
                // case 'fermata': Ignored (on barline, they exist on beat notations)
                case 'ending':
                    this._parseEnding(c, masterBar, track);
                    break;
                case 'repeat':
                    this._parseRepeat(c, masterBar);
                    break;
            }
        }
    }

    private _parseRepeat(element: XmlNode, masterBar: MasterBar): void {
        const direction: string = element.getAttribute('direction');
        let times: number = Number.parseInt(element.getAttribute('times'), 10);
        if (times < 0 || Number.isNaN(times)) {
            times = 2;
        }
        if (direction === 'backward') {
            masterBar.repeatCount = times;
        } else if (direction === 'forward') {
            masterBar.isRepeatStart = true;
        }
    }

    private _parseEnding(element: XmlNode, masterBar: MasterBar, track: Track): void {
        const numbers = element
            .getAttribute('number')
            .split(',')
            .map(v => Number.parseInt(v, 10));

        let flags = 0;
        for (const num of numbers) {
            flags = flags | ((0x01 << (num - 1)) & 0xff);
        }

        // the endings of the master bar are the union of all parts
        masterBar.alternateEndings = masterBar.alternateEndings | flags;
        const info = this._indexToTrackInfo.get(track.index)!;
        switch (element.getAttribute('type', '')) {
            case 'start':
                info.openEndings = info.openEndings | flags;
                break;
            case 'stop':
            case 'discontinue':
                info.openEndings = info.openEndings & ~flags;
                break;
            // case 'continue': keep
        }
    }

    private _parseBarStyle(element: XmlNode, masterBar: MasterBar, track: Track, location: string) {
        let style = BarLineStyle.Automatic;

        switch (element.innerText) {
            case 'dashed':
                style = BarLineStyle.Dashed;
                break;
            case 'dotted':
                style = BarLineStyle.Dotted;
                break;
            case 'heavy':
                style = BarLineStyle.Heavy;
                break;
            case 'heavy-heavy':
                style = BarLineStyle.HeavyHeavy;
                break;
            case 'heavy-light':
                style = BarLineStyle.HeavyLight;
                break;
            case 'light-heavy':
                style = BarLineStyle.LightHeavy;
                break;
            case 'light-light':
                style = BarLineStyle.LightLight;
                break;
            case 'none':
                style = BarLineStyle.None;
                break;
            case 'regular':
                style = BarLineStyle.Regular;
                break;
            case 'short':
                style = BarLineStyle.Short;
                break;
            case 'tick':
                style = BarLineStyle.Tick;
                break;
        }

        for (const s of track.staves) {
            const bar = this._getOrCreateBar(s, masterBar);
            switch (location) {
                case 'left':
                    bar.barLineLeft = style;
                    break;
                case 'right':
                    bar.barLineRight = style;
                    break;
            }
        }
    }

    private _parseSound(element: XmlNode, masterBar: MasterBar, track: Track) {
        this._parseSoundPlayback(element, masterBar, track);
        this._parseSoundDirections(element, masterBar);

        // no marking is written in the measure for such a tempo
        const tempo = Number.parseFloat(element.getAttribute('tempo', ''));
        if (tempo > 0) {
            const ratioPosition = this._musicalPosition / masterBar.calculateDuration(false);
            this._addTempo(masterBar, ratioPosition, tempo, false, false);
        }
    }

    /**
     * Applies the instrument, swing and balance changes of a `<sound>` (measure or direction level).
     */
    private _parseSoundPlayback(element: XmlNode, masterBar: MasterBar, track: Track) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'instrument-change': Ignored
                // case 'midi-device': Ignored
                case 'midi-instrument':
                    this._parseSoundMidiInstrument(c, track);
                    break;
                // case 'play': Ignored
                case 'swing':
                    this._parseSwing(c, masterBar);
                    break;
                case 'offset':
                    break;
            }
        }

        // damper-pedal="" Ignored -> Handled via pedal direction
        // dynamics="" Ignored -> Handled via dynamics direction
        // elevation="" Ignored
        // forward-repeat="" Ignored
        // pizzicato="" Ignored
        // pizzicato="" Ignored
        // soft-pedal="" Ignored
        // sostenuto-pedal="" Ignored
        // time-only="" Ignored

        if (element.attributes.has('pan')) {
            this._addSoundChange(
                track,
                AutomationType.Balance,
                MusicXmlImporter._interpolatePan(Number.parseFloat(element.attributes.get('pan')!))
            );
        }
    }

    /**
     * Applies the jump and marker attributes of a `<sound>` (measure or direction level) as directions.
     * @returns true if any direction was applied.
     */
    private _parseSoundDirections(element: XmlNode, masterBar: MasterBar): boolean {
        let hasDirections = false;
        if (element.attributes.has('coda')) {
            masterBar.addDirection(Direction.TargetCoda);
            hasDirections = true;
        }

        if (element.attributes.has('tocoda')) {
            masterBar.addDirection(Direction.JumpDaCoda);
            hasDirections = true;
        }

        // yes-no typed, "no" means no jump
        if (element.getAttribute('dacapo', 'no') !== 'no') {
            masterBar.addDirection(Direction.JumpDaCapo);
            hasDirections = true;
        }

        if (element.attributes.has('dalsegno')) {
            masterBar.addDirection(Direction.JumpDalSegno);
            hasDirections = true;
        }

        if (element.attributes.has('fine')) {
            masterBar.addDirection(Direction.TargetFine);
            hasDirections = true;
        }

        if (element.attributes.has('segno')) {
            masterBar.addDirection(Direction.TargetSegno);
            hasDirections = true;
        }

        return hasDirections;
    }

    /**
     * The texts (normalized via {@link _normalizeDirectionLabel}) with which `<words>` print the directions
     * of the `<sound>` attributes. Such words are only the visual counterpart of the direction which renders its
     * own label, they are not added as additional beat text. Any other words next to a jump are kept as text.
     * Covers the default labels of the MuseScore export and the spelled-out forms, but no double segno/coda
     * or numbered forms as the directions are not mapped to their double variants.
     */
    private static readonly _soundDirectionLabels: Map<string, string[]> = new Map<string, string[]>([
        ['dacapo', ['dc', 'dacapo', 'dcalfine', 'dacapoalfine', 'dcalcoda', 'dacapoalcoda']],
        [
            'dalsegno',
            [
                'ds',
                'dalsegno',
                'delsegno',
                'dsalfine',
                'dalsegnoalfine',
                'delsegnoalfine',
                'dsalcoda',
                'dalsegnoalcoda',
                'delsegnoalcoda'
            ]
        ],
        ['tocoda', ['tocoda', 'dacoda']],
        ['fine', ['fine']],
        ['coda', ['coda']],
        ['segno', ['segno']]
    ]);

    /**
     * Lower-cases the text and removes dots and whitespace ("D. C. al Coda" -> "dcalcoda").
     */
    private static _normalizeDirectionLabel(text: string): string {
        const lower = text.toLowerCase();
        let normalized = '';
        for (let i = 0; i < lower.length; i++) {
            const c = lower.charAt(i);
            if (c !== '.' && c !== ' ' && c !== '\t' && c !== '\r' && c !== '\n' && c !== '\u00a0') {
                normalized += c;
            }
        }
        return normalized;
    }

    private static _isSoundDirectionLabel(words: string, sound: XmlNode): boolean {
        const normalized = MusicXmlImporter._normalizeDirectionLabel(words);
        for (const [attribute, labels] of MusicXmlImporter._soundDirectionLabels) {
            if (sound.attributes.has(attribute) && labels.indexOf(normalized) >= 0) {
                return true;
            }
        }
        return false;
    }

    private _parseSwing(element: XmlNode, masterBar: MasterBar) {
        let first = 0;
        let second = 0;
        let swingType: Duration | null = null;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'straight':
                    masterBar.tripletFeel = TripletFeel.NoTripletFeel;
                    return;
                case 'first':
                    first = Number.parseInt(c.innerText, 10);
                    break;
                case 'second':
                    second = Number.parseInt(c.innerText, 10);
                    break;
                case 'swing-type':
                    swingType = this._parseBeatDuration(c);
                    break;
                // case 'swing-style': Ignored
            }
        }

        // spec is a bit vague here
        if (!swingType) {
            swingType = Duration.Eighth;
        }

        if (swingType === Duration.Eighth) {
            if (first === 2 && second === 1) {
                masterBar.tripletFeel = TripletFeel.Triplet8th;
            } else if (first === 3 && second === 1) {
                masterBar.tripletFeel = TripletFeel.Dotted8th;
            } else if (first === 1 && second === 3) {
                masterBar.tripletFeel = TripletFeel.Scottish8th;
            }
        } else if (swingType === Duration.Sixteenth) {
            if (first === 2 && second === 1) {
                masterBar.tripletFeel = TripletFeel.Triplet16th;
            } else if (first === 3 && second === 1) {
                masterBar.tripletFeel = TripletFeel.Dotted16th;
            } else if (first === 1 && second === 3) {
                masterBar.tripletFeel = TripletFeel.Scottish16th;
            }
        }
    }

    /**
     * The tempos which are only known from a `<metronome>`.
     */
    private _metronomeTempos: Set<Automation> = new Set<Automation>();
    /**
     * All beats in document order (see {@link MusicXmlSpanPosition.sequence}).
     */
    private _beats: Beat[] = [];

    /**
     * The placement of a span element at the current cursor.
     */
    private _placement(masterBar: MasterBar, staffIndex: number, voice: string, offset: number): MusicXmlSpanPlacement {
        return {
            staffIndex: staffIndex,
            voice: voice,
            position: {
                barIndex: masterBar.index,
                ticks: this._musicalPosition,
                offset: offset,
                sequence: this._beats.length
            }
        };
    }

    /**
     * Changes the sound of the part with its next beat.
     */
    private _addSoundChange(track: Track, type: AutomationType, value: number) {
        const automation = new Automation();
        automation.type = type;
        automation.value = value;
        this._indexToTrackInfo.get(track.index)!.pendingSoundChanges.push(automation);
    }

    private _parseSoundMidiInstrument(element: XmlNode, track: Track) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'midi-channel': Ignored
                // case 'midi-name': Ignored
                case 'midi-bank':
                    this._addSoundChange(track, AutomationType.Bank, Number.parseInt(c.innerText, 10) - 1);
                    break;
                case 'midi-program':
                    this._addSoundChange(track, AutomationType.Instrument, Number.parseInt(c.innerText, 10) - 1);
                    break;
                // case 'midi-unpitched': Ignored
                case 'volume':
                    this._addSoundChange(
                        track,
                        AutomationType.Volume,
                        MusicXmlImporter._interpolatePercent(Number.parseFloat(c.innerText))
                    );
                    break;
                case 'pan':
                    this._addSoundChange(
                        track,
                        AutomationType.Balance,
                        MusicXmlImporter._interpolatePan(Number.parseFloat(c.innerText))
                    );
                    break;
                // case 'elevation': Ignored
            }
        }
    }

    /**
     * Adds a text or chord to the next beat of the staff, or of the part without staff.
     */
    private _addLabel(track: Track, barIndex: number, staffIndex: number, text: string, chord: Chord | null) {
        this._indexToTrackInfo.get(track.index)!.pendingLabels.push({
            staffIndex,
            barIndex,
            ticks: this._musicalPosition,
            text,
            chord
        });
    }

    private static _applyLabel(label: MusicXmlLabel, beat: Beat, staff: Staff) {
        const text = beat.text ?? '';
        // some files write the same text once per player of the staff
        if (label.text.length > 0 && ` ${text} `.indexOf(` ${label.text} `) < 0) {
            beat.text = text.length > 0 ? `${text} ${label.text}` : label.text;
        }
        if (label.chord !== null && beat.chordId === null) {
            beat.chordId = label.chord.uniqueId;
            staff.addChord(beat.chordId!, label.chord);
        }
    }

    /**
     * Applies the texts and chords which are written after the beat at their position.
     */
    private _applyLabelsToMeasure(masterBar: MasterBar, track: Track) {
        const info = this._indexToTrackInfo.get(track.index)!;
        info.pendingLabels = info.pendingLabels.filter(label => {
            const staff = this._getOrCreateStaff(track, Math.max(0, label.staffIndex));
            let next: Beat | null = null;
            for (const voice of this._getOrCreateBar(staff, masterBar).voices) {
                for (const beat of voice.beats) {
                    if (
                        !beat.isEmpty &&
                        beat.displayStart > label.ticks - 1 &&
                        (next === null || beat.displayStart < next.displayStart)
                    ) {
                        next = beat;
                    }
                }
            }
            if (next !== null) {
                MusicXmlImporter._applyLabel(label, next, staff);
            }
            return next === null;
        });
    }

    /**
     * Applies the texts and chords at the end of a part to its last beat.
     */
    private _applyLabelsToLastBeat(info: TrackInfo) {
        for (const label of info.pendingLabels) {
            const staff = this._getOrCreateStaff(info.track, Math.max(0, label.staffIndex));
            let last: Beat | null = null;
            for (let i = staff.bars.length - 1; i >= 0 && last === null; i--) {
                const voices = staff.bars[i].voices;
                if (voices.length > 0 && voices[0].beats.length > 0) {
                    last = voices[0].beats[voices[0].beats.length - 1];
                }
            }
            if (last !== null) {
                MusicXmlImporter._applyLabel(label, last, staff);
            }
        }
        info.pendingLabels = [];
    }

    private _parseHarmony(element: XmlNode, masterBar: MasterBar, track: Track) {
        const chord = new Chord();
        let hasRoot = true;
        let bass = '';
        let staffIndex = -1;
        let degreeParenthesis = false;
        let degree = '';
        for (const childNode of element.childElements()) {
            switch (childNode.localName) {
                case 'root':
                    chord.name = this._parseHarmonyPitch(childNode, 'root');
                    break;
                case 'bass':
                    bass = this._parseHarmonyPitch(childNode, 'bass');
                    break;
                case 'staff':
                    staffIndex = Number.parseInt(childNode.innerText, 10) - 1;
                    break;
                case 'kind':
                    const kind = this._parseHarmonyKind(childNode);
                    hasRoot = childNode.innerText !== 'none';
                    chord.name = hasRoot ? chord.name + kind : kind;
                    if (childNode.getAttribute('parentheses-degrees', 'no') === 'yes') {
                        degreeParenthesis = true;
                    }
                    break;
                case 'frame':
                    this._parseHarmonyFrame(childNode, chord);
                    break;
                case 'degree':
                    degree += this._parseDegree(childNode);
                    break;
            }
        }

        if (degree) {
            chord.name += degreeParenthesis ? `(${degree})` : degree;
        }
        if (hasRoot && bass && chord.name.indexOf('/') < 0) {
            chord.name += `/${bass}`;
        }

        if (element.getAttribute('print-frame', 'no') === 'yes') {
            chord.showDiagram = true;
            this._score.stylesheet.globalDisplayChordDiagramsInScore = true;
        }

        if (element.getAttribute('print-object', 'yes') === 'yes') {
            chord.showDiagram = true;
        }

        this._addLabel(track, masterBar.index, staffIndex, '', chord);
    }

    private _parseDegree(element: XmlNode) {
        let value = '';
        let alter = '';
        let type = '';
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'degree-value':
                    value = c.innerText;
                    break;
                case 'degree-alter':
                    switch (c.innerText) {
                        case '-1':
                            alter = '♭';
                            break;
                        case '1':
                            alter = '♯';
                            break;
                    }
                    break;
                case 'degree-type':
                    type += c.getAttribute('text', c.innerText === 'subtract' ? 'no' : '');
                    break;
            }
        }

        return `${type}${alter}${value}`;
    }

    private _parseHarmonyPitch(element: XmlNode, prefix: string): string {
        let rootStep: string = '';
        let rootAlter: string = '';
        for (const c of element.childElements()) {
            switch (c.localName.substring(prefix.length)) {
                case '-step':
                    rootStep = c.innerText;
                    break;
                case '-alter':
                    switch (Number.parseFloat(c.innerText)) {
                        case -2:
                            rootAlter = 'bb';
                            break;
                        case -1:
                            rootAlter = 'b';
                            break;
                        case 0:
                            rootAlter = '';
                            break;
                        case 1:
                            rootAlter = '#';
                            break;
                        case 2:
                            rootAlter = '##';
                            break;
                    }
                    break;
            }
        }
        return rootStep + rootAlter;
    }

    private _parseHarmonyKind(xmlNode: XmlNode): string {
        const kindText: string = xmlNode.getAttribute('text');
        let resultKind: string = '';
        if (kindText) {
            // the abbreviation is already provided
            resultKind = kindText;
        } else {
            const kindContent: string = xmlNode.innerText;
            switch (kindContent) {
                // triads
                case 'major':
                    resultKind = '';
                    break;
                case 'minor':
                    resultKind = 'm';
                    break;
                // Sevenths
                case 'augmented':
                    resultKind = '+';
                    break;
                case 'diminished':
                    resultKind = '\u25CB';
                    break;
                case 'dominant':
                    resultKind = '7';
                    break;
                case 'major-seventh':
                    resultKind = '7M';
                    break;
                case 'minor-seventh':
                    resultKind = 'm7';
                    break;
                case 'diminished-seventh':
                    resultKind = '\u25CB7';
                    break;
                case 'augmented-seventh':
                    resultKind = '+7';
                    break;
                case 'half-diminished':
                    resultKind = '\u2349';
                    break;
                case 'major-minor':
                    resultKind = 'mMaj';
                    break;
                // Sixths
                case 'major-sixth':
                    resultKind = 'maj6';
                    break;
                case 'minor-sixth':
                    resultKind = 'm6';
                    break;
                // Ninths
                case 'dominant-ninth':
                    resultKind = '9';
                    break;
                case 'major-ninth':
                    resultKind = 'maj9';
                    break;
                case 'minor-ninth':
                    resultKind = 'm9';
                    break;
                // 11ths
                case 'dominant-11th':
                    resultKind = '11';
                    break;
                case 'major-11th':
                    resultKind = 'maj11';
                    break;
                case 'minor-11th':
                    resultKind = 'm11';
                    break;
                // 13ths
                case 'dominant-13th':
                    resultKind = '13';
                    break;
                case 'major-13th':
                    resultKind = 'maj13';
                    break;
                case 'minor-13th':
                    resultKind = 'm13';
                    break;
                // Suspended
                case 'suspended-second':
                    resultKind = 'sus2';
                    break;
                case 'suspended-fourth':
                    resultKind = 'sus4';
                    break;
                case 'Neapolitan':
                    resultKind = '♭II';
                    break;
                case 'Italian':
                    resultKind = 'It⁺⁶';
                    break;
                case 'French':
                    resultKind = 'Fr⁺⁶';
                    break;
                case 'German':
                    resultKind = 'Ger⁺⁶';
                    break;
                case 'power':
                    resultKind = '5';
                    break;
                case 'none':
                    resultKind = 'N.C.';
                    break;
                case 'other':
                    resultKind = '';
                    break;
                default:
                    resultKind = kindContent;
                    break;
            }
        }

        return resultKind;
    }

    private _parseHarmonyFrame(xmlNode: XmlNode, chord: Chord) {
        for (const frameChild of xmlNode.childElements()) {
            switch (frameChild.localName) {
                case 'frame-strings':
                    const stringsCount: number = Number.parseInt(frameChild.innerText, 10);
                    chord.strings = new Array<number>(stringsCount);
                    for (let i = 0; i < stringsCount; i++) {
                        // set strings unplayed as default
                        chord.strings[i] = -1;
                    }
                    break;
                case 'first-fret':
                    chord.firstFret = Number.parseInt(frameChild.innerText, 10);
                    break;
                case 'frame-note':
                    let stringNo: number | null = null;
                    let fretNo: number | null = null;
                    for (const noteChild of frameChild.childElements()) {
                        switch (noteChild.localName) {
                            case 'string':
                                stringNo = Number.parseInt(noteChild.innerText, 10);
                                break;
                            case 'fret':
                                fretNo = Number.parseInt(noteChild.innerText, 10);
                                if (stringNo && fretNo >= 0) {
                                    chord.strings[stringNo - 1] = fretNo;
                                }
                                break;
                            case 'barre':
                                if (stringNo && fretNo && noteChild.getAttribute('type') === 'start') {
                                    chord.barreFrets.push(fretNo);
                                }
                                break;
                        }
                    }
                    break;
            }
        }
    }

    private _parseAttributes(element: XmlNode, masterBar: MasterBar, track: Track) {
        let staffIndex: number;
        let staff: Staff;
        let bar: Bar;

        // attributes before the first note (also after a <forward>) or after a <backup> to the bar start
        if (this._lastBeat === null || this._musicalPosition < 1e-6) {
            for (const c of element.childElements()) {
                switch (c.localName) {
                    // case 'footnote': Ignored
                    // case 'level': Ignored
                    case 'divisions':
                        this._divisionsPerQuarterNote = Number.parseFloat(c.innerText);
                        break;
                    case 'key':
                        this._parseKey(c, masterBar, track);
                        break;
                    case 'time':
                        this._parseTime(c, masterBar);
                        break;
                    case 'staves':
                        // will create staves
                        track.ensureStaveCount(Number.parseInt(c.innerText, 10));
                        break;
                    // case 'part-symbol': Ignored (https://github.com/CoderLine/alphaTab/issues/1989)
                    // case 'instruments': Ignored, auto-detected via `note/instrument` and handled via instrument articulations
                    case 'clef':
                        staffIndex = Number.parseInt(c.getAttribute('number', '1'), 10) - 1;
                        staff = this._getOrCreateStaff(track, staffIndex);
                        bar = this._getOrCreateBar(staff, masterBar);
                        this._parseClef(c, bar);
                        break;
                    case 'staff-details':
                        staffIndex = Number.parseInt(c.getAttribute('number', '1'), 10) - 1;
                        staff = this._getOrCreateStaff(track, staffIndex);
                        this._parseStaffDetails(c, staff);
                        break;
                    case 'transpose':
                        this._parseTranspose(c, track);
                        break;
                    // case 'for-part': not supported
                    // case 'directive': Ignored
                    case 'measure-style':
                        this._parseMeasureStyle(c, masterBar, track, false);
                        break;
                }
            }
        } else {
            // attribute changes during bar
            for (const c of element.childElements()) {
                switch (c.localName) {
                    // case 'footnote': Ignored
                    // case 'level': Ignored
                    case 'divisions':
                        this._divisionsPerQuarterNote = Number.parseFloat(c.innerText);
                        break;
                    // https://github.com/CoderLine/alphaTab/issues/1991
                    // case 'key': Not supported
                    // case 'time': Not supported
                    // case 'part-symbol': Not supported
                    // case 'instruments': Ignored
                    // case 'clef': Not supported
                    // case 'staff-details': Not supported
                    // case 'transpose': Not supported
                    // case 'for-part': not supported
                    // case 'directive': Ignored
                    case 'measure-style':
                        this._parseMeasureStyle(c, masterBar, track, true);
                        break;
                }
            }
        }
    }

    private _parseMeasureStyle(element: XmlNode, masterBar: MasterBar, track: Track, midBar: boolean) {
        const multipleRest = element.findChildElement('multiple-rest');
        if (multipleRest !== null) {
            this._multipleRests.set(masterBar.index, Number.parseInt(multipleRest.innerText, 10));
        }

        const events: MusicXmlSpanEvent[] = [];
        MusicXmlSpanReader.readMeasureStyle(element, midBar, events);
        if (events.length > 0) {
            // the number of the measure style is the staff it applies to
            const staffIndex = element.attributes.has('number')
                ? Number.parseInt(element.attributes.get('number')!, 10) - 1
                : -1;
            this._indexToTrackInfo
                .get(track.index)!
                .spans.process(events, this._placement(masterBar, staffIndex, '', 0));
        }
    }

    private _parseTranspose(element: XmlNode, track: Track): void {
        let semitones: number = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'diatonic': Not supported
                case 'chromatic':
                    semitones += Number.parseFloat(c.innerText);
                    break;
                case 'octave-change':
                    semitones += Number.parseFloat(c.innerText) * 12;
                    break;
                // case 'double': Not supported
            }
        }

        if (element.attributes.has('number')) {
            const staff = this._getOrCreateStaff(track, Number.parseInt(element.attributes.get('number')!, 10) - 1);
            this._getStaffContext(staff).transpose = semitones;
            staff.displayTranspositionPitch = semitones;
        } else {
            for (const staff of track.staves) {
                this._getStaffContext(staff).transpose = semitones;
                staff.displayTranspositionPitch = semitones;
            }
        }
    }

    private _parseStaffDetails(element: XmlNode, staff: Staff): void {
        let pitches: SpelledPitch[] | null = null;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'staff-type':
                    staff.role = MusicXmlImporter._parseStaffRole(c.innerText);
                    break;
                case 'staff-lines':
                    staff.standardNotationLineCount = Number.parseInt(c.innerText, 10);
                    break;
                // case 'line-detail': Not supported
                case 'staff-tuning':
                    if (pitches === null) {
                        pitches = this._startStaffTuning(staff);
                    }
                    MusicXmlImporter._parseStaffTuning(c, pitches);
                    break;
                case 'capo':
                    staff.capo = Number.parseInt(c.innerText, 10);
                    break;
                // case 'staff-size': Not supported
            }
        }

        if (pitches !== null) {
            staff.stringTuning.pitches = pitches;
        }
    }

    private static _parseStaffRole(value: string): StaffRole {
        switch (value) {
            case 'alternate':
                return StaffRole.Alternate;
            case 'cue':
                return StaffRole.Cue;
            case 'ossia':
                return StaffRole.Ossia;
            case 'editorial':
                return StaffRole.Editorial;
            default:
                return StaffRole.Regular;
        }
    }

    private _startStaffTuning(staff: Staff): SpelledPitch[] {
        if (staff.stringTuning.pitches.length > 0) {
            return staff.stringTuning.pitches.slice();
        }

        staff.showTablature = true;
        staff.showStandardNotation = false;
        const pitches: SpelledPitch[] = [];
        const lowestC = SpelledPitch.fromValue(0, true);
        for (let i = 0; i < staff.standardNotationLineCount; i++) {
            pitches.push(lowestC);
        }
        return pitches;
    }

    private static _parseStaffTuning(element: XmlNode, pitches: SpelledPitch[]): void {
        const line: number = Number.parseInt(element.getAttribute('line'), 10);
        let tuningStep: string = 'C';
        let tuningOctave: string = '';
        let tuningAlter: number = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'tuning-step':
                    tuningStep = c.innerText;
                    break;
                case 'tuning-alter':
                    tuningAlter = Number.parseFloat(c.innerText);
                    tuningAlter = Number.isNaN(tuningAlter) ? 0 : tuningAlter | 0; // no microtones supported
                    break;
                case 'tuning-octave':
                    tuningOctave = c.innerText;
                    break;
            }
        }

        // line 1 is the lowest string, the pitches start with the highest string
        const index = pitches.length - line;
        if (index < 0 || index >= pitches.length) {
            return;
        }

        const natural = ModelUtils.parsePitch(tuningStep + tuningOctave);
        if (natural === null) {
            pitches[index] = SpelledPitch.fromValue(-1 + tuningAlter, true);
        } else if (tuningAlter >= -2 && tuningAlter <= 2) {
            pitches[index] = new SpelledPitch(natural.pitch.step, tuningAlter, natural.pitch.octave);
        } else {
            pitches[index] = SpelledPitch.fromValue(natural.pitch.value + tuningAlter, true);
        }
    }

    private _parseClef(element: XmlNode, bar: Bar): void {
        let sign: string = 's';
        let line: number = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'sign':
                    sign = c.innerText.toLowerCase();
                    break;
                case 'line':
                    line = Number.parseInt(c.innerText, 10);
                    break;
                case 'clef-octave-change':
                    switch (Number.parseInt(c.innerText, 10)) {
                        case -2:
                            bar.clefOttava = Ottavia._15mb;
                            break;
                        case -1:
                            bar.clefOttava = Ottavia._8vb;
                            break;
                        case 1:
                            bar.clefOttava = Ottavia._8va;
                            break;
                        case 2:
                            bar.clefOttava = Ottavia._15ma;
                            break;
                    }
                    break;
            }
        }
        switch (sign) {
            case 'g':
                bar.clef = Clef.G2;
                break;
            case 'f':
                bar.clef = Clef.F4;
                break;
            case 'c':
                if (line === 3) {
                    bar.clef = Clef.C3;
                } else {
                    bar.clef = Clef.C4;
                }
                break;
            case 'percussion':
                bar.clef = Clef.Neutral;
                if (bar.index === 0) {
                    bar.staff.isPercussion = true;
                    bar.staff.showTablature = false;
                }
                break;
            case 'tab':
                bar.clef = Clef.G2;
                bar.staff.showTablature = true;
                break;
            default:
                bar.clef = Clef.G2;
                break;
        }
    }

    private _parseTime(element: XmlNode, masterBar: MasterBar): void {
        let beatsParsed: boolean = false;
        let beatTypeParsed: boolean = false;
        for (const c of element.childElements()) {
            const v: string = c.innerText;
            switch (c.localName) {
                case 'beats':
                    if (!beatsParsed) {
                        if (v.indexOf('+') === -1) {
                            masterBar.timeSignatureNumerator = Number.parseInt(v, 10);
                        } else {
                            masterBar.timeSignatureNumerator = v
                                .split('+')
                                .map(v => Number.parseInt(v, 10))
                                .reduce((sum, v) => v + sum, 0);
                        }
                        beatsParsed = true;
                    }
                    break;
                case 'beat-type':
                    if (!beatTypeParsed) {
                        if (v.indexOf('+') === -1) {
                            masterBar.timeSignatureDenominator = Number.parseInt(v, 10);
                        } else {
                            masterBar.timeSignatureDenominator = v
                                .split('+')
                                .map(v => Number.parseInt(v, 10))
                                .reduce((sum, v) => v + sum, 0);
                        }
                        beatTypeParsed = true;
                    }
                    break;
                // case 'interchangeable': Not supported
                // case 'senza-misura': Not supported
            }
        }

        switch (element.getAttribute('symbol', '')) {
            case 'common':
            case 'cut':
                masterBar.timeSignatureCommon = true;
                break;
            // case 'dotted-note': Not supported
            // case 'normal': implicit
            // case 'note': Not supported
            // case 'single-number': Not supported
        }
    }

    private _keyAllStaves: [KeySignature, KeySignatureType] | null = null;

    private _parseKey(element: XmlNode, masterBar: MasterBar, track: Track): void {
        let fifths: number = -(KeySignature.C as number);
        let mode: string = '';

        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'cancel': not supported
                case 'fifths':
                    fifths = Number.parseInt(c.innerText, 10);
                    break;
                case 'mode':
                    mode = c.innerText;
                    break;

                // case 'key-step': Not supported
                // case 'key-alter': Not supported
                // case 'key-accidental': Not supported
                // case 'key-octave': Not supported
            }
        }

        let keySignature: KeySignature;
        if (-7 <= fifths && fifths <= 7) {
            keySignature = fifths as KeySignature;
        } else {
            keySignature = KeySignature.C;
        }
        let keySignatureType: KeySignatureType;
        if (mode === 'minor') {
            keySignatureType = KeySignatureType.Minor;
        } else {
            keySignatureType = KeySignatureType.Major;
        }

        if (element.attributes.has('number')) {
            const staff = this._getOrCreateStaff(track, Number.parseInt(element.attributes.get('number')!, 10) - 1);
            const bar = this._getOrCreateBar(staff, masterBar);
            bar.keySignature = keySignature;
            bar.keySignatureType = keySignatureType;
        } else {
            // remember for bars which will be created
            this._keyAllStaves = [keySignature, keySignatureType];
            // apply to potentially created bars
            for (const s of track.staves) {
                if (s.bars.length > masterBar.index) {
                    s.bars[masterBar.index].keySignature = keySignature;
                    s.bars[masterBar.index].keySignatureType = keySignatureType;
                }
            }
        }
    }

    private _parseDirection(element: XmlNode, masterBar: MasterBar, track: Track) {
        const directionTypes: XmlNode[] = [];
        const directionWords: string[] = [];
        let offset: number | null = null;
        let offsetAffectsSound = false;
        let voice = '';
        let staffIndex = -1;
        let tempo = -1;
        let sound: XmlNode | null = null;
        let hasSoundDirections = false;
        let hasMetronome = false;
        let lastWords: XmlNode | null = null;

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'direction-type': {
                    // See https://github.com/CoderLine/alphaTab/issues/2102
                    // only one type per direction-type is handled, the last one wins
                    const types = c.childElements();
                    if (types.length === 0) {
                        break;
                    }
                    directionTypes.push(types[types.length - 1]);
                    let words = '';
                    for (const t of types) {
                        if (t.localName === 'words') {
                            const isSeparated = lastWords !== null && (lastWords.isTextTrimmed || t.isTextTrimmed);
                            words += isSeparated ? ` ${t.innerText}` : t.innerText;
                            lastWords = t;
                        }
                    }
                    directionWords.push(words);
                    break;
                }
                case 'offset':
                    offset = Number.parseFloat(c.innerText);
                    offsetAffectsSound = c.getAttribute('sound', 'no') === 'yes';
                    break;
                // case 'footnote': Ignored
                // case 'level': Ignored
                case 'voice':
                    voice = c.innerText.trim();
                    break;
                case 'staff':
                    staffIndex = Number.parseInt(c.innerText, 10) - 1;
                    break;
                case 'sound':
                    if (c.attributes.has('tempo')) {
                        tempo = Number.parseFloat(c.attributes.get('tempo')!);
                    }
                    sound = c;
                    this._parseSoundPlayback(c, masterBar, track);
                    hasSoundDirections = this._parseSoundDirections(c, masterBar);
                    break;
                // case 'listening': Ignored
            }
        }

        // the staff of directions without staff, e.g. for pedal markers
        let staff: Staff;
        if (staffIndex >= 0) {
            staff = this._getOrCreateStaff(track, staffIndex);
        } else if (this._lastBeat !== null) {
            staff = this._lastBeat.voice.bar.staff;
        } else {
            staff = this._getOrCreateStaff(track, 0);
        }
        this._getOrCreateBar(staff, masterBar);

        const offsetTicks = offset !== null ? this._musicXmlDivisionsToAlphaTabTicks(offset!) : 0;
        const totalDuration = masterBar.calculateDuration(false);
        // the offset always affects the display, the sound only if specified
        const displayRatioPosition = (this._musicalPosition + offsetTicks) / totalDuration;
        const soundRatioPosition = offsetAffectsSound ? displayRatioPosition : this._musicalPosition / totalDuration;

        if (tempo > 0) {
            this._addTempo(masterBar, soundRatioPosition, tempo, true, false);
        }

        // the words of one direction are one text, also split ones like "D.S. al " + "Coda"
        let text: string = '';
        let previousWords: string = '';
        const spanEvents: MusicXmlSpanEvent[] = [];
        const pedalEvents: MusicXmlSpanEvent[] = [];

        for (let i = 0; i < directionTypes.length; i++) {
            const direction = directionTypes[i];
            if (directionWords[i].length > 0) {
                previousWords = directionWords[i];
                text += previousWords;
            }
            switch (direction.localName) {
                case 'rehearsal':
                    masterBar.section = new Section();
                    masterBar.section.marker = direction.innerText;
                    break;
                // <sound> jump attributes are the authoritative directions, the symbols are only their visual counterpart
                // (e.g. a coda symbol printed next to "To Coda")
                case 'segno':
                    if (!hasSoundDirections) {
                        masterBar.addDirection(Direction.TargetSegno);
                    }
                    break;
                case 'coda':
                    if (!hasSoundDirections) {
                        masterBar.addDirection(Direction.TargetCoda);
                    }
                    break;
                // case 'words': handled above
                // case 'symbol': Not supported
                case 'wedge':
                    MusicXmlSpanReader.readWedge(direction, spanEvents);
                    break;
                case 'dynamics':
                    const newDynamics = this._parseDynamics(direction);
                    if (newDynamics !== null) {
                        const context = this._getStaffContext(staff);
                        context.pendingDynamics = newDynamics;
                        context.pendingDynamicsVoice = voice;
                        this._score.stylesheet.hideDynamics = false;
                    }
                    break;
                case 'dashes':
                case 'bracket':
                    if (this._parseLine(direction, previousWords, track, masterBar.index, spanEvents)) {
                        // the words are the label of the line, unknown lines keep their words as text
                        text = text.substring(0, text.length - previousWords.length);
                        previousWords = '';
                    }
                    break;
                case 'pedal':
                    MusicXmlSpanReader.readPedal(direction, pedalEvents);
                    break;
                case 'metronome':
                    hasMetronome = true;
                    // <sound tempo> is the authoritative playback tempo, the metronome is only its visual counterpart
                    if (tempo <= 0) {
                        this._parseMetronome(direction, masterBar, displayRatioPosition);
                    }
                    break;
                case 'octave-shift':
                    MusicXmlSpanReader.readOctaveShift(direction, spanEvents);
                    break;
                // case 'harp-pedals': Not supported
                // case 'damp': Not supported
                // case 'damp-all': Not supported
                // case 'eyeglasses': Not supported
                // case 'string-mute': Not supported
                // case 'scordatura': Not supported
                // case 'image': Not supported
                // case 'principal-voice': Not supported
                // case 'percussion': Not supported
                // case 'accordion-registration': Not supported
                // case 'staff-divide': Not supported
                // case 'other-direction': Not supported
            }
        }

        // directions without staff apply to all staves of the part, pedal markers are placed on a single staff
        const spans = this._indexToTrackInfo.get(track.index)!.spans;
        if (spanEvents.length > 0) {
            spans.process(spanEvents, this._placement(masterBar, staffIndex, voice, offsetTicks));
        }
        if (pedalEvents.length > 0) {
            spans.process(pedalEvents, this._placement(masterBar, staff.index, voice, offsetTicks));
        }

        if (hasMetronome) {
            // the brackets around the metronome mark
            text = text.replace(/[(\[]\s*[)\]]/g, '');
        }
        text = text.trim();
        // words printing the label of a <sound> direction are not repeated as text, the direction renders it
        if (text.length > 0 && !(hasSoundDirections && MusicXmlImporter._isSoundDirectionLabel(text, sound!))) {
            this._addLabel(track, masterBar.index, staffIndex, text, null);
        }
    }

    /**
     * Reads a `<dashes>` or `<bracket>` line.
     * @returns Whether the words were used as the label of the line.
     */
    private _parseLine(
        element: XmlNode,
        words: string,
        track: Track,
        barIndex: number,
        spanEvents: MusicXmlSpanEvent[]
    ): boolean {
        // the label can be a separate direction at the same position (e.g. music21)
        let label = words;
        const pending = this._indexToTrackInfo.get(track.index)!.pendingLabels;
        const previous = pending.length > 0 ? pending[pending.length - 1] : null;
        const usesPreviousText =
            words.length === 0 &&
            previous !== null &&
            previous.chord === null &&
            previous.barIndex === barIndex &&
            previous.ticks === this._musicalPosition &&
            element.getAttribute('type', 'start') === 'start';
        if (usesPreviousText) {
            label = previous!.text;
        }
        if (MusicXmlSpanReader.lineKind(label) === MusicXmlSpanKind.None) {
            MusicXmlSpanReader.readLine(element, '', spanEvents);
            return false;
        }
        MusicXmlSpanReader.readLine(element, label, spanEvents);
        if (usesPreviousText) {
            pending.pop();
        }
        return true;
    }

    private _parseMetronome(element: XmlNode, masterBar: MasterBar, ratioPosition: number) {
        let unit: Duration | null = null;
        let dots = 0;
        let perMinute: number = -1;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'beat-unit':
                    unit = this._parseBeatDuration(c);
                    break;
                case 'beat-unit-dot':
                    dots++;
                    break;
                //  case 'beat-unit-tied' not supported
                case 'per-minute':
                    perMinute = Number.parseFloat(c.innerText);
                    break;
                // case 'metronome-arrows': not supported
                // case 'metronome-note': not supported
                // case 'metronome-relation': not supported
            }
        }

        if (unit !== null && perMinute > 0) {
            // alphaTab tempos are quarter notes per minute
            const quartersPerUnit = (MidiUtils.toTicks(unit) / MidiUtils.QuarterTime) * (2 - Math.pow(0.5, dots));
            this._addTempo(masterBar, ratioPosition, perMinute * quartersPerUnit, true, true);
        }
    }

    /**
     * Adds a tempo to the master bar: there is one tempo per position, `<sound tempo>` wins over `<metronome>`,
     * and among the same kind the last one wins.
     */
    private _addTempo(
        masterBar: MasterBar,
        ratioPosition: number,
        value: number,
        isVisible: boolean,
        isMetronome: boolean
    ) {
        const tempos = masterBar.tempoAutomations;
        let index = 0;
        while (index < tempos.length && tempos[index].ratioPosition < ratioPosition) {
            index++;
        }

        if (index === tempos.length || tempos[index].ratioPosition !== ratioPosition) {
            const automation = Automation.buildTempoAutomation(false, ratioPosition, value, 2, isVisible);
            tempos.splice(index, 0, automation);
            if (isMetronome) {
                this._metronomeTempos.add(automation);
            }
            return;
        }

        const existing = tempos[index];
        existing.isVisible = existing.isVisible || isVisible;
        if (!isMetronome || this._metronomeTempos.has(existing)) {
            existing.value = value;
        }
        if (!isMetronome) {
            this._metronomeTempos.delete(existing);
        }
    }

    private _parseDynamics(element: XmlNode) {
        for (const c of element.childElements()) {
            // we are having the same enum names as MusicXML uses as tagnames
            const dynamicString = c.localName!.toUpperCase() as keyof typeof DynamicValue;
            switch (dynamicString) {
                case 'PPP':
                case 'PP':
                case 'P':
                case 'MP':
                case 'MF':
                case 'F':
                case 'FF':
                case 'FFF':
                case 'PPPP':
                case 'PPPPP':
                case 'PPPPPP':
                case 'FFFF':
                case 'FFFFF':
                case 'FFFFFF':
                case 'SF':
                case 'SFP':
                case 'SFPP':
                case 'FP':
                case 'RF':
                case 'RFZ':
                case 'SFZ':
                case 'SFFZ':
                case 'FZ':
                case 'N':
                case 'PF':
                case 'SFZP':
                    return DynamicValue[dynamicString];
                // case 'other-dynamics': not supported
            }
        }

        return null;
    }

    private _parseForward(element: XmlNode) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'duration':
                    this._musicalPosition += this._musicXmlDivisionsToAlphaTabTicks(Number.parseFloat(c.innerText));
                    break;
                // case 'footnote': Ignored
                // case 'level': Ignored
                // case 'voice': Not supported, spec is quite vague how to this should behave, we keep it simple for now
                // case 'staff': Not supported, spec is quite vague how to this should behave, we keep it simple for now
            }
        }
    }

    /**
     * Grace notes without any following note belong to the end of the previous note.
     */
    private _finishOpenGraceBeats() {
        for (const beat of this._openGraceBeats) {
            if (beat.voice.beats.some(b => b.graceType === GraceType.None)) {
                beat.graceType = GraceType.BeforeBeat;
            }
        }
        this._openGraceBeats = [];
    }

    private _parseBackup(element: XmlNode) {
        this._finishOpenGraceBeats();
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'duration':
                    this._musicalPosition = Math.max(
                        0,
                        this._musicalPosition - this._musicXmlDivisionsToAlphaTabTicks(Number.parseFloat(c.innerText))
                    );
                    break;
                // case 'footnote': Ignored
                // case 'level': Ignored
            }
        }
    }

    private _getOrCreateStaff(track: Track, staffIndex: number): Staff {
        while (track.staves.length <= staffIndex) {
            const staff = new Staff();
            track.addStaff(staff);

            // ensure bars on new staff
            if (this._score.masterBars.length > 0) {
                this._getOrCreateBar(staff, this._score.masterBars[this._score.masterBars.length - 1]);
            }
        }

        return track.staves[staffIndex];
    }

    private _getOrCreateBar(staff: Staff, masterBar: MasterBar): Bar {
        while (staff.bars.length <= masterBar.index) {
            const newBar = new Bar();

            staff.addBar(newBar);

            if (newBar.previousBar) {
                newBar.clef = newBar.previousBar.clef;
                newBar.clefOttava = newBar.previousBar.clefOttava;
                newBar.keySignature = newBar.previousBar!.keySignature;
                newBar.keySignatureType = newBar.previousBar!.keySignatureType;
            }

            if (this._keyAllStaves != null) {
                newBar.keySignature = this._keyAllStaves![0];
                newBar.keySignatureType = this._keyAllStaves![1];
            }
        }

        return staff.bars[masterBar.index];
    }

    private _resolveAndPlaceVoice(staff: Staff, rawVoice: string, bar: Bar): Voice {
        let packing: StaffVoicePacking;
        if (this._staffVoicePacking.has(staff)) {
            packing = this._staffVoicePacking.get(staff)!;
        } else {
            packing = new StaffVoicePacking();
            this._staffVoicePacking.set(staff, packing);
        }

        if (!packing.mapping.has(rawVoice)) {
            MusicXmlImporter._insertVoice(staff, rawVoice, packing);
        }

        const voiceIndex = packing.mapping.get(rawVoice)!;
        while (bar.voices.length <= voiceIndex) {
            bar.addVoice(new Voice());
        }
        return bar.voices[voiceIndex];
    }

    private static _insertVoice(staff: Staff, rawVoice: string, packing: StaffVoicePacking) {
        let newVoiceNumber = Number.parseInt(rawVoice, 10);
        if (Number.isNaN(newVoiceNumber)) {
            Logger.warning('MusicXML', 'Voices need to be specified as numbers');
            newVoiceNumber = 0;
        }

        // find sorted-insertion position
        let insertPos = packing.sortedRawVoices.length;
        for (let i = 0; i < packing.sortedRawVoices.length; i++) {
            const existing = Number.parseInt(packing.sortedRawVoices[i], 10);
            const existingNumber = Number.isNaN(existing) ? 0 : existing;
            if (existingNumber > newVoiceNumber) {
                insertPos = i;
                break;
            }
        }

        packing.sortedRawVoices.splice(insertPos, 0, rawVoice);

        // insert a new Voice at insertPos in every bar with later voices, and re-index
        for (const b of staff.bars) {
            if (insertPos < b.voices.length) {
                b.voices.splice(insertPos, 0, new Voice());
                for (let i = insertPos; i < b.voices.length; i++) {
                    b.voices[i].index = i;
                    b.voices[i].bar = b;
                }
            }
        }

        // refresh mapping
        packing.mapping.clear();
        for (let i = 0; i < packing.sortedRawVoices.length; i++) {
            packing.mapping.set(packing.sortedRawVoices[i], i);
        }
    }

    private _parseNote(element: XmlNode, masterBar: MasterBar, track: Track) {
        // The <note> content model lists the identity and placement of the note (chord, pitch/unpitched/rest,
        // instrument, voice, staff) before most other children, but <staff> comes late (after e.g. <notehead>).
        // To interpret all children with the note attached to its beat/voice/bar/staff, we first read
        // identity and placement, attach the note, and then interpret the remaining children in a second pass.

        // Pass 1: identity and placement
        let isChord = false;
        let isCue = false;
        let note: Note | null = null;
        let isPitched = false;
        let instrumentId: string | null = null;
        let staffIndex = 0;
        let voiceRaw: string = '1';
        let isPlacementComplete = false;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'cue':
                    isCue = true;
                    break;
                case 'chord':
                    isChord = true;
                    break;
                case 'pitch':
                    note = this._parsePitch(c);
                    isPitched = true;
                    break;
                case 'unpitched':
                    note = this._parseUnpitched(c, track);
                    break;
                case 'instrument':
                    instrumentId = c.getAttribute('id', '');
                    break;
                case 'voice': {
                    const trimmed = c.innerText.trim();
                    voiceRaw = trimmed.length > 0 ? trimmed : '1';
                    break;
                }
                case 'staff':
                    staffIndex = Number.parseInt(c.innerText, 10) - 1;
                    // last placement information
                    isPlacementComplete = true;
                    break;
                // elements following <staff> carry no placement information
                case 'beam':
                case 'notations':
                case 'lyric':
                case 'play':
                case 'listen':
                    isPlacementComplete = true;
                    break;
            }

            if (isPlacementComplete) {
                break;
            }
        }

        if (isChord && !this._lastBeat) {
            Logger.warning('MusicXML', 'Malformed MusicXML, <chord /> cannot be set on the first note of a measure');
            isChord = false;
        }

        if (isChord && !note) {
            Logger.warning('MusicXML', 'Cannot mix <chord /> and <rest />');
            isChord = false;
        }

        const harmonic = note !== null ? MusicXmlImporter._readHarmonic(element) : null;
        if (isChord && harmonic !== null && this._foldHarmonicNote(note!, harmonic, track, staffIndex)) {
            return;
        }

        // the stem direction relates to the written pitch, hence remember it before the staff transposition is applied
        const writtenNoteValue = note !== null ? this._calculatePitchedNoteValue(note) : 0;

        const staff = this._getOrCreateStaff(track, staffIndex);
        let beat: Beat;
        if (isChord) {
            beat = this._lastBeat!;
            beat.addNote(note!);
        } else {
            beat = this._createBeat(staff, masterBar, voiceRaw, note);
            const context = this._getStaffContext(staff);
            if (
                note !== null &&
                context.pendingDynamics !== null &&
                (context.pendingDynamicsVoice.length === 0 || context.pendingDynamicsVoice === voiceRaw)
            ) {
                this._markDynamics(context, beat, context.pendingDynamics!, false);
                context.pendingDynamics = null;
            }
        }

        if (note !== null) {
            note.isVisible = element.getAttribute('print-object', 'yes') !== 'no';
            const dynamics = Number.parseFloat(element.getAttribute('dynamics'));
            if (isCue || dynamics === 0) {
                note.playbackVelocity = 0;
            } else if (Number.isFinite(dynamics) && dynamics > 0) {
                // MusicXML expresses note-on velocity as a percentage of forte (90).
                note.playbackVelocity = Math.max(1, Math.min(127, Math.round((dynamics * 90) / 100)));
            }

            const attack = Number.parseFloat(element.getAttribute('attack'));
            const release = Number.parseFloat(element.getAttribute('release'));
            if (Number.isFinite(attack)) {
                note.playbackStartOffset = this._musicXmlDivisionsToAlphaTabTicks(attack);
            }
            if (Number.isFinite(release)) {
                note.playbackEndOffset = this._musicXmlDivisionsToAlphaTabTicks(release);
            }
            this._resolveAttachedNote(note, instrumentId, isPitched);
            const noteContext = this._getStaffContext(staff);
            if (note.isPercussion) {
                noteContext.hasPercussionNotes = true;
            } else {
                noteContext.hasPitchedNotes = true;
            }
            if (harmonic !== null && harmonic.pitch !== MusicXmlHarmonicPitch.None) {
                this._harmonicGroups.set(harmonic.group, {
                    note,
                    type: harmonic.type,
                    isBasePitch: harmonic.pitch === MusicXmlHarmonicPitch.Base,
                    hasTouchingPitch: false
                });
            }
        }

        // Pass 2: interpret all other children with the note attached
        let graceType = GraceType.None;
        let graceDurationInDivisions = 0;
        let graceSlash = false;
        let beamMode: BeatBeamingMode | null = null;

        let durationInTicks = -1;
        let beatDuration: Duration | null = null;
        let dots = 0;

        let tupletNumerator = -1;
        let tupletDenominator = -1;

        let preferredBeamDirection: BeamDirection | null = null;
        let isMeasureRest = false;
        let restStep = '';
        let restOctave = Number.NaN;
        let typeSize = '';

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'grace':
                    const makeTime = Number.parseFloat(c.getAttribute('make-time', '-1'));
                    if (makeTime >= 0) {
                        graceDurationInDivisions = this._musicXmlDivisionsToAlphaTabTicks(makeTime);
                    }
                    graceSlash = c.getAttribute('slash') === 'yes';
                    if (makeTime >= 0 || Number.parseFloat(c.getAttribute('steal-time-previous', '0')) > 0) {
                        graceType = GraceType.BeforeBeat;
                    } else if (Number.parseFloat(c.getAttribute('steal-time-following', '0')) > 0) {
                        graceType = GraceType.OnBeat;
                    } else if (this._openGraceBeats.length > 0) {
                        // without a time of its own, a grace note continues its group
                        graceType = this._openGraceBeats[this._openGraceBeats.length - 1].graceType;
                    } else {
                        // most files name no time, slashed grace notes are then commonly played before the beat
                        graceType = graceSlash ? GraceType.BeforeBeat : GraceType.OnBeat;
                    }
                    break;

                // case 'cue': handled in pass 1
                // case 'chord': handled in pass 1
                // case 'pitch': handled in pass 1
                // case 'unpitched': handled in pass 1
                case 'rest':
                    if (beatDuration === null) {
                        beatDuration = Duration.Whole;
                    }
                    isMeasureRest = c.getAttribute('measure', 'no') === 'yes';
                    // the position of a hidden rest is not made for being seen
                    if (element.getAttribute('print-object', 'yes') !== 'no') {
                        restStep = c.findChildElement('display-step')?.innerText ?? '';
                        restOctave = Number.parseInt(c.findChildElement('display-octave')?.innerText ?? '', 10);
                    }
                    break;

                case 'duration':
                    durationInTicks = this._parseDuration(c);
                    break;
                // case 'tie': Ignored -> "tie" is sound, "tied" is notation
                case 'tied':
                    // not valid at this place but written for let ring by TuxGuitar
                    if (note) {
                        this._parseTied(c, note, voiceRaw);
                    }
                    break;
                // case 'instrument': handled in pass 1

                // case 'footnote': Ignored
                // case 'level': Ignored
                // case 'voice': handled in pass 1
                case 'type':
                    beatDuration = this._parseBeatDuration(c);
                    typeSize = c.getAttribute('size', '');
                    break;
                case 'dot':
                    dots++;
                    break;
                case 'accidental':
                    if (note === null) {
                        Logger.warning('MusicXML', 'Malformed MusicXML, missing pitch or unpitched for note');
                    } else {
                        this._parseAccidental(c, note);
                    }
                    break;
                case 'time-modification':
                    for (const tmc of c.childElements()) {
                        switch (tmc.localName) {
                            case 'actual-notes':
                                tupletNumerator = Number.parseInt(tmc.innerText, 10);
                                break;
                            case 'normal-notes':
                                tupletDenominator = Number.parseInt(tmc.innerText, 10);
                                break;
                            // case 'normal-type': not supported
                            // case 'normal-dot': not supported
                        }
                    }
                    break;
                case 'stem':
                    preferredBeamDirection = this._parseStem(c);
                    break;
                case 'notehead':
                    if (note === null) {
                        Logger.warning('MusicXML', 'Malformed MusicXML, missing pitch or unpitched for note');
                    } else {
                        this._parseNoteHead(
                            c,
                            note,
                            beatDuration ?? Duration.Quarter,
                            preferredBeamDirection ?? this._estimateBeamDirection(writtenNoteValue)
                        );
                    }
                    break;
                // case 'notehead-text': Not supported
                // case 'staff': handled in pass 1
                case 'beam':
                    // use the first beam as indicator whether to beam or split
                    if (c.getAttribute('number', '1') === '1') {
                        switch (c.innerText) {
                            case 'begin':
                                beamMode = BeatBeamingMode.ForceMergeWithNext;
                                break;
                            case 'continue':
                                beamMode = BeatBeamingMode.ForceMergeWithNext;
                                break;
                            case 'end':
                                beamMode = BeatBeamingMode.ForceSplitToNext;
                                break;
                        }
                    }
                    break;
                case 'notations':
                    this._parseNotations(c, note, beat, voiceRaw);
                    break;
                case 'lyric':
                    this._parseLyric(c, beat, track);
                    break;
                case 'play':
                    this._parsePlay(c, note);
                    break;
                // case 'listen': Ignored
            }
        }

        // whole-measure rests are centered in the measure and do not mark where its content starts
        if (!isMeasureRest) {
            const x = Number.parseFloat(element.getAttribute('default-x', ''));
            const contentStart = this._contentStarts[masterBar.index];
            if (!Number.isNaN(x) && (Number.isNaN(contentStart) || x < contentStart)) {
                this._contentStarts[masterBar.index] = x;
            }
        }

        // a chord note joins the already completed beat of the previous note
        if (!isChord) {
            if (beamMode === null) {
                beat.beamingMode = this._getStaffContext(staff).isExplicitlyBeamed
                    ? BeatBeamingMode.ForceSplitToNext
                    : BeatBeamingMode.Auto;
            } else {
                beat.beamingMode = beamMode;
                this._getStaffContext(staff).isExplicitlyBeamed = true;
            }

            if (durationInTicks < 0 && beatDuration !== null) {
                durationInTicks = MidiUtils.toTicks(beatDuration!);
                if (dots > 0) {
                    durationInTicks = MidiUtils.applyDot(durationInTicks, dots === 2);
                }
            }

            beat.size = MusicXmlImporter._resolveBeatSize(typeSize, isCue, graceType !== GraceType.None);

            // duration only after we added it into the tree
            if (graceType !== GraceType.None) {
                beat.graceType = graceType;
                beat.graceSlash = graceSlash;
                this._openGraceBeats.push(beat);
                this._applyBeatDurationFromTicks(beat, graceDurationInDivisions, null, false);
            } else {
                this._openGraceBeats = [];
                beat.tupletNumerator = tupletNumerator;
                beat.tupletDenominator = tupletDenominator;
                beat.dots = dots;
                beat.preferredBeamDirection = preferredBeamDirection;
                this._applyBeatDurationFromTicks(beat, durationInTicks, beatDuration, true);
            }

            if (restStep.length > 0 && !Number.isNaN(restOctave)) {
                MusicXmlImporter._applyRestPosition(beat, restStep, restOctave);
            }

            this._musicalPosition = beat.displayEnd;
            this._lastBeat = beat;
        }

        if (note !== null) {
            // <technical><string> is only known after pass 2
            this._finalizeStringNumber(note);
            // natural harmonics are touched at the fret, artificial harmonics need the touching or sounding pitch of a following chord note
            if (
                harmonic !== null &&
                harmonic.type === HarmonicType.Natural &&
                (!note.isStringed || ModelUtils.harmonicValueToPitch(note.fret) > 0)
            ) {
                note.harmonicType = HarmonicType.Natural;
                note.harmonicValue = ModelUtils.deltaFretToHarmonicValue(note.fret);
            }
        }
    }

    /**
     * The file writes the position of a rest relative to the middle line, for whole rests too. They hang from the line
     * above it, except on staves with one or three lines.
     */
    private static _applyRestPosition(beat: Beat, step: string, octave: number) {
        const steps = 'CDEFGAB';
        const lineCount = beat.voice.bar.staff.standardNotationLineCount;
        let position = octave * 7 + steps.indexOf(step);
        if (beat.duration === Duration.Whole && lineCount !== 1 && lineCount !== 3) {
            position += 2;
        }
        beat.restDisplayTone = MusicXmlImporter._stepSemitones(steps.charAt(position % 7));
        beat.restDisplayOctave = (position / 7) | 0;
    }

    /**
     * Reads the `<technical><harmonic>` of the note.
     * A harmonic without `<natural/>` or `<artificial/>` only shows the harmonic circle, like Guitar Pro 8 we ignore it
     * (it exports pinch, tap and semi harmonics like this).
     */
    private static _readHarmonic(element: XmlNode): MusicXmlHarmonic | null {
        for (const notations of element.childElements()) {
            if (notations.localName !== 'notations') {
                continue;
            }
            for (const technical of notations.childElements()) {
                if (technical.localName !== 'technical') {
                    continue;
                }
                for (const c of technical.childElements()) {
                    if (c.localName !== 'harmonic') {
                        continue;
                    }
                    const harmonic: MusicXmlHarmonic = {
                        type: HarmonicType.None,
                        pitch: MusicXmlHarmonicPitch.None,
                        group: c.getAttribute('number', '1')
                    };
                    for (const h of c.childElements()) {
                        switch (h.localName) {
                            case 'natural':
                                harmonic.type = HarmonicType.Natural;
                                break;
                            case 'artificial':
                                harmonic.type = HarmonicType.Artificial;
                                break;
                            case 'base-pitch':
                                harmonic.pitch = MusicXmlHarmonicPitch.Base;
                                break;
                            case 'touching-pitch':
                                harmonic.pitch = MusicXmlHarmonicPitch.Touching;
                                break;
                            case 'sounding-pitch':
                                harmonic.pitch = MusicXmlHarmonicPitch.Sounding;
                                break;
                        }
                    }
                    return harmonic.type !== HarmonicType.None ? harmonic : null;
                }
            }
        }
        return null;
    }

    /**
     * MusicXML writes a harmonic as separate chord notes for the base pitch (the played note),
     * the touching pitch (where the string is touched) and the sounding pitch (what is heard).
     * In alphaTab a harmonic is one note: the touching and sounding notes are folded into the note
     * of their harmonic (which they follow in all known files: the MusicXML examples, the LilyPond test suite, Guitar Pro 8)
     * and only define its harmonic value. A base pitch note starts a new harmonic.
     * The touching pitch defines the harmonic more precisely than the sounding pitch (e.g. fret 7 and 19 sound the same),
     * Guitar Pro 8 writes both consistently.
     * The pitch is relative to the staff the note specifies, Guitar Pro 8 omits the `<staff>` on these chord notes
     * of a tablature staff and writes them in the pitch of the first staff.
     * @returns true if the note was folded and must not be added to the beat.
     */
    private _foldHarmonicNote(note: Note, harmonic: MusicXmlHarmonic, track: Track, staffIndex: number): boolean {
        const group = this._harmonicGroups.get(harmonic.group);
        if (
            group === undefined ||
            harmonic.pitch === MusicXmlHarmonicPitch.Base ||
            harmonic.pitch === MusicXmlHarmonicPitch.None
        ) {
            return false;
        }

        // only the base pitch is a reference for the harmonic value
        const played = group.note;
        if (group.isBasePitch && !group.hasTouchingPitch) {
            const transpose = this._getStaffContext(this._getOrCreateStaff(track, staffIndex)).transpose;
            let interval = this._calculatePitchedNoteValue(note) + transpose - this._calculatePitchedNoteValue(played);
            // natural harmonics are touched relative to the open string
            if (played.isStringed && group.type === HarmonicType.Natural) {
                interval += played.fret;
            }

            if (harmonic.pitch === MusicXmlHarmonicPitch.Touching) {
                played.harmonicType = group.type;
                played.harmonicValue = ModelUtils.deltaFretToHarmonicValue(interval);
                group.hasTouchingPitch = true;
            } else {
                // the lowest fret sounding the interval
                for (let fret = 1; fret <= 24; fret++) {
                    const value = ModelUtils.deltaFretToHarmonicValue(fret);
                    if (ModelUtils.harmonicValueToPitch(value) === interval) {
                        played.harmonicType = group.type;
                        played.harmonicValue = value;
                        break;
                    }
                }
            }
        }

        return true;
    }

    /**
     * Creates a new beat for the note on the given staff and inserts it into the voice at the current musical position.
     * The beat level information of the note (beaming, duration, tuplets etc.) is applied after the note was fully parsed.
     */
    private _createBeat(staff: Staff, masterBar: MasterBar, voiceRaw: string, note: Note | null): Beat {
        this._applyChordArticulations();
        const bar = this._getOrCreateBar(staff, masterBar);
        const voice = this._resolveAndPlaceVoice(staff, voiceRaw, bar);

        const actualMusicalPosition = voice.beats.length === 0 ? 0 : voice.beats[voice.beats.length - 1].displayEnd;

        let gap = this._musicalPosition - actualMusicalPosition;
        if (gap > 0) {
            // we do not support cross staff beams yet and its a bigger thing to implement
            // until then we try to detect whether we have a beam-group
            // which starts at this staff, swaps to another, and comes back.
            // then we create matching rests here

            if (
                // Previously created beat has forced beams and is on another stuff
                this._lastBeat &&
                this._lastBeat.beamingMode === BeatBeamingMode.ForceMergeWithNext &&
                this._lastBeat.voice.bar.staff.index !== staff.index &&
                // previous beat on this staff is also forced
                voice.beats.length > 0 &&
                voice.beats[voice.beats.length - 1].beamingMode === BeatBeamingMode.ForceMergeWithNext
            ) {
                // chances are high that we have notes like this
                // staff1Note -> staff2Note -> staff2Note -> staff1Note
                // in this case we create rests for the gap caused by the staff2Notes
                const preferredDuration = voice.beats[voice.beats.length - 1].duration;
                while (gap > 0) {
                    const restGap = this._createRestForGap(gap, preferredDuration);
                    if (restGap !== null) {
                        this._insertBeatToVoice(restGap, voice);
                        gap -= restGap.playbackDuration;
                    } else {
                        break;
                    }
                }
            }

            // need an empty placeholder beat for the gap
            if (gap > 0) {
                const placeholder = new Beat();
                placeholder.isEmpty = true;
                placeholder.duration = Duration.TwoHundredFiftySixth; // smallest we have
                placeholder.overrideDisplayDuration = gap;
                placeholder.updateDurations();
                this._insertBeatToVoice(placeholder, voice);
            }
        } else if (gap < 0) {
            Logger.error(
                'MusicXML',
                'Unsupported forward/backup detected. Cannot fill new beats into already filled area of voice'
            );
        }

        const newBeat = new Beat();
        this._beats.push(newBeat);
        this._harmonicGroups.clear();
        newBeat.isEmpty = false;

        const info = this._indexToTrackInfo.get(staff.track.index)!;
        const automations = info.pendingSoundChanges;
        if (automations.length > 0) {
            info.pendingSoundChanges = [];
            // a sound on the first beat of a part is the sound the part starts with
            const isPartStart = voice.bar.index === 0 && voice.beats.length === 0;
            const playbackInfo = voice.bar.staff.track.playbackInfo;
            for (const automation of automations) {
                if (isPartStart && automation.type === AutomationType.Instrument) {
                    playbackInfo.program = automation.value;
                } else if (isPartStart && automation.type === AutomationType.Bank) {
                    playbackInfo.bank = automation.value;
                } else {
                    newBeat.automations.push(automation);
                }
            }
        }

        info.pendingLabels = info.pendingLabels.filter(label => {
            const isReached =
                (label.staffIndex < 0 || label.staffIndex === staff.index) &&
                (label.barIndex < bar.index || label.ticks < this._musicalPosition + 1);
            if (isReached) {
                MusicXmlImporter._applyLabel(label, newBeat, staff);
            }
            return !isReached;
        });

        // the note needs to be added before inserting (voice checks for rests)
        if (note !== null) {
            newBeat.addNote(note!);
        }

        this._insertBeatToVoice(newBeat, voice);

        return newBeat;
    }

    /**
     * Validates the string parsed from `<technical><string>` and decides whether it is a
     * tab position (string + fret) or a string number annotation on a pitched note.
     */
    private _finalizeStringNumber(note: Note) {
        if (Number.isNaN(note.string)) {
            return;
        }

        const stringCount = Note.getStringCount(note.beat.voice.bar.staff);
        if (note.string < 1 || note.string > stringCount) {
            Logger.warning('MusicXML', `Ignoring <string> outside of the available ${stringCount} strings`);
            note.string = Number.NaN;
            note.fret = Number.NaN;
            return;
        }

        // the note was attached to its beat before the string was known, register it now for the lookups by string
        // (e.g. hammer-on destinations, let ring ending on the same string)
        note.beat.noteStringLookup.set(note.string, note);

        // on a staff with tuning, string and pitch define the tab position of a note written without fret
        // (e.g. dead notes written by Guitar Pro 5)
        if (
            !note.isStringed &&
            (note.isDead || !note.isPercussion) &&
            note.beat.voice.bar.staff.tuning.length > 0
        ) {
            const fret = this._calculatePitchedNoteValue(note) - note.stringTuning;
            if (fret >= 0) {
                note.fret = fret;
            } else if (note.isDead) {
                note.fret = 0;
            }
        }

        if (!note.isStringed && !note.isPercussion) {
            note.showStringNumber = true;
        }
    }

    /**
     * Whether the note is played on a fretted instrument, which decides whether an x notehead or a mute is a dead note.
     * MusicXML has no dedicated element for dead notes. Applications encode them as x notehead (MuseScore, TuxGuitar, Guitar Pro)
     * or mute (TuxGuitar, Guitar Pro) which have other meanings on other instruments (e.g. hi-hats on percussion, spoken notes).
     * The whole part is checked as the tuning is often only specified on the tablature staff while the x notehead
     * is on the standard notation staff.
     */
    private _isFrettedInstrumentNote(note: Note): boolean {
        if (note.isPercussion) {
            return false;
        }
        for (const staff of note.beat.voice.bar.staff.track.staves) {
            if (staff.isStringed) {
                return true;
            }
        }
        return false;
    }

    /**
     * Resolves the note values which depend on the staff the note is attached to.
     *
     * Purpose:
     * - Apply the staff transposition to pitched notes.
     * - Resolve percussion articulation consistently in one place.
     *
     * Why this is called right after attaching the note:
     * - The logic relies on the note context (attached beat/voice/bar/staff), especially
     *   staff percussion state, and on the final display value after transposition.
     * - The remaining children of the note are interpreted afterwards and rely on the resolved
     *   note (e.g. ties are matched on the transposed pitch).
     */
    private _resolveAttachedNote(note: Note, instrumentId: string | null, isPitched: boolean) {
        const staff = note.beat.voice.bar.staff;
        if (isPitched) {
            const transpose = this._getStaffContext(staff).transpose;
            if (transpose !== 0) {
                const value = note.octave * 12 + note.tone + transpose;
                note.octave = (value / 12) | 0;
                note.tone = value - note.octave * 12;
            }
        }

        const track = staff.track;
        const trackInfo = this._indexToTrackInfo.get(track.index)!;

        if (!isPitched) {
            // <unpitched> note -> always a percussion/unpitched sound
            note.percussionArticulation = trackInfo.getOrCreateArticulation(instrumentId ?? '', note);
            return;
        }

        // isPitched === true from here on: only treat as percussion if we have
        // explicit evidence this is really an unpitched/percussion sound. A plain
        // <instrument> reference on a pitched note can just be disambiguating between
        // multiple pitched score-instruments in the same part and must not imply percussion.
        if (instrumentId !== null && trackInfo.isUnpitchedInstrument(instrumentId)) {
            note.percussionArticulation = trackInfo.getOrCreateArticulation(instrumentId, note);
        } else if (staff.isPercussion) {
            const key = note.displayValue;
            const articulation =
                PercussionMapper.getArticulationById(key) ??
                PercussionMapper.createKeyArticulation(
                    key,
                    AccidentalHelper.computeStepsWithoutAccidentals(note.beat.voice.bar, note)
                );
            note.percussionArticulation = track.getOrRegisterPercussionArticulation(articulation);
        }
    }

    private static _resolveBeatSize(typeSize: string, isCue: boolean, isGrace: boolean): BeatSize {
        let isCueSize: boolean;
        switch (typeSize) {
            case 'full':
            case 'large':
                isCueSize = false;
                break;
            case 'cue':
            case 'grace-cue':
                isCueSize = true;
                break;
            default:
                isCueSize = isCue || isGrace;
                break;
        }

        if (isCueSize === isGrace) {
            return BeatSize.Auto;
        }
        return isCueSize ? BeatSize.Cue : BeatSize.Full;
    }

    private _parsePlay(element: XmlNode, note: Note | null) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'ipa': Ignored
                case 'mute':
                    if (note) {
                        switch (c.innerText) {
                            case 'palm':
                                note.isPalmMute = true;
                                break;
                            // an undifferentiated or straight mute (e.g. TuxGuitar, Guitar Pro) on a fretted instrument is a dead note
                            case 'on':
                            case 'straight':
                                if (this._isFrettedInstrumentNote(note)) {
                                    note.isDead = true;
                                }
                                break;
                        }
                    }
                    break;
                case 'semi-pitched':
                    break;
                // case 'other-play': Ignored
            }
        }
    }

    private static readonly _b4Value = 71;
    private _estimateBeamDirection(writtenNoteValue: number): BeamDirection {
        return writtenNoteValue < MusicXmlImporter._b4Value ? BeamDirection.Down : BeamDirection.Up;
    }

    private _parseNoteHead(element: XmlNode, note: Note, beatDuration: Duration, beamDirection: BeamDirection) {
        if (element.getAttribute('parentheses', 'no') === 'yes') {
            note.isGhost = true;
        }

        const filled = element.getAttribute('filled', '');
        let forceFill: boolean | undefined = undefined;
        if (filled === 'yes') {
            forceFill = true;
        } else if (filled === 'no') {
            forceFill = false;
        }

        note.style = new NoteStyle();
        switch (element.innerText) {
            case 'arrow down':
                note.style!.noteHeadCenterOnStem = true;
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadTriangleDownDoubleWhole,
                    MusicFontSymbol.NoteheadTriangleDownWhole,
                    MusicFontSymbol.NoteheadTriangleDownHalf,
                    MusicFontSymbol.NoteheadTriangleDownBlack
                );
                break;
            case 'arrow up':
                note.style!.noteHeadCenterOnStem = true;
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadTriangleUpDoubleWhole,
                    MusicFontSymbol.NoteheadTriangleUpWhole,
                    MusicFontSymbol.NoteheadTriangleUpHalf,
                    MusicFontSymbol.NoteheadTriangleUpBlack
                );
                break;
            case 'back slashed':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadSlashedDoubleWhole2,
                    MusicFontSymbol.NoteheadSlashedWhole2,
                    MusicFontSymbol.NoteheadSlashedHalf2,
                    MusicFontSymbol.NoteheadSlashedBlack2
                );
                break;
            case 'circle dot':
                note.style.noteHead = MusicFontSymbol.NoteheadRoundWhiteWithDot;
                break;
            case 'circle-x':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadCircleXDoubleWhole,
                    MusicFontSymbol.NoteheadCircleXWhole,
                    MusicFontSymbol.NoteheadCircleXHalf,
                    MusicFontSymbol.NoteheadCircleX
                );
                break;
            case 'circled':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadCircledDoubleWhole,
                    MusicFontSymbol.NoteheadCircledWhole,
                    MusicFontSymbol.NoteheadCircledHalf,
                    MusicFontSymbol.NoteheadCircledBlack
                );
                break;
            case 'cluster':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadClusterDoubleWhole3rd,
                    MusicFontSymbol.NoteheadClusterWhole3rd,
                    MusicFontSymbol.NoteheadClusterHalf3rd,
                    MusicFontSymbol.NoteheadClusterQuarter3rd
                );
                break;
            case 'cross':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadPlusDoubleWhole,
                    MusicFontSymbol.NoteheadPlusWhole,
                    MusicFontSymbol.NoteheadPlusHalf,
                    MusicFontSymbol.NoteheadPlusBlack
                );
                break;
            case 'diamond':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadDiamondDoubleWhole,
                    MusicFontSymbol.NoteheadDiamondWhole,
                    MusicFontSymbol.NoteheadDiamondHalf,
                    MusicFontSymbol.NoteheadDiamondBlack
                );
                break;
            case 'do':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteShapeTriangleUpWhite,
                    MusicFontSymbol.NoteShapeTriangleUpWhite,
                    MusicFontSymbol.NoteShapeTriangleUpWhite,
                    MusicFontSymbol.NoteShapeTriangleUpBlack
                );
                break;
            case 'fa':
                if (beamDirection === BeamDirection.Up) {
                    this._applyNoteHead(
                        note,
                        beatDuration,
                        forceFill,
                        MusicFontSymbol.NoteShapeTriangleRightWhite,
                        MusicFontSymbol.NoteShapeTriangleRightWhite,
                        MusicFontSymbol.NoteShapeTriangleRightWhite,
                        MusicFontSymbol.NoteShapeTriangleRightBlack
                    );
                } else {
                    this._applyNoteHead(
                        note,
                        beatDuration,
                        forceFill,
                        MusicFontSymbol.NoteShapeTriangleLeftWhite,
                        MusicFontSymbol.NoteShapeTriangleLeftWhite,
                        MusicFontSymbol.NoteShapeTriangleLeftWhite,
                        MusicFontSymbol.NoteShapeTriangleLeftBlack
                    );
                }
                break;
            case 'fa up':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteShapeTriangleLeftWhite,
                    MusicFontSymbol.NoteShapeTriangleLeftWhite,
                    MusicFontSymbol.NoteShapeTriangleLeftWhite,
                    MusicFontSymbol.NoteShapeTriangleLeftBlack
                );
                break;
            case 'inverted triangle':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadTriangleDownDoubleWhole,
                    MusicFontSymbol.NoteheadTriangleDownWhole,
                    MusicFontSymbol.NoteheadTriangleDownHalf,
                    MusicFontSymbol.NoteheadTriangleDownBlack
                );
                break;
            case 'la':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteShapeSquareWhite,
                    MusicFontSymbol.NoteShapeSquareWhite,
                    MusicFontSymbol.NoteShapeSquareWhite,
                    MusicFontSymbol.NoteShapeSquareBlack
                );
                break;
            case 'left triangle':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadTriangleRightWhite,
                    MusicFontSymbol.NoteheadTriangleRightWhite,
                    MusicFontSymbol.NoteheadTriangleRightWhite,
                    MusicFontSymbol.NoteheadTriangleRightBlack
                );
                break;
            case 'mi':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteShapeDiamondWhite,
                    MusicFontSymbol.NoteShapeDiamondWhite,
                    MusicFontSymbol.NoteShapeDiamondWhite,
                    MusicFontSymbol.NoteShapeDiamondBlack
                );
                break;
            case 'none':
                note.style!.noteHead = MusicFontSymbol.NoteheadNull;
                break;
            case 'normal':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadDoubleWhole,
                    MusicFontSymbol.NoteheadWhole,
                    MusicFontSymbol.NoteheadHalf,
                    MusicFontSymbol.NoteheadBlack
                );
                break;
            case 're':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteShapeMoonWhite,
                    MusicFontSymbol.NoteShapeMoonWhite,
                    MusicFontSymbol.NoteShapeMoonWhite,
                    MusicFontSymbol.NoteShapeMoonBlack
                );
                break;
            case 'rectangle':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadSquareWhite,
                    MusicFontSymbol.NoteheadSquareWhite,
                    MusicFontSymbol.NoteheadSquareWhite,
                    MusicFontSymbol.NoteheadSquareBlack
                );
                break;
            case 'slash':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadSlashWhiteWhole,
                    MusicFontSymbol.NoteheadSlashWhiteWhole,
                    MusicFontSymbol.NoteheadSlashWhiteHalf,
                    MusicFontSymbol.NoteheadSlashHorizontalEnds
                );
                break;
            case 'slashed':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadSlashedDoubleWhole1,
                    MusicFontSymbol.NoteheadSlashedWhole1,
                    MusicFontSymbol.NoteheadSlashedHalf1,
                    MusicFontSymbol.NoteheadSlashedBlack1
                );
                break;
            case 'so':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteShapeRoundWhite,
                    MusicFontSymbol.NoteShapeRoundWhite,
                    MusicFontSymbol.NoteShapeRoundWhite,
                    MusicFontSymbol.NoteShapeRoundBlack
                );
                break;
            case 'square':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteShapeSquareWhite,
                    MusicFontSymbol.NoteShapeSquareWhite,
                    MusicFontSymbol.NoteShapeSquareWhite,
                    MusicFontSymbol.NoteShapeSquareBlack
                );
                break;
            case 'ti':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteShapeTriangleRoundWhite,
                    MusicFontSymbol.NoteShapeTriangleRoundWhite,
                    MusicFontSymbol.NoteShapeTriangleRoundWhite,
                    MusicFontSymbol.NoteShapeTriangleRoundBlack
                );
                break;
            case 'triangle':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadTriangleUpDoubleWhole,
                    MusicFontSymbol.NoteheadTriangleUpWhole,
                    MusicFontSymbol.NoteheadTriangleUpHalf,
                    MusicFontSymbol.NoteheadTriangleUpBlack
                );
                break;
            case 'x':
                this._applyNoteHead(
                    note,
                    beatDuration,
                    forceFill,
                    MusicFontSymbol.NoteheadXDoubleWhole,
                    MusicFontSymbol.NoteheadXWhole,
                    MusicFontSymbol.NoteheadXHalf,
                    MusicFontSymbol.NoteheadXBlack
                );
                if (this._isFrettedInstrumentNote(note)) {
                    note.isDead = true;
                }
                break;
        }
    }

    private _createRestForGap(gap: number, preferredDuration: Duration): Beat | null {
        let preferredDurationTicks = MidiUtils.toTicks(preferredDuration);

        // shorten the beat duration until we fit
        while (preferredDurationTicks > gap) {
            if (preferredDuration === Duration.TwoHundredFiftySixth) {
                return null; // cannot get shorter
            }

            preferredDuration = (preferredDuration * 2) as Duration;
            preferredDurationTicks = MidiUtils.toTicks(preferredDuration);
        }

        const placeholder = new Beat();
        placeholder.isEmpty = false;
        placeholder.duration = preferredDuration;
        placeholder.overrideDisplayDuration = preferredDurationTicks;
        placeholder.updateDurations();
        return placeholder;
    }

    private _insertBeatToVoice(newBeat: Beat, voice: Voice) {
        // for handling the correct musical position we already need to do some basic beat linking
        // and assignments of start/durations as we progress.

        if (voice.beats.length > 0) {
            const lastBeat = voice.beats[voice.beats.length - 1];

            // chain beats already
            lastBeat.nextBeat = newBeat;
            newBeat.previousBeat = lastBeat!;

            // find display start from previous non-grace beat,
            // reminder: we give grace a display position of 0, that's why we skip them.
            // visually they 'stick' to their next beat.
            let previousNonGraceBeat: Beat | null = lastBeat;
            while (previousNonGraceBeat !== null) {
                if (previousNonGraceBeat.graceType === GraceType.None) {
                    // found
                    break;
                }

                if (previousNonGraceBeat.index > 0) {
                    previousNonGraceBeat = previousNonGraceBeat.previousBeat;
                } else {
                    previousNonGraceBeat = null;
                }
            }

            if (previousNonGraceBeat !== null) {
                newBeat.displayStart = previousNonGraceBeat.displayEnd;
            }
        }

        voice.addBeat(newBeat);
    }

    private _musicXmlDivisionsToAlphaTabTicks(divisions: number): number {
        // we translate the Divisions-per-quarter-note of the MusicXML to our fixed MidiUtils.QuarterTime

        return (divisions * MidiUtils.QuarterTime) / this._divisionsPerQuarterNote;
    }

    private _parseBeatDuration(element: XmlNode): Duration | null {
        switch (element.innerText) {
            case '1024th': // not supported
                return Duration.TwoHundredFiftySixth;
            case '512th': // not supported
                return Duration.TwoHundredFiftySixth;
            case '256th':
                return Duration.TwoHundredFiftySixth;
            case '128th':
                return Duration.OneHundredTwentyEighth;
            case '64th':
                return Duration.SixtyFourth;
            case '32nd':
                return Duration.ThirtySecond;
            case '16th':
                return Duration.Sixteenth;
            case 'eighth':
                return Duration.Eighth;
            case 'quarter':
                return Duration.Quarter;
            case 'half':
                return Duration.Half;
            case 'whole':
                return Duration.Whole;
            case 'breve':
                return Duration.DoubleWhole;
            case 'long':
                return Duration.QuadrupleWhole;
            // case "maxima": not supported
        }

        return null;
    }

    private static _allDurations = [
        Duration.TwoHundredFiftySixth,
        Duration.OneHundredTwentyEighth,
        Duration.SixtyFourth,
        Duration.ThirtySecond,
        Duration.Sixteenth,
        Duration.Eighth,
        Duration.Quarter,
        Duration.Half,
        Duration.Whole,
        Duration.DoubleWhole,
        Duration.QuadrupleWhole
    ];

    private static _allDurationTicks = MusicXmlImporter._allDurations.map(d => MidiUtils.toTicks(d));

    private _applyBeatDurationFromTicks(
        newBeat: Beat,
        ticks: number,
        beatDuration: Duration | null,
        applyDisplayDuration: boolean
    ) {
        if (!beatDuration) {
            for (let i = 0; i < MusicXmlImporter._allDurations.length; i++) {
                const dt = MusicXmlImporter._allDurationTicks[i];
                if (ticks >= dt) {
                    beatDuration = MusicXmlImporter._allDurations[i];
                } else {
                    break;
                }
            }
        }

        newBeat.duration = beatDuration ?? Duration.Sixteenth;
        if (applyDisplayDuration) {
            newBeat.overrideDisplayDuration = ticks;
        }

        newBeat.updateDurations();
    }

    private _applyLyricsPlacement() {
        // the placement is per lyric, the stylesheet score-wide: above only if no lyric is below
        if (this._lyricsCount > 0 && this._lyricsAboveCount === this._lyricsCount) {
            this._score.stylesheet.lyricsPlacement = LyricsPlacement.Above;
        }
    }

    private _parseLyric(element: XmlNode, beat: Beat, track: Track) {
        this._lyricsCount++;
        if (element.getAttribute('placement', '') === 'above') {
            this._lyricsAboveCount++;
        }

        const info = this._indexToTrackInfo.get(track.index)!;
        const line = info.getLyricLine(element.getAttribute('number', ''));
        this._lyricsLineCount = Math.max(this._lyricsLineCount, line + 1);

        let text = '';
        let hasText = false;
        let isElided = false;
        let connector = LyricsConnector.None;
        let isExtended = false;
        let isHeld = false;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'syllabic':
                    switch (c.innerText) {
                        case 'begin':
                        case 'middle':
                            connector = LyricsConnector.Hyphen;
                            break;
                        default:
                            connector = LyricsConnector.None;
                            break;
                    }
                    break;
                case 'text':
                    if (hasText && isElided) {
                        text += '‿';
                    }
                    text += c.innerText;
                    hasText = true;
                    isElided = false;
                    break;
                case 'elision':
                    // the symbol of the file does not matter, the model marks elisions with U+203F
                    isElided = true;
                    break;
                case 'extend':
                    // a continued or stopped extend belongs to the syllable which started it,
                    // its note is held with an empty syllable
                    const type = c.getAttribute('type', 'start');
                    if (type === 'start') {
                        isExtended = true;
                    } else {
                        isHeld = true;
                    }
                    break;
            }
        }

        // a held syllable inside a word keeps its hyphen
        if (isExtended && connector === LyricsConnector.None) {
            connector = LyricsConnector.Extender;
        }
        if (text.length > 0 || connector !== LyricsConnector.None || isHeld) {
            this._lyrics.push({ beat, line, text, connector });
        }
    }

    /**
     * Puts the lyrics into one verse per lyric number, staff and voice; verses of a voice are ordered by the
     * first appearance of their number in the part. Lyrics on rests are dropped as verses are only sung on
     * notes; of several lyrics with the same number on one beat (chord notes included) the first one wins.
     * An extend on the last syllable of a verse without a stop holds it up to the next rest.
     */
    private _applyLyrics() {
        const verses = new Map<string, Lyrics>();
        for (let line = 0; line < this._lyricsLineCount; line++) {
            for (const lyric of this._lyrics) {
                const beat = lyric.beat;
                if (lyric.line !== line || !beat.isSingable) {
                    continue;
                }
                const staff = beat.voice.bar.staff;
                const key = `${staff.track.index}_${staff.index}_${beat.voice.index}_${line}`;
                if (lyric.text.length === 0 && lyric.connector === LyricsConnector.None) {
                    // a note continuing or stopping an extend holds the syllable which started it
                    if (verses.has(key)) {
                        const held = verses.get(key)!;
                        if (held.getSyllableIndex(beat) >= held.syllableCount && MusicXmlImporter._isHolding(held)) {
                            held.setSyllableAt(beat, '', LyricsConnector.None);
                        }
                    }
                    continue;
                }
                let verse: Lyrics;
                if (verses.has(key)) {
                    verse = verses.get(key)!;
                } else {
                    verse = new Lyrics();
                    verse.voice = beat.voice.index;
                    verse.startBar = beat.voice.bar.index;
                    verse.staff = staff;
                    if (staff.lyrics === null) {
                        staff.lyrics = [];
                    }
                    staff.lyrics!.push(verse);
                    verses.set(key, verse);
                }
                if (verse.getSyllableAt(beat).length === 0 && verse.getConnectorAt(beat) === LyricsConnector.None) {
                    verse.setSyllableAt(beat, lyric.text, lyric.connector);
                }
            }
        }
        for (const verse of verses.values()) {
            MusicXmlImporter._holdLastSyllable(verse);
        }
    }

    private static _isHolding(verse: Lyrics): boolean {
        const start = verse.getRunStart(verse.syllableCount - 1);
        return start >= 0 && verse.getConnector(start) === LyricsConnector.Extender;
    }

    private static _holdLastSyllable(verse: Lyrics) {
        const last = verse.syllableCount - 1;
        if (last < 0 || verse.getConnector(last) !== LyricsConnector.Extender) {
            return;
        }
        let held: Beat | null = null;
        let beat = verse.getBeat(last);
        beat = beat === null ? null : beat.nextBeat;
        while (beat !== null && !beat.isRest) {
            if (beat.isSingable) {
                held = beat;
            }
            beat = beat.nextBeat;
        }
        if (held !== null) {
            verse.setSyllableAt(held, '', LyricsConnector.None);
        }
    }

    private _parseNotations(element: XmlNode, note: Note | null, beat: Beat, voice: string) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'footnote': Ignored
                // case 'level': Ignored
                case 'tied':
                    if (note) {
                        this._parseTied(c, note, voice);
                    }
                    break;
                case 'slur':
                    if (note) {
                        this._parseNoteLink(c, MusicXmlNoteLinkType.Slur, note, voice);
                    }
                    break;
                // case 'tuplet': Handled via time-modification
                case 'glissando':
                    if (note) {
                        this._parseNoteLink(c, MusicXmlNoteLinkType.Glissando, note, voice);
                    }
                    break;
                case 'slide':
                    if (note) {
                        this._parseNoteLink(c, MusicXmlNoteLinkType.Slide, note, voice);
                    }
                    break;
                case 'ornaments':
                    if (note) {
                        this._parseOrnaments(c, note, voice);
                    }
                    break;
                case 'technical':
                    this._parseTechnical(c, note, beat, voice);
                    break;
                case 'articulations':
                    if (note) {
                        this._parseArticulations(c, note);
                    }
                    break;
                case 'dynamics':
                    const dynamics = this._parseDynamics(c);
                    if (dynamics !== null) {
                        this._markDynamics(this._getStaffContext(beat.voice.bar.staff), beat, dynamics, true);
                        this._score.stylesheet.hideDynamics = false;
                    }
                    break;
                case 'fermata':
                    this._parseFermata(c, beat);
                    break;
                case 'arpeggiate':
                    this._parseArpeggiate(c, beat);
                    break;
                // case 'non-arpeggiate': Not supported
                // case 'accidental-mark': Not supported
                // case 'other-notation': Not supported
            }
        }
    }

    private _noteLinks(note: Note): MusicXmlNoteLinks {
        return this._indexToTrackInfo.get(note.beat.voice.bar.staff.track.index)!.noteLinks;
    }

    /**
     * Reads an element linking notes (e.g. `<slur>`, `<slide>`) identified by its number.
     */
    private _parseNoteLink(element: XmlNode, type: MusicXmlNoteLinkType, note: Note, voice: string) {
        const number = element.getAttribute('number', '1');
        switch (element.getAttribute('type')) {
            case 'start':
                this._noteLinks(note).start(
                    type,
                    number,
                    note,
                    voice,
                    0,
                    type === MusicXmlNoteLinkType.Slur ? MusicXmlImporter._parseCurveDirection(element) : null
                );
                break;
            case 'stop':
                this._noteLinks(note).stop(type, number, note, voice);
                break;
            // case 'continue': no meaning for the link
        }
    }

    /**
     * A note-attached marking repeating the previous one of the staff is not shown, as some exporters (e.g. Guitar Pro)
     * write the dynamics on every note.
     */
    private _markDynamics(context: StaffContext, beat: Beat, value: DynamicValue, isNoteAttached: boolean) {
        beat.dynamics = value;
        beat.showDynamics = !isNoteAttached || context.lastDynamics !== value;
        context.lastDynamics = value;
    }

    /**
     * Carries the dynamics markings forward in time to all beats of their part, e.g. a single marking for both hands
     * of a piano. Of markings at the same position, the one on the own staff wins.
     */
    private _applyDynamics() {
        if (this._score.stylesheet.hideDynamics) {
            return;
        }
        for (const track of this._score.tracks) {
            const markings: Beat[] = [];
            for (const staff of track.staves) {
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        for (const beat of voice.beats) {
                            if (beat.showDynamics !== undefined) {
                                markings.push(beat);
                            }
                        }
                    }
                }
            }

            for (const staff of track.staves) {
                const ordered = markings.slice();
                ordered.sort((a, b) => {
                    const position = MusicXmlImporter._comparePosition(a, b);
                    if (position !== 0) {
                        return position;
                    }
                    return (a.voice.bar.staff === staff ? 1 : 0) - (b.voice.bar.staff === staff ? 1 : 0);
                });

                // per voice: index of the next marking and the dynamics in effect
                const nextMarking: number[] = [];
                const current: DynamicValue[] = [];
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        while (nextMarking.length <= voice.index) {
                            nextMarking.push(0);
                            current.push(DynamicValue.F);
                        }
                        for (const beat of voice.beats) {
                            let next = nextMarking[voice.index];
                            while (
                                next < ordered.length &&
                                MusicXmlImporter._comparePosition(ordered[next], beat) <= 0
                            ) {
                                current[voice.index] = ordered[next].dynamics;
                                next++;
                            }
                            nextMarking[voice.index] = next;
                            if (beat.showDynamics === undefined) {
                                beat.dynamics = current[voice.index];
                                beat.showDynamics = false;
                            }
                        }
                    }
                }
            }
        }
    }

    private static _comparePosition(a: Beat, b: Beat): number {
        const bar = a.voice.bar.index - b.voice.bar.index;
        return bar !== 0 ? bar : a.displayStart - b.displayStart;
    }

    private _getStaffContext(staff: Staff) {
        if (!this._staffToContext.has(staff)) {
            const context = new StaffContext();
            this._staffToContext.set(staff, context);
            return context;
        }
        return this._staffToContext.get(staff)!;
    }

    private _parseArpeggiate(element: XmlNode, beat: Beat) {
        // the file names the direction of the pitches, the model the one of the stroke: down starts with the lowest string
        switch (element.getAttribute('direction', 'up')) {
            case 'up':
                beat.brushType = BrushType.ArpeggioDown;
                break;
            case 'down':
                beat.brushType = BrushType.ArpeggioUp;
                break;
        }
    }

    private _parseFermata(element: XmlNode, beat: Beat) {
        let fermata: FermataType;
        switch (element.innerText) {
            case 'normal':
                fermata = FermataType.Medium;
                break;
            case 'angled':
                fermata = FermataType.Short;
                break;
            case 'square':
                fermata = FermataType.Long;
                break;
            // case 'double-angled': Not Supported
            // case 'double-square': Not Supported
            // case 'double-dot': Not Supported
            // case 'half-curve': Not Supported
            // case 'curlew': Not Supported
            default:
                fermata = FermataType.Medium;
                break;
        }

        beat.fermata = new Fermata();
        beat.fermata.type = fermata;
    }

    private _parseArticulations(element: XmlNode, note: Note) {
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'accent':
                    note.accentuated = AccentuationType.Normal;
                    break;
                case 'strong-accent':
                    note.accentuated = AccentuationType.Heavy;
                    break;
                case 'staccato':
                    note.staccato = StaccatoType.Staccato;
                    break;
                case 'staccatissimo':
                    note.staccato = StaccatoType.Staccatissimo;
                    break;
                case 'tenuto':
                    note.accentuated = AccentuationType.Tenuto;
                    break;
                case 'detached-legato':
                    note.accentuated = AccentuationType.Tenuto;
                    note.staccato = StaccatoType.Staccato;
                    break;
                // case 'spiccato': Not Supported
                case 'scoop':
                    note.slideInType = SlideInType.IntoFromBelow;
                    break;
                case 'plop':
                    note.slideInType = SlideInType.IntoFromAbove;
                    break;
                case 'doit':
                    note.slideOutType = SlideOutType.OutUp;
                    break;
                case 'falloff':
                    note.slideOutType = SlideOutType.OutDown;
                    break;
                // case 'breath-mark': Not Supported
                // case 'caesura': Not Supported
                // case 'stress': Not Supported
                // case 'unstress': Not Supported
                // case 'soft-accent': Not Supported
                // case 'other-articulation': Not Supported
            }
        }
    }

    /**
     * Staccato and accentuation written only on the first note of a chord apply to the whole chord (e.g. MuseScore).
     * Guitar Pro writes them on every note they apply to.
     */
    private _applyChordArticulations() {
        if (this._isGuitarPro || this._lastBeat === null || this._lastBeat.notes.length < 2) {
            return;
        }
        const notes = this._lastBeat.notes;
        let isStaccato = notes[0].staccato !== StaccatoType.None;
        let isAccentuated = notes[0].accentuated !== AccentuationType.None;
        for (let i = 1; i < notes.length; i++) {
            isStaccato = isStaccato && notes[i].staccato === StaccatoType.None;
            isAccentuated = isAccentuated && notes[i].accentuated === AccentuationType.None;
        }
        for (const note of notes) {
            if (isStaccato) {
                note.staccato = notes[0].staccato;
            }
            if (isAccentuated) {
                note.accentuated = notes[0].accentuated;
            }
        }
    }

    private _parseTechnical(element: XmlNode, note: Note | null, beat: Beat, voice: string) {
        const bends: XmlNode[] = [];

        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'up-bow':
                    beat.pickStroke = PickStroke.Up;
                    break;
                case 'down-bow':
                    beat.pickStroke = PickStroke.Down;
                    break;
                // case 'harmonic': handled in _parseNote
                // case 'open-string': Not supported
                // case 'thumb-position': Not supported
                case 'fingering':
                    if (note) {
                        note.leftHandFinger = this._parseFingering(
                            c,
                            !GeneralMidi.isPiano(beat.voice.bar.staff.track.playbackInfo.program)
                        );
                    }
                    break;
                case 'pluck':
                    if (note) {
                        note.rightHandFinger = this._parseFingering(c, false);
                    }
                    break;
                // case 'double-tongue': Not supported
                // case 'triple-tongue': Not supported
                // case 'stopped':  Not supported
                // case 'snap-pizzicato':  Not supported
                case 'fret':
                    if (note) {
                        if (beat.voice.bar.staff.tuning.length > 0) {
                            note.fret = Number.parseInt(c.innerText, 10);
                        } else {
                            // without tuning the fret has no meaning, the pitch defines the note
                            Logger.warning('MusicXML', 'Ignoring <fret> on staff without tuning');
                        }
                    }
                    break;
                case 'string':
                    if (note) {
                        // on staves without tuning the string is only an annotation (e.g. classical guitar string indications)
                        note.string = Note.getStringCount(beat.voice.bar.staff) - Number.parseInt(c.innerText, 10) + 1;
                    }
                    break;
                case 'hammer-on':
                case 'pull-off':
                    if (note) {
                        if (c.getAttribute('type', 'start') === 'start') {
                            note.isHammerPullOrigin = true;
                        }
                        this._parseNoteLink(
                            c,
                            c.localName === 'hammer-on' ? MusicXmlNoteLinkType.HammerOn : MusicXmlNoteLinkType.PullOff,
                            note,
                            voice
                        );
                    }
                    break;
                case 'bend':
                    bends.push(c);
                    break;
                case 'tap':
                    beat.tap = true;
                    break;
                // case 'heel': Not supported
                // case 'toe': Not supported
                // case 'fingernails': Not supported
                // case 'hole': Not supported
                // case 'arrow': Not supported
                // case 'handbell': Not supported
                // case 'brass-bend': Not supported
                // case 'flip': Not supported
                case 'smear':
                    if (note) {
                        note.vibrato = VibratoType.Slight;
                    }
                    break;
                // case 'open': Not supported
                // case 'half-muted': Not supported
                // case 'harmon-mute': Not supported
                case 'golpe':
                    switch (c.getAttribute('placement', 'above')) {
                        case 'above':
                            beat.golpe = GolpeType.Finger;
                            break;
                        case 'below':
                            beat.golpe = GolpeType.Thumb;
                            break;
                    }
                    break;
                // case 'other-technical': Not supported
            }
        }

        if (note && bends.length > 0) {
            this._parseBends(bends, note);
        }
    }

    private _parseBends(elements: XmlNode[], note: Note): void {
        const baseOffset: number = BendPoint.MaxPosition / elements.length;
        let currentValue: number = 0; // stores the current pitch alter when going through the bends (in 1/4 tones)
        let currentOffset: number = 0; // stores the current offset when going through the bends (from 0 to 60)
        let isFirstBend: boolean = true;

        for (const bend of elements) {
            const bendAlterElement: XmlNode | null = bend.findChildElement('bend-alter');
            if (bendAlterElement) {
                const absValue: number = Math.round(Math.abs(Number.parseFloat(bendAlterElement.innerText)) * 2);
                if (bend.findChildElement('pre-bend')) {
                    if (isFirstBend) {
                        currentValue += absValue;
                        note.addBendPoint(new BendPoint(currentOffset, currentValue));
                        currentOffset += baseOffset;
                        note.addBendPoint(new BendPoint(currentOffset, currentValue));
                        isFirstBend = false;
                    } else {
                        currentOffset += baseOffset;
                    }
                } else if (bend.findChildElement('release')) {
                    if (isFirstBend) {
                        currentValue += absValue;
                    }
                    note.addBendPoint(new BendPoint(currentOffset, currentValue));
                    currentOffset += baseOffset;
                    currentValue -= absValue;
                    note.addBendPoint(new BendPoint(currentOffset, currentValue));
                    isFirstBend = false;
                } else {
                    // "regular" bend
                    note.addBendPoint(new BendPoint(currentOffset, currentValue));
                    currentValue += absValue;
                    currentOffset += baseOffset;
                    note.addBendPoint(new BendPoint(currentOffset, currentValue));
                    isFirstBend = false;
                }
            }
        }
    }

    /**
     * Parses the text of a `<fingering>` or `<pluck>` element into a finger.
     * @param c The element to parse.
     * @param fretNumbering Whether digits follow the fretting hand numbering instead of the keyboard numbering.
     * @remarks
     * MusicXML defines the fingering as free text, "typically indicated 1,2,3,4,5", and leaves open which
     * number means which finger (see also https://github.com/w3c-cg/musicxml/issues/438).
     * The digits are therefore read in the convention of the instrument and hand:
     * - Keyboards and the plucking hand (`<pluck>`): 1 = thumb … 5 = little finger.
     * - Fretting hand on fretted and bowed instruments: 0 = open, 1 = index … 4 = little finger. 5 is mapped to the
     *   thumb as it is the only finger not covered by 1-4.
     *
     * The piano check used by the caller must match the one in `FingeringGroupGlyph.fingerToMusicFontSymbol`,
     * so that the fingering is displayed as written in the file.
     * Letters follow the SMuFL fingering vocabulary (T, t, p: thumb; i: index; m: middle; a: ring;
     * c, e, o, q, s, x: little finger) and are matched case-insensitive. Text which cannot be mapped to a finger is
     * ignored.
     */
    private _parseFingering(c: XmlNode, fretNumbering: boolean): Fingers {
        switch (c.innerText.toLowerCase()) {
            case '0':
                return Fingers.NoOrDead;
            case '1':
                return fretNumbering ? Fingers.IndexFinger : Fingers.Thumb;
            case '2':
                return fretNumbering ? Fingers.MiddleFinger : Fingers.IndexFinger;
            case '3':
                return fretNumbering ? Fingers.AnnularFinger : Fingers.MiddleFinger;
            case '4':
                return fretNumbering ? Fingers.LittleFinger : Fingers.AnnularFinger;
            case '5':
                return fretNumbering ? Fingers.Thumb : Fingers.LittleFinger;
            case 'p':
            case 't':
                return Fingers.Thumb;
            case 'i':
                return Fingers.IndexFinger;
            case 'm':
                return Fingers.MiddleFinger;
            case 'a':
                return Fingers.AnnularFinger;
            case 'c':
            case 'e':
            case 'o':
            case 'q':
            case 's':
            case 'x':
                return Fingers.LittleFinger;
        }

        return Fingers.Unknown;
    }

    private _parseOrnaments(element: XmlNode, note: Note, voice: string): void {
        // a trill mark defines the meaning of the wavy line, without it the line is a vibrato
        let trillStep = -1;
        for (const c of element.childElements()) {
            if (c.localName === 'trill-mark') {
                switch (c.getAttribute('trill-step', 'whole')) {
                    case 'half':
                        trillStep = 1;
                        break;
                    case 'unison':
                        trillStep = 0;
                        break;
                    default:
                        trillStep = 2;
                        break;
                }
            }
        }

        const links = this._noteLinks(note);
        let hasLine = false;
        for (const c of element.childElements()) {
            switch (c.localName) {
                // case 'trill-mark': handled above
                case 'turn':
                    note.ornament = NoteOrnament.Turn;
                    break;
                // case 'delayed-turn': Not supported
                case 'inverted-turn':
                    note.ornament = NoteOrnament.InvertedTurn;
                    break;
                // case 'delayed-inverted-turn': Not supported
                // case 'vertical-turn': Not supported
                // case 'inverted-vertical-turn': Not supported
                // case 'shake': Not supported
                case 'wavy-line':
                    const number = c.getAttribute('number', '1');
                    switch (c.getAttribute('type')) {
                        case 'start':
                            links.start(MusicXmlNoteLinkType.WavyLine, number, note, voice, trillStep);
                            hasLine = true;
                            break;
                        case 'continue':
                            links.continue(MusicXmlNoteLinkType.WavyLine, number, note, voice, trillStep);
                            hasLine = true;
                            break;
                        case 'stop':
                            links.stop(MusicXmlNoteLinkType.WavyLine, number, note, voice);
                            break;
                    }
                    break;
                case 'mordent':
                    note.ornament = NoteOrnament.LowerMordent;
                    break;
                case 'inverted-mordent':
                    note.ornament = NoteOrnament.UpperMordent;
                    break;
                // case 'schleifer': Not supported
                case 'tremolo':
                    const tremolo = new TremoloPickingEffect();
                    note.beat.tremoloPicking = tremolo;
                    tremolo.marks = Number.parseInt(c.innerText, 10);

                    if (
                        (c.getAttribute('type', '') === 'unmeasured' && tremolo.marks === 0) ||
                        c.getAttribute('smufl', '') === 'buzzRoll'
                    ) {
                        tremolo.style = TremoloPickingStyle.BuzzRoll;
                    }

                    break;
                // case 'haydn': Not supported
                // case 'other-element': Not supported
            }
        }

        // a trill on this note only
        if (trillStep >= 0 && !hasLine) {
            links.single(MusicXmlNoteLinkType.WavyLine, note, trillStep);
        }
    }

    private _parseTied(element: XmlNode, note: Note, voice: string): void {
        // ties are identified by the pitch, the number is rarely given (see MusicXML spec)
        const pitch = `${this._calculatePitchedNoteValue(note)}`;
        switch (element.getAttribute('type')) {
            case 'start':
                this._noteLinks(note).start(
                    MusicXmlNoteLinkType.Tie,
                    pitch,
                    note,
                    voice,
                    0,
                    MusicXmlImporter._parseCurveDirection(element)
                );
                break;
            case 'stop':
                this._noteLinks(note).stop(MusicXmlNoteLinkType.Tie, pitch, note, voice);
                break;
            // an undamped note (e.g. MuseScore l.v., TuxGuitar let ring)
            case 'let-ring':
                note.isLetRing = true;
                break;
            // case 'continue': no meaning for the playback
        }
    }

    /**
     * The direction of a `<tied>` or `<slur>`: `orientation` describes the curve itself, `placement` its position,
     * so the orientation wins when both are given.
     */
    private static _parseCurveDirection(element: XmlNode): BeamDirection | null {
        switch (element.getAttribute('orientation')) {
            case 'over':
                return BeamDirection.Up;
            case 'under':
                return BeamDirection.Down;
        }
        switch (element.getAttribute('placement')) {
            case 'above':
                return BeamDirection.Up;
            case 'below':
                return BeamDirection.Down;
        }
        return null;
    }

    private _parseStem(element: XmlNode): BeamDirection | null {
        switch (element.innerText) {
            case 'down':
                return BeamDirection.Down;
            case 'up':
                return BeamDirection.Up;
            // case 'none':
            default:
                return null;
        }
    }

    /**
     * The spelling of the note is defined by its `<pitch>`, the `<accidental>` only describes the printed sign
     * which is computed during rendering. We only report signs which contradict the pitch.
     * https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/accidental/
     */
    private _parseAccidental(element: XmlNode, note: Note) {
        let accidentalMode = NoteAccidentalMode.Default;
        switch (element.innerText) {
            case 'sharp':
                accidentalMode = NoteAccidentalMode.ForceSharp;
                break;
            case 'natural':
                accidentalMode = NoteAccidentalMode.ForceNatural;
                break;
            case 'flat':
                accidentalMode = NoteAccidentalMode.ForceFlat;
                break;
            case 'double-sharp':
                accidentalMode = NoteAccidentalMode.ForceDoubleSharp;
                break;
            case 'flat-flat':
                accidentalMode = NoteAccidentalMode.ForceDoubleFlat;
                break;
            // case 'sharp-sharp': Not supported
            // case 'natural-sharp': Not supported
            // case 'natural-flat': Not supported
            // case 'quarter-flat': Not supported
            // case 'quarter-sharp': Not supported
            // case 'three-quarters-flat': Not supported
            // case 'three-quarters-sharp': Not supported
            // case 'sharp-down':
            // case 'sharp-up':
            // case 'natural-down':
            // case 'natural-up':
            // case 'flat-down':
            // case 'flat-up':
            // case 'double-sharp-down': Not supported
            // case 'double-sharp-up': Not supported
            // case 'flat-flat-down': Not supported
            // case 'flat-flat-up': Not supported
            // case 'arrow-down':
            // case 'arrow-up':
            // case 'triple-sharp':
            // case 'triple-flat':
            // case 'slash-quarter-sharp': Not supported
            // case 'slash-sharp': Not supported
            // case 'slash-flat': Not supported
            // case 'double-slash-flat': Not supported
            // case 'sharp-1':
            // case 'sharp-2':
            // case 'sharp-3':
            // case 'sharp-4':
            // case 'sharp-5':
            // case 'flat-1':
            // case 'flat-2':
            // case 'flat-3':
            // case 'flat-4':
            // case 'flat-5':
            // case 'sori': Not supported
            // case 'kokon': Not supported
            // case 'other': Not supported
            // default:
            //     Logger.warning('MusicXML', `Unsupported accidental ${element.innerText}`);
            //     break;
        }

        if (
            accidentalMode !== NoteAccidentalMode.Default &&
            note.accidentalMode !== NoteAccidentalMode.Default &&
            accidentalMode !== note.accidentalMode
        ) {
            Logger.warning(
                'MusicXML',
                `Accidental '${element.innerText}' does not match the pitch of the note, the pitch is used`
            );
        }
    }

    private _calculatePitchedNoteValue(note: Note) {
        return note.octave * 12 + note.tone;
    }

    private _parseDuration(element: XmlNode): number {
        return this._musicXmlDivisionsToAlphaTabTicks(Number.parseFloat(element.innerText));
    }

    private _parseUnpitched(element: XmlNode, _track: Track): Note {
        let step: string = '';
        let octave: number = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'display-step':
                    step = c.innerText;
                    break;
                case 'display-octave':
                    // 0-9, 4 for middle C
                    octave = Number.parseInt(c.innerText, 10) + 1;
                    break;
            }
        }

        // if no display information -> middle of staff (handled in getOrCreateArticulation)
        const note = new Note();
        if (step === '') {
            note.octave = 0;
            note.tone = 0;
        } else {
            const value: number = octave * 12 + MusicXmlImporter._stepSemitones(step);
            note.octave = (value / 12) | 0;
            note.tone = value - note.octave * 12;
        }

        return note;
    }

    private static _stepSemitones(step: string): number {
        const s = step.length === 1 ? SpelledPitch.stepForLetter(step.charCodeAt(0)) : -1;
        return s >= 0 ? SpelledPitch.stepSemitones(s) : 0;
    }

    private _parsePitch(element: XmlNode): Note {
        let step: string = '';
        let semitones: number = 0;
        let octave: number = 0;
        for (const c of element.childElements()) {
            switch (c.localName) {
                case 'step':
                    step = c.innerText;
                    break;
                case 'alter':
                    semitones = Number.parseFloat(c.innerText);
                    if (Number.isNaN(semitones)) {
                        semitones = 0;
                    }
                    break;
                case 'octave':
                    // 0-9, 4 for middle C
                    octave = Number.parseInt(c.innerText, 10) + 1;
                    break;
            }
        }

        semitones = semitones | 0; // no microtones supported
        const value: number = octave * 12 + MusicXmlImporter._stepSemitones(step) + semitones;
        const note = new Note();

        note.octave = (value / 12) | 0;
        note.tone = value - note.octave * 12;
        note.accidentalMode = MusicXmlImporter._accidentalModeForAlter(semitones);

        return note;
    }

    /**
     * The `<step>` and `<alter>` define the spelling of the note (e.g. F# vs Gb), also if no `<accidental>` is printed.
     * https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/pitch/
     */
    private static _accidentalModeForAlter(alter: number): NoteAccidentalMode {
        if (alter === 0) {
            return NoteAccidentalMode.ForceNatural;
        }
        if (alter === 1) {
            return NoteAccidentalMode.ForceSharp;
        }
        if (alter === 2) {
            return NoteAccidentalMode.ForceDoubleSharp;
        }
        if (alter === -1) {
            return NoteAccidentalMode.ForceFlat;
        }
        if (alter === -2) {
            return NoteAccidentalMode.ForceDoubleFlat;
        }
        return NoteAccidentalMode.Default;
    }

    private _applyNoteHead(
        note: Note,
        beatDuration: Duration,
        forceFill: boolean | undefined,
        doubleWhole: MusicFontSymbol,
        whole: MusicFontSymbol,
        half: MusicFontSymbol,
        filled: MusicFontSymbol
    ) {
        if (forceFill === undefined) {
            switch (beatDuration) {
                case Duration.QuadrupleWhole:
                case Duration.DoubleWhole:
                    note.style!.noteHead = doubleWhole;
                    break;
                case Duration.Whole:
                    note.style!.noteHead = whole;
                    break;
                case Duration.Half:
                    note.style!.noteHead = half;
                    break;
                default:
                    note.style!.noteHead = filled;
                    break;
            }
        } else if (forceFill! === true) {
            note.style!.noteHead = filled;
        } else {
            switch (beatDuration) {
                case Duration.QuadrupleWhole:
                case Duration.DoubleWhole:
                    note.style!.noteHead = doubleWhole;
                    break;
                case Duration.Whole:
                    note.style!.noteHead = whole;
                    break;
                case Duration.Half:
                    note.style!.noteHead = half;
                    break;
                default:
                    note.style!.noteHead = half;
                    break;
            }
        }
    }
}

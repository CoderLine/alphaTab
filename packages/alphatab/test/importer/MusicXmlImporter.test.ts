import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { AccentuationType } from '@coderline/alphatab/model/AccentuationType';
import { AutomationType } from '@coderline/alphatab/model/Automation';
import { type Bar, SustainPedalMarkerType } from '@coderline/alphatab/model/Bar';
import { type Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { BeatSize } from '@coderline/alphatab/model/BeatSize';
import { BendType } from '@coderline/alphatab/model/BendType';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import { Clef } from '@coderline/alphatab/model/Clef';
import { CrescendoType } from '@coderline/alphatab/model/CrescendoType';
import { Direction } from '@coderline/alphatab/model/Direction';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { Fingers } from '@coderline/alphatab/model/Fingers';
import { Duration } from '@coderline/alphatab/model/Duration';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { KeySignature } from '@coderline/alphatab/model/KeySignature';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PlaybackInformation } from '@coderline/alphatab/model/PlaybackInformation';
import type { Note } from '@coderline/alphatab/model/Note';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { BarNumberDisplay, LyricsPlacement } from '@coderline/alphatab/model/RenderStylesheet';
import type { Score } from '@coderline/alphatab/model/Score';
import { SimileMark } from '@coderline/alphatab/model/SimileMark';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { StaffRole } from '@coderline/alphatab/model/StaffRole';
import { StaccatoType } from '@coderline/alphatab/model/StaccatoType';
import { TripletFeel } from '@coderline/alphatab/model/TripletFeel';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { AccidentalHelper } from '@coderline/alphatab/rendering/utils/AccidentalHelper';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { Settings } from '@coderline/alphatab/Settings';
import { FlatMidiEventGenerator, FlatNoteEvent, FlatTempoEvent } from 'test/audio/FlatMidiEventGenerator';
import { MusicXmlImporterTestHelper } from 'test/importer/MusicXmlImporterTestHelper';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

describe('MusicXmlImporterTests', () => {
    it('imports per-note velocity and independent attack and release offsets', () => {
        const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
    <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
    <part id="P1"><measure number="1">
        <attributes><divisions>480</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
        <note dynamics="50" attack="12" release="-24">
            <pitch><step>C</step><octave>4</octave></pitch><duration>480</duration><type>quarter</type>
        </note>
        <note dynamics="1">
            <pitch><step>D</step><octave>4</octave></pitch><duration>480</duration><type>quarter</type>
        </note>
    </measure></part>
</score-partwise>`;
        const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        const fromGuitarPro = ScoreLoader.loadScoreFromBytes(new Gp7Exporter().export(score));
        for (const candidate of [score, fromGuitarPro]) {
            const handler = new FlatMidiEventGenerator();
            new MidiFileGenerator(candidate, null, handler).generate();
            const notes: number[][] = [];
            for (const event of handler.midiEvents) {
                if (event instanceof FlatNoteEvent) {
                    notes.push([event.velocity, event.tick, event.length]);
                }
            }
            const expected: number[][] = [
                [45, 24, 888],
                [1, 960, 960]
            ];
            expect(notes).toEqual(expected);
        }
    });

    it('drum-kit-program', () => {
        const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
    <part-list><score-part id="P1"><part-name>Drums</part-name>
        <score-instrument id="P1-I36"><instrument-name>Bass Drum</instrument-name></score-instrument>
        <midi-instrument id="P1-I36"><midi-channel>10</midi-channel><midi-program>26</midi-program><midi-unpitched>37</midi-unpitched></midi-instrument>
    </score-part></part-list>
    <part id="P1"><measure number="1">
        <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
        <note><unpitched><display-step>F</display-step><display-octave>4</display-octave></unpitched><duration>4</duration><instrument id="P1-I36"/><type>whole</type></note>
    </measure></part>
</score-partwise>`;
        const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        expect(score.tracks[0].isPercussion).toBe(true);
        // the program of a percussion part selects the drum kit
        expect(score.tracks[0].playbackInfo.program).toBe(25);
    });

    it('percussion-pitched-note-unknown-key', () => {
        // a pitched note on a percussion staff plays its pitch as drum key, the default kit has none for C1
        const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
    <part-list><score-part id="P1"><part-name>Drums</part-name></score-part></part-list>
    <part id="P1"><measure number="1">
        <attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
        <note><pitch><step>C</step><octave>1</octave></pitch><duration>1</duration><type>quarter</type></note>
        <note><pitch><step>C</step><octave>2</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure></part>
</score-partwise>`;
        const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        const check = (s: Score) => {
            const beats = s.tracks[0].staves[0].bars[0].voices[0].beats;
            const unknown = beats[0].notes[0].getPercussionArticulation()!;
            expect(unknown.outputMidiNumber).toBe(24);
            expect(unknown.noteHeadDefault).toBe(MusicFontSymbol.NoteheadBlack);
            expect(unknown.staffLine).toBe(31);
            expect(beats[1].notes[0].getPercussionArticulation()!.outputMidiNumber).toBe(36);
        };
        check(score);
        check(ScoreLoader.loadScoreFromBytes(new Gp7Exporter().export(score)));
    });

    it('midi-instrument-volume-pan', async () => {
        const score: Score = await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml4/part-volume-pan.xml',
            false
        );

        // volume 0-100 and pan -90 (left) to 90 (right) are scaled to 0-16, between the steps rounded down.
        // only the first instrument of a part defines the track mixer, a part without values keeps the defaults.
        const defaults = new PlaybackInformation();
        expect(score.tracks.map(t => t.playbackInfo.volume)).toEqual([16, 10, 4, 0, 5, 8, defaults.volume]);
        expect(score.tracks.map(t => t.playbackInfo.balance)).toEqual([0, 12, 8, 16, 5, 8, defaults.balance]);
    });

    it('full-bar-rest', async () => {
        const score: Score = await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml3/full-bar-rest.musicxml'
        );

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].isFullBarRest).toBe(true);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].isFullBarRest).toBe(true);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].isFullBarRest).toBe(true);
    });

    it('first-bar-tempo', async () => {
        const score: Score = await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml3/first-bar-tempo.musicxml'
        );

        // dotted quarter = 60
        expect(score.tempo).toBe(90);
        expect(score.masterBars[0].tempoAutomations.length).toBe(1);
        expect(score.masterBars[0].tempoAutomations[0].value).toBe(90);
        expect(score.masterBars[1].tempoAutomations.length).toBe(1);
        expect(score.masterBars[1].tempoAutomations[0].value).toBe(90);
    });
    it('tie-destination', async () => {
        let score: Score = await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml3/tie-destination.musicxml'
        );

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].isTieOrigin).toBe(true);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].tieDestination).toBeTruthy();

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].isTieDestination).toBe(true);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].tieOrigin).toBeTruthy();

        // notes carry a <instrument id="..."/> reference purely to disambiguate the
        // score-instrument (a pitched acoustic guitar) - this must not mark them as percussion.
        for (const beat of score.tracks[0].staves[0].bars[0].voices[0].beats) {
            for (const note of beat.notes) {
                expect(note.isPercussion).toBe(false);
            }
        }

        score = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score));

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].isTieOrigin).toBe(true);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].tieDestination).toBeTruthy();

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].isTieDestination).toBe(true);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].tieOrigin).toBeTruthy();
    });
    it('chord-diagram', async () => {
        let score: Score = await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml3/chord-diagram.musicxml'
        );

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord).toBeTruthy();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.name).toBe('C');
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[0]).toBe(0);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[1]).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[2]).toBe(0);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[3]).toBe(2);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[4]).toBe(3);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[5]).toBe(-1);

        score = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score));

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord).toBeTruthy();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.name).toBe('C');
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[0]).toBe(0);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[1]).toBe(1);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[2]).toBe(0);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[3]).toBe(2);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[4]).toBe(3);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings[5]).toBe(-1);
    });
    it('compressed', async () => {
        const score: Score = await MusicXmlImporterTestHelper.testReferenceFile('test-data/musicxml3/compressed.mxl');

        expect(score.title).toBe('Title');
        expect(score.tracks.length).toBe(1);
        expect(score.masterBars.length).toBe(1);
    });
    it('bend', async () => {
        const score: Score = await MusicXmlImporterTestHelper.testReferenceFile('test-data/musicxml4/bends.xml');
        let note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBe(60);
        expect(note.bendPoints![1].value).toBe(2);

        note = score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.Prebend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBe(60);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0];
        expect(note.bendType).toBe(BendType.BendRelease);
        expect(note.bendPoints!.length).toBe(4);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBe(30);
        expect(note.bendPoints![1].value).toBe(4);
        expect(note.bendPoints![2].offset).toBe(30);
        expect(note.bendPoints![2].value).toBe(4);
        expect(note.bendPoints![3].offset).toBe(60);
        expect(note.bendPoints![3].value).toBe(0);

        note = score.tracks[0].staves[0].bars[0].voices[0].beats[3].notes[0];
        expect(note.bendType).toBe(BendType.PrebendRelease);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(2);
        expect(note.bendPoints![1].offset).toBe(60);
        expect(note.bendPoints![1].value).toBe(0);

        note = score.tracks[0].staves[0].bars[0].voices[0].beats[4].notes[0];
        expect(note.bendType).toBe(BendType.PrebendBend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(2);
        expect(note.bendPoints![1].offset).toBe(60);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.BendRelease);
        expect(note.bendPoints!.length).toBe(4);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBe(30);
        expect(note.bendPoints![1].value).toBe(2);
        expect(note.bendPoints![2].offset).toBe(30);
        expect(note.bendPoints![2].value).toBe(2);
        expect(note.bendPoints![3].offset).toBe(60);
        expect(note.bendPoints![3].value).toBe(0);

        note = score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[1];
        expect(note.bendType).toBe(BendType.BendRelease);
        expect(note.bendPoints!.length).toBe(4);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBe(30);
        expect(note.bendPoints![1].value).toBe(2);
        expect(note.bendPoints![2].offset).toBe(30);
        expect(note.bendPoints![2].value).toBe(2);
        expect(note.bendPoints![3].offset).toBe(60);
        expect(note.bendPoints![3].value).toBe(0);

        note = score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[2];
        expect(note.bendType).toBe(BendType.None);

        note = score.tracks[0].staves[0].bars[1].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.Custom);
        expect(note.bendPoints!.length).toBe(12);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(1);
        expect(note.bendPoints![1].offset).toBe(10);
        expect(note.bendPoints![1].value).toBe(1);
        expect(note.bendPoints![2].offset).toBe(10);
        expect(note.bendPoints![2].value).toBe(1);
        expect(note.bendPoints![3].offset).toBe(20);
        expect(note.bendPoints![3].value).toBe(3);
        expect(note.bendPoints![4].offset).toBe(20);
        expect(note.bendPoints![4].value).toBe(3);
        expect(note.bendPoints![5].offset).toBe(30);
        expect(note.bendPoints![5].value).toBe(4);
        expect(note.bendPoints![6].offset).toBe(30);
        expect(note.bendPoints![6].value).toBe(4);
        expect(note.bendPoints![7].offset).toBe(40);
        expect(note.bendPoints![7].value).toBe(8);
        expect(note.bendPoints![8].offset).toBe(40);
        expect(note.bendPoints![8].value).toBe(8);
        expect(note.bendPoints![9].offset).toBe(50);
        expect(note.bendPoints![9].value).toBe(4);
        expect(note.bendPoints![10].offset).toBe(50);
        expect(note.bendPoints![10].value).toBe(4);
        expect(note.bendPoints![11].offset).toBe(60);
        expect(note.bendPoints![11].value).toBe(8);

        note = score.tracks[0].staves[0].bars[1].voices[0].beats[2].notes[0];
        expect(note.bendType).toBe(BendType.PrebendRelease);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(8);
        expect(note.bendPoints![1].offset).toBe(60);
        expect(note.bendPoints![1].value).toBe(0);

        note = score.tracks[0].staves[0].bars[1].voices[0].beats[3].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBe(0);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBe(30);
        expect(note.bendPoints![1].value).toBe(2);
    });

    it('partwise-basic', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/partwise-basic.xml');
        expect(score).toMatchSnapshot();
    });

    it('timewise-basic', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/timewise-basic.xml');
        expect(score).toMatchSnapshot();
    });

    it('partwise-anacrusis', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/partwise-anacrusis.xml');
        expect(score).toMatchSnapshot();
    });

    it('measure-number-zero', async () => {
        // an explicit (non-implicit) measure 0 starts the counting at 0
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/partwise-measure-number-zero.xml');
        expect(score.masterBars.map(mb => mb.barNumberText)).toEqual(['0', '1', '2']);
    });

    it('timewise-anacrusis', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/timewise-anacrusis.xml');
        expect(score).toMatchSnapshot();
    });

    it('partwise-complex-measures', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/partwise-complex-measures.xml');
        expect(score).toMatchSnapshot();
    });

    it('partwise-staff-change', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/partwise-staff-change.xml');
        expect(score).toMatchSnapshot();
    });

    it('barlines', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/barlines.xml');
        expect(score).toMatchSnapshot();
    });

    it('2102-corrupt-direction', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/2102-corrupt-direction.xml');
        expect(score).toMatchSnapshot();
    });

    it('bank', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/midi-bank.xml');

        expect(score.tracks[0].playbackInfo.program).toBe(0);
        expect(score.tracks[0].playbackInfo.bank).toBe(0);

        expect(score.tracks[1].playbackInfo.program).toBe(1);
        expect(score.tracks[1].playbackInfo.bank).toBe(77);
    });

    it('buzzroll', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/buzzroll.xml');
        expect(score).toMatchSnapshot();
    });

    it('percussion-articulation', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/percussion-articulation.xml');
        const notes = score.tracks[0].staves[0].bars[0].voices[0].beats.flatMap(b => b.notes);
        const trackArticulations = score.tracks[0].percussionArticulations;

        expect(notes).toHaveLength(2);
        expect(notes[0].displayValue).toBe(38);
        expect(notes[0].isPercussion).toBe(true);
        expect(notes[0].percussionArticulation).toBe(0);
        expect(trackArticulations[0].outputMidiNumber).toBe(38);

        expect(notes[1].displayValue).toBe(49);
        expect(notes[1].isPercussion).toBe(true);
        expect(notes[1].percussionArticulation).toBe(1);
        expect(trackArticulations[1].outputMidiNumber).toBe(49);
    });

    it('percussion-instrument-vs-pitched', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile(
            'test-data/musicxml4/percussion-instrument-vs-pitched.xml'
        );
        const notes = score.tracks[0].staves[0].bars[0].voices[0].beats.flatMap(b => b.notes);

        expect(notes).toHaveLength(2);

        // <pitch> note referencing a normal pitched instrument via <instrument id> just to
        // disambiguate the score-instrument -> must NOT be treated as percussion.
        expect(notes[0].isPercussion).toBe(false);
        expect(Number.isNaN(notes[0].percussionArticulation)).toBe(true);
        expect(notes[0].realValue).toBe(60); // C4

        // <pitch> note referencing a score-instrument declared unpitched via
        // <midi-instrument><midi-unpitched> -> IS a genuine percussion sound.
        expect(notes[1].isPercussion).toBe(true);
        expect(notes[1].percussionArticulation).toBeGreaterThanOrEqual(0);
        // the <instrument-name> of the score-instrument
        expect(PercussionMapper.getArticulation(notes[1])!.name).toBe('Snare Drum');
    });

    it('accidental-spelling', async () => {
        const score = await MusicXmlImporterTestHelper.testReferenceFile('test-data/musicxml4/accidental-spelling.xml');

        // written spelling of all notes as [bar, degree, accidental offset, octave]
        const expected = [
            [0, 3, 1, 4], // F#4
            [0, 3, 1, 4], // F#4 without printed sign
            [0, 4, 0, 4], // G4
            [1, 3, 1, 4], // F#4 tied
            [2, 3, 1, 4], // F#4 tie destination without printed sign
            [3, 6, 0, 4], // B4 in Gb major
            [3, 6, 0, 4], // B4 in Gb major without printed sign
            [4, 3, 1, 4], // F#4 with a contradicting flat sign
            [5, 6, 1, 4], // B#4
            [5, 0, 0, 5], // C5
            [5, 0, -1, 5] // Cb5
        ];

        let i = 0;
        for (const bar of score.tracks[0].staves[0].bars) {
            for (const beat of bar.voices[0].beats) {
                for (const note of beat.notes) {
                    const spelling = ModelUtils.resolveSpelling(
                        bar.keySignature,
                        note.displayValue,
                        note.accidentalMode
                    );
                    const context = `note ${i}`;
                    expect(bar.index, context).toBe(expected[i][0]);
                    expect(spelling.step, context).toBe(expected[i][1]);
                    expect(spelling.alter, context).toBe(expected[i][2]);
                    expect(spelling.octave, context).toBe(expected[i][3]);
                    i++;
                }
            }
        }
        expect(i).toBe(expected.length);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].notes[0].isTieDestination).toBe(true);
    });

    it('transposed-tie', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/transposed-tie.xml');
        const notes = score.tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.notes[0]);

        // ties without number are matched by pitch, this must respect the staff transposition
        expect(notes[0].isTieOrigin).toBe(true);
        expect(notes[0].tieDestination).toBe(notes[1]);
        expect(notes[1].isTieDestination).toBe(true);
        expect(notes[1].tieOrigin).toBe(notes[0]);
    });

    it('dead-note', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/dead-note.xml');
        const notes = (track: number, staff: number) =>
            score.tracks[track].staves[staff].bars[0].voices[0].beats.flatMap(b => b.notes);

        // tab staff: x notehead
        const tab = notes(0, 0);
        expect(tab[0].isDead).toBe(false);
        expect(tab[1].isDead).toBe(true);
        expect(tab[1].fret).toBe(2);

        // MuseScore: x notehead on notation and tab staff, tuning only on the tab staff
        expect(notes(1, 0)[0].isDead).toBe(true);
        expect(notes(1, 1)[0].isDead).toBe(true);

        // TuxGuitar: x notehead and mute on notation staff, only mute on the tab staff
        expect(notes(2, 0)[0].isDead).toBe(true);
        expect(notes(2, 1)[0].isDead).toBe(true);

        // Guitar Pro 5: x notehead with string but without fret
        const gp5 = notes(3, 0)[0];
        expect(gp5.isDead).toBe(true);
        expect(gp5.isStringed).toBe(true);
        expect(gp5.string).toBe(4);
        expect(gp5.fret).toBe(2);
        expect(gp5.showStringNumber).toBe(false);

        // drums: x notehead is a hi-hat
        const drums = notes(4, 0)[0];
        expect(drums.isPercussion).toBe(true);
        expect(drums.isDead).toBe(false);

        // voice: x notehead
        expect(notes(5, 0)[0].isDead).toBe(false);

        // trumpet: straight mute
        const trumpet = notes(6, 0)[0];
        expect(trumpet.isDead).toBe(false);
        expect(trumpet.isPalmMute).toBe(false);
    });

    it('tuning-alter', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/tuning-alter.xml');
        const tuning = score.tracks[0].staves[0].stringTuning;

        // top string first, line 1 is the lowest string
        // the quarter tone alter of the highest string is truncated
        expect(tuning.tunings).toEqual([64, 58, 54, 50, 44, 39]);
        expect(tuning.pitches.map(p => [p.step, p.alter, p.octave])).toEqual([
            [2, 0, 4],
            [5, 1, 3],
            [4, -1, 3],
            [1, 0, 3],
            [4, 1, 2],
            [2, -1, 2]
        ]);
        expect(tuning.pitches.map(p => p.toNameString())).toEqual(['E', 'A#', 'Gb', 'D', 'G#', 'Eb']);
    });

    it('string-annotation', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/string-annotation.xml');

        // staff without tuning: <string> is only an annotation on the pitched note
        const notation = score.tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.notes[0]);
        expect(score.tracks[0].staves[0].tuning).toHaveLength(0);
        for (const note of [notation[0], notation[1]]) {
            expect(note.isStringed).toBe(false);
            expect(note.isPiano).toBe(true);
            expect(note.realValue).toBe(69);
            expect(note.string).toBe(6);
            expect(note.showStringNumber).toBe(true);
            expect(Number.isNaN(note.fret)).toBe(true);
        }
        // out of range string
        expect(Number.isNaN(notation[2].string)).toBe(true);
        expect(notation[2].showStringNumber).toBe(false);
        expect(notation[2].realValue).toBe(69);
        expect(Number.isNaN(notation[3].string)).toBe(true);
        expect(notation[3].showStringNumber).toBe(false);

        // staff with tuning: string+fret is the tab position, string only is an annotation
        const tab = score.tracks[1].staves[0].bars[0].voices[0].beats.map(b => b.notes[0]);
        expect(score.tracks[1].staves[0].tuning).toHaveLength(6);
        expect(tab[0].isStringed).toBe(true);
        expect(tab[0].string).toBe(6);
        expect(tab[0].fret).toBe(5);
        expect(tab[0].realValue).toBe(69);
        expect(tab[0].showStringNumber).toBe(false);

        // string without fret: the pitch defines the fret
        expect(tab[1].isStringed).toBe(true);
        expect(tab[1].string).toBe(5);
        expect(tab[1].fret).toBe(10);
        expect(tab[1].showStringNumber).toBe(false);
        expect(tab[1].realValue).toBe(69);

        // out of range string
        expect(tab[2].isStringed).toBe(false);
        expect(Number.isNaN(tab[2].string)).toBe(true);
        expect(Number.isNaN(tab[2].fret)).toBe(true);
        expect(tab[2].showStringNumber).toBe(false);
        expect(tab[2].realValue).toBe(69);

        const midiFile = new MidiFile();
        new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midiFile)).generate();
        expect(midiFile.events.filter(e => Number.isNaN(e.tick))).toHaveLength(0);
    });

    it('fingering', async () => {
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/fingering.xml');
        // each part has every value once as <fingering> (bars 0-5) and once as <pluck> (bars 6-11)
        const notes = (track: number, firstBar: number): Note[] => {
            const result: Note[] = [];
            for (let i = firstBar; i < firstBar + 6; i++) {
                for (const b of score.tracks[track].staves[0].bars[i].voices[0].beats) {
                    result.push(b.notes[0]);
                }
            }
            return result;
        };

        const letters = [
            Fingers.Thumb, // p
            Fingers.Thumb, // t
            Fingers.Thumb, // T
            Fingers.Thumb, // P
            Fingers.IndexFinger, // i
            Fingers.IndexFinger, // I
            Fingers.MiddleFinger, // m
            Fingers.MiddleFinger, // M
            Fingers.AnnularFinger, // a
            Fingers.AnnularFinger, // A
            Fingers.LittleFinger, // c
            Fingers.LittleFinger, // C
            Fingers.LittleFinger, // e
            Fingers.LittleFinger, // o
            Fingers.LittleFinger, // q
            Fingers.LittleFinger, // s
            Fingers.LittleFinger, // x
            Fingers.Unknown // 6
        ];
        // 0 1 2 3 4 5
        const keyboardDigits = [
            Fingers.NoOrDead,
            Fingers.Thumb,
            Fingers.IndexFinger,
            Fingers.MiddleFinger,
            Fingers.AnnularFinger,
            Fingers.LittleFinger
        ];
        const fretDigits = [
            Fingers.NoOrDead,
            Fingers.IndexFinger,
            Fingers.MiddleFinger,
            Fingers.AnnularFinger,
            Fingers.LittleFinger,
            Fingers.Thumb
        ];

        function expectFingers(actual: Fingers[], digits: Fingers[]) {
            const expected: Fingers[] = [];
            for (const f of digits) {
                expected.push(f);
            }
            for (const f of letters) {
                expected.push(f);
            }
            expect(actual).toEqual(expected);
        }

        // guitar
        expect(score.tracks[0].playbackInfo.program).toBe(24);
        expectFingers(
            notes(0, 0).map(n => n.leftHandFinger),
            fretDigits
        );
        expectFingers(
            notes(0, 6).map(n => n.rightHandFinger),
            keyboardDigits
        );

        // piano
        expect(score.tracks[1].playbackInfo.program).toBe(0);
        expectFingers(
            notes(1, 0).map(n => n.leftHandFinger),
            keyboardDigits
        );
        expectFingers(
            notes(1, 6).map(n => n.rightHandFinger),
            keyboardDigits
        );
    });

    it('hammer-pull', () => {
        // 5h7p5 5 on the low E string
        const note = (step: string, fret: number, technical: string) =>
            `<note><pitch><step>${step}</step><octave>2</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>` +
            `<notations><technical>${technical}<string>6</string><fret>${fret}</fret></technical></notations></note>`;
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>TAB</sign><line>5</line></clef>
      <staff-details><staff-lines>6</staff-lines>
        <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
        <staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
        <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
        <staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
        <staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
        <staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
      </staff-details>
    </attributes>
    ${note('A', 5, '<hammer-on type="start">H</hammer-on>')}
    ${note('B', 7, '<hammer-on type="stop"/><pull-off type="start">P</pull-off>')}
    ${note('A', 5, '<pull-off type="stop"/>')}
    ${note('A', 5, '')}
  </measure></part>
</score-partwise>`;
        const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        const notes = score.tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.notes[0]);

        expect(notes.map(n => n.isHammerPullOrigin)).toEqual([true, true, false, false]);
        expect(notes[0].hammerPullDestination).toBe(notes[1]);
        expect(notes[1].hammerPullDestination).toBe(notes[2]);
        expect(notes[3].isHammerPullDestination).toBe(false);
    });

    it('tie-across-bar-without-voice', () => {
        const note = (step: string, voice: number, notations: string) =>
            `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><voice>${voice}</voice><type>whole</type><notations>${notations}</notations></note>`;
        const backup = '<backup><duration>4</duration></backup>';
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      ${note('E', 1, '')}${backup}${note('C', 2, '<tied type="start"/>')}
    </measure>
    <measure number="2">${note('E', 1, '')}</measure>
    <measure number="3">${note('E', 1, '')}${backup}${note('C', 2, '')}</measure>
  </part>
</score-partwise>`;
        const score = ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(xml));
        const bars = score.tracks[0].staves[0].bars;

        expect(bars.map(b => b.voices.length)).toEqual([2, 1, 2]);
        expect(bars[2].voices[1].beats[0].notes[0].tieOrigin).toBe(bars[0].voices[1].beats[0].notes[0]);
    });

    it('tie-and-slur-direction', () => {
        const note = (step: string, notations: string) =>
            `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>` +
            `<notations>${notations}</notations></note>`;
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${note('C', '<tied type="start" placement="above"/>')}
    ${note('C', '<tied type="stop"/><tied type="start" orientation="under"/>')}
    ${note('C', '<tied type="stop"/><tied type="start" placement="above" orientation="under"/>')}
    ${note('C', '<tied type="stop"/>')}
  </measure><measure number="2">
    ${note('D', '<tied type="start"/>')}
    ${note('D', '<tied type="stop" placement="below"/><slur type="start" number="1" orientation="over"/>')}
    ${note('E', '<slur type="stop" number="1" placement="below"/><slur type="start" number="1" placement="below"/>')}
    ${note('F', '<slur type="stop" number="1"/>')}
  </measure><measure number="3">
    ${note('G', '<slur type="start" number="1"/>')}
    ${note('A', '<slur type="stop" number="1"/>')}
    ${note('G', '<slur type="start" number="1" placement="above" orientation="under"/>')}
    ${note('A', '<slur type="stop" number="1"/>')}
  </measure></part>
</score-partwise>`;
        const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        const notes = (bar: number) => score.tracks[0].staves[0].bars[bar].voices[0].beats.map(b => b.notes[0]);

        // tie directions are stored on the destination of the tie
        expect(notes(0).map(n => n.isTieDestination)).toEqual([false, true, true, true]);
        expect(notes(0).map(n => n.tieDirection)).toEqual([
            null,
            BeamDirection.Up,
            BeamDirection.Down,
            BeamDirection.Down
        ]);
        expect(notes(1).map(n => n.tieDirection)).toEqual([null, null, null, null]);

        // slur directions are stored on the origin of the slur, only the start counts
        expect(notes(1).map(n => n.isSlurOrigin)).toEqual([false, true, true, false]);
        expect(notes(1).map(n => n.slurDirection)).toEqual([null, BeamDirection.Up, BeamDirection.Down, null]);
        expect(notes(2).map(n => n.slurDirection)).toEqual([null, null, BeamDirection.Down, null]);
    });

    it('staccato-articulations', () => {
        const note = (articulations: string) =>
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>' +
            `<notations><articulations>${articulations}</articulations></notations></note>`;
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
    ${note('')}
    ${note('<staccato/>')}
    ${note('<staccatissimo/>')}
    ${note('<staccatissimo/><accent/>')}
  </measure></part>
</score-partwise>`;
        const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        const notes = score.tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.notes[0]);

        expect(notes.map(n => n.staccato)).toEqual([
            StaccatoType.None,
            StaccatoType.Staccato,
            StaccatoType.Staccatissimo,
            StaccatoType.Staccatissimo
        ]);
        expect(notes[3].accentuated).toBe(AccentuationType.Normal);
    });

    it('harmonics', () => {
        const harmonic = (type: string, pitch: string) => `<harmonic><${type}/>${pitch}</harmonic>`;
        const tab = (string: number, fret: number) => `<string>${string}</string><fret>${fret}</fret>`;
        // chord notes without <staff> (like Guitar Pro 8 writes them) belong to the first staff
        const note = (chord: string, step: string, octave: number, staff: string, technical: string) =>
            `<note>${chord}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration>` +
            `<voice>1</voice><type>whole</type>${staff}<notations><technical>${technical}</technical></notations></note>`;
        const chord = (step: string, octave: number, type: string, pitch: string) =>
            note('<chord/>', step, octave, '', harmonic(type, pitch));
        const tuning = (line: number, step: string, octave: number) =>
            `<staff-tuning line="${line}"><tuning-step>${step}</tuning-step><tuning-octave>${octave}</tuning-octave></staff-tuning>`;
        const tabStaff = (staff: string) =>
            `<clef${staff}><sign>TAB</sign><line>5</line></clef><staff-details${staff}><staff-lines>6</staff-lines>` +
            `${tuning(1, 'E', 2)}${tuning(2, 'A', 2)}${tuning(3, 'D', 3)}${tuning(4, 'G', 3)}${tuning(5, 'B', 3)}${tuning(6, 'E', 4)}</staff-details>`;
        const measure = (n: number, attributes: string, notes: string) =>
            `<measure number="${n}">${attributes ? `<attributes><divisions>1</divisions>${attributes}</attributes>` : ''}${notes}</measure>`;

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>GP8</part-name></score-part><score-part id="P2"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">${measure(
      1,
      `<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>${tabStaff(' number="2"')}` +
          '<transpose number="1"><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>',
      // Guitar Pro 8 writes the touching and sounding pitch of both staves in the (octave transposed) pitch of the first staff
      note('', 'C', 5, '<staff>1</staff>', harmonic('artificial', '<base-pitch/>')) +
          chord('G', 5, 'artificial', '<touching-pitch/>') +
          chord('G', 6, 'artificial', '<sounding-pitch/>') +
          '<backup><duration>4</duration></backup>' +
          note('', 'C', 4, '<staff>2</staff>', harmonic('artificial', '<base-pitch/>') + tab(2, 1)) +
          chord('G', 5, 'artificial', '<touching-pitch/>') +
          chord('G', 6, 'artificial', '<sounding-pitch/>')
  )}</part>
  <part id="P2">${[
      // harmonic circle only (Guitar Pro 8 writes pinch, tap and semi harmonics like this)
      note('', 'G', 4, '', `<harmonic/>${tab(3, 12)}`),
      note('', 'G', 4, '', harmonic('natural', '') + tab(3, 12)),
      // no natural harmonic at fret 1
      note('', 'C', 4, '', harmonic('natural', '<base-pitch/>') + tab(2, 1)),
      note('', 'D', 4, '', harmonic('natural', '<touching-pitch/>') + tab(3, 7)),
      // artificial harmonic without touching or sounding pitch
      note('', 'C', 4, '', harmonic('artificial', '') + tab(2, 1)),
      note('', 'C', 4, '', harmonic('artificial', '<base-pitch/>') + tab(2, 1)) +
          chord('F', 4, 'artificial', '<touching-pitch/>'),
      note('', 'C', 4, '', harmonic('artificial', '<base-pitch/>') + tab(2, 1)) +
          chord('G', 5, 'artificial', '<sounding-pitch/>'),
      // natural harmonic on the open string touched at fret 7
      note('', 'G', 3, '', harmonic('natural', '<base-pitch/>') + tab(3, 0)) +
          chord('D', 4, 'natural', '<touching-pitch/>') +
          chord('D', 5, 'natural', '<sounding-pitch/>'),
      // a base pitch starts a new harmonic in the chord
      note('', 'C', 4, '', harmonic('artificial', '<base-pitch/>') + tab(2, 1)) +
          chord('C', 5, 'artificial', '<touching-pitch/>') +
          note('<chord/>', 'E', 4, '', tab(1, 0)) +
          note('<chord/>', 'A', 3, '', harmonic('artificial', '<base-pitch/>') + tab(3, 2)) +
          chord('E', 4, 'artificial', '<touching-pitch/>')
  ]
      .map((content, i) => measure(i + 1, i === 0 ? tabStaff('') : '', content))
      .join('')}</part>
</score-partwise>`;
        const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();

        // notation and tablature staff of Guitar Pro 8 sound the same harmonic
        for (const staff of score.tracks[0].staves) {
            const staffNotes = staff.bars[0].voices[0].beats[0].notes;
            expect(staffNotes.length).toBe(1);
            expect(staffNotes[0].harmonicType).toBe(HarmonicType.Artificial);
            expect(staffNotes[0].harmonicValue).toBe(7);
            expect(staffNotes[0].realValue).toBe(79);
        }

        const notes: Note[] = [];
        for (const bar of score.tracks[1].staves[0].bars) {
            for (const n of bar.voices[0].beats[0].notes) {
                notes.push(n);
            }
        }
        expect(notes.map(n => n.harmonicType)).toEqual([
            HarmonicType.None,
            HarmonicType.Natural,
            HarmonicType.None,
            HarmonicType.Natural,
            HarmonicType.None,
            HarmonicType.Artificial,
            HarmonicType.Artificial,
            HarmonicType.Natural,
            HarmonicType.Artificial,
            HarmonicType.None,
            HarmonicType.Artificial
        ]);
        expect(notes.map(n => n.harmonicValue)).toEqual([0, 12, 0, 7, 0, 5, 7, 7, 12, 0, 7]);
        expect(notes.map(n => n.realValue)).toEqual([67, 67, 60, 74, 60, 84, 79, 74, 72, 64, 76]);
    });

    it('adjacent-trills-stay-separate', async () => {
        // two trill marks with their own wavy lines on notes 1-2 and 3-4
        const spanners = await MusicXmlImporterTestHelper.loadFile(
            'test-data/musicxml-testsuite/34a-Print-Object-Spanners.xml'
        );
        const bar4 = spanners.tracks[0].staves[0].bars[3].voices[0].beats;
        expect(bar4.map(b => b.notes[0].isTrill)).toEqual([true, true, true, true]);
        expect(bar4.map(b => b.notes[0].isTrillStart)).toEqual([true, false, true, false]);

        // a trill over bar 6, and a separate single-note trill in bar 7
        const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml-testsuite/33a-Spanners.xml');
        const bar6 = score.tracks[0].staves[0].bars[5].voices[0].beats;
        expect(bar6.map(b => b.notes[0].isTrill)).toEqual([true, true, true]);
        expect(bar6.map(b => b.notes[0].isTrillStart)).toEqual([true, false, false]);
        const bar7 = score.tracks[0].staves[0].bars[6].voices[0].beats;
        expect(bar7[0].notes[0].isTrill).toBe(true);
        expect(bar7[0].notes[0].isTrillStart).toBe(true);
    });

    describe('barnumberdisplay', async () => {
        // the measure-numbering holds until it is changed
        async function testPartwise(filename: string, display: BarNumberDisplay) {
            const score = await MusicXmlImporterTestHelper.loadFile(`test-data/musicxml4/${filename}`);
            expect(score.tracks[0].staves[0].bars.map(b => b.barNumberDisplay)).toEqual([undefined, display, display]);
            expect(score.tracks[1].staves[0].bars.map(b => b.barNumberDisplay)).toEqual([
                undefined,
                undefined,
                display
            ]);
        }

        async function testTimewise(filename: string, display: BarNumberDisplay) {
            const score = await MusicXmlImporterTestHelper.loadFile(`test-data/musicxml4/${filename}`);
            expect(score.tracks[0].staves[0].bars.map(b => b.barNumberDisplay)).toEqual([undefined, display, display]);
            expect(score.tracks[1].staves[0].bars.map(b => b.barNumberDisplay)).toEqual([undefined, display, display]);
        }

        it('partwise-first-measure-applies-to-all', async () => {
            const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml-samples/Telemann.xml');
            for (const track of score.tracks) {
                for (const bar of track.staves[0].bars) {
                    expect(bar.barNumberDisplay).toBe(BarNumberDisplay.Hide);
                }
            }
        });

        it('partwise-none', async () =>
            await testPartwise('partwise-measure-numbering-none.xml', BarNumberDisplay.Hide));
        it('partwise-measure', async () =>
            await testPartwise('partwise-measure-numbering-measure.xml', BarNumberDisplay.AllBars));
        it('partwise-system', async () =>
            await testPartwise('partwise-measure-numbering-system.xml', BarNumberDisplay.FirstOfSystem));
        it('partwise-implicit', async () => {
            const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/partwise-anacrusis.xml');
            expect(score.tracks[0].staves[0].bars[0].barNumberDisplay).toBe(BarNumberDisplay.Hide);
            expect(score.tracks[0].staves[0].bars[1].barNumberDisplay).toBeUndefined();
            expect(score.tracks[0].staves[0].bars[3].barNumberDisplay).toBe(BarNumberDisplay.Hide);
            expect(score.tracks[1].staves[0].bars[0].barNumberDisplay).toBe(BarNumberDisplay.Hide);
            expect(score.tracks[1].staves[0].bars[1].barNumberDisplay).toBeUndefined();
            expect(score.tracks[1].staves[0].bars[3].barNumberDisplay).toBe(BarNumberDisplay.Hide);
        });

        it('timewise-none', async () =>
            await testTimewise('timewise-measure-numbering-none.xml', BarNumberDisplay.Hide));
        it('timewise-measure', async () =>
            await testTimewise('timewise-measure-numbering-measure.xml', BarNumberDisplay.AllBars));
        it('timewise-system', async () =>
            await testTimewise('timewise-measure-numbering-system.xml', BarNumberDisplay.FirstOfSystem));
        it('timewise-implicit', async () => {
            const score = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml4/timewise-anacrusis.xml');
            expect(score.tracks[0].staves[0].bars[0].barNumberDisplay).toBe(BarNumberDisplay.Hide);
            expect(score.tracks[0].staves[0].bars[1].barNumberDisplay).toBeUndefined();
            expect(score.tracks[0].staves[0].bars[3].barNumberDisplay).toBe(BarNumberDisplay.Hide);
            expect(score.tracks[1].staves[0].bars[0].barNumberDisplay).toBe(BarNumberDisplay.Hide);
            expect(score.tracks[1].staves[0].bars[1].barNumberDisplay).toBeUndefined();
            expect(score.tracks[1].staves[0].bars[3].barNumberDisplay).toBe(BarNumberDisplay.Hide);
        });
    });

    describe('time-signature', () => {
        // one note of the given length, in quarter notes
        const note = (quarters: number) =>
            `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${quarters * 2}</duration><voice>1</voice></note>`;
        function measure(number: number, content: string, attributes: string = '', implicit: string = 'no'): string {
            return `<measure number="${number}" implicit="${implicit}"><attributes><divisions>2</divisions>${attributes}</attributes>${content}</measure>`;
        }
        function time(beats: number, beatType: number, extra: string = ''): string {
            return `<time${extra}><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>`;
        }
        const load = (parts: string[][]) => {
            const partList = parts.map(
                (_, i) => `<score-part id="P${i + 1}"><part-name>${i + 1}</part-name></score-part>`
            );
            const content = parts.map((measures, i) => `<part id="P${i + 1}">${measures.join('')}</part>`);
            const xml = `<?xml version="1.0"?><score-partwise version="4.0"><part-list>${partList.join('')}</part-list>${content.join('')}</score-partwise>`;
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        };
        const signatures = (score: Score) =>
            score.masterBars.map(m => `${m.timeSignatureNumerator}/${m.timeSignatureDenominator}`);
        const starts = (score: Score) => score.masterBars.map(m => m.start / 960);

        const senza = '<time><senza-misura/></time>';
        const isHidden = (score: Score) =>
            score.tracks[0].staves[0].bars.map(b => b.scoreDisplay?.timeSignature?.isVisible === false);

        it('missing-from-content', () => {
            const score = load([[measure(1, note(4.5)), measure(2, note(3)), measure(3, ''), measure(4, note(27))]]);
            expect(signatures(score)).toEqual(['9/8', '3/4', '3/4', '27/4']);
            expect(starts(score)).toEqual([0, 4.5, 7.5, 10.5]);
            expect(isHidden(score)).toEqual([true, true, true, true]);
        });

        it('missing-with-pickup', () => {
            const unmarked = load([[measure(1, note(1)), measure(2, note(3)), measure(3, note(3))]]);
            expect(starts(unmarked)).toEqual([0, 1, 4]);

            const marked = load([[measure(0, note(1), '', 'yes'), measure(1, note(3)), measure(2, note(3))]]);
            expect(starts(marked)).toEqual([0, 1, 4]);
        });

        it('missing-until-written', () => {
            const different = load([[measure(1, note(5)), measure(2, note(3), time(3, 4)), measure(3, note(3))]]);
            expect(signatures(different)).toEqual(['5/4', '3/4', '3/4']);
            expect(isHidden(different)).toEqual([true, false, false]);

            const equal = load([[measure(1, note(3)), measure(2, note(3)), measure(3, note(3), time(3, 4))]]);
            expect(signatures(equal)).toEqual(['3/4', '3/4', '3/4']);
            expect(isHidden(equal)).toEqual([false, false, false]);
        });

        it('written-equals-bars-before', () => {
            const common = '<time symbol="common"><beats>4</beats><beat-type>4</beat-type></time>';
            const pickup = load([
                [measure(1, note(1)), measure(2, note(4)), measure(3, note(4)), measure(4, note(4), common)]
            ]);
            expect(isHidden(pickup)).toEqual([true, false, false, false]);
            expect(pickup.masterBars.map(m => m.timeSignatureCommon)).toEqual([false, true, true, true]);

            const hiddenInFile = load([
                [measure(1, note(3)), measure(2, note(3), time(3, 4, ' print-object="no"')), measure(3, note(3))]
            ]);
            expect(isHidden(hiddenInFile)).toEqual([true, true, false]);

            const freeTime = load([[measure(1, note(4), senza), measure(2, note(4)), measure(3, note(4), time(4, 4))]]);
            expect(isHidden(freeTime)).toEqual([true, true, false]);
        });

        it('missing-with-two-tracks', () => {
            const score = load([
                [measure(1, note(1)), measure(2, ''), measure(3, note(3))],
                [measure(1, note(3)), measure(2, note(5)), measure(3, note(2))]
            ]);
            expect(starts(score)).toEqual([0, 3, 8]);
            expect(score.masterBars[2].calculateDuration() / 960).toBe(3);

            const onlySecond = load([
                [measure(1, note(3)), measure(2, note(3))],
                [measure(1, note(3), time(3, 4)), measure(2, note(3))]
            ]);
            expect(starts(onlySecond)).toEqual([0, 3]);
            expect(isHidden(onlySecond)).toEqual([false, true]);
        });

        it('missing-with-tempo-change', () => {
            const score = load([[measure(1, `${note(2)}<sound tempo="90"/>${note(6)}`), measure(2, note(8))]]);
            expect(score.masterBars[0].tempoAutomations.map(a => a.ratioPosition)).toEqual([0, 0.25]);
        });

        it('senza-misura', () => {
            const score = load([
                [
                    measure(1, note(3), time(3, 4)),
                    measure(2, note(7), senza),
                    measure(3, note(3)),
                    measure(4, note(3), time(3, 4))
                ],
                [
                    measure(1, note(3), time(3, 4)),
                    measure(2, note(8), senza),
                    measure(3, note(2)),
                    measure(4, note(3), time(3, 4))
                ]
            ]);
            expect(score.masterBars.map(m => m.isFreeTime)).toEqual([false, true, true, false]);
            expect(starts(score)).toEqual([0, 3, 11, 14]);
            expect(isHidden(score)).toEqual([false, true, true, false]);
        });

        it('hidden', () => {
            const visibility = (score: Score) =>
                score.tracks[0].staves.map(s => s.bars[0].scoreDisplay?.timeSignature?.isVisible);
            const isHiddenEverywhere = (score: Score) =>
                score.tracks.every(t =>
                    t.staves.every(
                        s =>
                            s.bars[0].scoreDisplay?.timeSignature?.isVisible === false &&
                            s.bars[0].tabDisplay?.timeSignature?.isVisible === false &&
                            s.bars[0].slashDisplay?.timeSignature?.isVisible === false &&
                            s.bars[0].numberedDisplay?.timeSignature?.isVisible === false
                    )
                );

            const calculated = load([[measure(1, note(3), '<staves>2</staves>')], [measure(1, note(3))]]);
            expect(isHiddenEverywhere(calculated)).toBe(true);

            // the second staff is declared after the time signature
            const wholeTrack = load([[measure(1, note(3), `${time(3, 4, ' print-object="no"')}<staves>2</staves>`)]]);
            expect(signatures(wholeTrack)).toEqual(['3/4']);
            expect(visibility(wholeTrack)).toEqual([false, false]);
            expect(isHiddenEverywhere(wholeTrack)).toBe(true);

            // apps can show the staves separately, so the sign of one staff does not replace the one of another
            const oneStaff = load([
                [
                    measure(
                        1,
                        note(3),
                        `${time(3, 4, ' number="1" print-object="no"')}${time(3, 4, ' number="2"')}<staves>2</staves>`
                    )
                ]
            ]);
            expect(signatures(oneStaff)).toEqual(['3/4']);
            expect(visibility(oneStaff)).toEqual([undefined, undefined]);
        });
    });

    describe('metronome-tempo', () => {
        function loadMetronome(beatUnit: string, dots: number, perMinute: number, soundTempo: number = -1): Score {
            let beatUnitDots = '';
            for (let i = 0; i < dots; i++) {
                beatUnitDots += '<beat-unit-dot/>';
            }
            const sound = soundTempo > 0 ? `<sound tempo="${soundTempo}"/>` : '';
            const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <time><beats>6</beats><beat-type>8</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <direction placement="above">
        <direction-type>
          <metronome><beat-unit>${beatUnit}</beat-unit>${beatUnitDots}<per-minute>${perMinute}</per-minute></metronome>
        </direction-type>
        ${sound}
      </direction>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><dot/></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>3</duration><type>quarter</type><dot/></note>
    </measure>
  </part>
</score-partwise>`;
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        function expectTempo(score: Score, expected: number) {
            expect(score.masterBars[0].tempoAutomations.length).toBe(1);
            expect(score.masterBars[0].tempoAutomations[0].value).toBe(expected);
            expect(score.tempo).toBe(expected);
        }

        it('quarter', () => expectTempo(loadMetronome('quarter', 0, 120), 120));
        it('eighth', () => expectTempo(loadMetronome('eighth', 0, 120), 60));
        it('16th', () => expectTempo(loadMetronome('16th', 0, 240), 60));
        it('half', () => expectTempo(loadMetronome('half', 0, 60), 120));
        it('whole', () => expectTempo(loadMetronome('whole', 0, 30), 120));
        it('breve', () => expectTempo(loadMetronome('breve', 0, 15), 120));

        it('dotted-quarter', () => expectTempo(loadMetronome('quarter', 1, 40), 60));
        it('dotted-eighth', () => expectTempo(loadMetronome('eighth', 1, 120), 90));
        it('dotted-half', () => expectTempo(loadMetronome('half', 1, 60), 180));
        it('double-dotted-quarter', () => expectTempo(loadMetronome('quarter', 2, 40), 70));

        it('sound-tempo-matching', () => expectTempo(loadMetronome('eighth', 0, 120, 60), 60));
        it('sound-tempo-precedence', () => expectTempo(loadMetronome('eighth', 0, 120, 200), 200));

        it('playback-tempo', () => {
            const score = loadMetronome('eighth', 0, 120);

            const handler = new FlatMidiEventGenerator();
            const generator = new MidiFileGenerator(score, null, handler);
            generator.generate();

            const tempoChanges: FlatTempoEvent[] = [];
            for (const evt of handler.midiEvents) {
                if (evt instanceof FlatTempoEvent) {
                    tempoChanges.push(evt as FlatTempoEvent);
                }
            }

            expect(tempoChanges.length).toBe(1);
            expect(tempoChanges[0].tick).toBe(0);
            expect(tempoChanges[0].tempo).toBe(60);
        });
    });

    describe('tempo-sources', () => {
        function metronome(perMinute: number): string {
            return `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${perMinute}</per-minute></metronome></direction-type></direction>`;
        }

        function directionSound(tempo: number): string {
            return `<direction><direction-type><words>Andante</words></direction-type><sound tempo="${tempo}"/></direction>`;
        }

        function measureSound(tempo: number): string {
            return `<sound tempo="${tempo}"/>`;
        }

        function quarters(count: number): string {
            return '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>'.repeat(
                count
            );
        }

        // parts of 4/4 measures
        function load(parts: string[][]): Score {
            let xml = '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>';
            for (let i = 0; i < parts.length; i++) {
                xml += `<score-part id="P${i + 1}"><part-name>P${i + 1}</part-name></score-part>`;
            }
            xml += '</part-list>';
            for (let i = 0; i < parts.length; i++) {
                xml += `<part id="P${i + 1}">`;
                for (let j = 0; j < parts[i].length; j++) {
                    const attributes =
                        j === 0
                            ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
                            : '';
                    xml += `<measure number="${j + 1}">${attributes}${parts[i][j]}</measure>`;
                }
                xml += '</part>';
            }
            xml += '</score-partwise>';
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        function tempos(score: Score, barIndex: number = 0): string {
            return score.masterBars[barIndex].tempoAutomations
                .map(a => `${a.ratioPosition}=${a.value}${a.isVisible ? '' : ' hidden'}`)
                .join(', ');
        }

        it('measure-sound', () => {
            const score = load([[measureSound(90) + quarters(4), measureSound(63.5) + quarters(4)]]);
            expect(tempos(score, 0)).toBe('0=90 hidden');
            expect(tempos(score, 1)).toBe('0=63.5 hidden');
            expect(score.tempo).toBe(90);
        });

        it('measure-sound-within-the-bar', () => {
            const score = load([
                [measureSound(90) + quarters(1) + measureSound(60) + quarters(2) + measureSound(70) + quarters(1)]
            ]);
            expect(tempos(score)).toBe('0=90 hidden, 0.25=60 hidden, 0.75=70 hidden');
        });

        it('text-behind-a-metronome-tempo', () => {
            const text = metronome(90).replace('</per-minute>', ' ca.</per-minute>');
            expect(tempos(load([[text + quarters(4)]]))).toBe('0=90');
        });

        it('same-tempo-of-every-part', () => {
            const bars = [measureSound(90) + quarters(4), quarters(2) + measureSound(60) + quarters(2)];
            const score = load([bars, bars, bars]);
            expect(tempos(score, 0)).toBe('0=90 hidden');
            expect(tempos(score, 1)).toBe('0.5=60 hidden');
        });

        it('sound-wins-over-a-separate-metronome', () => {
            expect(tempos(load([[metronome(120) + measureSound(90) + quarters(4)]]))).toBe('0=90');
            expect(tempos(load([[measureSound(90) + metronome(120) + quarters(4)]]))).toBe('0=90');
            expect(tempos(load([[metronome(120) + directionSound(90) + quarters(4)]]))).toBe('0=90');
            expect(tempos(load([[directionSound(90) + metronome(120) + quarters(4)]]))).toBe('0=90');
            // also over the one of another part
            expect(tempos(load([[measureSound(90) + quarters(4)], [metronome(120) + quarters(4)]]))).toBe('0=90');
        });

        it('several-tempos-of-one-kind', () => {
            expect(tempos(load([[measureSound(90) + measureSound(60) + quarters(4)]]))).toBe('0=60 hidden');
            expect(tempos(load([[metronome(90) + metronome(60) + quarters(4)]]))).toBe('0=90');
        });

        it('direction-and-measure-sound', () => {
            const score = load([[directionSound(90) + measureSound(90) + quarters(4)]]);
            expect(tempos(score)).toBe('0=90');
        });

        it('sorted-by-position', () => {
            const score = load([
                [measureSound(90) + quarters(3) + measureSound(70) + quarters(1), quarters(4)],
                [quarters(1) + measureSound(60) + quarters(3), quarters(4)]
            ]);
            expect(tempos(score)).toBe('0=90 hidden, 0.25=60 hidden, 0.75=70 hidden');
        });

        it('first-tempo-within-the-first-bar', () => {
            const score = load([
                [quarters(1) + measureSound(60) + quarters(1) + measureSound(180) + quarters(2), quarters(4)]
            ]);
            // the first tempo applies from the start of the song
            expect(tempos(score)).toBe('0=60 hidden, 0.25=60 hidden, 0.5=180 hidden');
            expect(score.tempo).toBe(60);

            const generator = new MidiFileGenerator(score, null, new FlatMidiEventGenerator());
            generator.generate();
            expect(generator.tickLookup.getMasterBarStartTime(score.masterBars[1])).toBeCloseTo(2666.67, 1);
        });

        it('playback', () => {
            const score = load([[measureSound(90) + quarters(2) + measureSound(60) + quarters(2), quarters(4)]]);
            const handler = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, null, handler).generate();
            const tempoChanges = handler.midiEvents
                .filter(e => e instanceof FlatTempoEvent)
                .map(e => `${e.tick}=${(e as FlatTempoEvent).tempo}`);
            expect(tempoChanges.join(', ')).toBe('0=90, 1920=60');
        });
    });

    describe('grace-type', () => {
        function grace(attributes: string = '', chord: string = ''): string {
            return `<note><grace${attributes}/>${chord}<pitch><step>D</step><octave>5</octave></pitch><voice>1</voice><type>eighth</type></note>`;
        }

        function half(staff: number = 1): string {
            return `<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type><staff>${staff}</staff></note>`;
        }

        const rest = '<note><rest/><duration>2</duration><voice>1</voice><type>half</type></note>';

        function load(measures: string[]): Score {
            let xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">`;
            for (let i = 0; i < measures.length; i++) {
                const attributes =
                    i === 0
                        ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
                        : '';
                xml += `<measure number="${i + 1}">${attributes}${measures[i]}</measure>`;
            }
            xml += '</part></score-partwise>';
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        // the type (n = none, o = on beat, b = before beat, / = with a slash), playback start and duration of the beats
        function beats(score: Score, barIndex: number, staffIndex: number = 0): string {
            return score.tracks[0].staves[staffIndex].bars[barIndex].voices[0].beats
                .map(
                    b =>
                        `${b.graceType === GraceType.None ? 'n' : b.graceType === GraceType.OnBeat ? 'o' : 'b'}${b.graceSlash ? '/' : ''}${b.playbackStart}+${b.playbackDuration}`
                )
                .join(' ');
        }

        it('before-a-note', () => {
            const score = load([half() + grace() + half(), grace() + half() + grace(' slash="yes"') + half()]);
            expect(beats(score, 0)).toBe('n0+1920 o1920+120 n2040+1800');
            expect(beats(score, 1)).toBe('o0+120 n120+1680 b/1800+120 n1920+1920');
        });

        it('before-a-rest', () => {
            expect(beats(load([half() + grace() + rest]), 0)).toBe('n0+1920 o1920+120 n2040+1800');
        });

        it('end-of-the-bar', () => {
            const score = load([half() + half() + grace(), half() + half() + grace() + grace(), half() + half()]);
            expect(beats(score, 0)).toBe('n0+1920 n1920+1800 b3720+120');
            expect(beats(score, 1)).toBe('n0+1920 n1920+1800 b3720+60 b3780+60');
            expect(beats(score, 2)).toBe('n0+1920 n1920+1920');
        });

        it('end-of-the-bar-chord', () => {
            const score = load([half() + half() + grace() + grace('', '<chord/>')]);
            expect(beats(score, 0)).toBe('n0+1920 n1920+1800 b3720+120');
        });

        it('end-of-the-bar-of-a-staff', () => {
            const score = load([
                `${half() + half() + grace()}<backup><duration>4</duration></backup>${half(2)}${half(2)}`
            ]);
            expect(beats(score, 0)).toBe('n0+1920 n1920+1800 b3720+120');
            expect(beats(score, 0, 1)).toBe('n0+1920 n1920+1920');
        });

        it('before-a-note-of-another-staff', () => {
            const score = load([half() + grace() + half(2)]);
            expect(beats(score, 0)).toBe('n0+1920 o1920+120');
        });

        it('only-graces-in-the-bar', () => {
            const score = load([half() + half(), grace(), half() + half()]);
            expect(beats(score, 0)).toBe('n0+1920 n1920+1920');
            expect(beats(score, 1)).toBe('o0+120');
        });

        it('steal-time-previous', () => {
            const score = load([half() + grace(' steal-time-previous="25"') + half()]);
            expect(beats(score, 0)).toBe('n0+1800 b1800+120 n1920+1920');
        });

        it('steal-time-following', () => {
            const score = load([half() + grace(' steal-time-following="25"') + half()]);
            expect(beats(score, 0)).toBe('n0+1920 o1920+120 n2040+1800');
        });

        it('after-grace-followed-by-graces-of-the-next-note', () => {
            const score = load([
                half() + grace(' steal-time-previous="20"') + grace(' steal-time-following="20"') + grace() + half()
            ]);
            // the first one ends the previous note, the others belong to the next note
            expect(beats(score, 0)).toBe('n0+1880 b1880+40 o1920+40 o1960+40 n2000+1840');
        });

        it('written-values', () => {
            const durations = (measure: string) =>
                load([measure]).tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.duration);
            const typed = (type: string) => grace().replace('eighth', type);
            expect(durations(half() + typed('16th') + half())).toEqual([
                Duration.Half,
                Duration.Sixteenth,
                Duration.Half
            ]);
            expect(durations(half() + typed('quarter') + typed('64th') + half())).toEqual([
                Duration.Half,
                Duration.Quarter,
                Duration.SixtyFourth,
                Duration.Half
            ]);
            // without a value
            const untyped = grace().replace('<type>eighth</type>', '');
            expect(durations(half() + untyped + half())).toEqual([Duration.Half, Duration.Eighth, Duration.Half]);
            expect(durations(half() + untyped + untyped + half())).toEqual([
                Duration.Half,
                Duration.Sixteenth,
                Duration.Sixteenth,
                Duration.Half
            ]);
        });

        it('beams', () => {
            const beamed = (value: string) =>
                grace().replace('</note>', value === '' ? '</note>' : `<beam number="1">${value}</beam></note>`);
            const eighth = (value: string) =>
                `<note><pitch><step>C</step><octave>5</octave></pitch><duration>0.5</duration><voice>1</voice><type>eighth</type><beam number="1">${value}</beam></note>`;
            // whether each beat is joined with the next one: + yes, - no, ? not defined by the file
            const joins = (measure: string) =>
                load([measure])
                    .tracks[0].staves[0].bars[0].voices[0].beats.map(b =>
                        b.beamingMode === BeatBeamingMode.Auto
                            ? '?'
                            : b.beamingMode === BeatBeamingMode.ForceMergeWithNext
                              ? '+'
                              : '-'
                    )
                    .join('');
            // without beams
            expect(joins(half() + beamed('') + beamed('') + half())).toBe('????');
            // beams of other notes say nothing about grace notes
            expect(joins(eighth('begin') + eighth('end') + beamed('') + beamed('') + half())).toBe('+-??-');
            // beams on earlier grace notes do
            expect(joins(beamed('begin') + beamed('end') + half() + beamed('') + beamed('') + half())).toBe('+-----');
            // a beam starts at its first note
            expect(joins(half() + beamed('') + beamed('begin') + beamed('end') + half())).toBe('?-+--');
        });

        it('one-slash-within-a-group', () => {
            const score = load([half() + grace() + grace(' slash="yes"') + grace() + half()]);
            expect(beats(score, 0)).toBe('n0+1920 o1920+40 o/1960+40 o2000+40 n2040+1800');
        });

        it('slash-is-independent-of-the-time', () => {
            const following = load([half() + grace(' slash="yes" steal-time-following="25"') + half()]);
            expect(beats(following, 0)).toBe('n0+1920 o/1920+120 n2040+1800');
            const previous = load([half() + grace(' slash="yes" steal-time-previous="25"') + half()]);
            expect(beats(previous, 0)).toBe('n0+1800 b/1800+120 n1920+1920');
            const endOfBar = load([half() + half() + grace(' slash="yes"')]);
            expect(beats(endOfBar, 0)).toBe('n0+1920 n1920+1800 b/3720+120');
        });
    });

    describe('articulations', () => {
        function note(step: string, isChord: boolean, notations: string = ''): string {
            return `<note>${isChord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type>${notations.length > 0 ? `<notations>${notations}</notations>` : ''}</note>`;
        }

        function articulationsXml(names: string[]): string {
            return `<articulations>${names.map(n => `<${n}/>`).join('')}</articulations>`;
        }

        // the first beat of a 4/4 measure
        function load(content: string): Beat {
            const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      ${content}
    </measure>
  </part>
</score-partwise>`;
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore()
                .tracks[0].staves[0].bars[0].voices[0].beats[0];
        }

        it('chord-first-note-only', () => {
            const beat = load(
                note('C', false, articulationsXml(['staccato', 'accent'])) +
                    note('E', true) +
                    note('G', true) +
                    note('C', false)
            );
            expect(beat.notes.map(n => n.staccato)).toEqual([
                StaccatoType.Staccato,
                StaccatoType.Staccato,
                StaccatoType.Staccato
            ]);
            expect(beat.notes.map(n => n.accentuated)).toEqual([
                AccentuationType.Normal,
                AccentuationType.Normal,
                AccentuationType.Normal
            ]);
            expect(beat.nextBeat!.notes[0].staccato).toBe(StaccatoType.None);
        });

        it('chord-at-the-end-of-the-measure', () => {
            const beat = load(note('C', false, articulationsXml(['tenuto'])) + note('E', true));
            expect(beat.notes.map(n => n.accentuated)).toEqual([AccentuationType.Tenuto, AccentuationType.Tenuto]);
        });

        it('chord-several-notes', () => {
            const beat = load(
                note('C', false, articulationsXml(['staccato', 'accent'])) +
                    note('E', true) +
                    note('G', true, articulationsXml(['staccatissimo']))
            );
            expect(beat.notes.map(n => n.accentuated)).toEqual([
                AccentuationType.Normal,
                AccentuationType.Normal,
                AccentuationType.Normal
            ]);
            expect(beat.notes.map(n => n.staccato)).toEqual([
                StaccatoType.Staccato,
                StaccatoType.Staccato,
                StaccatoType.Staccatissimo
            ]);
        });

        it('chord-not-the-first-note', () => {
            const beat = load(note('C', false) + note('E', true, articulationsXml(['staccato'])));
            expect(beat.notes.map(n => n.staccato)).toEqual([StaccatoType.None, StaccatoType.Staccato]);
        });

        it('detached-legato', () => {
            const beat = load(note('C', false, articulationsXml(['detached-legato'])));
            expect(beat.notes[0].accentuated).toBe(AccentuationType.Tenuto);
            expect(beat.notes[0].staccato).toBe(StaccatoType.Staccato);
        });

        it('slides', () => {
            expect(load(note('C', false, articulationsXml(['scoop']))).notes[0].slideInType).toBe(
                SlideInType.IntoFromBelow
            );
            expect(load(note('C', false, articulationsXml(['plop']))).notes[0].slideInType).toBe(
                SlideInType.IntoFromAbove
            );
            expect(load(note('C', false, articulationsXml(['doit']))).notes[0].slideOutType).toBe(SlideOutType.OutUp);
            expect(load(note('C', false, articulationsXml(['falloff']))).notes[0].slideOutType).toBe(
                SlideOutType.OutDown
            );
        });

        it('slide-to-the-next-note-wins', () => {
            const beat = load(
                note('C', false, `<slide type="start"/>${articulationsXml(['doit'])}`) +
                    note('E', false, '<slide type="stop"/>')
            );
            expect(beat.notes[0].slideOutType).toBe(SlideOutType.Shift);
            expect(beat.notes[0].slideTarget).toBe(beat.nextBeat!.notes[0]);
        });

        it('arpeggio-direction', () => {
            const arpeggio = (direction: string) =>
                load(note('C', false, `<arpeggiate${direction}/>`) + note('E', true, `<arpeggiate${direction}/>`))
                    .brushType;
            // the down stroke starts with the lowest note
            expect(arpeggio('')).toBe(BrushType.ArpeggioDown);
            expect(arpeggio(' direction="up"')).toBe(BrushType.ArpeggioDown);
            expect(arpeggio(' direction="down"')).toBe(BrushType.ArpeggioUp);
        });

        it('direction-sound', () => {
            const sound = (content: string, attributes: string) =>
                `<direction><direction-type><words>Text</words></direction-type><sound${attributes}>${content}</sound></direction>`;
            const beat = load(
                sound(
                    '<midi-instrument id="P1-I1"><midi-program>25</midi-program></midi-instrument><swing><first>2</first><second>1</second></swing>',
                    ''
                ) +
                    note('C', false) +
                    sound(
                        '<midi-instrument id="P1-I1"><midi-program>31</midi-program><volume>50</volume></midi-instrument>',
                        ' pan="-90"'
                    ) +
                    note('D', false)
            );
            expect(beat.voice.bar.masterBar.tripletFeel).toBe(TripletFeel.Triplet8th);
            expect(beat.voice.bar.staff.track.playbackInfo.program).toBe(24);
            expect(beat.automations.length).toBe(0);
            const automations = beat.nextBeat!.automations;
            expect(automations.map(a => a.type)).toEqual([
                AutomationType.Instrument,
                AutomationType.Volume,
                AutomationType.Balance
            ]);
            expect(automations.map(a => a.value)).toEqual([30, 8, 0]);
        });
    });

    describe('texts-and-chords', () => {
        function note(staff: number = 1, quarters: number = 1): string {
            return `<note><pitch><step>C</step><octave>5</octave></pitch><duration>${quarters}</duration><voice>${staff}</voice><type>${quarters === 4 ? 'whole' : 'quarter'}</type><staff>${staff}</staff></note>`;
        }

        function text(words: string[], extra: string = ''): string {
            return `<direction>${words.map(w => `<direction-type><words xml:space="preserve">${w}</words></direction-type>`).join('')}${extra}</direction>`;
        }

        function staff(index: number): string {
            return `<staff>${index}</staff>`;
        }

        function backup(quarters: number): string {
            return `<backup><duration>${quarters}</duration></backup>`;
        }

        function harmony(content: string, step: string = 'C'): string {
            return `<harmony><root><root-step>${step}</root-step></root>${content}</harmony>`;
        }

        // parts of 4/4 measures on two staves
        function load(parts: string[][]): Score {
            let xml = '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>';
            for (let i = 0; i < parts.length; i++) {
                xml += `<score-part id="P${i + 1}"><part-name>Part  No ${i + 1}</part-name></score-part>`;
            }
            xml += '</part-list>';
            for (let i = 0; i < parts.length; i++) {
                xml += `<part id="P${i + 1}">`;
                for (let j = 0; j < parts[i].length; j++) {
                    const attributes =
                        j === 0
                            ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>'
                            : '';
                    xml += `<measure number="${j + 1}">${attributes}${parts[i][j]}</measure>`;
                }
                xml += '</part>';
            }
            xml += '</score-partwise>';
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        // position and text or chord of all beats of a part
        function labels(score: Score, trackIndex: number = 0): string {
            const all: string[] = [];
            for (const s of score.tracks[trackIndex].staves) {
                for (const b of s.bars) {
                    for (const beat of b.voices[0].beats) {
                        const position = `${s.index}.${b.index}.${beat.index}`;
                        if (beat.text) {
                            all.push(`${position}=${beat.text}`);
                        }
                        if (beat.chord !== null) {
                            all.push(`${position}=[${beat.chord.name}]`);
                        }
                    }
                }
            }
            return all.join(' | ');
        }

        function chordName(content: string): string {
            return load([[harmony(content) + note(1, 4)]]).tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.name;
        }

        it('words-of-one-direction', () => {
            expect(labels(load([[text(['Tempo ', '1', 'o']) + note(1, 4)]]))).toBe('0.0.0=Tempo 1o');
        });

        it('words-after-an-empty-direction-type', () => {
            const score = load([
                [
                    `<direction><direction-type></direction-type><direction-type><words>dolce</words></direction-type></direction>${note(1, 4)}`
                ]
            ]);
            expect(labels(score)).toBe('0.0.0=dolce');
        });

        it('words-around-a-metronome', () => {
            const metronome =
                '<direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>90</per-minute></metronome></direction-type>';
            const direction = (before: string, after: string) =>
                `<direction><direction-type><words>${before}</words></direction-type>${metronome}<direction-type><words>${after}</words></direction-type></direction>`;
            expect(labels(load([[direction('Allegro (', ')') + note(1, 4)]]))).toBe('0.0.0=Allegro ()');
            expect(labels(load([[direction('( poco più mosso ', ')') + note(1, 4)]]))).toBe('0.0.0=( poco più mosso )');
        });

        it('several-directions', () => {
            expect(labels(load([[text(['Allegro']) + text(['con brio']) + note() + text(['rit.']) + note()]]))).toBe(
                '0.0.0=Allegro con brio | 0.0.1=rit.'
            );
        });

        it('repeated-direction', () => {
            expect(labels(load([[text(['solo']) + text(['dolce']) + text(['solo']) + note(1, 4)]]))).toBe(
                '0.0.0=solo dolce'
            );
        });

        it('staff-of-the-direction', () => {
            const score = load([
                [text(['lower'], staff(2)) + text(['upper'], staff(1)) + note(1, 4) + backup(4) + note(2, 4)]
            ]);
            expect(labels(score)).toBe('0.0.0=upper | 1.0.0=lower');
        });

        it('direction-after-its-notes', () => {
            // belongs to the next note in document order
            const score = load([
                [
                    note() + note() + note() + note() + backup(3) + text(['upper'], staff(1)) + backup(1) + note(2, 4),
                    note(1, 4)
                ]
            ]);
            expect(labels(score)).toBe('0.1.0=upper');
        });

        it('direction-at-the-end-of-the-measure', () => {
            // a staff keeps the text for its next note, also if another staff follows
            const score = load([[note(1, 4) + text(['next'], staff(1)) + backup(4) + note(2, 4), note(1, 4)]]);
            expect(labels(score)).toBe('0.1.0=next');
        });

        it('end-of-the-part', () => {
            const score = load([
                [note(1, 4), note() + note() + text(['Fine']) + harmony('<kind>minor</kind>')],
                [note(1, 4), note(1, 4)]
            ]);
            expect(labels(score)).toBe('');
            expect(labels(score, 1)).toBe('');
        });

        it('sound-at-the-end-of-the-part', () => {
            const score = load([
                [
                    note(1, 4) +
                        '<sound><midi-instrument id="P1-I1"><midi-program>31</midi-program></midi-instrument></sound>'
                ],
                [note(1, 4)]
            ]);
            expect(score.tracks[1].playbackInfo.program).toBe(0);
        });

        it('chord-of-a-staff', () => {
            const score = load([[harmony('<kind>major</kind><staff>2</staff>') + note(1, 4) + backup(4) + note(2, 4)]]);
            expect(labels(score)).toBe('1.0.0=[C]');
        });

        it('chord-bass', () => {
            expect(chordName('<kind>major</kind><bass><bass-step>G</bass-step></bass>')).toBe('C/G');
            expect(
                chordName('<kind>minor-seventh</kind><bass><bass-step>E</bass-step><bass-alter>-1</bass-alter></bass>')
            ).toBe('Cm7/Eb');
            expect(
                chordName(
                    '<kind text="7">dominant</kind><bass><bass-step>B</bass-step></bass><degree><degree-value>9</degree-value><degree-alter>-1</degree-alter><degree-type>add</degree-type></degree>'
                )
            ).toBe('C7♭9/B');
            // the text already names the bass
            expect(chordName('<kind text="m/E">minor</kind><bass><bass-step>E</bass-step></bass>')).toBe('Cm/E');
        });

        it('chord-kinds', () => {
            expect(chordName('<kind>none</kind>')).toBe('N.C.');
            expect(chordName('<kind text="NC">none</kind>')).toBe('NC');
            expect(chordName('<kind>other</kind>')).toBe('C');
            expect(chordName('<kind>power</kind>')).toBe('C5');
            expect(chordName('<kind>German</kind>')).toBe('CGer⁺⁶');
            expect(
                chordName(
                    '<kind>dominant</kind><degree><degree-value>3</degree-value><degree-alter>0</degree-alter><degree-type>subtract</degree-type></degree>'
                )
            ).toBe('C7no3');
        });

        it('rehearsal-mark-in-several-fonts', () => {
            const score = load([
                [
                    `<direction><direction-type>
                        <rehearsal>12</rehearsal>
                        <rehearsal font-style="italic">bis</rehearsal>
                    </direction-type></direction>${note(1, 4)}`,
                    `<direction><direction-type><rehearsal>B</rehearsal></direction-type></direction>${text(['Fine'])}${note(1, 4)}`
                ]
            ]);
            expect(score.masterBars.map(m => m.section!.marker)).toEqual(['12bis', 'B']);
            expect(labels(score)).toBe('0.1.0=Fine');
        });

        it('chord-hidden-degree', () => {
            const degree = '<degree-value>7</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type>';
            const kind = '<kind text="7sus4">suspended-fourth</kind>';
            expect(chordName(`${kind}<degree print-object="no">${degree}</degree>`)).toBe('C7sus4');
            expect(chordName(`${kind}<degree print-object="yes">${degree}</degree>`)).toBe('C7sus47');
        });

        it('names-with-spaces', () => {
            const score = load([[note(1, 4)]]);
            expect(score.tracks[0].name).toBe('Part  No 1');
        });
    });

    describe('rest-positions', () => {
        const gClef = '<clef><sign>G</sign><line>2</line></clef>';

        // a 4/4 measure with one rest at the given position
        function load(position: string, type: string, clef: string = '', attributes: string = ''): Beat {
            const display =
                position.length > 0
                    ? `<display-step>${position[0]}</display-step><display-octave>${position[1]}</display-octave>`
                    : '';
            const duration = type.length === 0 || type === 'whole' ? 4 : type === 'half' ? 2 : 1;
            const rest = type.length === 0 ? `<rest measure="yes">${display}</rest>` : `<rest>${display}</rest>`;
            const typeElement = type.length === 0 ? '' : `<type>${type}</type>`;
            const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions>${attributes}<time><beats>4</beats><beat-type>4</beat-type></time>${clef.length > 0 ? clef : gClef}</attributes>
      <note>${rest}<duration>${duration}</duration>${typeElement}</note>
    </measure>
  </part>
</score-partwise>`;
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore()
                .tracks[0].staves[0].bars[0].voices[0].beats[0];
        }

        // the staff step of the rest, 4 is the middle line, smaller is higher
        function steps(beat: Beat): number {
            return AccidentalHelper.calculateRestDisplaySteps(
                beat.voice.bar,
                beat.restDisplayTone,
                beat.restDisplayOctave
            );
        }

        it('without-position', () => {
            expect(Number.isNaN(load('', 'quarter').restDisplayTone)).toBe(true);
            expect(Number.isNaN(load('', 'quarter').restDisplayOctave)).toBe(true);
        });

        it('durations', () => {
            const beat = load('D5', 'quarter');
            expect(beat.restDisplayTone).toBe(2);
            expect(beat.restDisplayOctave).toBe(5);
            expect(steps(load('B4', 'quarter'))).toBe(4);
            expect(steps(load('B4', 'half'))).toBe(4);
            expect(steps(load('D5', 'eighth'))).toBe(2);
        });

        it('whole-and-measure-rests', () => {
            // the file counts from the middle line, the rest hangs from the line above
            expect(steps(load('B4', 'whole'))).toBe(2);
            expect(steps(load('B4', ''))).toBe(2);
            expect(steps(load('G4', ''))).toBe(4);
            expect(steps(load('A3', ''))).toBe(10);
        });

        it('clefs', () => {
            expect(steps(load('D3', 'quarter', '<clef><sign>F</sign><line>4</line></clef>'))).toBe(4);
            expect(steps(load('C4', 'quarter', '<clef><sign>C</sign><line>3</line></clef>'))).toBe(4);
            expect(steps(load('B4', 'quarter', '<clef><sign>percussion</sign></clef>'))).toBe(4);
            expect(
                steps(
                    load(
                        'B3',
                        'quarter',
                        '<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>'
                    )
                )
            ).toBe(4);
        });

        it('keys', () => {
            const key = (fifths: number) => `<key><fifths>${fifths}</fifths></key>`;
            expect(steps(load('C5', 'quarter', gClef, key(7)))).toBe(3);
            expect(steps(load('B4', 'quarter', gClef, key(-7)))).toBe(4);
        });

        it('hidden-rest', () => {
            const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note print-object="no"><rest><display-step>C</display-step><display-octave>7</display-octave></rest><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
            const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
            const bar = score.tracks[0].staves[0].bars[0];
            const beat = bar.voices[0].beats[0];
            expect(Number.isNaN(beat.restDisplayTone)).toBe(true);
            expect(beat.isEmpty).toBe(true);
            expect(beat.displayDuration).toBe(3840);
            expect(bar.isEmpty).toBe(true);
        });

        it('sound-change-at-a-hidden-rest', () => {
            const note = (voice: number) =>
                `<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>${voice}</voice><type>whole</type></note>`;
            const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      ${note(1)}
    </measure>
    <measure number="2">
      <sound><midi-instrument id="P1-I1"><midi-program>74</midi-program></midi-instrument></sound>
      <note print-object="no"><rest/><duration>4</duration><voice>1</voice><type>whole</type></note>
      <backup><duration>4</duration></backup>
      ${note(2)}
    </measure>
  </part>
</score-partwise>`;
            const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
            const voices = score.tracks[0].staves[0].bars[1].voices;
            expect(voices[0].beats[0].automations.length).toBe(0);
            expect(voices[1].beats[0].automations.map(a => a.value)).toEqual([73]);
        });

        it('full-bar-rest-before-a-grace-note', () => {
            const pitch = '<pitch><step>E</step><octave>4</octave></pitch>';
            const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      <note><rest measure="yes"/><duration>3</duration><voice>1</voice><type>whole</type></note>
      <note><grace/>${pitch}<voice>1</voice><type>eighth</type></note>
    </measure>
    <measure number="2">
      <note>${pitch}<duration>3</duration><voice>1</voice><type>half</type><dot/></note>
    </measure>
  </part>
</score-partwise>`;
            const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
            const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
            expect(beats.map(b => b.displayStart)).toEqual([0, 2880]);
            expect(beats[0].displayDuration).toBe(2880);
        });

        describe('hidden-rests-in-second-voice', () => {
            const words =
                '<direction><direction-type><words>dolce</words></direction-type><voice>2</voice></direction>';
            const wedge = (type: string) =>
                `<direction><direction-type><wedge type="${type}"/></direction-type><voice>2</voice></direction>`;
            const hiddenRest = (duration: number, type: string) =>
                `<note print-object="no"><rest/><duration>${duration}</duration><voice>2</voice>${type}</note>`;
            const note = (duration: number, voice: number, type: string) =>
                `<note><pitch><step>E</step><octave>4</octave></pitch><duration>${duration}</duration><voice>${voice}</voice>${type}</note>`;

            function loadBar(voice2: string): Bar {
                const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>3</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      ${note(12, 1, '<type>whole</type>')}
      <backup><duration>12</duration></backup>
      ${voice2}
    </measure>
  </part>
</score-partwise>`;
                return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore()
                    .tracks[0].staves[0].bars[0];
            }

            it('before-a-note', () => {
                const bar = loadBar(hiddenRest(6, '<type>half</type>') + note(6, 2, '<type>half</type>'));
                expect(bar.isMultiVoice).toBe(true);
                expect(bar.voices[1].beats.map(b => b.isEmpty)).toEqual([true, false]);
                expect(bar.voices[1].beats.map(b => b.playbackStart)).toEqual([0, 1920]);
            });

            it('only', () => {
                const bar = loadBar(hiddenRest(12, '<type>whole</type>'));
                expect(bar.isMultiVoice).toBe(false);
                expect(bar.voices.length).toBe(1);
            });

            it('with-text', () => {
                const bar = loadBar(words + hiddenRest(12, '<type>whole</type>'));
                expect(bar.isMultiVoice).toBe(true);
                expect(bar.voices[1].beats[0].isEmpty).toBe(true);
                expect(bar.voices[1].beats[0].text).toBe('dolce');
            });

            it('with-hairpin', () => {
                const half = '<type>half</type>';
                const bar = loadBar(wedge('crescendo') + hiddenRest(6, half) + hiddenRest(6, half) + wedge('stop'));
                expect(bar.isMultiVoice).toBe(true);
                expect(bar.voices[1].beats[0].crescendo).toBe(CrescendoType.Crescendo);
            });

            it('in-a-tuplet', () => {
                const triplet =
                    '<type>eighth</type><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
                const bar = loadBar(note(1, 2, triplet) + hiddenRest(1, triplet) + note(1, 2, triplet));
                const beats = bar.voices[1].beats;
                expect(beats.map(b => b.isEmpty)).toEqual([false, true, false]);
                expect(beats.map(b => b.displayStart)).toEqual([0, 320, 640]);
                expect(beats[1].tupletGroup!.beats.length).toBe(3);
            });
        });

        it('transposing-part', () => {
            const beat = load('B4', 'quarter', `${gClef}<transpose><chromatic>-2</chromatic></transpose>`);
            expect(steps(beat)).toBe(4);
        });
    });

    describe('percussion-staves', () => {
        // a drum part with a G clef, and a part mixing drums and pitched notes
        function load(clef: string, notes: string): Score {
            const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1">
      <part-name>Drums</part-name>
      <score-instrument id="P1-I39"><instrument-name>Snare</instrument-name></score-instrument>
      <midi-instrument id="P1-I39"><midi-channel>10</midi-channel><midi-program>1</midi-program><midi-unpitched>39</midi-unpitched></midi-instrument>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>${clef}</sign><line>2</line></clef></attributes>
      ${notes}
    </measure>
  </part>
</score-partwise>`;
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        const drum =
            '<note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>1</duration><instrument id="P1-I39"/><type>quarter</type></note>';
        const pitched =
            '<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><type>quarter</type></note>';
        const rest = '<note><rest/><duration>1</duration><type>quarter</type></note>';

        it('g-clef', () => {
            const staff = load('G', drum + rest).tracks[0].staves[0];
            expect(staff.isPercussion).toBe(true);
            expect(staff.bars[0].clef).toBe(Clef.G2);
            expect(staff.bars[0].voices[0].beats[0].notes[0].isPercussion).toBe(true);
        });

        it('mixed-with-pitched-notes', () => {
            expect(load('G', drum + pitched).tracks[0].staves[0].isPercussion).toBe(false);
        });

        it('note-heads', () => {
            const drumWithHead = (notehead: string) =>
                drum.replace('</type>', `</type><notehead>${notehead}</notehead>`);
            const staff = load('percussion', drum + drumWithHead('x') + drumWithHead('none') + drumWithHead('normal'))
                .tracks[0].staves[0];
            // one sound at one position, the head is part of the note
            const articulations = staff.track.percussionArticulations;
            expect(articulations.length).toBe(1);
            expect(articulations[0].noteHeadDefault).toBe(MusicFontSymbol.NoteheadBlack);
            expect(articulations[0].noteHeadHalf).toBe(MusicFontSymbol.NoteheadHalf);
            expect(articulations[0].noteHeadWhole).toBe(MusicFontSymbol.NoteheadWhole);
            const heads = staff.bars[0].voices[0].beats.map(b => b.notes[0].style?.noteHead);
            expect(heads[0]).toBeUndefined();
            expect(heads[1]).toBe(MusicFontSymbol.NoteheadXBlack);
            expect(heads[2]).toBe(MusicFontSymbol.NoteheadNull);
            expect(heads[3]).toBe(MusicFontSymbol.NoteheadBlack);
        });

        it('only-rests', () => {
            expect(load('G', rest + rest).tracks[0].staves[0].isPercussion).toBe(false);
        });
    });

    describe('sound-directions', () => {
        function loadMeasures(measures: string[]): Score {
            let xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">`;
            for (let i = 0; i < measures.length; i++) {
                xml += `<measure number="${i + 1}">`;
                if (i === 0) {
                    xml +=
                        '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
                }
                xml += measures[i];
                xml +=
                    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>';
                xml += '</measure>';
            }
            xml += '</part></score-partwise>';
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        function direction(content: string): string {
            return `<direction placement="above">${content}</direction>`;
        }

        function expectDirections(score: Score, barIndex: number, expected: Direction[]) {
            const actual = score.masterBars[barIndex].directions;
            expect(actual === null ? 0 : actual.size).toBe(expected.length);
            for (const d of expected) {
                expect(actual!.has(d)).toBe(true);
            }
        }

        function beatText(score: Score, barIndex: number): string | null {
            return score.tracks[0].staves[0].bars[barIndex].voices[0].beats[0].text;
        }

        it('direction-level', () => {
            const score = loadMeasures([
                '',
                direction('<direction-type><words>To Coda</words></direction-type><sound tocoda="coda1"/>'),
                direction('<direction-type><words>D.C. al Coda</words></direction-type><sound dacapo="yes"/>'),
                direction('<direction-type><coda/></direction-type><sound coda="coda1"/>')
            ]);
            expectDirections(score, 0, []);
            expectDirections(score, 1, [Direction.JumpDaCoda]);
            expectDirections(score, 2, [Direction.JumpDaCapo]);
            expectDirections(score, 3, [Direction.TargetCoda]);
            expect(beatText(score, 1)).toBeNull();
            expect(beatText(score, 2)).toBeNull();
        });

        it('measure-level', () => {
            const score = loadMeasures([
                '',
                `${direction('<direction-type><words>To Coda</words></direction-type>')}<sound tocoda="coda1"/>`,
                `${direction('<direction-type><words>D.C. al Coda</words></direction-type>')}<sound dacapo="yes"/>`,
                `${direction('<direction-type><coda/></direction-type>')}<sound coda="coda1"/>`
            ]);
            expectDirections(score, 0, []);
            expectDirections(score, 1, [Direction.JumpDaCoda]);
            expectDirections(score, 2, [Direction.JumpDaCapo]);
            expectDirections(score, 3, [Direction.TargetCoda]);
        });

        it('segno-fine-dalsegno', () => {
            const score = loadMeasures([
                direction('<direction-type><segno/></direction-type><sound segno="segno1"/>'),
                direction('<direction-type><words>Fine</words></direction-type><sound fine="yes"/>'),
                direction('<direction-type><words>D.S. al Fine</words></direction-type><sound dalsegno="segno1"/>')
            ]);
            expectDirections(score, 0, [Direction.TargetSegno]);
            expectDirections(score, 1, [Direction.TargetFine]);
            expectDirections(score, 2, [Direction.JumpDalSegno]);
            expect(beatText(score, 1)).toBeNull();
            expect(beatText(score, 2)).toBeNull();
        });

        it('coda-symbol-with-tocoda', () => {
            const score = loadMeasures([
                direction(
                    '<direction-type><words>To Coda</words></direction-type><direction-type><coda/></direction-type><sound tocoda="coda1"/>'
                )
            ]);
            expectDirections(score, 0, [Direction.JumpDaCoda]);
            expect(beatText(score, 0)).toBeNull();
        });

        it('unknown-words-kept', () => {
            const score = loadMeasures([
                direction('<direction-type><words>Andante</words></direction-type><sound dacapo="yes"/>'),
                direction('<direction-type><words>Fine</words></direction-type><sound dacapo="yes"/>')
            ]);
            expectDirections(score, 0, [Direction.JumpDaCapo]);
            expectDirections(score, 1, [Direction.JumpDaCapo]);
            expect(beatText(score, 0)).toBe('Andante');
            expect(beatText(score, 1)).toBe('Fine');
        });

        it('label-variants', () => {
            const score = loadMeasures([
                direction('<direction-type><words>D. C.  al Fine</words></direction-type><sound dacapo="yes"/>'),
                direction(
                    '<direction-type><words>D.S. al </words><words>Coda</words></direction-type><sound dalsegno="segno1"/>'
                ),
                direction('<direction-type><words>To\u00a0Coda</words></direction-type><sound tocoda="coda1"/>')
            ]);
            expectDirections(score, 0, [Direction.JumpDaCapo]);
            expectDirections(score, 1, [Direction.JumpDalSegno]);
            expectDirections(score, 2, [Direction.JumpDaCoda]);
            expect(beatText(score, 0)).toBeNull();
            expect(beatText(score, 1)).toBeNull();
            expect(beatText(score, 2)).toBeNull();
        });

        it('dacapo-no', () => {
            const score = loadMeasures([
                direction('<direction-type><words>Andante</words></direction-type><sound dacapo="no"/>')
            ]);
            expectDirections(score, 0, []);
            expect(beatText(score, 0)).toBe('Andante');
        });

        it('display-only-symbols', () => {
            const score = loadMeasures([
                direction('<direction-type><segno/></direction-type>'),
                direction('<direction-type><coda/></direction-type>')
            ]);
            expectDirections(score, 0, [Direction.TargetSegno]);
            expectDirections(score, 1, [Direction.TargetCoda]);
        });
    });

    describe('spans', () => {
        const tuning = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'];

        // parts of 4/4 measures on a single tablature staff, or on the given number of notation staves
        function load(parts: string[][], staves: number = 1, divisions: number = 1): Score {
            let attributes = `<attributes><divisions>${divisions}</divisions><time><beats>4</beats><beat-type>4</beat-type></time>`;
            if (staves === 1) {
                attributes += '<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines>';
                for (let i = 0; i < tuning.length; i++) {
                    attributes += `<staff-tuning line="${i + 1}"><tuning-step>${tuning[i][0]}</tuning-step><tuning-octave>${tuning[i][1]}</tuning-octave></staff-tuning>`;
                }
                attributes += '</staff-details>';
            } else {
                attributes += `<staves>${staves}</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef>`;
            }
            attributes += '</attributes>';

            let xml = '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">';
            xml += '<part-list>';
            for (let i = 0; i < parts.length; i++) {
                xml += `<score-part id="P${i + 1}"><part-name>P${i + 1}</part-name></score-part>`;
            }
            xml += '</part-list>';
            for (let i = 0; i < parts.length; i++) {
                xml += `<part id="P${i + 1}">`;
                for (let j = 0; j < parts[i].length; j++) {
                    xml += `<measure number="${j + 1}">${j === 0 ? attributes : ''}${parts[i][j]}</measure>`;
                }
                xml += '</part>';
            }
            xml += '</score-partwise>';
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        // a quarter note on the tablature
        function tab(pitch: string, stringNumber: number, fret: number = 0, notations: string = ''): string {
            return (
                `<note><pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch>` +
                '<duration>1</duration><voice>1</voice><type>quarter</type>' +
                `<notations><technical><string>${stringNumber}</string><fret>${fret}</fret></technical>${notations}</notations></note>`
            );
        }

        // a quarter (or longer) note on a notation staff
        function note(
            pitch: string,
            voice: number = 1,
            staff: number = 0,
            notations: string = '',
            duration: number = 1,
            type: string = 'quarter'
        ): string {
            return (
                `<note><pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch>` +
                `<duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>` +
                `${staff > 0 ? `<staff>${staff}</staff>` : ''}${notations.length > 0 ? `<notations>${notations}</notations>` : ''}</note>`
            );
        }

        function chordNote(pitch: string, stringNumber: number, fret: number, notations: string = ''): string {
            return tab(pitch, stringNumber, fret, notations).replace('<note>', '<note><chord/>');
        }

        function openStrings(count: number): string {
            let notes = '';
            for (let i = 0; i < count; i++) {
                notes += tab('E2', 6);
            }
            return notes;
        }

        function quarters(count: number, pitch: string = 'C4', voice: number = 1, staff: number = 0): string {
            let notes = '';
            for (let i = 0; i < count; i++) {
                notes += note(pitch, voice, staff);
            }
            return notes;
        }

        function direction(directionTypes: string, extra: string = ''): string {
            return `<direction>${directionTypes}${extra}</direction>`;
        }

        function dashes(words: string, type: string, number: string = '1', extra: string = ''): string {
            const label = words.length > 0 ? `<direction-type><words>${words}</words></direction-type>` : '';
            return direction(
                `${label}<direction-type><dashes type="${type}" number="${number}"/></direction-type>`,
                extra
            );
        }

        function notesOf(
            score: Score,
            bar: number = 0,
            staff: number = 0,
            voice: number = 0,
            track: number = 0
        ): Note[] {
            const notes: Note[] = [];
            for (const b of score.tracks[track].staves[staff].bars[bar].voices[voice].beats) {
                for (const n of b.notes) {
                    notes.push(n);
                }
            }
            return notes;
        }

        function beatsOf(
            score: Score,
            bar: number = 0,
            staff: number = 0,
            voice: number = 0,
            track: number = 0
        ): Beat[] {
            return score.tracks[track].staves[staff].bars[bar].voices[voice].beats;
        }

        function noteLengths(score: Score): number[] {
            const handler = new FlatMidiEventGenerator();
            new MidiFileGenerator(score, new Settings(), handler).generate();
            const lengths: number[] = [];
            for (const e of handler.midiEvents) {
                if (e instanceof FlatNoteEvent) {
                    lengths.push(e.length);
                }
            }
            return lengths;
        }

        describe('lines', () => {
            it('let-ring', () => {
                const score = load([
                    [
                        dashes('LetRing', 'start') +
                            tab('E2', 6) +
                            tab('A2', 5) +
                            tab('D3', 4) +
                            tab('G3', 3) +
                            dashes('LetRing', 'stop')
                    ]
                ]);
                expect(notesOf(score).map(n => n.isLetRing)).toEqual([true, true, true, true]);
                expect(noteLengths(score)).toEqual([3840, 2880, 1920, 960]);

                const serialized = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), new Settings());
                expect(notesOf(serialized).map(n => n.isLetRing)).toEqual([true, true, true, true]);
                expect(beatsOf(serialized).map(b => b.isLetRing)).toEqual([true, true, true, true]);
            });

            it('let-ring-same-string', () => {
                // ringing ends when the string is struck again
                const score = load([
                    [
                        dashes('LetRing', 'start') +
                            tab('E2', 6, 0) +
                            tab('G2', 6, 3) +
                            tab('A2', 5, 0) +
                            tab('B2', 5, 2) +
                            dashes('LetRing', 'stop')
                    ]
                ]);
                expect(noteLengths(score)).toEqual([960, 2880, 960, 960]);
            });

            it('palm-mute', () => {
                const score = load([
                    [dashes('P.M.', 'start') + openStrings(2) + dashes('P.M.', 'stop') + openStrings(2)]
                ]);
                expect(notesOf(score).map(n => n.isPalmMute)).toEqual([true, true, false, false]);
            });

            it('musescore-brackets', () => {
                // MuseScore writes let ring and palm mute as words with brackets
                const bracket = (type: string, words: string) =>
                    direction(
                        `${words.length > 0 ? `<direction-type><words>${words}</words></direction-type>` : ''}` +
                            `<direction-type><bracket type="${type}" number="1" line-end="${type === 'start' ? 'none' : 'both'}" line-type="dashed"/></direction-type>`
                    );
                const score = load([
                    [bracket('start', 'let ring') + openStrings(2) + bracket('stop', '') + openStrings(2)],
                    [bracket('start', 'P.M.') + openStrings(3) + bracket('stop', '') + openStrings(1)]
                ]);
                expect(notesOf(score, 0).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(notesOf(score, 0, 0, 0, 1).map(n => n.isPalmMute)).toEqual([true, true, true, false]);
                expect(beatsOf(score)[0].text).toBeNull();
            });

            it('words-in-separate-direction', () => {
                // e.g. music21 writes the label as separate direction
                const score = load([
                    [
                        direction('<direction-type><words>let ring</words></direction-type>') +
                            dashes('', 'start') +
                            openStrings(2) +
                            dashes('', 'stop') +
                            openStrings(2)
                    ]
                ]);
                expect(notesOf(score).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(beatsOf(score)[0].text).toBeNull();
            });

            it('stop-without-words', () => {
                const score = load([
                    [dashes('LetRing', 'start') + openStrings(2) + dashes('', 'stop') + openStrings(2), openStrings(4)]
                ]);
                expect(notesOf(score, 0).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(notesOf(score, 1).map(n => n.isLetRing)).toEqual([false, false, false, false]);
            });

            it('across-bars-and-chords', () => {
                const score = load([
                    [
                        openStrings(2) +
                            dashes('LetRing', 'start') +
                            tab('E2', 6) +
                            tab('E2', 6) +
                            chordNote('A2', 5, 0),
                        openStrings(1) + dashes('', 'stop') + openStrings(3)
                    ]
                ]);
                expect(notesOf(score, 0).map(n => n.isLetRing)).toEqual([false, false, true, true, true]);
                expect(notesOf(score, 1).map(n => n.isLetRing)).toEqual([true, false, false, false]);
            });

            it('numbers', () => {
                // overlapping let ring (1) and palm mute (2), stopped without words
                const score = load([
                    [
                        dashes('LetRing', 'start', '1') +
                            tab('E2', 6) +
                            dashes('P.M.', 'start', '2') +
                            tab('E2', 6) +
                            dashes('', 'stop', '1') +
                            tab('E2', 6) +
                            dashes('', 'stop', '2') +
                            tab('E2', 6),
                        // one direction starting a new span with the number of the span it stops
                        dashes('LetRing', 'start', '1') +
                            openStrings(2) +
                            direction(
                                '<direction-type><words>P.M.</words></direction-type>' +
                                    '<direction-type><dashes type="start" number="1"/></direction-type>' +
                                    '<direction-type><dashes type="stop" number="1"/></direction-type>'
                            ) +
                            openStrings(2) +
                            dashes('', 'stop', '1')
                    ]
                ]);
                expect(notesOf(score, 0).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(notesOf(score, 0).map(n => n.isPalmMute)).toEqual([false, true, true, false]);
                expect(notesOf(score, 1).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(notesOf(score, 1).map(n => n.isPalmMute)).toEqual([false, false, true, true]);
            });

            it('words-identify-same-number', () => {
                // let ring and palm mute with the same number, identified by the words on their stops
                const score = load([
                    [
                        dashes('LetRing', 'start', '1') +
                            tab('E2', 6) +
                            dashes('P.M.', 'start', '1') +
                            tab('E2', 6) +
                            dashes('LetRing', 'stop', '1') +
                            tab('E2', 6) +
                            dashes('P.M.', 'stop', '1') +
                            tab('E2', 6)
                    ]
                ]);
                expect(notesOf(score).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(notesOf(score).map(n => n.isPalmMute)).toEqual([false, true, true, false]);
            });

            it('restart', () => {
                // a start without stop is ended by the next start
                const score = load([
                    [
                        dashes('LetRing', 'start') +
                            openStrings(2) +
                            dashes('LetRing', 'start') +
                            openStrings(1) +
                            dashes('', 'stop') +
                            openStrings(1)
                    ]
                ]);
                expect(notesOf(score).map(n => n.isLetRing)).toEqual([true, true, true, false]);
            });

            it('stop-and-start-without-open-span', () => {
                // a stray stop in the direction starting a span must not end the new span
                const score = load([
                    [
                        direction(
                            '<direction-type><dashes type="stop" number="1"/></direction-type>' +
                                '<direction-type><words>LetRing</words></direction-type>' +
                                '<direction-type><dashes type="start" number="1"/></direction-type>'
                        ) +
                            openStrings(2) +
                            dashes('', 'stop') +
                            openStrings(2)
                    ]
                ]);
                expect(notesOf(score).map(n => n.isLetRing)).toEqual([true, true, false, false]);
            });

            it('staves-and-voices', () => {
                // the stop (voice 1) appears in the document before the start (voice 2), staff 2 has no span
                const staff1: string = '<staff>1</staff>';
                const score = load(
                    [
                        [
                            note('C5', 1, 1) +
                                note('C5', 1, 1) +
                                dashes('', 'stop', '1', staff1) +
                                note('C5', 1, 1) +
                                note('C5', 1, 1) +
                                '<backup><duration>4</duration></backup>' +
                                note('A4', 2, 1) +
                                dashes('LetRing', 'start', '1', staff1) +
                                quarters(3, 'A4', 2, 1) +
                                '<backup><duration>4</duration></backup>' +
                                quarters(4, 'C3', 5, 2)
                        ]
                    ],
                    2
                );
                expect(notesOf(score, 0, 0, 0).map(n => n.isLetRing)).toEqual([false, true, false, false]);
                expect(notesOf(score, 0, 0, 1).map(n => n.isLetRing)).toEqual([false, true, false, false]);
                expect(notesOf(score, 0, 1, 0).map(n => n.isLetRing)).toEqual([false, false, false, false]);
            });

            it('direction-voice', () => {
                const score = load(
                    [
                        [
                            dashes('LetRing', 'start', '1', '<voice>2</voice><staff>1</staff>') +
                                quarters(4, 'C5', 1, 1) +
                                '<backup><duration>4</duration></backup>' +
                                quarters(4, 'A4', 2, 1) +
                                dashes('', 'stop', '1', '<voice>2</voice><staff>1</staff>')
                        ]
                    ],
                    2
                );
                expect(notesOf(score, 0, 0, 0).map(n => n.isLetRing)).toEqual([false, false, false, false]);
                expect(notesOf(score, 0, 0, 1).map(n => n.isLetRing)).toEqual([true, true, true, true]);
            });

            it('same-staff-preference', () => {
                // exporters reuse numbers on different staves (e.g. MuseScore)
                const score = load(
                    [
                        [
                            dashes('LetRing', 'start', '1', '<staff>1</staff>') +
                                quarters(2, 'C5', 1, 1) +
                                dashes('', 'stop', '1', '<staff>1</staff>') +
                                quarters(2, 'C5', 1, 1) +
                                '<backup><duration>4</duration></backup>' +
                                dashes('LetRing', 'start', '1', '<staff>2</staff>') +
                                quarters(3, 'C3', 5, 2) +
                                dashes('', 'stop', '1', '<staff>2</staff>') +
                                quarters(1, 'C3', 5, 2)
                        ]
                    ],
                    2
                );
                expect(notesOf(score, 0, 0).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(notesOf(score, 0, 1).map(n => n.isLetRing)).toEqual([true, true, true, false]);
            });

            it('stop-before-start-with-number-on-other-staff', () => {
                // staff 1 has an open span with the same number while the stop of the staff 2 span is read before its start
                const score = load(
                    [
                        [
                            dashes('LetRing', 'start', '1', '<staff>1</staff>') +
                                quarters(4, 'C5', 1, 1) +
                                '<backup><duration>4</duration></backup>' +
                                quarters(2, 'C3', 5, 2) +
                                dashes('', 'stop', '1', '<staff>2</staff>') +
                                quarters(2, 'C3', 5, 2) +
                                '<backup><duration>4</duration></backup>' +
                                quarters(1, 'E3', 6, 2) +
                                dashes('LetRing', 'start', '1', '<staff>2</staff>') +
                                quarters(3, 'E3', 6, 2) +
                                dashes('', 'stop', '1', '<staff>1</staff>')
                        ]
                    ],
                    2
                );
                expect(notesOf(score, 0, 0).map(n => n.isLetRing)).toEqual([true, true, true, true]);
                expect(notesOf(score, 0, 1, 0).map(n => n.isLetRing)).toEqual([false, true, false, false]);
                expect(notesOf(score, 0, 1, 1).map(n => n.isLetRing)).toEqual([false, true, false, false]);
            });

            it('offsets', () => {
                // the offset nudges the stop visually (e.g. Finale), the written voice is covered as written,
                // other voices are covered by the exact position
                const parts = (offset: number) => [
                    [
                        dashes('LetRing', 'start', '1', '<staff>1</staff>') +
                            note('C5', 1, 1, '', 4) +
                            note('C5', 1, 1, '', 4) +
                            dashes('', 'stop', '1', `<offset>${offset}</offset><staff>1</staff>`) +
                            note('C5', 1, 1, '', 4) +
                            note('C5', 1, 1, '', 4) +
                            '<backup><duration>16</duration></backup>' +
                            note('A4', 2, 1, '', 4) +
                            note('A4', 2, 1, '', 8, 'half') +
                            note('A4', 2, 1, '', 4)
                    ]
                ];
                let score = load(parts(3), 2, 4);
                expect(notesOf(score, 0, 0, 0).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(notesOf(score, 0, 0, 1).map(n => n.isLetRing)).toEqual([true, true, false]);

                score = load(parts(0), 2, 4);
                expect(notesOf(score, 0, 0, 1).map(n => n.isLetRing)).toEqual([true, false, false]);
            });

            it('overfull-bar', () => {
                // a stop at the end of a bar longer than its time signature stays in the bar
                const score = load([
                    [dashes('LetRing', 'start') + openStrings(5) + dashes('', 'stop'), openStrings(4)]
                ]);
                expect(notesOf(score, 0).map(n => n.isLetRing)).toEqual([true, true, true, true, true]);
                expect(notesOf(score, 1).map(n => n.isLetRing)).toEqual([false, false, false, false]);
            });

            it('unclosed-per-part', () => {
                const score = load([
                    [dashes('LetRing', 'start') + openStrings(4), openStrings(4)],
                    [openStrings(4), openStrings(4)]
                ]);
                expect(notesOf(score, 1).map(n => n.isLetRing)).toEqual([true, true, true, true]);
                expect(notesOf(score, 0, 0, 0, 1).map(n => n.isLetRing)).toEqual([false, false, false, false]);
            });

            it('continue-and-unknown-words', () => {
                const score = load([
                    [
                        dashes('LetRing', 'continue') +
                            openStrings(2) +
                            dashes('', 'stop') +
                            dashes('cresc.', 'start') +
                            openStrings(2) +
                            dashes('', 'stop')
                    ]
                ]);
                expect(notesOf(score).map(n => n.isLetRing)).toEqual([true, true, false, false]);
                expect(notesOf(score).map(n => n.isPalmMute)).toEqual([false, false, false, false]);
                // lines without meaning keep their label
                expect(beatsOf(score)[2].text).toBe('cresc.');
            });

            it('tied-let-ring', () => {
                const score = load([
                    [
                        tab('E2', 6, 0, '<tied type="let-ring"/>') +
                            // TuxGuitar writes the tie outside the notations
                            tab('A2', 5, 0).replace('<notations>', '<tied type="let-ring"/><notations>') +
                            openStrings(2)
                    ]
                ]);
                expect(notesOf(score).map(n => n.isLetRing)).toEqual([true, true, false, false]);
            });
        });

        describe('wedges', () => {
            it('staff-and-restart', () => {
                const wedge = (type: string, staff: number) =>
                    direction(`<direction-type><wedge type="${type}"/></direction-type>`, `<staff>${staff}</staff>`);
                const score = load(
                    [
                        [
                            wedge('crescendo', 1) +
                                quarters(2, 'C5', 1, 1) +
                                // a new wedge with the same number ends the previous one
                                wedge('diminuendo', 1) +
                                quarters(2, 'C5', 1, 1) +
                                '<backup><duration>4</duration></backup>' +
                                quarters(4, 'C3', 5, 2) +
                                // the open wedge of staff 1 does not apply to staff 2
                                wedge('stop', 1)
                        ]
                    ],
                    2
                );
                expect(beatsOf(score, 0, 0).map(b => b.crescendo)).toEqual([
                    CrescendoType.Crescendo,
                    CrescendoType.Crescendo,
                    CrescendoType.Decrescendo,
                    CrescendoType.Decrescendo
                ]);
                expect(beatsOf(score, 0, 1).map(b => b.crescendo)).toEqual([
                    CrescendoType.None,
                    CrescendoType.None,
                    CrescendoType.None,
                    CrescendoType.None
                ]);
            });

            it('directions-in-order', () => {
                // directions separated by a forward are processed in their order
                const wedge = (type: string) => direction(`<direction-type><wedge type="${type}"/></direction-type>`);
                const score = load(
                    [
                        [
                            wedge('crescendo') +
                                quarters(2) +
                                wedge('diminuendo') +
                                '<forward><duration>1</duration></forward>' +
                                wedge('stop') +
                                quarters(1),
                            quarters(4)
                        ]
                    ],
                    2
                );
                expect(beatsOf(score, 0).map(b => b.crescendo)).toEqual([
                    CrescendoType.Crescendo,
                    CrescendoType.Crescendo,
                    CrescendoType.Decrescendo,
                    CrescendoType.None
                ]);
                expect(beatsOf(score, 1).map(b => b.crescendo)).toEqual([
                    CrescendoType.None,
                    CrescendoType.None,
                    CrescendoType.None,
                    CrescendoType.None
                ]);
            });

            it('written-voice', () => {
                // a wedge is shown on the voice of the following note, other directions do not change it
                const score = load(
                    [
                        [
                            direction('<direction-type><wedge type="crescendo"/></direction-type>') +
                                dashes('LetRing', 'start', '1', '<voice>2</voice>') +
                                quarters(4, 'C5', 1, 1) +
                                '<backup><duration>4</duration></backup>' +
                                quarters(4, 'A4', 2, 1) +
                                direction('<direction-type><wedge type="stop"/></direction-type>')
                        ]
                    ],
                    2
                );
                expect(beatsOf(score, 0, 0, 0).map(b => b.crescendo)).toEqual([
                    CrescendoType.Crescendo,
                    CrescendoType.Crescendo,
                    CrescendoType.Crescendo,
                    CrescendoType.Crescendo
                ]);
                expect(beatsOf(score, 0, 0, 1).map(b => b.crescendo)).toEqual([
                    CrescendoType.None,
                    CrescendoType.None,
                    CrescendoType.None,
                    CrescendoType.None
                ]);
            });

            it('grace-notes', () => {
                // the wedge starts before and ends after the grace notes at the same position
                const grace = (pitch: string) =>
                    `<note><grace/><pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch><voice>1</voice><type>16th</type></note>`;
                const score = load(
                    [
                        [
                            direction('<direction-type><wedge type="diminuendo"/></direction-type>') +
                                grace('G5') +
                                grace('F5') +
                                direction('<direction-type><wedge type="stop"/></direction-type>') +
                                note('C5', 1, 0, '', 4, 'whole')
                        ]
                    ],
                    2
                );
                expect(beatsOf(score).map(b => b.crescendo)).toEqual([
                    CrescendoType.Decrescendo,
                    CrescendoType.Decrescendo,
                    CrescendoType.None
                ]);
            });
        });

        describe('dynamics', () => {
            const dynamic = (value: string, extra: string) =>
                direction(`<direction-type><dynamics><${value}/></dynamics></direction-type>`, extra);
            const rest = (voice: number, staff: number) =>
                `<note><rest/><duration>1</duration><voice>${voice}</voice><type>quarter</type>${staff > 0 ? `<staff>${staff}</staff>` : ''}</note>`;
            const backup = '<backup><duration>4</duration></backup>';
            const dynamicsOf = (beats: Beat[]) => beats.map(b => b.dynamics);
            const shownOf = (beats: Beat[]) => beats.map(b => b.showDynamics === true);

            it('not-other-parts', () => {
                const withoutMarkings = load([[quarters(4)]], 2);
                expect(withoutMarkings.stylesheet.hideDynamics).toBe(false);
                expect(shownOf(beatsOf(withoutMarkings))).toEqual([false, false, false, false]);

                const score = load(
                    [
                        [quarters(3) + dynamic('pp', '') + quarters(1), quarters(4)],
                        [quarters(4), quarters(4)]
                    ],
                    2
                );
                const f = DynamicValue.F;
                const pp = DynamicValue.PP;
                expect(dynamicsOf(beatsOf(score, 0, 0, 0, 0))).toEqual([f, f, f, pp]);
                expect(dynamicsOf(beatsOf(score, 1, 0, 0, 0))).toEqual([pp, pp, pp, pp]);
                expect(shownOf(beatsOf(score, 0, 0, 0, 0))).toEqual([false, false, false, true]);
                for (let bar = 0; bar < 2; bar++) {
                    expect(dynamicsOf(beatsOf(score, bar, 0, 0, 1))).toEqual([f, f, f, f]);
                    expect(shownOf(beatsOf(score, bar, 0, 0, 1))).toEqual([false, false, false, false]);
                }
            });

            it('own-staff-at-same-position', () => {
                // separate markings for both hands, a later single marking applies to both again
                const score = load(
                    [
                        [
                            dynamic('mf', '<staff>1</staff>') +
                                quarters(2, 'C5', 1, 1) +
                                dynamic('f', '<staff>1</staff>') +
                                quarters(2, 'C5', 1, 1) +
                                backup +
                                dynamic('p', '<staff>2</staff>') +
                                quarters(4, 'C3', 5, 2)
                        ]
                    ],
                    2
                );
                const mf = DynamicValue.MF;
                const p = DynamicValue.P;
                const f = DynamicValue.F;
                expect(dynamicsOf(beatsOf(score, 0, 0))).toEqual([mf, mf, f, f]);
                expect(dynamicsOf(beatsOf(score, 0, 1))).toEqual([p, p, f, f]);
                expect(shownOf(beatsOf(score, 0, 0))).toEqual([true, false, true, false]);
                expect(shownOf(beatsOf(score, 0, 1))).toEqual([true, false, false, false]);
            });

            it('struck-before-marking', () => {
                // a note started before the marking keeps the previous dynamics
                const half = (pitch: string) => note(pitch, 5, 2, '', 2, 'half');
                const score = load(
                    [
                        [
                            quarters(1, 'C5', 1, 1) +
                                dynamic('p', '<staff>1</staff>') +
                                quarters(3, 'C5', 1, 1) +
                                backup +
                                half('C3') +
                                half('D3')
                        ]
                    ],
                    2
                );
                expect(dynamicsOf(beatsOf(score, 0, 1))).toEqual([DynamicValue.F, DynamicValue.P]);
            });

            it('shown-on-first-note', () => {
                const score = load([[dynamic('p', '<offset>1</offset>') + rest(1, 0) + quarters(3)]], 2);
                expect(dynamicsOf(beatsOf(score))).toEqual([
                    DynamicValue.F,
                    DynamicValue.P,
                    DynamicValue.P,
                    DynamicValue.P
                ]);
                expect(shownOf(beatsOf(score))).toEqual([false, true, false, false]);
            });

            it('note-notations', () => {
                const score = load(
                    [
                        [
                            quarters(4, 'C5', 1, 1) +
                                backup +
                                note('C3', 5, 2) +
                                note('C3', 5, 2, '<dynamics><pp/></dynamics>') +
                                quarters(2, 'C3', 5, 2)
                        ]
                    ],
                    2
                );
                const f = DynamicValue.F;
                const pp = DynamicValue.PP;
                expect(score.stylesheet.hideDynamics).toBe(false);
                expect(dynamicsOf(beatsOf(score, 0, 0))).toEqual([f, pp, pp, pp]);
                expect(dynamicsOf(beatsOf(score, 0, 1))).toEqual([f, pp, pp, pp]);
                expect(shownOf(beatsOf(score, 0, 0))).toEqual([false, false, false, false]);
                expect(shownOf(beatsOf(score, 0, 1))).toEqual([false, true, false, false]);
            });

            it('second-voice-written-first', () => {
                // at the same position, the marking of the last voice applies from there on
                const marked = (voice: number, value: string) =>
                    note('C5', voice, 0, `<dynamics><${value}/></dynamics>`) + quarters(3, 'C5', voice);
                const score = load(
                    [
                        [
                            quarters(4, 'C5', 1) + backup + quarters(4, 'C5', 2),
                            marked(2, 'pp') + backup + marked(1, 'ff'),
                            quarters(4, 'C5', 1)
                        ]
                    ],
                    1
                );
                const ff = DynamicValue.FF;
                const pp = DynamicValue.PP;
                expect(dynamicsOf(beatsOf(score, 1, 0, 0))).toEqual([ff, pp, pp, pp]);
                expect(dynamicsOf(beatsOf(score, 1, 0, 1))).toEqual([pp, pp, pp, pp]);
                expect(dynamicsOf(beatsOf(score, 2, 0, 0))).toEqual([pp, pp, pp, pp]);
            });

            it('repeated-on-staff', () => {
                // Guitar Pro writes the dynamics on every note, the marking of the other staff is not repeated
                const score = load(
                    [
                        [
                            dynamic('p', '<staff>1</staff>') +
                                note('C5', 1, 1, '<dynamics><mf/></dynamics>') +
                                note('C5', 1, 1, '<dynamics><mf/></dynamics>') +
                                quarters(2, 'C5', 1, 1) +
                                backup +
                                quarters(2, 'C3', 5, 2) +
                                note('C3', 5, 2, '<dynamics><mf/></dynamics>') +
                                note('C3', 5, 2, '<dynamics><mf/></dynamics>')
                        ]
                    ],
                    2
                );
                expect(shownOf(beatsOf(score, 0, 0))).toEqual([true, false, false, false]);
                expect(shownOf(beatsOf(score, 0, 1))).toEqual([false, false, true, false]);
            });

            it('restated-direction', () => {
                const wedge = (type: string) => direction(`<direction-type><wedge type="${type}"/></direction-type>`);
                const score = load(
                    [
                        [
                            dynamic('p', '') +
                                wedge('crescendo') +
                                quarters(1) +
                                wedge('stop') +
                                wedge('diminuendo') +
                                quarters(1) +
                                wedge('stop') +
                                dynamic('p', '') +
                                quarters(2)
                        ]
                    ],
                    2
                );
                expect(shownOf(beatsOf(score))).toEqual([true, false, true, false]);
            });

            it('43e-Multistaff-ClefDynamics', async () => {
                const score = await MusicXmlImporterTestHelper.loadFile(
                    'test-data/musicxml-testsuite/43e-Multistaff-ClefDynamics.xml'
                );
                // the markings of staff 1 are played on both staves of the piano, but only shown on staff 1
                const ffff = DynamicValue.FFFF;
                const p = DynamicValue.P;
                for (const staff of score.tracks[0].staves) {
                    expect(staff.bars.map(bar => dynamicsOf(bar.voices[0].beats))).toEqual([
                        [ffff, ffff, ffff, p],
                        [p, p, p, p],
                        [p, p, p, p],
                        [p]
                    ]);
                }
                const none = [false, false, false, false];
                const shown = (staff: number) =>
                    score.tracks[0].staves[staff].bars.map(bar => shownOf(bar.voices[0].beats));
                expect(shown(0)).toEqual([[true, false, false, true], none, none, [false]]);
                expect(shown(1)).toEqual([none, none, none, [false]]);
            });
        });

        describe('octave-shifts', () => {
            const shift = (type: string, size: number, number: string, extra: string) =>
                direction(
                    `<direction-type><octave-shift type="${type}" size="${size}" number="${number}"/></direction-type>`,
                    extra
                );

            it('staff-and-numbers', () => {
                const score = load(
                    [
                        [
                            shift('down', 8, '1', '<staff>1</staff>') +
                                quarters(1, 'C6', 1, 1) +
                                // unsupported sizes are paired but have no effect
                                shift('down', 22, '2', '<staff>1</staff>') +
                                quarters(1, 'C6', 1, 1) +
                                shift('stop', 22, '2', '<staff>1</staff>') +
                                quarters(1, 'C6', 1, 1) +
                                shift('stop', 8, '1', '<staff>1</staff>') +
                                quarters(1, 'C6', 1, 1) +
                                '<backup><duration>4</duration></backup>' +
                                quarters(4, 'C3', 5, 2)
                        ]
                    ],
                    2
                );
                expect(beatsOf(score, 0, 0).map(b => b.ottava)).toEqual([
                    Ottavia._8va,
                    Ottavia._8va,
                    Ottavia._8va,
                    Ottavia.Regular
                ]);
                expect(beatsOf(score, 0, 1).map(b => b.ottava)).toEqual([
                    Ottavia.Regular,
                    Ottavia.Regular,
                    Ottavia.Regular,
                    Ottavia.Regular
                ]);
            });

            it('stop-before-a-note', () => {
                // an offset moves the stop into the following note (see MusicXML test suite 33da)
                const shifted = (offset: number) =>
                    beatsOf(
                        load(
                            [
                                [
                                    shift('down', 8, '1', '') +
                                        note('C6', 1, 0, '', 4) +
                                        note('C6', 1, 0, '', 4) +
                                        shift('stop', 8, '1', `<offset>${offset}</offset>`) +
                                        note('C6', 1, 0, '', 4) +
                                        note('C6', 1, 0, '', 4)
                                ]
                            ],
                            2,
                            4
                        )
                    ).map(b => b.ottava);
                const two = [Ottavia._8va, Ottavia._8va, Ottavia.Regular, Ottavia.Regular];
                expect(shifted(-1)).toEqual(two);
                expect(shifted(0)).toEqual(two);
                expect(shifted(1)).toEqual([Ottavia._8va, Ottavia._8va, Ottavia._8va, Ottavia.Regular]);
            });
        });

        describe('pedals', () => {
            const pedal = (type: string, extra: string) =>
                direction(`<direction-type><pedal type="${type}" line="yes"/></direction-type>`, extra);

            it('across-bars', () => {
                const score = load(
                    [[pedal('start', '') + quarters(4), quarters(2) + pedal('stop', '') + quarters(2)]],
                    2
                );
                const bars = score.tracks[0].staves[0].bars;
                expect(bars[0].sustainPedals.map(p => p.pedalType)).toEqual([SustainPedalMarkerType.Down]);
                expect(bars[1].sustainPedals.map(p => p.pedalType)).toEqual([SustainPedalMarkerType.Up]);
                expect(bars[1].sustainPedals[0].ratioPosition).toBe(0.5);
            });

            it('change', () => {
                // a change in a bar after a held bar lifts and retakes the pedal
                const score = load(
                    [
                        [
                            pedal('start', '') + quarters(4),
                            quarters(2) + pedal('change', '') + quarters(2) + pedal('stop', '')
                        ]
                    ],
                    2
                );
                const bar = score.tracks[0].staves[0].bars[1];
                expect(bar.sustainPedals.map(p => p.pedalType)).toEqual([
                    SustainPedalMarkerType.Up,
                    SustainPedalMarkerType.Down,
                    SustainPedalMarkerType.Up
                ]);
                expect(bar.sustainPedals.map(p => p.ratioPosition)).toEqual([0.5, 0.5, 1]);
            });

            it('overfull-bar', () => {
                const score = load([[pedal('start', '') + quarters(5) + pedal('stop', '')]], 2);
                expect(score.tracks[0].staves[0].bars[0].sustainPedals.map(p => p.ratioPosition)).toEqual([0, 1]);
            });

            it('offset', () => {
                // the offset is given in divisions
                const score = load(
                    [
                        [
                            quarters(1) +
                                pedal('start', '<offset>1</offset>') +
                                quarters(1) +
                                pedal('stop', '') +
                                quarters(2)
                        ]
                    ],
                    2
                );
                expect(score.tracks[0].staves[0].bars[0].sustainPedals.map(p => p.ratioPosition)).toEqual([0.5, 0.5]);
            });
        });

        describe('wavy-lines', () => {
            it('trill-line', () => {
                const score = load(
                    [
                        [
                            note(
                                'C5',
                                1,
                                1,
                                '<ornaments><trill-mark trill-step="half"/><wavy-line type="start"/></ornaments>'
                            ) +
                                note('C5', 1, 1) +
                                note('C5', 1, 1, '<ornaments><wavy-line type="stop"/></ornaments>') +
                                note('C5', 1, 1) +
                                '<backup><duration>4</duration></backup>' +
                                quarters(4, 'A4', 2, 1)
                        ]
                    ],
                    2
                );
                expect(notesOf(score, 0, 0, 0).map(n => n.trillValue)).toEqual([73, 73, 73, -1]);
                expect(notesOf(score, 0, 0, 1).map(n => n.isTrill)).toEqual([false, false, false, false]);
            });

            it('trill-on-tablature', () => {
                const score = load([[tab('A2', 6, 5, '<ornaments><trill-mark/></ornaments>') + openStrings(3)]]);
                const trill = notesOf(score)[0];
                expect(trill.trillValue).toBe(47);
                expect(trill.trillFret).toBe(7);
            });

            it('vibrato-line', () => {
                const score = load(
                    [
                        [
                            note('C5', 1, 0, '<ornaments><wavy-line type="start"/></ornaments>') +
                                note('C5') +
                                note('C5', 1, 0, '<ornaments><wavy-line type="stop"/></ornaments>') +
                                quarters(1, 'C5')
                        ]
                    ],
                    2
                );
                expect(notesOf(score).map(n => n.vibrato)).toEqual([
                    VibratoType.Slight,
                    VibratoType.Slight,
                    VibratoType.Slight,
                    VibratoType.None
                ]);
            });
        });

        describe('measure-styles', () => {
            const style = (content: string) => `<attributes><measure-style>${content}</measure-style></attributes>`;

            it('slash-per-part', () => {
                const score = load(
                    [
                        [style('<slash type="start"/>') + quarters(4), quarters(4)],
                        [quarters(4), quarters(4)]
                    ],
                    2
                );
                expect(beatsOf(score, 1).map(b => b.slashed)).toEqual([true, true, true, true]);
                expect(beatsOf(score, 0, 0, 0, 1).map(b => b.slashed)).toEqual([false, false, false, false]);
            });

            it('measure-repeat-length', () => {
                // the text is the length of the repeated pattern, the slashes are only its drawing
                const similes = (start: string) =>
                    load([
                        [
                            quarters(4),
                            quarters(4),
                            style(start) + quarters(4),
                            quarters(4),
                            style('<measure-repeat type="stop"/>') + quarters(4)
                        ]
                    ]).tracks[0].staves[0].bars.map(b => b.simileMark);
                expect(similes('<measure-repeat type="start">2</measure-repeat>')).toEqual([
                    SimileMark.None,
                    SimileMark.None,
                    SimileMark.FirstOfDouble,
                    SimileMark.SecondOfDouble,
                    SimileMark.None
                ]);
                expect(similes('<measure-repeat type="start" slashes="2">1</measure-repeat>')).toEqual([
                    SimileMark.None,
                    SimileMark.None,
                    SimileMark.Simple,
                    SimileMark.Simple,
                    SimileMark.None
                ]);
            });

            it('measure-repeat', () => {
                const score = load(
                    [
                        [
                            quarters(4),
                            style('<measure-repeat type="start" slashes="1"/>') + quarters(4),
                            quarters(4),
                            style('<measure-repeat type="stop"/>') + quarters(4)
                        ]
                    ],
                    2
                );
                expect(score.tracks[0].staves[0].bars.map(b => b.simileMark)).toEqual([
                    SimileMark.None,
                    SimileMark.Simple,
                    SimileMark.Simple,
                    SimileMark.None
                ]);
            });
        });

        it('endings-of-all-parts', () => {
            const start = '<barline location="left"><ending number="1" type="start"/></barline>';
            const stop =
                '<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>';
            // a later part without endings keeps the endings of the first part
            const score = load(
                [
                    [quarters(4), start + quarters(4) + stop, quarters(4)],
                    [quarters(4), quarters(4), quarters(4)]
                ],
                2
            );
            expect(score.masterBars.map(m => m.alternateEndings)).toEqual([0, 1, 0]);
        });

        describe('note-links', () => {
            it('ties', () => {
                const score = load(
                    [
                        [
                            // a tie without end is tied to the next note
                            note('C5', 1, 0, '<tied type="start"/>') +
                                note('C5') +
                                // a stop of a note which is not the next one is ignored
                                note('C5', 1, 0, '<tied type="stop"/><tied type="start"/>') +
                                note('C5', 1, 0, '<tied type="stop"/>')
                        ]
                    ],
                    2
                );
                const notes = notesOf(score);
                expect(notes[1].tieOrigin).toBe(notes[0]);
                expect(notes[2].isTieDestination).toBe(false);
                expect(notes[3].tieOrigin).toBe(notes[2]);
            });

            it('ties-on-unisons', () => {
                const score = load([
                    [
                        tab('E4', 1, 0, '<tied type="start"/>') +
                            chordNote('E4', 2, 5, '<tied type="start"/>') +
                            tab('E4', 1, 0, '<tied type="stop"/>') +
                            chordNote('E4', 2, 5, '<tied type="stop"/>') +
                            openStrings(2)
                    ]
                ]);
                const notes = notesOf(score);
                expect(notes[2].tieOrigin).toBe(notes[0]);
                expect(notes[3].tieOrigin).toBe(notes[1]);
            });

            it('slides-and-glissandos', () => {
                const score = load(
                    [
                        [
                            note(
                                'C5',
                                1,
                                0,
                                '<glissando type="start" number="1"/><slide type="start" number="1"/>',
                                1
                            ) +
                                note('E5', 1, 0, '<slide type="stop" number="1"/>') +
                                note('G5', 1, 0, '<glissando type="stop" number="1"/>') +
                                // a stray stop does not link to a previous start
                                note('C5', 1, 0, '<slide type="stop" number="1"/>')
                        ]
                    ],
                    2
                );
                const notes = notesOf(score);
                expect(notes[1].slideOrigin).toBe(notes[0]);
                expect(notes[2].slideOrigin).toBe(notes[0]);
                expect(notes[3].slideOrigin).toBeNull();
            });

            it('hammer-on-pairs', () => {
                const hammer = (type: string) => `<technical><hammer-on type="${type}">H</hammer-on></technical>`;
                const score = load([
                    [
                        // a pair over a note on another string
                        tab('A2', 6, 5, hammer('start')) +
                            tab('B3', 2, 0) +
                            tab('B2', 6, 7, hammer('stop')) +
                            // a pair to another string is no hammer-on, the next beat has no note on the string
                            tab('A2', 6, 5, hammer('start')),
                        tab('D3', 5, 5, hammer('stop')) +
                            tab('A2', 6, 5, hammer('start')) +
                            tab('B2', 6, 7) +
                            openStrings(1)
                    ]
                ]);
                const notes = notesOf(score, 0).concat(notesOf(score, 1));
                expect(notes[0].hammerPullDestination).toBe(notes[2]);
                expect(notes[2].hammerPullOrigin).toBe(notes[0]);
                expect(notes[1].hammerPullOrigin).toBeNull();
                expect(notes[3].isHammerPullOrigin).toBe(true);
                expect(notes[3].hammerPullDestination).toBeNull();
                expect(notes[4].hammerPullOrigin).toBeNull();
                // a start without stop takes the note on the same string on the next beat
                expect(notes[5].hammerPullDestination).toBe(notes[6]);
            });

            it('slur-on-hammer-on', () => {
                // the hammer-on is drawn as slur, the slur written along is not added
                const score = load([
                    [
                        tab(
                            'A2',
                            6,
                            5,
                            '<slur type="start"/><technical><hammer-on type="start">H</hammer-on></technical>'
                        ) +
                            tab('B2', 6, 7, '<slur type="stop"/><technical><hammer-on type="stop"/></technical>') +
                            openStrings(2)
                    ]
                ]);
                const notes = notesOf(score);
                expect(notes[0].isHammerPullOrigin).toBe(true);
                expect(notes[1].isSlurDestination).toBe(false);
            });
        });

        it('tempo-offset', () => {
            // the offset is given in divisions and only affects the sound if specified
            const tempoPosition = (sound: string) => {
                const score = load(
                    [
                        [
                            quarters(1) +
                                direction(
                                    '<direction-type><words>Andante</words></direction-type>',
                                    `<offset${sound}>1</offset><sound tempo="90"/>`
                                ) +
                                quarters(3)
                        ]
                    ],
                    2
                );
                return score.masterBars[0].tempoAutomations.filter(a => a.isVisible)[0].ratioPosition;
            };
            expect(tempoPosition('')).toBe(0.25);
            expect(tempoPosition(' sound="yes"')).toBe(0.5);
        });
    });

    describe('cue-notes-and-staff-details', () => {
        function load(measures: string[], attributes: string = ''): Score {
            let xml =
                '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list><part id="P1">';
            for (let i = 0; i < measures.length; i++) {
                const first =
                    i === 0
                        ? `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${attributes}</attributes>`
                        : '';
                xml += `<measure number="${i + 1}">${first}${measures[i]}</measure>`;
            }
            xml += '</part></score-partwise>';
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        // a quarter note with the given leading elements (e.g. <cue/>, <grace/>), <type> attributes and staff
        function note(
            leading: string = '',
            typeAttributes: string = '',
            staff: number = 0,
            extra: string = ''
        ): string {
            const isGrace = leading.includes('<grace');
            return (
                `<note${extra}>${leading}<pitch><step>C</step><octave>4</octave></pitch>` +
                `${isGrace ? '' : '<duration>1</duration>'}<voice>1</voice><type${typeAttributes}>quarter</type>` +
                `${staff > 0 ? `<staff>${staff}</staff>` : ''}</note>`
            );
        }

        function beats(score: Score, staff: number = 0, bar: number = 0): Beat[] {
            return score.tracks[0].staves[staff].bars[bar].voices.flatMap(v => v.beats);
        }

        it('songsterr-tab-staff', () => {
            const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1">
      <part-name>Electric Bass</part-name>
      <score-instrument id="P1I1"><instrument-name>Electric Bass</instrument-name></score-instrument>
      <midi-instrument id="P1I1"><midi-channel>1</midi-channel><midi-program>34</midi-program></midi-instrument>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="0" implicit="yes">
      <attributes>
        <divisions>960</divisions>
        <time number="1"><beats>1</beats><beat-type>8</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>F</sign><line>4</line><clef-octave-change>-1</clef-octave-change></clef>
      </attributes>
      <note><rest/><duration>480</duration><voice>1</voice><type>eighth</type><staff>1</staff></note>
      <backup><duration>480</duration></backup>
      <attributes>
        <divisions>960</divisions>
        <time number="2"><beats>1</beats><beat-type>8</beat-type></time>
        <clef number="2"><sign>TAB</sign></clef>
        <staff-details number="2">
          <staff-lines>4</staff-lines>
          <staff-tuning line="1"><tuning-step>D</tuning-step><tuning-alter>1</tuning-alter><tuning-octave>1</tuning-octave></staff-tuning>
          <staff-tuning line="2"><tuning-step>G</tuning-step><tuning-alter>1</tuning-alter><tuning-octave>1</tuning-octave></staff-tuning>
          <staff-tuning line="3"><tuning-step>C</tuning-step><tuning-alter>1</tuning-alter><tuning-octave>2</tuning-octave></staff-tuning>
          <staff-tuning line="4"><tuning-step>F</tuning-step><tuning-alter>1</tuning-alter><tuning-octave>2</tuning-octave></staff-tuning>
        </staff-details>
      </attributes>
      <note><cue/><rest/><duration>480</duration><voice>5</voice><type size="full">eighth</type><staff>2</staff></note>
    </measure>
    <measure number="1">
      <attributes>
        <divisions>960</divisions>
        <time number="1"><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <note><pitch><step>F</step><alter>1</alter><octave>2</octave></pitch><duration>1920</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <note><pitch><step>C</step><alter>1</alter><octave>2</octave></pitch><duration>1920</duration><voice>1</voice><type>half</type><staff>1</staff></note>
      <backup><duration>3840</duration></backup>
      <attributes>
        <divisions>960</divisions>
        <time number="2"><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <note><cue/><pitch><step>F</step><alter>1</alter><octave>2</octave></pitch><duration>1920</duration><voice>5</voice><type>half</type><staff>2</staff><notations><technical><string>4</string><fret>0</fret></technical></notations></note>
      <note><cue/><pitch><step>C</step><alter>1</alter><octave>2</octave></pitch><duration>1920</duration><voice>5</voice><type>half</type><staff>2</staff><notations><technical><string>3</string><fret>0</fret></technical></notations></note>
    </measure>
  </part>
</score-partwise>`;
            const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
            const notation = score.tracks[0].staves[0];
            const tab = score.tracks[0].staves[1];

            expect(notation.showStandardNotation).toBe(true);
            expect(notation.showTablature).toBe(false);
            expect(notation.tuning).toHaveLength(0);
            expect(notation.bars[0].clef).toBe(Clef.F4);
            const notationNotes = beats(score, 0, 1).flatMap(b => b.notes);
            expect(notationNotes.map(n => [n.realValue, n.playbackVelocity])).toEqual([
                [42, null],
                [37, null]
            ]);

            expect(tab.showStandardNotation).toBe(false);
            expect(tab.showTablature).toBe(true);
            expect(tab.standardNotationLineCount).toBe(4);
            expect(tab.tuning).toEqual([42, 37, 32, 27]);
            expect(tab.bars[0].clef).toBe(Clef.G2);

            // the cue rest of the pickup measure with <type size="full">
            const pickup = beats(score, 1, 0);
            expect(pickup.map(b => [b.isRest, b.size])).toEqual([[true, BeatSize.Auto]]);

            // cue notes without size attribute are cue-sized and silent
            const tabBeats = beats(score, 1, 1);
            expect(tabBeats.map(b => b.size)).toEqual([BeatSize.Cue, BeatSize.Cue]);
            expect(tabBeats.map(b => b.playbackStart)).toEqual([0, 1920]);
            expect(tabBeats.flatMap(b => b.notes).map(n => [n.string, n.fret, n.playbackVelocity])).toEqual([
                [1, 0, 0],
                [2, 0, 0]
            ]);
        });

        it('type-size', () => {
            const score = load([
                note('', ' size="cue"') +
                    note('<cue/>') +
                    note('<cue/>', ' size="full"') +
                    note('<grace/>') +
                    note('<grace/><cue/>', ' size="full"') +
                    note('<grace/><cue/>') +
                    note('<grace/>', ' size="grace-cue"') +
                    note('<grace/>', ' size="large"') +
                    note('', ' size="large"'),
                '<note><cue/><rest measure="yes"/><duration>4</duration><voice>1</voice></note>'
            ]);
            // sizes matching the default of the beat (grace beats small, others full) are stored as Auto
            expect(beats(score).map(b => b.size)).toEqual([
                BeatSize.Cue,
                BeatSize.Cue,
                BeatSize.Auto,
                BeatSize.Auto,
                BeatSize.Full,
                BeatSize.Auto,
                BeatSize.Auto,
                BeatSize.Full,
                BeatSize.Auto
            ]);
            expect(beats(score, 0, 1).map(b => [b.isRest, b.size])).toEqual([[true, BeatSize.Cue]]);
        });

        it('silent-notes', () => {
            const score = load([
                note('', '', 0, ' dynamics="0"') +
                    note('<cue/>', '', 0, ' dynamics="80"') +
                    note('', '', 0, ' dynamics="80"') +
                    note()
            ]);
            expect(beats(score).map(b => b.notes[0].playbackVelocity)).toEqual([0, 0, 72, null]);
        });

        it('staff-type', () => {
            const roleOf = (staffType: string) =>
                load([note()], `<staff-details><staff-type>${staffType}</staff-type></staff-details>`).tracks[0]
                    .staves[0].role;
            expect(roleOf('regular')).toBe(StaffRole.Regular);
            expect(roleOf('alternate')).toBe(StaffRole.Alternate);
            expect(roleOf('cue')).toBe(StaffRole.Cue);
            expect(roleOf('ossia')).toBe(StaffRole.Ossia);
            expect(roleOf('editorial')).toBe(StaffRole.Editorial);
            expect(load([note()]).tracks[0].staves[0].role).toBe(StaffRole.Regular);
        });

        it('staff-type-linked-staves', () => {
            // linked notation and tablature staves as written by MuseScore
            const score = load(
                [`${note('', '', 1)}<backup><duration>1</duration></backup>${note('', '', 2)}`],
                '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>' +
                    '<clef number="2"><sign>TAB</sign><line>5</line></clef>' +
                    '<staff-details number="2"><staff-type>alternate</staff-type><staff-lines>6</staff-lines></staff-details>'
            );
            expect(score.tracks[0].staves.map(s => s.role)).toEqual([StaffRole.Regular, StaffRole.Alternate]);
        });

        it('forward-backup-before-notes', () => {
            const score = load([
                `<forward><duration>2</duration></forward><backup><duration>2</duration></backup>${note()}`
            ]);
            expect(beats(score).map(b => b.playbackStart)).toEqual([0]);
        });

        it('attributes-after-backup', () => {
            const score = load(
                [
                    `${note('', '', 1)}<backup><duration>1</duration></backup>` +
                        '<attributes><key number="2"><fifths>-3</fifths></key><clef number="2"><sign>F</sign><line>4</line></clef></attributes>' +
                        note('', '', 2)
                ],
                '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>'
            );
            const bars = score.tracks[0].staves.map(s => s.bars[0]);
            expect(bars.map(b => b.clef)).toEqual([Clef.G2, Clef.F4]);
            expect(bars.map(b => b.keySignature)).toEqual([KeySignature.C, KeySignature.Eb]);
        });

        it('clef-octave-change', () => {
            const ottavaOf = (change: number) =>
                load(
                    [note()],
                    `<clef><sign>G</sign><line>2</line><clef-octave-change>${change}</clef-octave-change></clef>`
                ).tracks[0].staves[0].bars[0].clefOttava;
            expect(ottavaOf(-2)).toBe(Ottavia._15mb);
            expect(ottavaOf(-1)).toBe(Ottavia._8vb);
            expect(ottavaOf(1)).toBe(Ottavia._8va);
            expect(ottavaOf(2)).toBe(Ottavia._15ma);
        });

        it('cue-tab-staff', async () => {
            const score = await MusicXmlImporterTestHelper.testReferenceFile('test-data/musicxml4/cue-tab-staff.xml');
            const notation = score.tracks[0].staves[0];
            const tab = score.tracks[0].staves[1];
            expect(notation.showTablature).toBe(false);
            expect(tab.showTablature).toBe(true);
            expect(tab.showStandardNotation).toBe(false);
            expect(tab.role).toBe(StaffRole.Regular);
            expect(tab.tuning).toEqual([43, 38, 33, 28]);
            for (const bar of tab.bars) {
                for (const beat of bar.voices.flatMap(v => v.beats)) {
                    for (const n of beat.notes) {
                        expect(n.playbackVelocity).toBe(0);
                        expect(n.isStringed).toBe(true);
                    }
                }
            }
            for (const bar of notation.bars) {
                for (const beat of bar.voices.flatMap(v => v.beats)) {
                    for (const n of beat.notes) {
                        expect(n.playbackVelocity).toBe(null);
                    }
                }
            }
        });
    });

    describe('beams', () => {
        function eighth(beam: string, staff: number = 1, content: string = ''): string {
            const pitch = content === '<rest/>' ? '' : '<pitch><step>C</step><octave>4</octave></pitch>';
            const duration = content === '<grace/>' ? '' : '<duration>1</duration>';
            const beams = beam.length > 0 ? `<beam number="1">${beam}</beam>` : '';
            return `<note>${content}${pitch}${duration}<voice>1</voice><type>eighth</type><staff>${staff}</staff>${beams}</note>`;
        }

        // the modes of the notes in one 4/4 measure on two staves
        function modes(notes: string, staff: number = 0): BeatBeamingMode[] {
            const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
    <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
    <part id="P1"><measure number="1">
        <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>
        ${notes}
    </measure></part>
</score-partwise>`;
            const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
            return score.tracks[0].staves[staff].bars[0].voices[0].beats
                .filter(b => !b.isEmpty && !b.isRest && b.graceType === GraceType.None)
                .map(b => b.beamingMode);
        }

        const merge = BeatBeamingMode.ForceMergeWithNext;
        const split = BeatBeamingMode.ForceSplitToNext;

        it('end-on-other-staff', () => {
            const notes = eighth('begin') + eighth('continue') + eighth('end', 2) + eighth('');
            expect(modes(notes)).toEqual([merge, split, split]);
            expect(modes(notes, 1)).toEqual([split]);
        });

        it('returns-from-other-staff', () => {
            const notes = eighth('begin') + eighth('continue', 2) + eighth('end') + eighth('');
            expect(modes(notes)).toEqual([merge, split, split]);
        });

        it('without-end', () => {
            const notes = eighth('begin') + eighth('continue') + eighth('begin') + eighth('continue') + eighth('');
            expect(modes(notes)).toEqual([merge, split, merge, split, split]);
        });

        it('over-rests-and-grace-notes', () => {
            const rest = eighth('', 1, '<rest/>');
            const grace = eighth('', 1, '<grace/>');
            const notes = eighth('begin') + rest + eighth('continue') + grace + eighth('end');
            expect(modes(notes)).toEqual([merge, merge, split]);
        });
    });

    describe('lyrics-placement', () => {
        function placement(lyricAttributes: string[]): LyricsPlacement {
            let notes = '';
            for (const attributes of lyricAttributes) {
                notes += `<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"${attributes}><text>la</text></lyric></note>`;
            }
            const xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${notes}</measure></part></score-partwise>`;
            const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
            return score.stylesheet.lyricsPlacement;
        }

        it('all-above', () => {
            expect(placement([' placement="above"', ' placement="above"'])).toBe(LyricsPlacement.Above);
        });

        it('mixed', () => {
            expect(placement([' placement="above"', ' placement="below"'])).toBe(LyricsPlacement.Below);
            expect(placement([' placement="above"', ''])).toBe(LyricsPlacement.Below);
        });

        it('unspecified', () => {
            expect(placement(['', ''])).toBe(LyricsPlacement.Below);
            const noLyrics: string[] = [];
            expect(placement(noLyrics)).toBe(LyricsPlacement.Below);
        });

        it('testsuite-mixed-voices', async () => {
            // voice 1 above, voice 2 below the staff: the score-wide placement stays below
            const twoVoices = await MusicXmlImporterTestHelper.loadFile(
                'test-data/musicxml-testsuite/42a-MultiVoice-TwoVoicesOnStaff-Lyrics.xml'
            );
            expect(twoVoices.stylesheet.lyricsPlacement).toBe(LyricsPlacement.Below);
            const multiStaff = await MusicXmlImporterTestHelper.loadFile(
                'test-data/musicxml-testsuite/43f-MultiStaff-Lyrics.xml'
            );
            expect(multiStaff.stylesheet.lyricsPlacement).toBe(LyricsPlacement.Below);
        });
    });
    describe('lyrics', () => {
        function score(notes: string): Score {
            const xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${notes}</measure></part></score-partwise>`;
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }
        function note(lyric: string, chord: boolean = false): string {
            return `<note>${chord ? '<chord/>' : ''}<pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type>${lyric}</note>`;
        }

        async function verseTexts(name: string): Promise<string[]> {
            const loaded = await MusicXmlImporterTestHelper.loadFile(`test-data/musicxml-testsuite/${name}.xml`);
            const texts: string[] = [];
            for (const staff of loaded.tracks[0].staves) {
                for (const verse of staff.lyrics ?? []) {
                    texts.push(`${staff.index}/${verse.voice}: ${verse.text}`);
                }
            }
            return texts;
        }

        it('hidden-notes', async () => {
            // notes without print-object are sung: their lyrics stay
            const xml = note('<lyric><text>shown</text></lyric>').replace('<note>', '<note print-object="no">');
            const verses = score(note('<lyric><text>a</text></lyric>') + xml).tracks[0].staves[0].lyrics!;
            expect(verses[0].getSyllable(1)).toBe('shown');
        });

        it('melisma', async () => {
            // begin/middle give a hyphen, extend an extender; notes in between have empty syllables
            // an extend on the last syllable holds it up to the next rest
            expect(await verseTexts('61d-Lyrics-Melisma')).toEqual(['0/0: Me-[]   lis-[] ma._  ']);
            expect(await verseTexts('61k-Lyrics-SpannersExtenders')).toEqual(['0/0: A_  b-[]  CC_   e_   ']);
        });

        it('extend-stop', () => {
            const rest = '<note><rest/><duration>1</duration><type>quarter</type></note>';
            const stopped = score(
                note('<lyric number="1"><text>a</text><extend type="start"/></lyric>') +
                    note('<lyric number="1"><extend type="stop"/></lyric>') +
                    note('') +
                    note('')
            ).tracks[0].staves[0].lyrics![0];
            // the stop holds the syllable up to its note
            expect(stopped.syllableCount).toBe(2);
            expect(stopped.getConnector(0)).toBe(LyricsConnector.Extender);

            const open = score(note('<lyric number="1"><text>a</text><extend/></lyric>') + note('') + rest + note(''))
                .tracks[0].staves[0].lyrics![0];
            expect(open.syllableCount).toBe(2);

            const unheld = score(
                note('<lyric number="1"><text>a</text></lyric>') +
                    note('<lyric number="1"><extend type="stop"/></lyric>')
            ).tracks[0].staves[0].lyrics![0];
            expect(unheld.syllableCount).toBe(1);
        });

        it('elisions', async () => {
            // elided parts are joined with U+203F whatever symbol the file uses, without a space
            expect(await verseTexts('61j-Lyrics-Elisions')).toEqual(['0/0: a b+c d~e f~g~h']);
        });

        it('verses-per-staff-and-voice', async () => {
            expect(await verseTexts('42a-MultiVoice-TwoVoicesOnStaff-Lyrics')).toEqual([
                '0/0: This is the lyrics of Voice1',
                '0/1: This is the lyrics of Voice2'
            ]);
            expect(await verseTexts('43f-MultiStaff-Lyrics')).toEqual([
                '0/0: This is the lyrics of Voice1',
                '1/0: This is the lyrics of Voice2'
            ]);
        });

        it('rests-chords-literal-dash', () => {
            const loaded = score(
                note('<lyric number="1"><syllabic>begin</syllabic><text>-re</text><extend/></lyric>') +
                    note('<lyric number="1"><text>second</text></lyric>', true) +
                    '<note><rest/><duration>1</duration><type>quarter</type><lyric number="1"><text>rest</text></lyric></note>' +
                    note('<lyric number="1"><syllabic>end</syllabic><text>ceive</text><extend type="stop"/></lyric>') +
                    note('<lyric number="1"><extend type="continue"/></lyric>')
            );
            const verse = loaded.tracks[0].staves[0].lyrics![0];
            const beats = loaded.tracks[0].staves[0].bars[0].voices[0].beats;
            // the first chord note wins, a held syllable inside a word keeps its hyphen
            expect(verse.getSyllableAt(beats[0])).toBe('-re');
            expect(verse.getConnectorAt(beats[0])).toBe(LyricsConnector.Hyphen);
            // lyrics on rests are dropped
            expect(verse.getSyllableIndex(beats[1])).toBe(-1);
            expect(verse.getSyllableAt(beats[2])).toBe('ceive');
            expect(verse.getConnectorAt(beats[2])).toBe(LyricsConnector.None);
            expect(verse.syllableCount).toBe(2);
            // a leading dash of a text stays literal
            expect(verse.text).toBe('\\-re-ceive');
        });
    });
    describe('systems-layout', () => {
        const allBreaksHint = '<supports element="print" attribute="new-system" type="yes"/>';
        const noBreaksHint = '<supports element="print" attribute="new-system" type="no"/>';
        const fullShare = 0.9999;

        // a 1100 wide page with margins of 50: systems are 1000 wide
        function page(width: number = 1100, left: number = 50, right: number = 50, type: string = 'both'): string {
            return `<page-layout><page-width>${width}</page-width><page-margins type="${type}"><left-margin>${left}</left-margin><right-margin>${right}</right-margin></page-margins></page-layout>`;
        }

        function systemLayout(left: number, right: number): string {
            return `<system-layout><system-margins><left-margin>${left}</left-margin><right-margin>${right}</right-margin></system-margins></system-layout>`;
        }

        // a whole note, positioned at the given default-x unless it is NaN
        function wholeNote(defaultX: number = Number.NaN): string {
            const x = Number.isNaN(defaultX) ? '' : ` default-x="${defaultX}"`;
            return `<note${x}><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note>`;
        }

        // a measure with the given content, else a whole note; the width is not written if it is NaN
        function measure(index: number, width: number, content: string = ''): string {
            const widthAttribute = Number.isNaN(width) ? '' : ` width="${width}"`;
            let attributes = '';
            if (index === 0) {
                attributes =
                    '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
            }
            const body = content.length > 0 ? content : wholeNote();
            return `<measure number="${index + 1}"${widthAttribute}>${attributes}${body}</measure>`;
        }

        function newSystem(): string {
            return '<print new-system="yes"/>';
        }

        // measures of whole notes with the given widths, starting a system at the given bars
        function measures(widths: number[], breaks: number[]): string[] {
            const result: string[] = [];
            for (let i = 0; i < widths.length; i++) {
                result.push(measure(i, widths[i], (breaks.indexOf(i) >= 0 ? newSystem() : '') + wholeNote()));
            }
            return result;
        }

        function unmeasured(count: number, breaks: number[]): string[] {
            const widths: number[] = [];
            for (let i = 0; i < count; i++) {
                widths.push(Number.NaN);
            }
            return measures(widths, breaks);
        }

        function load(parts: string[][], encoding: string = '', defaults: string = '', version: string = '4.0'): Score {
            const versionAttribute = version.length > 0 ? ` version="${version}"` : '';
            let xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise${versionAttribute}>`;
            if (encoding.length > 0) {
                xml += `<identification><encoding>${encoding}</encoding></identification>`;
            }
            if (defaults.length > 0) {
                xml += `<defaults>${defaults}</defaults>`;
            }
            xml += '<part-list>';
            for (let i = 0; i < parts.length; i++) {
                xml += `<score-part id="P${i + 1}"><part-name>P${i + 1}</part-name></score-part>`;
            }
            xml += '</part-list>';
            for (let i = 0; i < parts.length; i++) {
                xml += `<part id="P${i + 1}">${parts[i].join('')}</part>`;
            }
            xml += '</score-partwise>';
            return MusicXmlImporterTestHelper.prepareImporterWithBytes(IOHelper.stringToBytes(xml)).readScore();
        }

        function expectSystems(score: Score, expected: number[]) {
            expect(score.systemsLayout).toEqual(expected);
            expect(score.defaultSystemsLayout).toBe(3);
            for (const track of score.tracks) {
                expect(track.systemsLayout).toEqual(expected);
                expect(track.systemsLayout).not.toBe(score.systemsLayout);
                expect(track.defaultSystemsLayout).toBe(3);
            }
        }

        function expectLineBreaks(score: Score, expected: number[]) {
            for (const track of score.tracks) {
                if (expected.length === 0) {
                    expect(track.lineBreaks).toBeUndefined();
                } else {
                    expect(Array.from(track.lineBreaks!).sort((a, b) => a - b)).toEqual(expected);
                }
            }
        }

        function expectScales(score: Score, expected: number[]) {
            expect(score.masterBars.length).toBe(expected.length);
            for (let i = 0; i < expected.length; i++) {
                expect(score.masterBars[i].displayScale).toBeCloseTo(expected[i], 9);
                for (const track of score.tracks) {
                    for (const staff of track.staves) {
                        expect(staff.bars[i].displayScale).toBe(score.masterBars[i].displayScale);
                    }
                }
            }
        }

        function ones(count: number): number[] {
            const result: number[] = [];
            for (let i = 0; i < count; i++) {
                result.push(1);
            }
            return result;
        }

        function expectNothingWritten(score: Score) {
            expectSystems(score, []);
            expectLineBreaks(score, []);
            expectScales(score, ones(score.masterBars.length));
        }

        function lastSystemScaleSum(score: Score): number {
            const counts = score.systemsLayout;
            let sum = 0;
            for (let i = score.masterBars.length - counts[counts.length - 1]; i < score.masterBars.length; i++) {
                sum += score.masterBars[i].displayScale;
            }
            return sum;
        }

        describe('combinations', () => {
            it('no-breaks-declared-without-breaks', () => {
                // the page and every width are not used when the file declares it writes no system breaks
                const score = load([measures([400, 400, 400, 400], [])], noBreaksHint, page());
                expectNothingWritten(score);
            });

            it('no-breaks-declared-with-breaks', () => {
                // segments 4 and 3 get the default split; the page is not used, so the last system is not scaled
                const score = load([measures([100, 200, 150, 300, 100, 100, 100], [4])], noBreaksHint, page());
                expectSystems(score, [2, 2, 3]);
                expectLineBreaks(score, [4]);
                expectScales(score, [1, 2, 1, 2, 1, 1, 1]);
            });

            it('declared-breaks-hint', () => {
                // every segment is one system, also one wider than the page; the last system takes 600 of the page
                const score = load([measures([600, 600, 600, 300, 300], [3])], allBreaksHint, page());
                expectSystems(score, [3, 2]);
                expectLineBreaks(score, [3]);
                expectScales(score, [1, 1, 1, 0.3, 0.3]);
            });

            it('declared-breaks-before-version-2', () => {
                for (const version of ['1.0', '1.1', '']) {
                    const score = load([unmeasured(12, [5, 9])], '', '', version);
                    expectSystems(score, [5, 4, 3]);
                    expectLineBreaks(score, [5, 9]);
                    expectScales(score, ones(12));
                }
            });

            it('undeclared-breaks-geometry', () => {
                // MusicXML 2.0 or later without the hint: the widths split the first segment, the second one fits;
                // the last system takes 600 of the 800 the first system ends at
                const score = load([measures([400, 400, 400, 300, 300], [3])], '', page(), '2.0');
                expectSystems(score, [2, 1, 2]);
                expectLineBreaks(score, [3]);
                expectScales(score, [1, 1, 1, 0.375, 0.375]);
            });

            it('undeclared-breaks-default-split', () => {
                // segments of 15, 7 and 11 bars without widths
                const score = load([unmeasured(33, [15, 22])]);
                expectSystems(score, [3, 3, 3, 3, 3, 3, 2, 2, 3, 3, 3, 2]);
                expectLineBreaks(score, [15, 22]);
                expectScales(score, ones(33));
            });

            it('undeclared-breaks-per-segment', () => {
                // the first segment has every width and uses the page, the second one has none and gets the default split
                const widths = [400, 400, 400, Number.NaN, Number.NaN, Number.NaN, Number.NaN];
                const score = load([measures(widths, [3])], '', page());
                expectSystems(score, [2, 1, 2, 2]);
                expectLineBreaks(score, [3]);
                expectScales(score, ones(7));
            });

            it('no-breaks-geometry', () => {
                const score = load([measures([500, 500, 500, 498], [])], '', page());
                expectSystems(score, [2, 2]);
                expectLineBreaks(score, []);
                expectScales(score, [1, 1, (fullShare * 500) / 998, (fullShare * 498) / 998]);
            });

            it('no-breaks-geometry-with-hint', () => {
                // the widths still decide the systems of a file with the hint but without breaks
                const score = load([measures([500, 500, 500, 498], [])], allBreaksHint, page());
                expectSystems(score, [2, 2]);
                expectLineBreaks(score, []);
            });

            it('hint-without-page', () => {
                // one system; without a page the last system keeps its natural width
                const score = load([measures([100, 200, 300], [])], allBreaksHint);
                expectSystems(score, [3]);
                expectLineBreaks(score, []);
                expectScales(score, [1, 1, 1]);
            });

            it('hint-without-widths', () => {
                const score = load([unmeasured(5, [])], allBreaksHint, page());
                expectSystems(score, [5]);
                expectScales(score, ones(5));
            });

            it('nothing-without-hint-breaks-or-page-and-widths', () => {
                expectNothingWritten(load([unmeasured(5, [])]));
                // page without every width
                expectNothingWritten(load([measures([400, 400, Number.NaN, 400], [])], '', page()));
                // widths without page
                expectNothingWritten(load([measures([400, 400, 400, 400], [])]));
            });

            it('hint-with-value-no-is-no-hint', () => {
                const encoding = '<supports element="print" attribute="new-system" type="yes" value="no"/>';
                expectNothingWritten(load([unmeasured(5, [])], encoding));
            });
        });

        describe('geometry', () => {
            it('tolerance', () => {
                // 2 bars may exceed the available width by (2 + 5) / 2 tenths
                expectSystems(load([measures([500, 503.5, 100], [])], '', page()), [2, 1]);
                expectSystems(load([measures([500, 503.6, 100], [])], '', page()), [1, 2]);
            });

            it('page-margins-both-or-odd-else-first', () => {
                // available 900 with the odd margins, 1000 with the even ones
                const oddFirst = `<page-layout><page-width>1100</page-width><page-margins type="even"><left-margin>50</left-margin><right-margin>50</right-margin></page-margins><page-margins type="odd"><left-margin>100</left-margin><right-margin>100</right-margin></page-margins></page-layout>`;
                expectSystems(load([measures([450, 450, 450], [])], '', oddFirst), [2, 1]);
                expectSystems(load([measures([500, 500, 450], [])], '', oddFirst), [1, 1, 1]);
                const evenOnly = page(1100, 50, 50, 'even');
                expectSystems(load([measures([500, 500, 450], [])], '', evenOnly), [2, 1]);
            });

            it('system-margins', () => {
                // defaults: 1000 - 100 available, the print at bar 3 widens its system to 1000 again
                const parts = [
                    [
                        measure(0, 450),
                        measure(1, 450),
                        measure(2, 500, `<print new-system="no">${systemLayout(0, 0)}</print>${wholeNote()}`),
                        measure(3, 500)
                    ]
                ];
                const score = load(parts, '', page() + systemLayout(50, 50));
                expectSystems(score, [2, 2]);
            });

            it('system-margins-first-part-wins', () => {
                const first = [
                    measure(0, 500, `<print>${systemLayout(0, 200)}</print>${wholeNote()}`),
                    measure(1, 500),
                    measure(2, 300)
                ];
                const second = [
                    measure(0, 500, `<print>${systemLayout(0, 0)}</print>${wholeNote()}`),
                    measure(1, 500),
                    measure(2, 300)
                ];
                // 800 available in the first system, 1000 in the second one
                expectSystems(load([first, second], '', page()), [1, 2]);
            });

            it('first-part-with-width-wins', () => {
                const first = [measure(0, Number.NaN), measure(1, 600), measure(2, 300)];
                const second = [measure(0, 600), measure(1, 300), measure(2, 300)];
                // widths 600, 600, 300
                expectSystems(load([first, second], '', page()), [1, 2]);
            });

            it('multiple-rest-bars-add-nothing', () => {
                const rest = '<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>';
                const multipleRest = `<attributes><measure-style><multiple-rest>3</multiple-rest></measure-style></attributes>${rest}`;
                const parts = [
                    [
                        measure(0, 500),
                        measure(1, 300, multipleRest),
                        measure(2, 300, rest),
                        measure(3, 300, rest),
                        measure(4, 400)
                    ]
                ];
                const score = load(parts, '', page());
                expectSystems(score, [4, 1]);
            });

            it('timewise', () => {
                let xml = '<?xml version="1.0" encoding="UTF-8"?><score-timewise version="4.0">';
                xml += `<defaults>${page()}</defaults>`;
                xml += '<part-list><score-part id="P1"><part-name>P1</part-name></score-part></part-list>';
                const widths = [400, 400, 400];
                for (let i = 0; i < widths.length; i++) {
                    const attributes =
                        i === 0
                            ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
                            : '';
                    xml += `<measure number="${i + 1}" width="${widths[i]}"><part id="P1">${attributes}${wholeNote()}</part></measure>`;
                }
                xml += '</score-timewise>';
                const score = MusicXmlImporterTestHelper.prepareImporterWithBytes(
                    IOHelper.stringToBytes(xml)
                ).readScore();
                expectSystems(score, [2, 1]);
            });
        });

        describe('breaks', () => {
            it('page-breaks', () => {
                const parts = [
                    [measure(0, Number.NaN), measure(1, Number.NaN, `<print new-page="yes"/>${wholeNote()}`)]
                ];
                const score = load(parts, allBreaksHint);
                expectSystems(score, [1, 1]);
                expectLineBreaks(score, [1]);
            });

            it('breaks-of-any-part-on-all-tracks', () => {
                const score = load([unmeasured(6, []), unmeasured(6, [3])], allBreaksHint);
                expectSystems(score, [3, 3]);
                expectLineBreaks(score, [3]);
            });

            it('break-at-first-bar-ignored', () => {
                const score = load([unmeasured(4, [0, 2])], allBreaksHint);
                expectSystems(score, [2, 2]);
                expectLineBreaks(score, [2]);
            });

            it('new-system-no-not-read', () => {
                // a computed start may fall on a measure with new-system="no"
                const parts = [
                    [measure(0, 600), measure(1, 600, `<print new-system="no"/>${wholeNote()}`), measure(2, 300)]
                ];
                expectSystems(load(parts, '', page()), [1, 2]);
            });
        });

        describe('double-simile', () => {
            const simileStart =
                '<attributes><measure-style><measure-repeat type="start" slashes="2">2</measure-repeat></measure-style></attributes>';
            const simileStop = '<attributes><measure-style><measure-repeat type="stop"/></measure-style></attributes>';

            it('geometry-start-moves-back', () => {
                // bars 1 and 2 are a double simile, the start computed at bar 2 moves to bar 1
                const parts = [
                    [
                        measure(0, 400),
                        measure(1, 400, simileStart + wholeNote()),
                        measure(2, 400, wholeNote()),
                        measure(3, 400, simileStop + wholeNote())
                    ]
                ];
                const score = load(parts, '', page());
                expect(score.tracks[0].staves[0].bars[2].simileMark).toBe(SimileMark.SecondOfDouble);
                expectSystems(score, [1, 2, 1]);
            });

            it('geometry-merges-without-earlier-start', () => {
                const parts = [
                    [
                        measure(0, 600, simileStart + wholeNote()),
                        measure(1, 600),
                        measure(2, 300, simileStop + wholeNote())
                    ]
                ];
                expectSystems(load(parts, '', page()), [2, 1]);
            });

            it('default-split-start-moves-back', () => {
                const parts = [
                    [
                        measure(0, Number.NaN),
                        measure(1, Number.NaN, simileStart + wholeNote()),
                        measure(2, Number.NaN),
                        measure(3, Number.NaN, simileStop + wholeNote()),
                        measure(4, Number.NaN, newSystem() + wholeNote())
                    ]
                ];
                expectSystems(load(parts), [1, 3, 1]);
            });

            it('declared-start-not-moved', () => {
                // a forced break overrides the keep-together in the layout
                const parts = [
                    [
                        measure(0, Number.NaN),
                        measure(1, Number.NaN, simileStart + wholeNote()),
                        measure(2, Number.NaN, newSystem() + wholeNote()),
                        measure(3, Number.NaN, simileStop + wholeNote())
                    ]
                ];
                expectSystems(load(parts, allBreaksHint), [2, 2]);
            });
        });

        describe('bar-sizes', () => {
            it('content-width-relative-to-the-smallest', () => {
                // content widths 100, 90, 100 (the note at 150 lies outside its measure) and 100 (negative position);
                // the last system takes 300 of the 500 the first system ends at
                const parts = [
                    [
                        measure(0, 200, wholeNote(100)),
                        measure(1, 100, wholeNote(10)),
                        measure(2, 100, wholeNote(150)),
                        measure(3, 100, wholeNote(-5)),
                        measure(4, 300, newSystem() + wholeNote())
                    ]
                ];
                const score = load(parts, allBreaksHint, page());
                expectSystems(score, [4, 1]);
                expectScales(score, [100 / 90, 1, 100 / 90, 100 / 90, 0.6]);
            });

            it('measure-rests-do-not-mark-the-content-start', () => {
                const rest = '<note default-x="10"><rest measure="yes"/><duration>4</duration><voice>1</voice></note>';
                const parts = [
                    [measure(0, 200, rest), measure(1, 200, wholeNote(100)), measure(2, 300, newSystem() + wholeNote())]
                ];
                const score = load(parts, allBreaksHint, page());
                expectScales(score, [2, 1, 0.75]);
            });

            it('content-start-of-all-parts', () => {
                const first = [
                    measure(0, 200, wholeNote(100)),
                    measure(1, 200, wholeNote(100)),
                    measure(2, 300, newSystem() + wholeNote())
                ];
                const second = [
                    measure(0, 200, wholeNote(100)),
                    measure(1, 200, wholeNote(50)),
                    measure(2, 300, wholeNote())
                ];
                const score = load([first, second], allBreaksHint, page());
                expectScales(score, [1, 1.5, 0.75]);
            });

            it('widths-from-later-parts', () => {
                // the first part writes no widths, the second one all
                const first = unmeasured(3, [2]);
                const second = [measure(0, 200), measure(1, 400), measure(2, 300, newSystem() + wholeNote())];
                const score = load([first, second], allBreaksHint, page());
                expectSystems(score, [2, 1]);
                expectScales(score, [1, 2, 0.5]);
            });

            it('system-with-missing-width-keeps-scale-1', () => {
                const score = load([measures([200, Number.NaN, 400, 300], [2, 3])], allBreaksHint, page());
                // the first system has no right end, the second one ends at 400
                expectSystems(score, [2, 1, 1]);
                expectScales(score, [1, 1, 1, 0.75]);
            });

            it('last-system-with-missing-width-keeps-scale-1', () => {
                const score = load([measures([200, 400, 300, Number.NaN], [2])], allBreaksHint, page());
                expectScales(score, [1, 2, 1, 1]);
            });
        });

        describe('last-system', () => {
            it('short-takes-its-share', () => {
                // the system header of 100 tenths is no part of the share: 200 / (1000 - 100)
                const parts = [[measure(0, 1000), measure(1, 300, newSystem() + wholeNote(100))]];
                const score = load(parts, allBreaksHint, page());
                expectScales(score, [1, 200 / 900]);
            });

            it('full-is-stored-as-share-below-1', () => {
                const score = load([measures([1000, 600, 396.5], [1])], allBreaksHint, page());
                expectScales(score, [1, (fullShare * 600) / 996.5, (fullShare * 396.5) / 996.5]);
                expect(lastSystemScaleSum(score)).toBeCloseTo(fullShare, 12);
                expect(lastSystemScaleSum(score)).toBeLessThan(1 - 1e-6);
            });

            it('overfull-is-full', () => {
                const score = load([measures([1000, 700, 700], [1])], allBreaksHint, page());
                expect(lastSystemScaleSum(score)).toBeCloseTo(fullShare, 12);
            });

            it('single-system-against-the-page', () => {
                expect(lastSystemScaleSum(load([measures([200, 300], [])], allBreaksHint, page()))).toBeCloseTo(
                    0.5,
                    12
                );
            });

            it('reference-is-the-right-end-of-the-other-systems', () => {
                // every system ends at 950 of 1000: a last system ending there is full, a shorter one takes its share of 950
                expect(
                    lastSystemScaleSum(load([measures([950, 950, 950], [1, 2])], allBreaksHint, page()))
                ).toBeCloseTo(fullShare, 12);
                expect(
                    lastSystemScaleSum(load([measures([950, 950, 380], [1, 2])], allBreaksHint, page()))
                ).toBeCloseTo(0.4, 12);
            });

            it('reference-at-most-the-page', () => {
                // a system wider than the page does not widen the reference
                expect(lastSystemScaleSum(load([measures([1200, 500], [1])], allBreaksHint, page()))).toBeCloseTo(
                    0.5,
                    12
                );
            });

            it('reference-without-own-left-margin', () => {
                // the last system is indented by 200 and ends at the right end of the first one
                const parts = [
                    [
                        measure(0, 1000),
                        measure(1, 800, `<print new-system="yes">${systemLayout(200, 0)}</print>${wholeNote()}`)
                    ]
                ];
                expect(lastSystemScaleSum(load(parts, allBreaksHint, page()))).toBeCloseTo(fullShare, 12);
                const shortParts = [
                    [
                        measure(0, 1000),
                        measure(1, 400, `<print new-system="yes">${systemLayout(200, 0)}</print>${wholeNote()}`)
                    ]
                ];
                expect(lastSystemScaleSum(load(shortParts, allBreaksHint, page()))).toBeCloseTo(0.5, 12);
            });

            it('reference-against-defaults-right-margin', () => {
                // the defaults system margins narrow the page to 900
                const score = load([measures([450, 450], [])], allBreaksHint, page() + systemLayout(0, 100));
                expect(lastSystemScaleSum(score)).toBeCloseTo(fullShare, 12);
            });
        });

        describe('files', () => {
            it('musicxml-testsuite-undeclared-breaks', async () => {
                const score = await MusicXmlImporterTestHelper.loadFile(
                    'test-data/musicxml-testsuite/22a-Noteheads.xml'
                );
                expectSystems(score, [3, 3, 3, 3, 3, 3, 2, 2, 3, 3, 3, 2]);
                expectLineBreaks(score, [15, 22]);
                expectScales(score, ones(33));
            });

            it('samples', async () => {
                const telemann = await MusicXmlImporterTestHelper.loadFile('test-data/musicxml-samples/Telemann.xml');
                expectSystems(telemann, [12, 12, 11]);
                expectLineBreaks(telemann, [12, 24]);
                expect(lastSystemScaleSum(telemann)).toBeCloseTo(fullShare, 12);

                const dichterliebe = await MusicXmlImporterTestHelper.loadFile(
                    'test-data/musicxml-samples/Dichterliebe01.xml'
                );
                expectSystems(dichterliebe, [4, 4, 4, 4, 4, 3, 4]);
                expectLineBreaks(dichterliebe, [4, 8, 12, 16, 20, 23]);
                expect(lastSystemScaleSum(dichterliebe)).toBeCloseTo(fullShare, 12);
            });

            it('musescore4', async () => {
                const pitches = await MusicXmlImporterTestHelper.loadFile(
                    'test-data/musicxml-musescore4/01a-Pitches-Pitches.musicxml'
                );
                expectSystems(pitches, [5, 6, 6, 6, 5]);
                expectLineBreaks(pitches, [5, 11, 17, 23]);
                expect(lastSystemScaleSum(pitches)).toBeCloseTo(fullShare, 12);

                const rhythm = await MusicXmlImporterTestHelper.loadFile(
                    'test-data/musicxml-musescore4/03d-Rhythm-DottedDurations-Factors.musicxml'
                );
                expectSystems(rhythm, [8, 8, 1]);
                expectLineBreaks(rhythm, [8, 16]);
                expect(lastSystemScaleSum(rhythm)).toBeCloseTo(0.08269574115411236, 9);

                const keys = await MusicXmlImporterTestHelper.loadFile(
                    'test-data/musicxml-musescore4/13a-KeySignatures.musicxml'
                );
                expectSystems(keys, [9, 8, 10, 8, 10, 1]);
                expectLineBreaks(keys, [9, 17, 27, 35, 45]);
                expect(lastSystemScaleSum(keys)).toBeCloseTo(0.06915618777985114, 9);
            });

            it('deterministic', async () => {
                const file = 'test-data/musicxml-musescore4/13a-KeySignatures.musicxml';
                const first = await MusicXmlImporterTestHelper.loadFile(file);
                const second = await MusicXmlImporterTestHelper.loadFile(file);
                expect(second.systemsLayout).toEqual(first.systemsLayout);
                expect(second.masterBars.map(m => m.displayScale)).toEqual(first.masterBars.map(m => m.displayScale));
            });

            it('all-files', async () => {
                // the systems cover every bar, normal systems are scaled relative to their smallest bar and only a last
                // system sums up to less than 1
                const directories = [
                    'test-data/musicxml-testsuite',
                    'test-data/musicxml-samples',
                    'test-data/musicxml3',
                    'test-data/musicxml4',
                    'test-data/musicxml-musescore4'
                ];
                let count = 0;
                let written = 0;
                for (const directory of directories) {
                    for (const name of await TestPlatform.listDirectory(directory)) {
                        if (!name.endsWith('.xml') && !name.endsWith('.musicxml') && !name.endsWith('.mxl')) {
                            continue;
                        }
                        const score = await MusicXmlImporterTestHelper.loadFile(`${directory}/${name}`);
                        count++;
                        expect(score.defaultSystemsLayout, name).toBe(3);
                        if (score.systemsLayout.length === 0) {
                            continue;
                        }
                        written++;
                        let start = 0;
                        for (let s = 0; s < score.systemsLayout.length; s++) {
                            const bars = score.systemsLayout[s];
                            expect(bars, name).toBeGreaterThan(0);
                            let smallest = Number.MAX_VALUE;
                            let sum = 0;
                            for (let i = start; i < start + bars; i++) {
                                smallest = Math.min(smallest, score.masterBars[i].displayScale);
                                sum += score.masterBars[i].displayScale;
                            }
                            if (s + 1 < score.systemsLayout.length) {
                                expect(smallest, name).toBe(1);
                            } else if (smallest !== 1) {
                                expect(sum, name).toBeLessThan(1);
                            }
                            start += bars;
                        }
                        expect(start, name).toBe(score.masterBars.length);
                    }
                }
                expect(count).toBeGreaterThan(200);
                expect(written).toBeGreaterThan(40);
            });
        });
    });
});

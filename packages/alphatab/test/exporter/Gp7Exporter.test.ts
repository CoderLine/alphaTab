import { AlphaTexExporter } from '@coderline/alphatab/exporter/AlphaTexExporter';
import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { Gp7ExporterSettings } from '@coderline/alphatab/exporter/Gp7ExporterSettings';
import {
    GpifInstrumentArticulation,
    GpifInstrumentElement,
    GpifInstrumentSet
} from '@coderline/alphatab/exporter/GpifSoundMapper';
import { Gp7To8Importer } from '@coderline/alphatab/importer/Gp7To8Importer';
import { GpifParser } from '@coderline/alphatab/importer/GpifParser';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { AutomationType, type FlatSyncPoint } from '@coderline/alphatab/model/Automation';
import { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import { BarLineStyle } from '@coderline/alphatab/model/Bar';
import { Beat } from '@coderline/alphatab/model/Beat';
import type { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendType } from '@coderline/alphatab/model/BendType';
import { Color } from '@coderline/alphatab/model/Color';
import { Duration } from '@coderline/alphatab/model/Duration';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { InstrumentArticulation, TechniqueSymbolPlacement } from '@coderline/alphatab/model/InstrumentArticulation';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { Note } from '@coderline/alphatab/model/Note';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import type { Score } from '@coderline/alphatab/model/Score';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { Settings } from '@coderline/alphatab/Settings';
import { XmlDocument } from '@coderline/alphatab/xml/XmlDocument';
import type { XmlNode } from '@coderline/alphatab/xml/XmlNode';
import { ZipReader } from '@coderline/alphatab/zip/ZipReader';
import { FlatMidiEventGenerator, FlatNoteEvent } from 'test/audio/FlatMidiEventGenerator';
import { GpImporterTestHelper } from 'test/importer/GpImporterTestHelper';
import { ComparisonHelpers } from 'test/model/ComparisonHelpers';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

describe('Gp7ExporterTest', () => {
    it('writes the backing track panel preference only when audio is embedded', () => {
        const score = ScoreLoader.loadAlphaTex('3.3.4');
        const settings = new Settings();
        const exporterSettings = new Gp7ExporterSettings();
        exporterSettings.showBackingTrackPanel = true;
        const preferencesPath = 'Content/Preferences.json';
        const audioPath = 'Content/Assets/backing-track';
        const readEntries = (exporter: Gp7Exporter) => {
            const bytes = exporter.export(score, settings);
            return new ZipReader(ByteBuffer.fromBuffer(bytes), settings.importer.maxDecodingBufferSize).read();
        };

        score.backingTrack = new BackingTrack();
        const withoutAudio = readEntries(new Gp7Exporter(exporterSettings));
        expect(withoutAudio.some(entry => entry.fullName === preferencesPath)).toBe(false);

        const audio = new Uint8Array([1, 2, 3, 4]);
        score.backingTrack.rawAudioFile = audio;
        const byDefault = readEntries(new Gp7Exporter());
        const hidden = byDefault.find(entry => entry.fullName === preferencesPath);
        expect(hidden).toBeDefined();
        expect(IOHelper.toString(hidden!.data, 'utf-8')).toBe('{"view":{"backingTrackVisible":false}}');
        expect(byDefault.find(entry => entry.fullName === audioPath)!.data).toEqual(audio);

        const optedInExporter = new Gp7Exporter(exporterSettings);
        expect(optedInExporter.exporterSettings).toBe(exporterSettings);
        const optedIn = readEntries(optedInExporter);
        const preferences = optedIn.find(entry => entry.fullName === preferencesPath);
        expect(preferences).toBeDefined();
        expect(IOHelper.toString(preferences!.data, 'utf-8')).toBe('{"view":{"backingTrackVisible":true}}');
        expect(optedIn.find(entry => entry.fullName === audioPath)!.data).toEqual(audio);
    });

    /*@target web*/
    it('backing-track-panel-from-json-settings', () => {
        expect(new Gp7Exporter().exporterSettings.showBackingTrackPanel).toBe(false);
        expect(new Gp7Exporter({ showBackingTrackPanel: true }).exporterSettings.showBackingTrackPanel).toBe(true);
    });

    it('keeps-backing-track-original-file-path', async () => {
        const expected = (await loadScore('guitarpro8/canon-audio-track.gp'))!;
        expect(expected.backingTrack!.originalFilePath).toBe(
            'C:/Users/Daniel/Downloads/Canon Rock (JerryC) - The Original/Canon Rock (JerryC) - The Original (128kbit_AAC).ogg'
        );

        const actual = ScoreLoader.loadScoreFromBytes(exportGp7(expected));
        expect(actual.backingTrack!.originalFilePath).toBe(expected.backingTrack!.originalFilePath);
        expect(actual.backingTrack!.rawAudioFile).toEqual(expected.backingTrack!.rawAudioFile);
    });

    it('double-bar-lines-of-musicxml', () => {
        // bar 1: double in both parts, bar 2: only in the first part
        const doubleBar = '<barline location="right"><bar-style>light-light</bar-style></barline>';
        const note =
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>';
        const musicXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Violin</part-name></score-part>
    <score-part id="P2"><part-name>Viola</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1"><attributes><divisions>1</divisions></attributes>${note}${doubleBar}</measure>
    <measure number="2">${note}${doubleBar}</measure>
    <measure number="3">${note}</measure>
  </part>
  <part id="P2">
    <measure number="1"><attributes><divisions>1</divisions></attributes>${note}${doubleBar}</measure>
    <measure number="2">${note}</measure>
    <measure number="3">${note}</measure>
  </part>
</score-partwise>`;
        const score = ScoreLoader.loadScoreFromBytes(
            exportGp7(ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(musicXml)))
        );
        for (const track of score.tracks) {
            expect(track.staves[0].bars.map(b => b.getActualBarLineRight())).toEqual([
                BarLineStyle.LightLight,
                BarLineStyle.Regular,
                BarLineStyle.LightHeavy
            ]);
        }
    });

    it('writes-sync-points-of-bar-passes-that-never-play', () => {
        const score = ScoreLoader.loadAlphaTex('\\tempo 90 . C4.4*4 | \\tempo 120 C4.4*4 | C4.4*4');
        // the score has no repeats: the second pass of bar 1 never plays
        const points: FlatSyncPoint[] = [
            { barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 0 },
            { barIndex: 1, barPosition: 0, barOccurence: 0, millisecondOffset: 3000 },
            { barIndex: 1, barPosition: 0.5, barOccurence: 1, millisecondOffset: 6000 }
        ];
        score.applyFlatSyncPoints(points);

        const actual = ScoreLoader.loadScoreFromBytes(exportGp7(score)).exportFlatSyncPoints();
        expect(actual.length).toBe(points.length);
        for (let i = 0; i < points.length; i++) {
            expect(actual[i].barIndex).toBe(points[i].barIndex);
            expect(actual[i].barPosition).toBe(points[i].barPosition);
            expect(actual[i].barOccurence).toBe(points[i].barOccurence);
            expect(actual[i].millisecondOffset).toBeCloseTo(points[i].millisecondOffset, 6);
        }
    });

    async function loadScore(name: string): Promise<Score | null> {
        try {
            const data = await TestPlatform.loadFile(`test-data/${name}`);
            return ScoreLoader.loadScoreFromBytes(data);
        } catch {
            return null;
        }
    }

    function prepareImporterWithBytes(buffer: Uint8Array): Gp7To8Importer {
        const readerBase: Gp7To8Importer = new Gp7To8Importer();
        readerBase.init(ByteBuffer.fromBuffer(buffer), new Settings());
        return readerBase;
    }

    function exportGp7(score: Score): Uint8Array {
        return new Gp7Exporter().export(score, null);
    }

    async function testRoundTripEqual(name: string, ignoreKeys: string[] | null): Promise<void> {
        const expected = await loadScore(name);
        if (!expected) {
            return;
        }

        const fileName = name.substr(name.lastIndexOf('/') + 1);
        const exported = exportGp7(expected);
        const actual = prepareImporterWithBytes(exported).readScore();

        ComparisonHelpers.simplifyAccidentalModes(expected);
        ComparisonHelpers.simplifyAccidentalModes(actual);
        ComparisonHelpers.removeRedundantPitches(expected);
        ComparisonHelpers.removeRedundantPitches(actual);
        const expectedJson = JsonConverter.scoreToJsObject(expected);
        const actualJson = JsonConverter.scoreToJsObject(actual);

        ComparisonHelpers.expectJsonEqual(expectedJson, actualJson, `<${fileName}>`, ignoreKeys);
    }

    // other formats (e.g. MusicXML) have too many differences to the Guitar Pro data model for a full roundtrip
    const roundTripExtensions = ['.gp3', '.gp4', '.gp5', '.gpx', '.gp'];

    async function testRoundTripFolderEqual(name: string, ignoreKeys: string[] | null = null): Promise<void> {
        const files: string[] = await TestPlatform.listDirectory(`test-data/${name}`);
        for (const file of files) {
            if (roundTripExtensions.some(e => file.endsWith(e))) {
                await testRoundTripEqual(`${name}/${file}`, ignoreKeys);
            }
        }
    }

    it('preserves independent note playback through Guitar Pro and alphaTex round trips', () => {
        const original = ScoreLoader.loadAlphaTex(
            ':4 0.6 (1.6{playbackVelocity 80 playbackVelocityGain -6 playbackStartOffset 24 playbackEndOffset 24 durationPercent 0.75} 0.5{playbackVelocity 67}) ' +
                '3.6{playbackVelocity 80 playbackVelocityGain 2.75 playbackStartOffset -24 playbackEndOffset -24 durationPercent 1.5} r'
        );
        const expected: number[][] = [
            [40, 0, 960, 95],
            [41, 984, 720, 56],
            [45, 960, 960, 67],
            [43, 1896, 1440, 93]
        ];
        const imported = prepareImporterWithBytes(exportGp7(original)).readScore();
        const fromGuitarPro = prepareImporterWithBytes(exportGp7(imported)).readScore();
        const roundTripped = ScoreLoader.loadAlphaTex(new AlphaTexExporter().exportToString(fromGuitarPro));
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(roundTripped, null, handler).generate();
        const actual: number[][] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent) {
                actual.push([event.key, event.tick, event.length, event.velocity]);
            }
        }
        expect(actual).toEqual(expected);
        expect(roundTripped.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].playbackVelocityGain).toBe(2.75);
    });

    it('preserves silent notes through Guitar Pro round trips', () => {
        const original = ScoreLoader.loadAlphaTex(':4 (0.6{playbackVelocity 0} 2.5) 3.6{playbackVelocity 0} r');
        const roundTripped = prepareImporterWithBytes(exportGp7(original)).readScore();
        const beats = roundTripped.tracks[0].staves[0].bars[0].voices[0].beats;
        expect(beats[0].notes.map(n => n.playbackVelocity)).toEqual([0, null]);
        expect(beats[1].notes[0].playbackVelocity).toBe(0);
    });

    // Note: we just test all our importer and visual tests to cover all features

    it('importer', async () => {
        await testRoundTripFolderEqual('guitarpro7');
    });

    it('visual-effects-and-annotations', async () => {
        await testRoundTripFolderEqual('visual-tests/effects-and-annotations');
    });

    it('visual-general', async () => {
        await testRoundTripFolderEqual('visual-tests/general');
    });

    it('visual-guitar-tabs', async () => {
        await testRoundTripFolderEqual('visual-tests/guitar-tabs');
    });

    it('visual-layout', async () => {
        await testRoundTripFolderEqual('visual-tests/layout');
    });

    it('visual-music-notation', async () => {
        await testRoundTripFolderEqual('visual-tests/music-notation');
    });

    it('visual-notation-legend', async () => {
        await testRoundTripFolderEqual('visual-tests/notation-legend');
    });

    it('visual-special-notes', async () => {
        await testRoundTripFolderEqual('visual-tests/special-notes');
    });

    it('visual-special-tracks', async () => {
        await testRoundTripFolderEqual('visual-tests/special-tracks');
    });

    it('gp5-to-gp7', async () => {
        await testRoundTripEqual('conversion/full-song.gp5', [
            'percussionarticulations', // gets added
            'automations' // volume automations are not yet supported in gpif
        ]);
    });

    it('gp6-to-gp7', async () => {
        await testRoundTripEqual('conversion/full-song.gpx', [
            'percussionarticulations', // gets added
            'percussionarticulation' // gets added
        ]);
    });

    it('alphatex-to-gp7', () => {
        const tex = `\\title "Canon Rock"
        \\subtitle "JerryC"
        \\tempo 90
        .
        :2 19.2{v f} 17.2{v f} |
        15.2{v f} 14.2{v f}|
        12.2{v f} 10.2{v f}|
        12.2{v f} 14.2{v f}.4 :8 15.2 17.2 |
        14.1.2 :8 17.2 15.1 14.1{h} 17.2 |
        15.2{v d}.4 :16 17.2{h} 15.2 :8 14.2 14.1 17.1{b(0 4 4 0)}.4 |
        15.1.8 :16 14.1{tu 3} 15.1{tu 3} 14.1{tu 3} :8 17.2 15.1 14.1 :16 12.1{tu 3} 14.1{tu 3} 12.1{tu 3} :8 15.2 14.2 |
        12.2 14.3 12.3 15.2 :32 14.2{h} 15.2{h} 14.2{h} 15.2{h}14.2{h} 15.2{h}14.2{h} 15.2{h}14.2{h} 15.2{h}14.2{h} 15.2{h}14.2{h} 15.2{h}14.2{h} 15.2{h}
        `;

        const expected = ScoreLoader.loadAlphaTex(tex);
        const exported = exportGp7(expected);

        const actual = prepareImporterWithBytes(exported).readScore();

        ComparisonHelpers.simplifyAccidentalModes(expected);
        ComparisonHelpers.simplifyAccidentalModes(actual);
        const expectedJson = JsonConverter.scoreToJsObject(expected);
        const actualJson = JsonConverter.scoreToJsObject(actual);

        ComparisonHelpers.expectJsonEqual(expectedJson, actualJson, '<alphatex>', ['showdynamics']);
    });

    it('score-systems-layout-as-text', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\defaultSystemsLayout 2
            \\systemsLayout 1 3 2
            \\track "Bass" 3.4.2 5.4.2 | 0.3.1 | 2.3.1 | 3.3.1 | 5.3.1 | 0.2.1
        `);

        const gpif = new XmlDocument();
        gpif.parse(GpImporterTestHelper.extractGpif(exportGp7(score)));
        const scoreNode = gpif.firstElement!.findChildElement('Score')!;

        // Guitar Pro reads the layout only from plain text content
        const defaultLayout = scoreNode.findChildElement('ScoreSystemsDefaultLayout')!;
        expect(defaultLayout.isCData).toBe(false);
        expect(defaultLayout.innerText).toBe('2');

        const layout = scoreNode.findChildElement('ScoreSystemsLayout')!;
        expect(layout.isCData).toBe(false);
        expect(layout.innerText).toBe('1 3 2');

        expect(scoreNode.findChildElement('MultiVoice')!.innerText).toBe('1>');
    });

    it('barre-fingers-by-fret', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\chord {firstfret 9 barre (9 10)} ("X" 9 9 9 10 10 9)
            3.3 { ch "X" }
        `);

        const gpif = new XmlDocument();
        gpif.parse(GpImporterTestHelper.extractGpif(exportGp7(score)));
        const fingering = gpif.getElementsByTagName('Fingering', true)[0];
        const positions = fingering
            .getElementsByTagName('Position')
            .map(p => `${p.getAttribute('fret')}:${p.getAttribute('finger')}`);

        // the lower fret gets the index finger
        expect(positions.join(' ')).toBe('1:Index 1:Index 1:Index 1:Index 2:Middle 2:Middle');
    });

    it('beat-timer-as-integer', () => {
        const score = ScoreLoader.loadAlphaTex(`
            C4.4 { timer } C4.4 { timer }
        `);
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        beats[0].timer = 1621.4;
        beats[1].timer = 3243.6;

        const gpif = GpImporterTestHelper.extractGpif(exportGp7(score));

        expect(gpif).toContain('<Timer>1621</Timer>');
        expect(gpif).toContain('<Timer>3244</Timer>');
    });

    it('alphatex-drums-to-gp7', () => {
        const tex = `\\track "Drums" { instrument percussion }
        \\clef neutral
        \\articulation defaults
        \\articulation Kick 36
        \\articulation Unused 46
        Kick.4 "Hi-Hat (closed)".4 Kick.4 "Hi-Hat (closed)".4
        `;

        const expected = ScoreLoader.loadAlphaTex(tex);
        const exported = exportGp7(expected);

        const actual = prepareImporterWithBytes(exported).readScore();

        ComparisonHelpers.simplifyAccidentalModes(expected);
        ComparisonHelpers.simplifyAccidentalModes(actual);
        const expectedJson = JsonConverter.scoreToJsObject(expected);
        const actualJson = JsonConverter.scoreToJsObject(actual);

        ComparisonHelpers.expectJsonEqual(expectedJson, actualJson, '<alphatex>', ['showdynamics']);

        expect(actual.tracks[0].percussionArticulations.length).toBe(2);
        expect(actual.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].percussionArticulation).toBe(0);
        expect(actual.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].percussionArticulation).toBe(1);
        expect(actual.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].percussionArticulation).toBe(0);
        expect(actual.tracks[0].staves[0].bars[0].voices[0].beats[3].notes[0].percussionArticulation).toBe(1);
    });

    describe('sounds', () => {
        /**
         * The sound automations of a track as [bar, position, program, bank], resolved through its sounds.
         */
        function soundChanges(gpif: XmlDocument, trackIndex: number): number[][] {
            const track = gpif.firstElement!.findChildElement('Tracks')!.childElements()[trackIndex];
            const sounds = new Map<string, number[]>();
            for (const sound of track.findChildElement('Sounds')!.childElements()) {
                const midi = sound.findChildElement('MIDI')!;
                const key = `${sound.findChildElement('Path')!.innerText};${sound.findChildElement('Name')!.innerText};${sound.findChildElement('Role')!.innerText}`;
                sounds.set(key, [
                    Number.parseInt(midi.findChildElement('Program')!.innerText, 10),
                    Number.parseInt(midi.findChildElement('MSB')!.innerText, 10) * 128 +
                        Number.parseInt(midi.findChildElement('LSB')!.innerText, 10)
                ]);
            }
            const changes: number[][] = [];
            for (const automation of track.findChildElement('Automations')!.childElements()) {
                if (automation.findChildElement('Type')!.innerText !== 'Sound') {
                    continue;
                }
                const sound = sounds.get(automation.findChildElement('Value')!.innerText)!;
                changes.push([
                    Number.parseInt(automation.findChildElement('Bar')!.innerText, 10),
                    Number.parseFloat(automation.findChildElement('Position')!.innerText),
                    sound[0],
                    sound[1]
                ]);
            }
            return changes;
        }

        function firstSoundProgram(gpif: XmlDocument, trackIndex: number): number {
            const track = gpif.firstElement!.findChildElement('Tracks')!.childElements()[trackIndex];
            const sound = track.findChildElement('Sounds')!.childElements()[0];
            return Number.parseInt(sound.findChildElement('MIDI')!.findChildElement('Program')!.innerText, 10);
        }

        async function gpifOfFile(name: string): Promise<XmlDocument> {
            const doc = new XmlDocument();
            doc.parse(GpImporterTestHelper.extractGpif(await TestPlatform.loadFile(`test-data/${name}`)));
            return doc;
        }

        async function expectSameSoundChanges(name: string, expected: number[][]): Promise<void> {
            expect(soundChanges(await gpifOfFile(name), 0)).toEqual(expected);
            const score = (await loadScore(name))!;
            const exported = readGpif(exportGp7(score));
            expect(soundChanges(exported, 0)).toEqual(expected);
            // the first sound is the starting sound
            expect(firstSoundProgram(exported, 0)).toBe(expected[0][2]);
            const reimported = ScoreLoader.loadScoreFromBytes(exportGp7(score));
            expect(soundChanges(readGpif(exportGp7(reimported)), 0)).toEqual(expected);
        }

        it('change-during-the-last-beat-of-a-bar-starts-with-the-next-bar', () => {
            const gpif = readGpif(exportGp7(ScoreLoader.loadAlphaTex('3.3.2 3.3.2 {instrument 30} | 3.3.1')));
            const track = gpif.findChildElement('GPIF')!.findChildElement('Tracks')!.firstElement!;
            for (const automation of track.findChildElement('Automations')!.childElements()) {
                const position = automation.findChildElement('Position')!;
                if (position.innerText === '2') {
                    position.innerText = '3';
                }
            }
            const parser = new GpifParser();
            parser.parseXml(gpif.toFormattedString('', true), new Settings());
            const bars = parser.score.tracks[0].staves[0].bars;
            expect(bars[0].voices[0].beats[1].getAutomation(AutomationType.Instrument)).toBe(null);
            expect(bars[1].voices[0].beats[0].getAutomation(AutomationType.Instrument)!.value).toBe(30);
        });

        it('starting-sound-not-first', async () => {
            await expectSameSoundChanges('guitarpro8/sound-start-not-first.gp', [
                [0, 0, 25, 0],
                [2, 0, 30, 0]
            ]);
        });

        it('bank-change-in-bar', async () => {
            await expectSameSoundChanges('guitarpro8/sound-bank-change-in-bar.gp', [
                [0, 0, 25, 0],
                [0, 1, 25, 256]
            ]);
            const exported = readGpif(exportGp7((await loadScore('guitarpro8/sound-bank-change-in-bar.gp'))!));
            const names = exported
                .firstElement!.findChildElement('Tracks')!
                .childElements()[0]
                .findChildElement('Sounds')!
                .childElements()
                .map(sound => sound.findChildElement('Name')!.innerText);
            expect(names).toEqual(['acousticguitarsteel', 'acousticguitarsteel(1)']);
        });

        it('positions-in-bar', async () => {
            // a change on a grace note before the beat sits 1/32 quarter before the beat
            await expectSameSoundChanges('guitarpro8/sound-change-positions.gp', [
                [0, 0, 25, 0],
                [1, 2, 0, 0],
                [2, 2, 25, 0],
                [3, 1.5, 0, 0],
                [4, 1.5, 25, 0],
                [5, 0.5, 0, 0],
                [6, 1, 25, 0],
                [7, 0.96875, 0, 0]
            ]);
        });

        it('positions-in-grace-groups', async () => {
            // the grace notes of a group share the 15 ticks (of 480 per quarter) before their beat
            const inTicks = (changes: number[][]): number[][] => {
                const result: number[][] = [];
                for (const c of changes) {
                    result.push([c[0], Math.round(c[1] * 480), c[2], c[3]]);
                }
                return result;
            };
            const expected = [
                [0, 0, 25, 0],
                [0, 465, 0, 0],
                [1, 472, 25, 0],
                [2, 470, 0, 0]
            ];
            expect(inTicks(soundChanges(await gpifOfFile('guitarpro8/sound-grace-group.gp'), 0))).toEqual(expected);
            const score = (await loadScore('guitarpro8/sound-grace-group.gp'))!;
            expect(inTicks(soundChanges(readGpif(exportGp7(score)), 0))).toEqual(expected);
        });

        it('gp5-first-beat-instrument', async () => {
            // Guitar Pro plays a first-beat change from the start, its own conversion names it at bar 1
            const expected = [[0, 0, 30, 0]];
            expect(soundChanges(await gpifOfFile('guitarpro8/first-beat-instrument-from-gp5.gp'), 0)).toEqual(expected);
            const score = (await loadScore('guitarpro5/first-beat-instrument.gp5'))!;
            expect(score.tracks[0].playbackInfo.program).toBe(30);
            expect(soundChanges(readGpif(exportGp7(score)), 0)).toEqual(expected);
        });

        it('musicxml-sound-changes', () => {
            const musicXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1">
      <part-name>Guitar</part-name>
      <score-instrument id="P1-I1"><instrument-name>Guitar</instrument-name></score-instrument>
      <midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>26</midi-program></midi-instrument>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <sound><midi-instrument id="P1-I1"><midi-program>31</midi-program></midi-instrument></sound>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
      <sound><midi-instrument id="P1-I1"><midi-bank>3</midi-bank></midi-instrument></sound>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>
    </measure>
    <measure number="2">
      <sound><midi-instrument id="P1-I1"><midi-program>26</midi-program></midi-instrument></sound>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;
            const score = ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(musicXml));
            // a sound on the first beat is the sound the part starts with
            expect(score.tracks[0].playbackInfo.program).toBe(30);
            const exported = readGpif(exportGp7(score));
            expect(soundChanges(exported, 0)).toEqual([
                [0, 0, 30, 0],
                [0, 2, 30, 2],
                [1, 0, 25, 2]
            ]);
            expect(firstSoundProgram(exported, 0)).toBe(30);
        });

        it('bank-changes-back', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\track { instrument acousticguitarsteel }
                :4 c4 c4 {bank 256} c4 {instrument distortionguitar} c4 | c4 {bank 0} c4 c4 {instrument acousticguitarsteel} c4
            `);
            const expected = [
                [0, 0, 25, 0],
                [0, 1, 25, 256],
                [0, 2, 30, 256],
                [1, 0, 30, 0],
                [1, 2, 25, 0]
            ];
            expect(soundChanges(readGpif(exportGp7(score)), 0)).toEqual(expected);

            // the bank is a change where it differs from the one in effect
            const reimported = ScoreLoader.loadScoreFromBytes(exportGp7(score));
            const changes = reimported.tracks[0].staves[0].bars.map(b =>
                b.voices[0].beats.map(beat => beat.automations.map(a => [a.type as number, a.value] as number[]))
            );
            expect(changes).toEqual([
                [
                    [],
                    [
                        [AutomationType.Bank, 256],
                        [AutomationType.Instrument, 25]
                    ],
                    [[AutomationType.Instrument, 30]],
                    []
                ],
                [
                    [
                        [AutomationType.Bank, 0],
                        [AutomationType.Instrument, 30]
                    ],
                    [],
                    [[AutomationType.Instrument, 25]],
                    []
                ]
            ]);
            expect(soundChanges(readGpif(exportGp7(reimported)), 0)).toEqual(expected);
        });

        it('sound-xml-as-guitar-pro-reads-it', () => {
            // checked with Guitar Pro 8.1.5: it reads names and automation values only from CDATA, path and role
            // only from text, and replaces a path it does not know by the path of the program, without an RSE
            // patch also on drum tracks
            const score = ScoreLoader.loadAlphaTex(`
                \\track { instrument distortionguitar }
                c4.4 c4 c4 {instrument acousticguitarnylon} c4
                \\track { instrument percussion }
                \\instrument percussion
                \\articulation defaults
                SnareHit.4 SnareHit SnareHit SnareHit
            `);
            const tracks = readGpif(exportGp7(score)).firstElement!.findChildElement('Tracks')!.childElements();
            const sound = (track: number, index: number) =>
                tracks[track].findChildElement('Sounds')!.childElements()[index];
            const guitar = sound(0, 0);
            expect(guitar.findChildElement('Name')!.isCData).toBe(true);
            expect(guitar.findChildElement('Label')!.isCData).toBe(true);
            expect(guitar.findChildElement('Path')!.isCData).toBe(false);
            expect(guitar.findChildElement('Role')!.isCData).toBe(false);
            expect(guitar.findChildElement('Path')!.innerText).toBe('Stringed/Electric Guitars/Distortion Guitar');
            expect(sound(0, 1).findChildElement('Path')!.innerText).toBe('Stringed/Acoustic Guitars/Nylon Guitar');
            for (const automation of tracks[0].findChildElement('Automations')!.childElements()) {
                expect(automation.findChildElement('Value')!.isCData).toBe(true);
            }

            const drums = sound(1, 0);
            expect(drums.findChildElement('Path')!.innerText).toBe('Drums/Drums/Drumkit');
            expect(drums.findChildElement('RSE')!.findChildElement('SoundbankPatch')!.innerText).toBe('Drumkit-Master');
        });

        it('alphatex-change-on-another-staff', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\track { instrument acousticguitarsteel }
                \\staff c4.1 | c4.1
                \\staff c4.2 c4 {instrument distortionguitar} | c4.1
            `);
            expect(soundChanges(readGpif(exportGp7(score)), 0)).toEqual([
                [0, 0, 25, 0],
                [0, 2, 30, 0]
            ]);
        });
    });

    describe('drum-sounds', () => {
        // a drum track without own articulations and a note for every number
        function drumTex(numbers: number[]): string {
            let tex = '\\track { instrument percussion } \\staff { score } \\instrument percussion ';
            for (let i = 0; i < numbers.length; i++) {
                tex += i > 0 && i % 4 === 0 ? '| 38 ' : '38 ';
            }
            return tex;
        }

        function drumNotes(score: Score, trackIndex: number): Note[] {
            const notes: Note[] = [];
            for (const bar of score.tracks[trackIndex].staves[0].bars) {
                for (const beat of bar.voices[0].beats) {
                    for (const note of beat.notes) {
                        notes.push(note);
                    }
                }
            }
            return notes;
        }

        function setNumbers(score: Score, trackIndex: number, numbers: number[]): void {
            const notes = drumNotes(score, trackIndex);
            expect(notes.length).toBe(numbers.length);
            for (let i = 0; i < numbers.length; i++) {
                notes[i].percussionArticulation = numbers[i];
            }
        }

        function buildDrums(numbers: number[]): Score {
            const score = ScoreLoader.loadAlphaTex(drumTex(numbers));
            score.tracks[0].percussionArticulations = [];
            setNumbers(score, 0, numbers);
            return score;
        }

        function sounds(score: Score, trackIndex: number): string[] {
            return drumNotes(score, trackIndex).map(n => {
                const articulation = n.getPercussionArticulation()!;
                return `${articulation.uniqueId} ${articulation.name} ${articulation.outputMidiNumber}`;
            });
        }

        function writtenNumbers(score: Score): string[] {
            const gpif = new XmlDocument();
            gpif.parse(GpImporterTestHelper.extractGpif(exportGp7(score)));
            return Array.from(gpif.firstElement!.findChildElement('Notes')!.childElements()).map(
                n => n.findChildElement('InstrumentArticulation')!.innerText
            );
        }

        it('ids-without-own-list', () => {
            const ids = Array.from(PercussionMapper.instrumentArticulations.values()).map(a => a.id);
            expect(ids.length).toBe(95);
            const score = buildDrums(ids);
            const expected = sounds(score, 0);
            // the kit has two sounds with the id 83, notes use the second one
            expect(expected[ids.indexOf(83)]).toBe('Tinkle Bell.83 Tinkle Bell (hit) 53');

            const actual = ScoreLoader.loadScoreFromBytes(exportGp7(score));
            expect(sounds(actual, 0)).toEqual(expected);
            expect(actual.tracks[0].percussionArticulations.length).toBe(95);
            expect(score.tracks[0].percussionArticulations.length).toBe(0);
        });

        it('numbers-without-sound-are-kept', () => {
            // no ids of the default kit; Guitar Pro reads them as positions in the exported kit
            expect(writtenNumbers(buildDrums([0, 3, 8, 28, 90]))).toEqual(['0', '3', '8', '28', '90']);
            expect(writtenNumbers(buildDrums([Number.NaN, -1]))).toEqual(['0', '0']);
        });

        it('own-list', () => {
            const score = ScoreLoader.loadAlphaTex(drumTex([0, 0, 0, 0, 0, 0]));
            const track = score.tracks[0];
            track.percussionArticulations = [];
            for (const id of [42, 36]) {
                track.getOrRegisterPercussionArticulation(PercussionMapper.getArticulationById(id)!);
            }
            track.percussionArticulations[1].name = 'My Kick';
            // positions, an id of a listed sound and ids of sounds outside of the list
            setNumbers(score, 0, [0, 1, 42, 38, 91, 38]);
            const expected = sounds(score, 0);

            expect(writtenNumbers(score)).toEqual(['0', '1', '0', '2', '3', '2']);
            const actual = ScoreLoader.loadScoreFromBytes(exportGp7(score));
            expect(sounds(actual, 0)).toEqual(expected);
            expect(actual.tracks[0].percussionArticulations.map(a => a.name)).toEqual([
                'Hi-Hat (closed)',
                'My Kick',
                'Snare (hit)',
                'Snare (rim shot)'
            ]);
            expect(track.percussionArticulations.length).toBe(2);
        });

        it('registered-default-kit', () => {
            const positions: number[] = [];
            for (let i = 0; i < 95; i++) {
                positions.push(i);
            }
            const score = buildDrums(positions);
            score.tracks[0].registerDefaultPercussionArticulations();
            const expected = sounds(score, 0);
            expect(expected[8]).toBe('Kick Drum.36 Kick (hit) 36');

            const actual = ScoreLoader.loadScoreFromBytes(exportGp7(score));
            expect(sounds(actual, 0)).toEqual(expected);
            // the same list as exported for a track without own articulations
            const withoutList = ScoreLoader.loadScoreFromBytes(exportGp7(buildDrums([36])));
            expect(withoutList.tracks[0].percussionArticulations.map(a => a.uniqueId)).toEqual(
                score.tracks[0].percussionArticulations.map(a => a.uniqueId)
            );

            const copy = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score));
            expect(sounds(copy, 0)).toEqual(expected);

            // alphaTex has no display names
            const texCopy = ScoreLoader.loadAlphaTex(new AlphaTexExporter().exportToString(score));
            expect(drumNotes(texCopy, 0).map(n => n.getPercussionArticulation()!.uniqueId)).toEqual(
                score.tracks[0].percussionArticulations.map(a => a.uniqueId)
            );
        });

        it('several-tracks', () => {
            const score = ScoreLoader.loadAlphaTex(
                `${drumTex([0, 0])} ${drumTex([0, 0, 0])} \\track { instrument acousticguitarsteel } 3.3 5.3`
            );
            score.tracks[0].percussionArticulations = [];
            setNumbers(score, 0, [36, 42]);
            score.tracks[1].percussionArticulations = [];
            score.tracks[1].getOrRegisterPercussionArticulation(PercussionMapper.getArticulationById(49)!);
            setNumbers(score, 1, [0, 36, 0]);

            const actual = ScoreLoader.loadScoreFromBytes(exportGp7(score));
            expect(sounds(actual, 0)).toEqual(sounds(score, 0));
            expect(sounds(actual, 1)).toEqual(sounds(score, 1));
            expect(writtenNumbers(score)).toEqual(['8', '3', '0', '1', '0', '0', '0']);
        });

        it('imported-files', async () => {
            const files = [
                'visual-tests/special-tracks/percussion.gp',
                'guitarpro5/percussion-all.gp5',
                'visual-tests/special-tracks/drum-tabs.gp',
                'musicxml4/percussion-articulation.xml'
            ];
            for (const file of files) {
                const score = (await loadScore(file))!;
                const notes = drumNotes(score, 0);
                expect(writtenNumbers(score).slice(0, notes.length), file).toEqual(
                    notes.map(n => n.percussionArticulation.toString())
                );
            }
        });

        it('articulation-without-note-head', () => {
            const score = buildDrums([0]);
            score.tracks[0].percussionArticulations = [new InstrumentArticulation('Drum', 3, 36)];
            // Guitar Pro crashes on articulations without the names of the note heads
            expect(GpImporterTestHelper.extractGpif(exportGp7(score))).toContain(
                '<Noteheads>noteheadNull noteheadNull noteheadNull</Noteheads>'
            );
        });
    });

    describe('volume-and-balance', () => {
        const volume = 'DSPParam_12';
        const balance = 'DSPParam_11';

        function channelStrips(gpif: XmlDocument): XmlNode[] {
            const tracks = gpif.findChildElement('GPIF')!.findChildElement('Tracks')!;
            const strips: XmlNode[] = [];
            for (const track of tracks.childElements()) {
                strips.push(track.findChildElement('RSE')!.findChildElement('ChannelStrip')!);
            }
            return strips;
        }

        /**
         * The changes of a type as `bar:position value`, followed by `>` if they glide to the next one.
         */
        function stripChanges(strip: XmlNode, type: string): string[] {
            const automations = strip.findChildElement('Automations');
            const changes: string[] = [];
            if (automations) {
                for (const a of automations.childElements()) {
                    if (a.findChildElement('Type')!.innerText === type) {
                        const text = (name: string) => a.findChildElement(name)!.innerText;
                        const glide = text('Linear') === 'true' ? '>' : '';
                        changes.push(`${text('Bar')}:${text('Position')} ${text('Value')}${glide}`);
                    }
                }
            }
            return changes;
        }

        function modelChanges(score: Score, trackIndex: number, type: AutomationType): string[] {
            const changes: string[] = [];
            for (const staff of score.tracks[trackIndex].staves) {
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        for (const beat of voice.beats) {
                            for (const a of beat.automations) {
                                if (a.type === type) {
                                    changes.push(
                                        `${bar.index}:${beat.playbackStart} ${a.value}${a.isLinear ? '>' : ''}`
                                    );
                                }
                            }
                        }
                    }
                }
            }
            return changes;
        }

        function importStrip(tex: string, parameters: string, changes: string[]): Score {
            const gpif = readGpif(exportGp7(ScoreLoader.loadAlphaTex(tex)));
            const strip = channelStrips(gpif)[0];
            strip.findChildElement('Parameters')!.innerText = `0.5 0.5 0.5 0.5 0.5 0.5 0.5 0.5 0.5 1 0.5 ${parameters}`;
            const automations = strip.addElement('Automations');
            for (const change of changes) {
                const parts = change.split(' ');
                const automation = automations.addElement('Automation');
                automation.addElement('Type').innerText = parts[0];
                automation.addElement('Linear').innerText = parts[3];
                const position = parts[1].split(':');
                automation.addElement('Bar').innerText = position[0];
                automation.addElement('Position').innerText = position[1];
                automation.addElement('Value').innerText = parts[2];
            }
            const parser = new GpifParser();
            parser.parseXml(gpif.toFormattedString('', true), new Settings());
            return parser.score;
        }

        it('changes-of-two-staves', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\track "Piano" { volume 8 balance 4 }
                \\staff
                \\ts 3 4
                C4.4 C4.4 {volume 12} C4.4 | C4.4 {volume 6} C4.4 C4.4 {balance 12}
                \\staff
                \\ts 3 4
                C3.2 C3.4 {volume 4} | C3.4 {volume 6} C3.2
                \\track "Guitar"
                3.3.4 3.3.4 3.3.4 | 3.3.4 3.3.4 3.3.4
            `);
            const exported = exportGp7(score);
            const strips = channelStrips(readGpif(exported));
            expect(stripChanges(strips[0], volume)).toEqual([
                '0:0 0.5',
                `0:${1 / 3} 0.75`,
                `0:${2 / 3} 0.25`,
                '1:0 0.375'
            ]);
            expect(stripChanges(strips[0], balance)).toEqual(['0:0 0.25', `1:${2 / 3} 0.75`]);
            // no changes, no automations
            expect(strips[1].findChildElement('Automations')).toBe(null);

            const actual = ScoreLoader.loadScoreFromBytes(exported);
            expect(actual.tracks[0].playbackInfo.volume).toBe(8);
            expect(actual.tracks[0].playbackInfo.balance).toBe(4);
            expect(modelChanges(actual, 0, AutomationType.Volume)).toEqual(['0:960 12', '0:1920 4', '1:0 6']);
            expect(modelChanges(actual, 0, AutomationType.Balance)).toEqual(['1:1920 12']);
        });

        it('change-on-first-beat', () => {
            // Guitar Pro ignores a single change
            const single = exportGp7(ScoreLoader.loadAlphaTex('\\track { volume 8 } 3.3.4 {volume 4} 3.3.4'));
            const strip = channelStrips(readGpif(single))[0];
            expect(strip.findChildElement('Automations')).toBe(null);
            expect(ScoreLoader.loadScoreFromBytes(single).tracks[0].playbackInfo.volume).toBe(4);

            const several = exportGp7(
                ScoreLoader.loadAlphaTex('\\track { volume 8 } 3.3.4 {volume 4} 3.3.4 {volume 2}')
            );
            expect(stripChanges(channelStrips(readGpif(several))[0], volume)).toEqual(['0:0 0.25', '0:0.25 0.125']);
        });

        it('glides', () => {
            const score = ScoreLoader.loadAlphaTex('3.3.4 {volume 4} 3.3.4 {volume 2} 3.3.4 {volume 6}');
            const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
            beats[0].automations[0].isLinear = true;
            beats[1].automations[0].isLinear = true;
            const exported = exportGp7(score);
            expect(stripChanges(channelStrips(readGpif(exported))[0], volume)).toEqual([
                '0:0 0.25>',
                '0:0.25 0.125>',
                '0:0.5 0.375'
            ]);
            const actual = ScoreLoader.loadScoreFromBytes(exported);
            expect(actual.tracks[0].playbackInfo.volume).toBe(4);
            expect(modelChanges(actual, 0, AutomationType.Volume)).toEqual(['0:0 4>', '0:960 2>', '0:1920 6']);
        });

        it('import-single-change-is-ignored', () => {
            const score = importStrip('3.3.1 | 3.3.1', '0.25 0.5 0.5 0.5 0.5', [
                `${volume} 1:0 0.75 false`,
                `${balance} 0:0 0.75 false`
            ]);
            expect(score.tracks[0].playbackInfo.volume).toBe(8);
            expect(score.tracks[0].playbackInfo.balance).toBe(4);
            expect(modelChanges(score, 0, AutomationType.Volume).length).toBe(0);
        });

        it('import-positions', () => {
            const score = importStrip('3.3.4 {tu 3} * 6 | 3.3.1 | 3.3.1', '0.25 0.5 0.5 0.5 0.5', [
                `${volume} 0:0 0.75 false`,
                // rounded up in the file
                `${volume} 0:0.166667 0.625 true`,
                // between two beats: the next one
                `${volume} 0:0.4 0.5 false`,
                // two changes for the same beat: the last one
                `${volume} 1:0 0.25 false`,
                `${volume} 1:0 0.125 false`,
                // during the last beat of the bar
                `${volume} 1:0.75 0.375 false`,
                // after the last beat of the score
                `${volume} 2:0.75 0 false`
            ]);
            expect(score.tracks[0].playbackInfo.volume).toBe(12);
            expect(modelChanges(score, 0, AutomationType.Volume)).toEqual(['0:640 10>', '0:1920 8', '1:0 2', '2:0 6']);
        });

        it('guitar-pro-file', async () => {
            const data = await TestPlatform.loadFile('test-data/conversion/full-song.gp');
            const original = new XmlDocument();
            original.parse(GpImporterTestHelper.extractGpif(data));
            const expected = channelStrips(original);
            const actual = channelStrips(readGpif(exportGp7(ScoreLoader.loadScoreFromBytes(data))));
            // the tracks before have the target of a glide right before the next change, both for the same beat
            for (let i = 2; i < expected.length; i++) {
                const changes = stripChanges(expected[i], volume);
                expect(stripChanges(actual[i], volume), `track ${i}`).toEqual(changes.length > 1 ? changes : []);
            }
        });

        it('gp5', async () => {
            const score = (await loadScore('audio/full-song.gp5'))!;
            const actual = ScoreLoader.loadScoreFromBytes(exportGp7(score));
            for (let i = 0; i < score.tracks.length; i++) {
                expect(modelChanges(actual, i, AutomationType.Volume)).toEqual(
                    modelChanges(score, i, AutomationType.Volume)
                );
            }
            expect(modelChanges(score, 0, AutomationType.Volume).length).toBeGreaterThan(1);
        });
    });

    it('gp7-lyrics-null', async () => {
        await testRoundTripEqual('guitarpro7/lyrics-null.gp', null);
    });

    it('gp8-accentuations', async () => {
        await testRoundTripEqual('guitarpro8/accentuations.gp', null);
    });

    function readGpif(exported: Uint8Array): XmlDocument {
        const zip = new ZipReader(ByteBuffer.fromBuffer(exported), new Settings().importer.maxDecodingBufferSize);
        const entry = zip.read().find(e => e.fileName === 'score.gpif')!;
        const doc = new XmlDocument();
        doc.parse(IOHelper.toString(entry.data, 'utf-8'));
        return doc;
    }

    function readTrackLyrics(exported: Uint8Array): XmlNode {
        return readGpif(exported)
            .firstElement!.findChildElement('Tracks')!
            .findChildElement('Track')!
            .findChildElement('Lyrics')!;
    }

    it('writes note audio settings in Guitar Pro order', () => {
        const score = ScoreLoader.loadAlphaTex(
            ':4 0.6{ac playbackVelocity 100 playbackVelocityGain 3 playbackStartOffset 60 playbackEndOffset 60 durationPercent 0.5} ' +
                '1.6{lr durationPercent 0.5} r r'
        );
        const notes = readGpif(exportGp7(score)).firstElement!.findChildElement('Notes')!.childElements();
        function elementNames(index: number): string[] {
            return notes[index].childElements().map(e => e.localName);
        }

        // Guitar Pro resets the relative velocity when it reads an accent afterwards
        const audio = ['Accent', 'Duration', 'RelativeVelocity', 'Offset', 'Velocity'];
        expect(elementNames(0).filter(n => audio.includes(n))).toEqual(audio);

        // let ring and a custom duration exclude each other in Guitar Pro
        expect(elementNames(1)).toContain('LetRing');
        expect(elementNames(1)).not.toContain('Duration');
    });

    it('lyrics-text-roundtrip', () => {
        const expected = ScoreLoader.loadAlphaTex(`
            \\instrument piano
            \\lyrics "[Chorus]Joy to re-ceive love_ _ end"
            C4 D4 E4 F4 | G4 A4 B4 C5
        `);
        const exported = exportGp7(expected);
        const beatLines = readGpif(exported)
            .firstElement!.findChildElement('Beats')!
            .getElementsByTagName('Beat')
            .map(b => b.findChildElement('Lyrics'))
            .filter(l => l !== null)
            .map(l => l!.getElementsByTagName('Line')[0].innerText);
        expect(beatLines).toEqual(['Joy', 'to', 're-', 'ceive', 'love_', '_', 'end']);
        expect(readTrackLyrics(exported).getAttribute('dispatched')).toBe('true');

        // the text produces the beat lyrics: the text with its comment is kept
        const actual = prepareImporterWithBytes(exported).readScore();
        const verse = actual.tracks[0].staves[0].lyrics![0];
        expect(verse.text).toBe('[Chorus]Joy to re-ceive love_ _ end');
        expect(verse.getConnector(2)).toBe(LyricsConnector.Hyphen);
        expect(verse.getConnector(4)).toBe(LyricsConnector.Extender);
    });

    it('lyrics-escapes-roundtrip', () => {
        // lyric syntax: a\b, x~y (literal tilde), d‿e (elision)
        const expected = ScoreLoader.loadAlphaTex(`
            \\instrument piano
            \\lyrics "a\\\\\\\\b x\\\\~y d~e"
            C4 D4 E4 F4
        `);
        const verse = expected.tracks[0].staves[0].lyrics![0];
        expect([verse.getSyllable(0), verse.getSyllable(1), verse.getSyllable(2)]).toEqual(['a\\b', 'x~y', 'd‿e']);

        // Guitar Pro has no escapes: the characters are written as they are
        const exported = exportGp7(expected);
        const text = readTrackLyrics(exported).getElementsByTagName('Text', true)[0].innerText;
        expect(text).toBe('a\\b x~y d‿e');

        const actual = prepareImporterWithBytes(exported).readScore().tracks[0].staves[0].lyrics![0];
        expect(actual.text).toBe('a\\\\b x\\~y d‿e');
        expect([actual.getSyllable(0), actual.getSyllable(1), actual.getSyllable(2)]).toEqual(['a\\b', 'x~y', 'd‿e']);
    });

    it('lyrics-negative-offset', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\instrument piano
            \\lyrics "Do Re"
            C4 D4 E4 F4
        `);
        score.tracks[0].staves[0].lyrics![0].startBar = -1;
        const lyrics = readTrackLyrics(exportGp7(score));
        expect(lyrics.getElementsByTagName('Offset', true)[0].innerText).toBe('0');
    });

    it('gp8', async () => {
        await testRoundTripFolderEqual('guitarpro8');
    });

    // Regression: MusicXML using MuseScore's `staff*4+localVoice` convention
    // produces bars whose bar.voices contains sparse voice slots (indices 0..8+).
    // Prior to the fix, GpifWriter emitted one <Voices> token per slot, producing
    // <Voices>-1 -1 -1 -1 5 -1 -1 -1 -1</Voices> — invalid GPIF (GP requires
    // exactly 4 slots) that crashed Guitar Pro 8 and MuseScore. The writer must
    // now always emit exactly 4 slots, place the non-empty voice inside 0..3,
    // and skip empty voices so their beats don't leak as orphan <Beat> nodes.
    it('musicxml-sparse-voice-indices-produce-valid-gpif', () => {
        const musicXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>4</duration>
        <voice>1</voice>
        <type>whole</type>
        <staff>1</staff>
      </note>
      <backup><duration>4</duration></backup>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>4</duration>
        <voice>5</voice>
        <type>whole</type>
        <staff>2</staff>
      </note>
    </measure>
  </part>
</score-partwise>`;

        const expected = ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(musicXml));
        const exported = exportGp7(expected);

        const settings = new Settings();
        const zip = new ZipReader(ByteBuffer.fromBuffer(exported), settings.importer.maxDecodingBufferSize).read();
        const gpifData = zip.find(e => e.fileName === 'score.gpif')!.data;
        const gpif = IOHelper.toString(gpifData, settings.importer.encoding);
        const xml = new XmlDocument();
        xml.parse(gpif);

        // Every <Bar>/<Voices> must have exactly 4 space-separated tokens.
        let barCount = 0;
        for (const bar of xml.findChildElement('GPIF')!.findChildElement('Bars')!.childElements()) {
            barCount++;
            const voices = bar.findChildElement('Voices')!.innerText.trim().split(/\s+/);
            expect(voices.length).toBe(4);
        }
        expect(barCount).toBeGreaterThan(0);

        // No orphan <Beat> — every declared beat id must be referenced from
        // some <Voice>/<Beats>.
        const referencedBeatIds = new Set<string>();
        for (const voice of xml.findChildElement('GPIF')!.findChildElement('Voices')!.childElements()) {
            const beatsList = voice.findChildElement('Beats')!.innerText.trim();
            if (beatsList.length > 0) {
                for (const id of beatsList.split(/\s+/)) {
                    referencedBeatIds.add(id);
                }
            }
        }
        for (const beat of xml.findChildElement('GPIF')!.findChildElement('Beats')!.childElements()) {
            const id = beat.getAttribute('id');
            expect(referencedBeatIds.has(id)).toBe(true);
        }
    });

    /**
     * The struck and tied notes of the bars per voice as `position pitch`, grace notes without position.
     */
    function notePositions(score: Score): string[] {
        const positions: string[] = [];
        for (const track of score.tracks) {
            for (const staff of track.staves) {
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        for (const beat of voice.beats) {
                            const position =
                                beat.graceType === GraceType.None
                                    ? `${Math.round(beat.absoluteDisplayStart)} ${Math.round(beat.absolutePlaybackStart)}`
                                    : 'grace';
                            for (const note of beat.notes) {
                                positions.push(
                                    `track ${track.index} staff ${staff.index} bar ${bar.index} voice ${voice.index}: ${position} ${note.realValue}`
                                );
                            }
                        }
                    }
                }
            }
        }
        return positions;
    }

    async function testNotePositions(name: string) {
        const score = (await loadScore(name))!;
        const expected = notePositions(score);
        expect(expected.length).toBeGreaterThan(0);
        expect(notePositions(ScoreLoader.loadScoreFromBytes(exportGp7(score)))).toEqual(expected);
    }

    it('voice-gaps-keep-note-positions-second-voice-starts-later', async () => {
        await testNotePositions('musicxml-testsuite/46e-PickupMeasure-SecondVoiceStartsLater.xml');
    });

    it('voice-gaps-keep-note-positions-forward', async () => {
        await testNotePositions('musicxml-testsuite/03f-Rhythm-Forward.xml');
    });

    it('voice-gaps-keep-note-positions-grace-notes', async () => {
        await testNotePositions('musicxml-testsuite/24h-GraceNote-Simultaneous.xml');
    });

    it('voice-gaps-keep-note-positions-brahms', async () => {
        await testNotePositions('musicxml-samples/BrahWiMeSample.xml');
    });

    it('voice-gaps-keep-note-positions-dichterliebe', async () => {
        await testNotePositions('musicxml-samples/Dichterliebe01.xml');
    });

    it('voice-gaps-keep-note-positions-staff-change', async () => {
        await testNotePositions('musicxml4/partwise-staff-change.xml');
    });

    /**
     * Exports a 4/4 bar with a whole note in voice 1 and the given content in voice 2 (840 divisions per quarter)
     * and reads the beats of voice 2 back: `r` or `n`, the position, the duration, dots and tuplet numerator.
     */
    function exportSecondVoice(content: string): string[] {
        const musicXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>840</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>3360</duration><voice>1</voice><type>whole</type></note>
      <backup><duration>3360</duration></backup>
      ${content}
    </measure>
  </part>
</score-partwise>`;
        const score = ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(musicXml));
        const beats: string[] = [];
        for (const voice of ScoreLoader.loadScoreFromBytes(exportGp7(score)).tracks[0].staves[0].bars[0].voices) {
            if (voice.index === 1 && !voice.isEmpty) {
                for (const beat of voice.beats) {
                    const grace = beat.graceType === GraceType.None ? '' : 'grace ';
                    const tuplet = beat.hasTuplet ? `/${beat.tupletNumerator}` : '';
                    beats.push(
                        `${grace}${beat.isRest ? 'r' : 'n'} ${beat.displayStart} ${beat.duration as number}${'.'.repeat(beat.dots)}${tuplet}${beat.text ? ` ${beat.text}` : ''}`
                    );
                }
            }
        }
        return beats;
    }

    function forward(duration: number): string {
        return `<forward><duration>${duration}</duration></forward>`;
    }

    function voice2Note(duration: number, type: string, timeModification: string = ''): string {
        return `<note><pitch><step>E</step><octave>4</octave></pitch><duration>${duration}</duration><voice>2</voice><type>${type}</type>${timeModification}</note>`;
    }

    function timeModification(actual: number, normal: number): string {
        return `<time-modification><actual-notes>${actual}</actual-notes><normal-notes>${normal}</normal-notes></time-modification>`;
    }

    it('voice-gap-at-start', () => {
        expect(exportSecondVoice(forward(840) + voice2Note(840, 'quarter'))).toEqual(['r 0 4', 'n 960 4']);
        expect(exportSecondVoice(forward(2520) + voice2Note(840, 'quarter'))).toEqual([
            'r 0 2',
            'r 1920 4',
            'n 2880 4'
        ]);
    });

    it('voice-gap-in-middle', () => {
        const quarter = voice2Note(840, 'quarter');
        expect(exportSecondVoice(quarter + forward(1680) + quarter)).toEqual([
            'n 0 4',
            'r 960 4',
            'r 1920 4',
            'n 2880 4'
        ]);
        // no single note value has this length
        expect(exportSecondVoice(voice2Note(210, '16th') + forward(1890) + quarter)).toEqual([
            'n 0 16',
            'r 240 16',
            'r 480 8',
            'r 960 4',
            'r 1920 8',
            'n 2400 4'
        ]);
    });

    it('voice-gap-at-end', () => {
        // nothing follows which could move
        expect(exportSecondVoice(forward(840) + voice2Note(840, 'quarter') + forward(1680))).toEqual([
            'r 0 4',
            'n 960 4'
        ]);
    });

    it('voice-gap-in-tuplets', () => {
        const triplet = voice2Note(280, 'eighth', timeModification(3, 2));
        expect(exportSecondVoice(forward(280) + triplet + triplet)).toEqual(['r 0 8/3', 'n 320 8/3', 'n 640 8/3']);
        expect(exportSecondVoice(triplet + forward(1120) + triplet + triplet)).toEqual([
            'n 0 8/3',
            'r 320 8/3',
            'r 640 8/3',
            'r 960 4/3',
            'n 1600 8/3',
            'n 1920 8/3'
        ]);
        // 7:4 sixteenths have no whole length in ticks
        const septuplet = voice2Note(120, '16th', timeModification(7, 4));
        expect(
            exportSecondVoice(forward(120) + septuplet + septuplet + forward(480) + voice2Note(840, 'quarter')).map(
                b => b.split(' ')[0] + b.split(' ')[2]
            )
        ).toEqual(['r16/7', 'n16/7', 'n16/7', 'r16/7', 'r8/7', 'r16/7', 'n4']);
    });

    it('voice-gap-next-to-grace-notes', () => {
        const grace = `<note><grace slash="yes"/><pitch><step>D</step><octave>4</octave></pitch><voice>2</voice><type>eighth</type></note>`;
        const quarter = voice2Note(840, 'quarter');
        expect(exportSecondVoice(forward(840) + grace + quarter + forward(840) + quarter)).toEqual([
            'r 0 4',
            'grace n 960 8',
            'n 960 4',
            'r 1920 4',
            'n 2880 4'
        ]);
    });

    it('hidden-rests-keep-their-rhythm', () => {
        const triplet = timeModification(3, 2);
        const hiddenRest = voice2Note(280, 'eighth', triplet)
            .replace('<note>', '<note print-object="no">')
            .replace('<pitch><step>E</step><octave>4</octave></pitch>', '<rest/>');
        const note = voice2Note(280, 'eighth', triplet);
        expect(exportSecondVoice(hiddenRest + note + hiddenRest + note)).toEqual([
            'r 0 8/3',
            'n 320 8/3',
            'r 640 8/3',
            'n 960 8/3'
        ]);
        // a voice without anything visible is written for its texts
        const text = '<direction><direction-type><words>dolce</words></direction-type><voice>2</voice></direction>';
        expect(exportSecondVoice(hiddenRest + hiddenRest + hiddenRest).length).toBe(0);
        expect(exportSecondVoice(hiddenRest + text + hiddenRest + hiddenRest)).toEqual([
            'r 0 8/3',
            'r 320 8/3 dolce',
            'r 640 8/3'
        ]);
    });

    it('unused-bar-with-text', () => {
        const score = ScoreLoader.loadAlphaTex('3.3.1 | r.4 | 3.3.1');
        const beat = score.tracks[0].staves[0].bars[1].voices[0].beats[0];
        beat.isEmpty = true;
        beat.text = 'A';
        score.finish(new Settings());
        const bar = ScoreLoader.loadScoreFromBytes(exportGp7(score)).tracks[0].staves[0].bars[1];
        expect(bar.isEmpty).toBe(true);

        beat.duration = Duration.Whole;
        const rest = ScoreLoader.loadScoreFromBytes(exportGp7(score)).tracks[0].staves[0].bars[1].voices[0].beats[0];
        expect(rest.isFullBarRest).toBe(true);
        expect(rest.text).toBe('A');
    });

    it('voice-of-gaps-only-is-unused', () => {
        const hidden = voice2Note(840, 'quarter').replace('<note>', '<note print-object="no">');
        expect(exportSecondVoice(forward(840) + hidden).length).toBe(0);
    });

    it('ties-between-voices-as-struck-notes', async () => {
        const score = (await loadScore('tabledit/voices-ties.tef'))!;
        const exported = exportGp7(score);
        const actual = ScoreLoader.loadScoreFromBytes(exported);
        expect(notePositions(actual)).toEqual(notePositions(score));

        const fingering = (s: Score) => {
            const notes: string[] = [];
            for (const bar of s.tracks[0].staves[0].bars) {
                for (const voice of bar.voices) {
                    for (const beat of voice.beats) {
                        for (const note of beat.notes) {
                            notes.push(`${note.string} ${note.fret}`);
                        }
                    }
                }
            }
            return notes;
        };
        expect(fingering(actual)).toEqual(fingering(score));

        const bars = actual.tracks[0].staves[0].bars;
        // bar 1: a tie into voice 2, bar 3: a tie into voice 1, bar 4: a chord with ties into its own and two other voices
        expect(bars[0].voices[1].beats[1].notes[0].isTieDestination).toBe(false);
        expect(bars[2].voices[0].beats[1].notes[0].isTieDestination).toBe(false);
        expect(bars[3].voices[0].beats[1].notes[0].isTieDestination).toBe(true);
        expect(bars[3].voices[1].beats[1].notes[0].isTieDestination).toBe(false);
        expect(bars[3].voices[2].beats[1].notes[0].isTieDestination).toBe(false);

        const xml = new XmlDocument();
        xml.parse(GpImporterTestHelper.extractGpif(exported));
        const ties: string[] = [];
        for (const note of xml.findChildElement('GPIF')!.findChildElement('Notes')!.childElements()) {
            const tie = note.findChildElement('Tie');
            if (tie !== null) {
                ties.push(`${tie.getAttribute('origin')} ${tie.getAttribute('destination')}`);
            }
        }
        expect(ties).toEqual(['true false', 'false true']);
    });

    // GP7/8 defaults an unset <Fret> to Int32.MinValue and playback breaks —
    // piano notes must carry valid String+Fret consistent with the emitted Tuning.
    it('musicxml-piano-notes-get-string-and-fret', () => {
        const musicXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
      </note>
      <note>
        <pitch><step>D</step><octave>5</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
      </note>
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
      </note>
      <note>
        <pitch><step>F</step><octave>5</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
      </note>
    </measure>
  </part>
</score-partwise>`;

        const expected = ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(musicXml));
        const exported = exportGp7(expected);

        const settings = new Settings();
        const zip = new ZipReader(ByteBuffer.fromBuffer(exported), settings.importer.maxDecodingBufferSize).read();
        const gpifData = zip.find(e => e.fileName === 'score.gpif')!.data;
        const gpif = IOHelper.toString(gpifData, settings.importer.encoding);
        const xml = new XmlDocument();
        xml.parse(gpif);

        // Read the exported tuning + capo from the first staff.
        const track = xml.findChildElement('GPIF')!.findChildElement('Tracks')!.findChildElement('Track')!;
        const staffProps = track.findChildElement('Staves')!.findChildElement('Staff')!.findChildElement('Properties')!;
        let tuning: number[] = [];
        let capo = 0;
        for (const prop of staffProps.childElements()) {
            const name = prop.getAttribute('name');
            if (name === 'Tuning') {
                tuning = prop
                    .findChildElement('Pitches')!
                    .innerText.trim()
                    .split(/\s+/)
                    .map(s => Number.parseInt(s, 10));
                // <Pitches> is written high-to-low reversed (low-to-high). Un-reverse
                // to get Staff.tuning's high-to-low convention.
                tuning.reverse();
            } else if (name === 'CapoFret') {
                capo = Number.parseInt(prop.findChildElement('Fret')!.innerText, 10);
            }
        }
        expect(tuning.length).toBeGreaterThan(0);

        // Every note under the piano track must have String + Fret + Midi
        // and satisfy the pitch identity.
        let noteCount = 0;
        for (const note of xml.findChildElement('GPIF')!.findChildElement('Notes')!.childElements()) {
            noteCount++;
            const props = note.findChildElement('Properties')!;
            let str = Number.NaN;
            let fret = Number.NaN;
            let midi = Number.NaN;
            for (const prop of props.childElements()) {
                const name = prop.getAttribute('name');
                if (name === 'String') {
                    str = Number.parseInt(prop.findChildElement('String')!.innerText, 10) + 1;
                } else if (name === 'Fret') {
                    fret = Number.parseInt(prop.findChildElement('Fret')!.innerText, 10);
                } else if (name === 'Midi') {
                    midi = Number.parseInt(prop.findChildElement('Number')!.innerText, 10);
                }
            }
            expect(Number.isNaN(str)).toBe(false);
            expect(Number.isNaN(fret)).toBe(false);
            expect(Number.isNaN(midi)).toBe(false);
            // Guard against the "Int32.MinValue sentinel" scenario the fix
            // exists to prevent.
            expect(fret).toBeGreaterThan(-1000);
            expect(fret).toBeLessThan(1000);
            // Pitch identity: capo + tuning[N-string] + fret === midi
            expect(capo + tuning[tuning.length - str] + fret).toBe(midi);
        }
        expect(noteCount).toBe(4);
    });

    function fretsOf(score: Score): number[] {
        const frets: number[] = [];
        for (const track of score.tracks) {
            for (const bar of track.staves[0].bars) {
                for (const beat of bar.voices[0].beats) {
                    for (const note of beat.notes) {
                        frets.push(note.fret);
                    }
                }
            }
        }
        return frets;
    }

    it('beats-added-after-loading-another-score', () => {
        const score = ScoreLoader.loadAlphaTex(':4 1.3 2.3 3.3 4.3 | 5.3 6.3 7.3 8.3');
        // loading restarts the ids, the added beats and notes repeat ids of the score
        ScoreLoader.loadAlphaTex('0.3');
        const voice = score.tracks[0].staves[0].bars[1].voices[0];
        for (const fret of [20, 21]) {
            const beat = new Beat();
            const note = new Note();
            note.string = 4;
            note.fret = fret;
            beat.addNote(note);
            voice.addBeat(beat);
        }
        score.finish(new Settings());

        const exported = ScoreLoader.loadScoreFromBytes(exportGp7(score));
        expect(fretsOf(exported)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 20, 21]);
    });

    it('merged-scores', () => {
        const score = ScoreLoader.loadAlphaTex(':4 1.3{h} 2.3 3.3{sl} 4.3 | 5.3 -.3 7.3 8.3');
        const other = ScoreLoader.loadAlphaTex(':4 11.3 12.3{h} 13.3 14.3 | (15.3 15.4) (-.3 -.4) 17.3{ss} 18.3');
        score.addTrack(other.tracks[0]);
        score.finish(new Settings());

        const exported = ScoreLoader.loadScoreFromBytes(exportGp7(score));
        expect(fretsOf(exported)).toEqual(fretsOf(score));
        ComparisonHelpers.simplifyAccidentalModes(score);
        ComparisonHelpers.simplifyAccidentalModes(exported);
        const expectedJson = JsonConverter.scoreToJsObject(score);
        const actualJson = JsonConverter.scoreToJsObject(exported);
        // tracks with the same channels get other ones while loading
        ComparisonHelpers.expectJsonEqual(expectedJson, actualJson, '<merged-scores>', [
            'showdynamics',
            'primarychannel',
            'secondarychannel'
        ]);
    });

    it('same-file-after-loading-other-scores', async () => {
        const score = (await loadScore('guitarpro7/serenade.gp'))!;
        const first = GpImporterTestHelper.extractGpif(exportGp7(score));
        ScoreLoader.loadAlphaTex('3.3 4.3 | 5.3');
        expect(GpImporterTestHelper.extractGpif(exportGp7(score))).toBe(first);
        const again = (await loadScore('guitarpro7/serenade.gp'))!;
        expect(GpImporterTestHelper.extractGpif(exportGp7(again))).toBe(first);
    });

    it('export-keeps-score-untouched', () => {
        const score = ScoreLoader.loadAlphaTex('\\instrument piano \\tuning piano . c4 d4 e4 f4');
        const before = JsonConverter.scoreToJsObject(score);

        // pitched staves need string and fret assigned during export, the input score must not change
        const first = GpImporterTestHelper.extractGpif(exportGp7(score));
        ComparisonHelpers.expectJsonEqual(before, JsonConverter.scoreToJsObject(score), '<score>', null);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].realValue).toBe(60);

        // a repeated export must produce the same file
        const second = GpImporterTestHelper.extractGpif(exportGp7(score));
        expect(second).toBe(first);
    });

    it('grace-time-as-rhythm', () => {
        // Guitar Pro reads the rhythm of a grace beat as the playback time of its group
        const score = ScoreLoader.loadAlphaTex('C4.2 D4.16 {gr d} C4.2 | C4.2 D4.8 {gr} E4.8 {gr} C4.2 | C4.2 {d} C4.4');
        const rhythms = new XmlDocument();
        rhythms.parse(GpImporterTestHelper.extractGpif(exportGp7(score)));
        const root = rhythms.findChildElement('GPIF')!;
        const values = root
            .findChildElement('Rhythms')!
            .getElementsByTagName('Rhythm')
            .map(r => {
                const dots = r.findChildElement('AugmentationDot')?.getAttribute('count') ?? '0';
                return `${r.findChildElement('NoteValue')!.innerText} ${dots}`;
            });
        expect(values).toEqual(['Half 0', '32nd 0', 'Half 1', 'Quarter 0']);
    });

    /**
     * Reads the concert and transposed pitch of all notes in score order as `step accidental octave`, and the MIDI key.
     */
    function readNotePitches(gpif: string): string[][] {
        const xml = new XmlDocument();
        xml.parse(gpif);
        const root = xml.findChildElement('GPIF')!;

        const lookup = (section: string) => {
            const elements = new Map<string, XmlNode>();
            for (const e of root.findChildElement(section)!.childElements()) {
                elements.set(e.getAttribute('id'), e);
            }
            return elements;
        };
        const ids = (e: XmlNode, name: string) => {
            const result: string[] = [];
            for (const id of e.findChildElement(name)!.innerText.trim().split(/\s+/)) {
                if (id.length > 0 && id !== '-1') {
                    result.push(id);
                }
            }
            return result;
        };
        const pitch = (note: XmlNode, name: string) => {
            for (const property of note.findChildElement('Properties')!.childElements()) {
                if (property.getAttribute('name') === name) {
                    const p = property.findChildElement('Pitch')!;
                    return `${p.findChildElement('Step')!.innerText} ${p.findChildElement('Accidental')!.innerText} ${p.findChildElement('Octave')!.innerText}`;
                }
            }
            return '';
        };

        const midi = (note: XmlNode) => {
            for (const property of note.findChildElement('Properties')!.childElements()) {
                if (property.getAttribute('name') === 'Midi') {
                    return property.findChildElement('Number')!.innerText;
                }
            }
            return '';
        };

        const bars = lookup('Bars');
        const voices = lookup('Voices');
        const beats = lookup('Beats');
        const notes = lookup('Notes');
        const result: string[][] = [];
        for (const masterBar of root.findChildElement('MasterBars')!.childElements()) {
            for (const bar of ids(masterBar, 'Bars')) {
                for (const voice of ids(bars.get(bar)!, 'Voices')) {
                    for (const beat of ids(voices.get(voice)!, 'Beats')) {
                        if (!beats.get(beat)!.findChildElement('Notes')) {
                            continue;
                        }
                        for (const note of ids(beats.get(beat)!, 'Notes')) {
                            const n = notes.get(note)!;
                            result.push([pitch(n, 'ConcertPitch'), pitch(n, 'TransposedPitch'), midi(n)]);
                        }
                    }
                }
            }
        }
        return result;
    }

    async function testPitchSpelling(name: string) {
        const data = await TestPlatform.loadFile(`test-data/${name}`);
        const expected = readNotePitches(GpImporterTestHelper.extractGpif(data));
        const actual = readNotePitches(
            GpImporterTestHelper.extractGpif(exportGp7(ScoreLoader.loadScoreFromBytes(data)))
        );

        expect(actual.length).toBe(expected.length);
        for (let i = 0; i < expected.length; i++) {
            expect(actual[i][1], `TransposedPitch of note ${i}`).toBe(expected[i][1]);
            expect(actual[i][2], `Midi of note ${i}`).toBe(expected[i][2]);
            // without transposition the concert pitch has the same spelling
            if (expected[i][0] === expected[i][1]) {
                expect(actual[i][0], `ConcertPitch of note ${i}`).toBe(expected[i][0]);
            }
        }
    }

    it('pitch-spelling-key-signatures', async () => {
        await testPitchSpelling('visual-tests/music-notation/key-signatures.gp');
    });

    it('pitch-spelling-accidentals', async () => {
        await testPitchSpelling('visual-tests/music-notation/accidentals-advanced.gp');
    });

    it('pitches-of-harmonics', async () => {
        await testPitchSpelling('guitarpro7/harmonics.gp');
        await testPitchSpelling('guitarpro7/effects.gp');
        await testPitchSpelling('visual-tests/notation-legend/notation-legend.gp');
    });

    it('pitches-with-ottava', async () => {
        await testPitchSpelling('guitarpro7/ottavia.gp');
        await testPitchSpelling('visual-tests/music-notation/clefs.gp');
    });

    it('pitches-per-harmonic-type', () => {
        // fret 5 on the low E string of a guitar, written an octave higher
        const types: string[] = ['nh', 'ah 7', 'ph 7', 'th 7', 'sh 7', 'fh 7'];
        const score = ScoreLoader.loadAlphaTex(
            `\\instrument 25 . ${types.map(t => `5.6{${t}}.1`).join(' | ')} | \\ottava 15ma 5.6{nh}.1`
        );
        const pitches = readNotePitches(GpImporterTestHelper.extractGpif(exportGp7(score)));
        expect(pitches.length).toBe(types.length + 1);
        for (const pitch of pitches) {
            expect(pitch).toEqual(['A  3', 'A  4', '45']);
        }
    });

    /**
     * Reads the properties of the first staff of every track.
     */
    function readStaffProperties(exported: Uint8Array): Map<string, XmlNode>[] {
        const xml = new XmlDocument();
        xml.parse(GpImporterTestHelper.extractGpif(exported));
        const result: Map<string, XmlNode>[] = [];
        for (const track of xml.findChildElement('GPIF')!.findChildElement('Tracks')!.childElements()) {
            const properties = new Map<string, XmlNode>();
            const staff = track.findChildElement('Staves')!.findChildElement('Staff')!;
            for (const property of staff.findChildElement('Properties')!.childElements()) {
                properties.set(property.getAttribute('name'), property);
            }
            result.push(properties);
        }
        return result;
    }

    it('tuning-instrument-and-fret-count', () => {
        const score = ScoreLoader.loadAlphaTex(
            `\\track \\instrument 25 3.3.4
            \\track \\instrument 0 \\tuning (E4 B3 G3 D3 A2 E2) 3.3.4
            \\track \\instrument 34 \\tuning (C3 G2 D2 A1 E1 B0) 3.3.4`
        );
        const staves = readStaffProperties(exportGp7(score));
        expect(staves.map(s => s.get('Tuning')!.findChildElement('Instrument')!.innerText)).toEqual([
            'Guitar',
            'Guitar',
            'Bass'
        ]);
        expect(staves[0].get('FretCount')!.findChildElement('Number')!.innerText).toBe('24');
    });

    function curveText(points: BendPoint[]): string {
        return points.map(p => `${p.offset}:${p.value}`).join(' ');
    }

    /**
     * Reads the first bend or whammy bar of the file as `offset:value` of the four points in percent.
     */
    function readGuitarProCurve(exported: Uint8Array): string {
        const root = readGpif(exported).findChildElement('GPIF')!;
        const values = new Map<string, number>();
        for (const beat of root.findChildElement('Beats')!.childElements()) {
            const whammy = beat.findChildElement('Whammy');
            if (whammy) {
                for (const name of ['origin', 'middle', 'destination']) {
                    values.set(`${name}Value`, Number.parseFloat(whammy.getAttribute(`${name}Value`)));
                }
                for (const name of ['origin', 'destination']) {
                    values.set(`${name}Offset`, Number.parseFloat(whammy.getAttribute(`${name}Offset`)));
                }
                values.set('middleOffset1', Number.parseFloat(whammy.getAttribute('middleOffset1')));
                values.set('middleOffset2', Number.parseFloat(whammy.getAttribute('middleOffset2')));
            }
        }
        for (const note of root.findChildElement('Notes')!.childElements()) {
            for (const property of note.findChildElement('Properties')!.childElements()) {
                const name = property.getAttribute('name');
                if (name.startsWith('Bend') && name !== 'Bended') {
                    const key = name.substring(4, 5).toLowerCase() + name.substring(5);
                    values.set(key, Number.parseFloat(property.findChildElement('Float')!.innerText));
                }
            }
        }
        const point = (offset: string, value: string) =>
            `${Math.round(values.get(offset)!)}:${Math.round(values.get(value)!)}`;
        return [
            point('originOffset', 'originValue'),
            point('middleOffset1', 'middleValue'),
            point('middleOffset2', 'middleValue'),
            point('destinationOffset', 'destinationValue')
        ].join(' ');
    }

    function testBend(points: string, type: BendType, model: string, guitarPro: string) {
        const score = ScoreLoader.loadAlphaTex(`3.3{be (${points})}.1`);
        const note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        expect(note.bendType, points).toBe(type);
        expect(curveText(note.bendPoints!), points).toBe(model);
        expect(readGuitarProCurve(exportGp7(score)), points).toBe(guitarPro);
    }

    function testWhammy(points: string, type: WhammyType, model: string, guitarPro: string) {
        const score = ScoreLoader.loadAlphaTex(`3.3.1{tbe (${points})}`);
        const beat = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        expect(beat.whammyBarType, points).toBe(type);
        expect(curveText(beat.whammyBarPoints!), points).toBe(model);
        expect(readGuitarProCurve(exportGp7(score)), points).toBe(guitarPro);
    }

    it('bend-curves', () => {
        // the standard bend and bend/release of Guitar Pro 5
        testBend('0 0 15 4 60 4', BendType.Bend, '0:0 15:4', '0:0 13:50 13:50 25:100');
        testBend('0 0 10 4 20 4 30 0 60 0', BendType.BendRelease, '0:0 10:4 20:4 30:0', '0:0 17:100 33:100 50:0');
        testBend('0 0 20 4 40 0 60 0', BendType.BendRelease, '0:0 20:4 20:4 40:0', '0:0 33:100 33:100 67:0');
        testBend('0 4 30 0 60 0', BendType.PrebendRelease, '0:4 30:0', '0:100 25:50 25:50 50:0');
        // more points than Guitar Pro stores
        testBend(
            '0 0 10 4 20 4 30 0 40 0 50 4 60 4',
            BendType.Custom,
            '0:0 10:4 20:4 30:0 40:0 50:4',
            '0:0 17:100 33:100 83:100'
        );
        testBend('0 0 10 4 20 2 30 6 60 0', BendType.Custom, '0:0 10:4 20:2 30:6 60:0', '0:0 50:150 50:150 100:0');
        testBend('0 0 15 8 30 4 60 0', BendType.Custom, '0:0 15:8 30:4 60:0', '0:0 25:200 25:200 100:0');
        // a flat curve holds until the end
        testBend('0 4 30 4 60 4', BendType.Prebend, '0:4 60:4', '0:100 50:100 50:100 100:100');
    });

    it('whammy-curves', () => {
        testWhammy('0 0 45 -4 60 -4', WhammyType.Dive, '0:0 45:-4', '0:0 38:-50 38:-50 75:-100');
        testWhammy('0 0 10 -4 20 -4 30 0 60 0', WhammyType.Dip, '0:0 10:-4 20:-4 30:0', '0:0 17:-100 33:-100 50:0');
        testWhammy(
            '0 0 10 -4 20 -2 30 -6 60 0',
            WhammyType.Custom,
            '0:0 10:-4 20:-2 30:-6 60:0',
            '0:0 50:-150 50:-150 100:0'
        );
        testWhammy('0 -4 30 -4 60 -4', WhammyType.Predive, '0:-4 60:-4', '0:-100 50:-100 50:-100 100:-100');
    });

    it('trill-speed', () => {
        for (const speed of [
            Duration.Half,
            Duration.Quarter,
            Duration.Eighth,
            Duration.Sixteenth,
            Duration.ThirtySecond,
            Duration.SixtyFourth
        ]) {
            const score = ScoreLoader.loadAlphaTex(`:1 3.3{tr 5 ${speed as number}}`);
            const actual = ScoreLoader.loadScoreFromBytes(exportGp7(score));
            const note = actual.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
            expect(note.trillFret).toBe(5);
            expect(note.trillSpeed).toBe(speed);
        }
    });

    it('trill-speed-between-note-values', () => {
        const gpif = GpImporterTestHelper.extractGpif(exportGp7(ScoreLoader.loadAlphaTex(':1 3.3{tr 5 16}')));
        const read = (speed: string) => {
            const parser = new GpifParser();
            parser.parseXml(gpif.replace('<Int>120</Int>', speed), new Settings());
            return parser.score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].trillSpeed;
        };
        expect(read('<Int>960</Int>')).toBe(Duration.Half);
        expect(read('<Int>479</Int>')).toBe(Duration.Quarter);
        expect(read('<Int>239</Int>')).toBe(Duration.Eighth);
        expect(read('<Int>119</Int>')).toBe(Duration.Sixteenth);
        expect(read('<Int>61</Int>')).toBe(Duration.ThirtySecond);
        expect(read('<Int>30</Int>')).toBe(Duration.SixtyFourth);
        expect(read('')).toBe(Duration.Sixteenth);
    });

    it('all-alternate-endings', () => {
        const score = ScoreLoader.loadAlphaTex('3.3.1 | 3.3.1 | 3.3.1');
        score.masterBars[1].alternateEndings = (1 << 31) | 1;
        score.masterBars[2].alternateEndings = 0xff;
        const actual = ScoreLoader.loadScoreFromBytes(exportGp7(score));
        expect(actual.masterBars.map(m => m.alternateEndings)).toEqual([0, (1 << 31) | 1, 0xff]);
    });

    /**
     * This test generates the articulations code needed for the PercussionMapper.
     * To update the code there, run this test and copy the source code from the written file.
     * The test will fail and write a ".new" file if the code changed.
     */
    it('percussion-articulations', async () => {
        const settings = new Settings();
        const zip = new ZipReader(
            ByteBuffer.fromBuffer(await TestPlatform.loadFile('test-data/exporter/articulations.gp')),
            settings.importer.maxDecodingBufferSize
        ).read();
        const gpifData = zip.find(e => e.fileName === 'score.gpif')!.data;

        const xml = new XmlDocument();
        xml.parse(IOHelper.toString(gpifData, settings.importer.encoding));

        const instrumentSet = readFullInstrumentSet(xml);

        let instrumentArticulationsLookup =
            'public static readonly instrumentArticulations: Map<string, InstrumentArticulation> = new Map(\n';
        instrumentArticulationsLookup += '  [\n';

        let instrumentArticulationNames = 'private static _instrumentArticulationNames = new Map<string, string>([\n';

        const nameCounter = new Map<string, number>();

        for (const element of instrumentSet.elements) {
            for (const a of element.articulations) {
                instrumentArticulationsLookup += `    InstrumentArticulation.create(`;
                instrumentArticulationsLookup += `${a.inputMidiNumbers[0]}, `;
                instrumentArticulationsLookup += `${JSON.stringify(element.name)}, `;
                instrumentArticulationsLookup += `${JSON.stringify(a.name)}, `;
                instrumentArticulationsLookup += `${a.staffLine}, `;
                instrumentArticulationsLookup += `${a.outputMidiNumber}, `;
                instrumentArticulationsLookup += `MusicFontSymbol.${MusicFontSymbol[a.noteHeads[0]]}, `;
                instrumentArticulationsLookup += `MusicFontSymbol.${MusicFontSymbol[a.noteHeads[1]]}, `;
                instrumentArticulationsLookup += `MusicFontSymbol.${MusicFontSymbol[a.noteHeads[2]]}`;
                if (a.techniqueSymbol !== MusicFontSymbol.None) {
                    instrumentArticulationsLookup += `, MusicFontSymbol.${MusicFontSymbol[a.techniqueSymbol]}, `;
                    instrumentArticulationsLookup += `TechniqueSymbolPlacement.${TechniqueSymbolPlacement[a.techniqueSymbolPlacement]}`;
                }
                instrumentArticulationsLookup += `),\n`;

                let name = a.name;
                if (nameCounter.has(name)) {
                    const newCount = nameCounter.get(name)! + 1;
                    name += ` ${newCount}`;
                    nameCounter.set(name, newCount);
                } else {
                    nameCounter.set(name, 1);
                }

                const uniqueId = `${element.name}.${a.inputMidiNumbers[0]}`;
                instrumentArticulationNames += `  [${JSON.stringify(name)}, ${`${JSON.stringify(uniqueId)}`}],\n`;
            }
        }

        instrumentArticulationsLookup += '  ].map(articulation => [articulation.uniqueId, articulation])';
        instrumentArticulationsLookup += ');';
        instrumentArticulationNames += ']);';

        const sourceCode = [
            '// BEGIN generated articulations',
            instrumentArticulationsLookup,
            '',
            instrumentArticulationNames,
            '// END generated articulations'
        ].join('\n');

        const expected = await TestPlatform.loadFileAsString('test-data/exporter/articulations.source');
        if (expected !== sourceCode) {
            await TestPlatform.saveFileAsString('test-data/exporter/articulations.source.new', sourceCode);
            throw new Error('Articulations have changed, update the PercussionMapper and update the snapshot file');
        }
    });

    // NOTE: this function could be useful in future if we want to use a real .gp file as "template"
    function readFullInstrumentSet(xml: XmlDocument) {
        const instrumentSetNode = xml
            .findChildElement('GPIF')!
            .findChildElement('Tracks')!
            .findChildElement('Track')!
            .findChildElement('InstrumentSet')!;

        const instrumentSet = new GpifInstrumentSet();

        instrumentSet.name = instrumentSetNode.findChildElement('Name')!.innerText;
        instrumentSet.type = instrumentSetNode.findChildElement('Type')!.innerText;
        instrumentSet.lineCount = Number.parseInt(instrumentSetNode.findChildElement('LineCount')!.innerText, 10);

        for (const elementNode of instrumentSetNode.findChildElement('Elements')!.childElements()) {
            if (elementNode.localName !== 'Element') {
                continue;
            }

            const element = new GpifInstrumentElement(
                elementNode.findChildElement('Name')!.innerText,
                elementNode.findChildElement('Type')!.innerText,
                elementNode.findChildElement('SoundbankName')!.innerText,
                []
            );

            for (const articulationNode of elementNode.findChildElement('Articulations')!.childElements()) {
                if (articulationNode.localName !== 'Articulation') {
                    continue;
                }

                const articulation = new GpifInstrumentArticulation(
                    articulationNode.findChildElement('Name')!.innerText,
                    Number.parseInt(articulationNode.findChildElement('StaffLine')!.innerText, 10),
                    articulationNode
                        .findChildElement('Noteheads')!
                        .innerText.split(' ')
                        .map(t => GpifParser.parseNoteHead(t)),
                    GpifParser.parseTechniqueSymbol(articulationNode.findChildElement('TechniqueSymbol')!.innerText),
                    GpifParser.parseTechniqueSymbolPlacement(
                        articulationNode.findChildElement('TechniquePlacement')!.innerText
                    ),
                    articulationNode
                        .findChildElement('InputMidiNumbers')!
                        .innerText.split(' ')
                        .map(t => Number.parseInt(t, 10)),
                    Number.parseInt(articulationNode.findChildElement('OutputMidiNumber')!.innerText, 10),
                    articulationNode.findChildElement('OutputRSESound')!.innerText
                );

                element.articulations.push(articulation);
            }

            instrumentSet.elements.push(element);
        }

        // we also have to apply the instrument patches
        // this is a bit duplicate from what we already do in the GpifParser but test-focused
        const notationPatchNode = xml
            .findChildElement('GPIF')!
            .findChildElement('Tracks')!
            .findChildElement('Track')!
            .findChildElement('NotationPatch');

        if (notationPatchNode) {
            for (const c of notationPatchNode.childElements()) {
                switch (c.localName) {
                    case 'LineCount':
                        instrumentSet.lineCount = Number.parseInt(c.innerText, 10);
                        break;
                    case 'Elements':
                        for (const e of c.childElements()) {
                            switch (e.localName) {
                                case 'Element':
                                    const elementToPatch = instrumentSet.elements.find(
                                        x => x.name === e.findChildElement('Name')!.innerText
                                    );

                                    for (const a of e.findChildElement('Articulations')!.childElements()) {
                                        const name = a.findChildElement('Name')!.innerText;
                                        const articulationToPatch = elementToPatch!.articulations.find(
                                            p => p.name === name
                                        )!;

                                        for (const ac of a.childElements()) {
                                            switch (ac.localName) {
                                                case 'StaffLine':
                                                    articulationToPatch.staffLine = Number.parseInt(ac.innerText, 10);
                                                    break;
                                            }
                                        }
                                    }

                                    break;
                            }
                        }
                        break;
                }
            }
        }

        return instrumentSet;
    }

    /**
     * This test generates the RSE mapping information for the exporter.
     * To update the code there, run this test and copy the source code from the written file.
     * The test will fail and write a ".new" file if the code changed.
     */
    it('sound-mapper', async () => {
        const settings = new Settings();
        const zip = new ZipReader(
            ByteBuffer.fromBuffer(await TestPlatform.loadFile('test-data/exporter/articulations.gp')),
            settings.importer.maxDecodingBufferSize
        ).read();
        const gpifData = zip.find(e => e.fileName === 'score.gpif')!.data;

        const xml = new XmlDocument();
        xml.parse(IOHelper.toString(gpifData, settings.importer.encoding));

        let instrumentSetCode = 'private static _drumInstrumentSet = GpifInstrumentSet.create(';

        const instrumentSet = readFullInstrumentSet(xml);

        instrumentSetCode += `${JSON.stringify(instrumentSet.name)}, `;
        instrumentSetCode += `${JSON.stringify(instrumentSet.type)}, `;
        instrumentSetCode += `${instrumentSet.lineCount.toString()}, [\n`;

        for (const element of instrumentSet.elements) {
            instrumentSetCode += `  new GpifInstrumentElement(`;
            instrumentSetCode += `${JSON.stringify(element.name)}, `;
            instrumentSetCode += `${JSON.stringify(element.type)}, `;
            instrumentSetCode += `${JSON.stringify(element.soundbankName)}, `;
            instrumentSetCode += `[\n`;

            for (const articulation of element.articulations) {
                instrumentSetCode += '    GpifInstrumentArticulation.template(';
                instrumentSetCode += `${JSON.stringify(articulation.name)}, `;
                instrumentSetCode += `[${articulation.inputMidiNumbers.map(n => n.toString()).join(', ')}], `;
                instrumentSetCode += `${JSON.stringify(articulation.outputRSESound)}`;
                instrumentSetCode += '),\n';
            }

            instrumentSetCode += `  ]),\n`;
        }

        instrumentSetCode += `]);`;

        const sourceCode = ['// BEGIN generated', instrumentSetCode, '// END generated'].join('\n');

        const expected = await TestPlatform.loadFileAsString('test-data/exporter/soundmapper.source');
        if (expected !== sourceCode) {
            await TestPlatform.saveFileAsString('test-data/exporter/soundmapper.source.new', sourceCode);
            throw new Error('RSE instrument set has, update the GpifSoundMapper and update the snapshot file');
        }
    });

    function getInstrumentSet(gp: Uint8Array) {
        const zip = new ZipReader(ByteBuffer.fromBuffer(gp), new Settings().importer.maxDecodingBufferSize);
        const gpifData = zip.read().find(e => e.fileName === 'score.gpif')!.data;
        const xml = new XmlDocument();
        xml.parse(IOHelper.toString(gpifData, ''));
        return readFullInstrumentSet(xml);
    }

    it('drumkit-roundtrip', async () => {
        const inputData = await TestPlatform.loadFile('test-data/exporter/articulations.gp');
        const loaded = ScoreLoader.loadScoreFromBytes(inputData);

        const exported = new Gp7Exporter().export(loaded);

        const expectedInstrumentSet = getInstrumentSet(inputData);
        const actualInstrumentSet = getInstrumentSet(exported);

        // order IS important for the elements and articulations. the InstrumentArticulation is index based.
        expect(actualInstrumentSet.name).toBe(expectedInstrumentSet.name);
        expect(actualInstrumentSet.type).toBe(expectedInstrumentSet.type);
        expect(actualInstrumentSet.lineCount).toBe(expectedInstrumentSet.lineCount);

        const expectedElements = Array.from(expectedInstrumentSet.elements);
        const actualElements = Array.from(actualInstrumentSet.elements);

        for (let i = 0; i < expectedElements.length; i++) {
            const expectedElement = expectedElements[i];
            expect(
                actualElements.length,
                `Element ${i} (${expectedElement.name}) missing in actual file`
            ).toBeGreaterThan(i);
            const actualElement = actualElements[i];

            expect(actualElement.name).toBe(expectedElement.name);
            expect(actualElement.type).toBe(expectedElement.type);
            expect(actualElement.soundbankName).toBe(expectedElement.soundbankName);

            for (let j = 0; j < expectedElement.articulations.length; j++) {
                const expectedArticulation = expectedElement.articulations[j];
                expect(actualElement.articulations.length, `Articulation ${i} missing in actual file`).toBeGreaterThan(
                    j
                );

                const actualArticulation = actualElement.articulations[j];

                expect(actualArticulation.name).toBe(expectedArticulation.name);
                expect(
                    actualArticulation.staffLine,
                    `Wrong staffline for articulation ${actualArticulation.name}`
                ).toBe(expectedArticulation.staffLine);
                expect(
                    actualArticulation.noteHeads.map(s => MusicFontSymbol[s]).join(' '),
                    `Wrong noteHeads for articulation ${actualArticulation.name}`
                ).toBe(expectedArticulation.noteHeads.map(s => MusicFontSymbol[s]).join(' '));
                expect(
                    MusicFontSymbol[actualArticulation.techniqueSymbol],
                    `Wrong techniqueSymbol for articulation ${actualArticulation.name}`
                ).toBe(MusicFontSymbol[expectedArticulation.techniqueSymbol]);
                expect(
                    TechniqueSymbolPlacement[actualArticulation.techniqueSymbolPlacement],
                    `Wrong techniqueSymbolPlacement for articulation ${actualArticulation.name}`
                ).toBe(TechniqueSymbolPlacement[expectedArticulation.techniqueSymbolPlacement]);
                expect(
                    actualArticulation.inputMidiNumbers.map(i => i.toString()).join(','),
                    `Wrong inputMidiNumbers for articulation ${actualArticulation.name}`
                ).toBe(expectedArticulation.inputMidiNumbers.map(i => i.toString()).join(','));
                expect(
                    actualArticulation.outputMidiNumber,
                    `Wrong outputMidiNumber for articulation ${actualArticulation.name}`
                ).toBe(expectedArticulation.outputMidiNumber);
                expect(
                    actualArticulation.outputRSESound,
                    `Wrong outputRSESound for articulation ${actualArticulation.name}`
                ).toBe(expectedArticulation.outputRSESound);
            }

            expect(
                actualElement.articulations.length,
                `articulation length mismatch on element ${expectedElement.name}`
            ).toBe(expectedElement.articulations.length);
        }

        expect(actualInstrumentSet.elements.length).toBe(expectedInstrumentSet.elements.length);

        // await TestPlatform.saveFile('test-data/exporter/articulations.exported.gp', exported);
    });

    it('articulation-names-roundtrip', async () => {
        const loaded = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/exporter/articulations.gp')
        );
        const expected = loaded.tracks[0].percussionArticulations;
        expect(expected.length).toBeGreaterThan(90);
        // the names Guitar Pro shows, without the numbering of the alphaTex identifiers
        expect(expected[0].name).toBe('Snare (hit)');
        expect(expected.filter(a => a.name === 'Kick (hit)').length).toBe(2);
        // a name the default kit does not know is exported as it is
        expected[1].name = 'Snare (custom)';

        const actual = ScoreLoader.loadScoreFromBytes(exportGp7(loaded)).tracks[0].percussionArticulations;
        expect(actual.map(a => a.name).join('|')).toBe(expected.map(a => a.name).join('|'));
    });

    function readTuningFlags(exported: Uint8Array): boolean[] {
        const settings = new Settings();
        const zip = new ZipReader(ByteBuffer.fromBuffer(exported), settings.importer.maxDecodingBufferSize).read();
        const gpif = IOHelper.toString(zip.find(e => e.fileName === 'score.gpif')!.data, settings.importer.encoding);
        const xml = new XmlDocument();
        xml.parse(gpif);

        const flags: boolean[] = [];
        for (const track of xml.findChildElement('GPIF')!.findChildElement('Tracks')!.childElements()) {
            const staffProps = track
                .findChildElement('Staves')!
                .findChildElement('Staff')!
                .findChildElement('Properties')!;
            let tuningFlat = false;
            let flat = false;
            for (const prop of staffProps.childElements()) {
                const name = prop.getAttribute('name');
                if (name === 'Tuning') {
                    flat = prop.findChildElement('Flat') !== null;
                } else if (name === 'TuningFlat') {
                    tuningFlat = true;
                }
            }
            // both are written together
            expect(tuningFlat).toBe(flat);
            flags.push(flat);
        }
        return flags;
    }

    it('tuning-alteration', async () => {
        const expected = (await loadScore('guitarpro8/tuning-alteration.gp'))!;
        const exported = exportGp7(expected);

        // tunings without accidentals keep the flat preference
        expect(readTuningFlags(exported)).toEqual([false, true, false, true]);

        const actual = prepareImporterWithBytes(exported).readScore();
        for (let i = 0; i < expected.tracks.length; i++) {
            const expectedTuning = expected.tracks[i].staves[0].stringTuning;
            const actualTuning = actual.tracks[i].staves[0].stringTuning;
            expect(actualTuning.pitches.map(p => p.toString())).toEqual(expectedTuning.pitches.map(p => p.toString()));
        }
    });

    it('tuning-alteration-mixed', async () => {
        // Guitar Pro has one preference per tuning: mixed spellings are written with flats
        const score = ScoreLoader.loadAlphaTex('\\tuning (D#4 Bb3 Gb3 C#3 Ab2 Eb2) . 0.6');
        expect(readTuningFlags(exportGp7(score))).toEqual([true]);

        const sharp = ScoreLoader.loadAlphaTex('\\tuning (D#4 A#3 F#3 C#3 G#2 D#2) . 0.6');
        expect(readTuningFlags(exportGp7(sharp))).toEqual([false]);
    });

    it('track-color', () => {
        const score = ScoreLoader.loadAlphaTex('\\track { color "rgb(1,2,3)" } . 3.3.4 \\track . 3.3.4');
        score.tracks[1].color = Color.fromJson('var(--track)')!;
        const tracks = prepareImporterWithBytes(exportGp7(score)).readScore().tracks;
        expect(tracks[0].color.rgba).toBe('#010203');
        // Guitar Pro has only RGB colors
        expect(tracks[1].color.rgba).toBe('#C80000');
    });
});

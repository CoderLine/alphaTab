import { describe, expect, it } from 'vitest';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { Gp7To8Importer } from '@coderline/alphatab/importer/Gp7To8Importer';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { type Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { BendType } from '@coderline/alphatab/model/BendType';
import { Clef } from '@coderline/alphatab/model/Clef';
import { FermataType } from '@coderline/alphatab/model/Fermata';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import type { MasterBar } from '@coderline/alphatab/model/MasterBar';
import type { Note } from '@coderline/alphatab/model/Note';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import type { Score } from '@coderline/alphatab/model/Score';
import { SimileMark } from '@coderline/alphatab/model/SimileMark';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { Settings } from '@coderline/alphatab/Settings';
import { GpImporterTestHelper } from 'test/importer/GpImporterTestHelper';
import { TestPlatform } from 'test/TestPlatform';
import { AutomationType } from '@coderline/alphatab/model/Automation';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { PlaybackInformation } from '@coderline/alphatab/model/PlaybackInformation';
import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { GpifWriter } from '@coderline/alphatab/exporter/GpifWriter';
import { GpifParser } from '@coderline/alphatab/importer/GpifParser';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { XmlDocument } from '@coderline/alphatab/xml/XmlDocument';

describe('Gp7ImporterTest', () => {
    async function prepareImporterWithFile(name: string): Promise<Gp7To8Importer> {
        const data = await TestPlatform.loadFile(`test-data/${name}`);
        return prepareImporterWithBytes(data);
    }

    function prepareImporterWithBytes(buffer: Uint8Array) {
        const readerBase: Gp7To8Importer = new Gp7To8Importer();
        readerBase.init(ByteBuffer.fromBuffer(buffer), new Settings());
        return readerBase;
    }

    it('score-info', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/score-info.gp');
        const score: Score = reader.readScore();
        expect(score.title).toBe('Title');
        expect(score.subTitle).toBe('Subtitle');
        expect(score.artist).toBe('Artist');
        expect(score.album).toBe('Album');
        expect(score.words).toBe('Words');
        expect(score.music).toBe('Music');
        expect(score.copyright).toBe('Copyright');
        expect(score.tab).toBe('Tab');
        expect(score.instructions).toBe('Instructions');
        expect(score.notices).toBe('Notice1\nNotice2');
        expect(score.masterBars.length).toBe(5);
        expect(score.tracks.length).toBe(2);
        expect(score.tracks[0].name).toBe('Track 1');
        expect(score.tracks[1].name).toBe('Track 2');
    });

    it('notes', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/notes.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkNotes(score);
    });

    it('time-signatures', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/time-signatures.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTimeSignatures(score);
    });

    it('dead', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/dead.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkDead(score);
    });

    it('grace-values-by-number', () => {
        // Guitar Pro 8 stores the playback time of the whole group and draws the values by the number of grace beats
        const source = ScoreLoader.loadAlphaTex(
            'C4.2 D4 {gr} C4.2 | C4.2 D4 {gr} E4 {gr} C4.2 | C4.2 D4 {gr} E4 {gr} F4 {gr} C4.2 | C4.2 D4 {gr ob} C4.2'
        );
        const doc = new XmlDocument();
        doc.parse(new GpifWriter().writeXml(source));
        const root = doc.firstElement!;
        const rhythms = root.findChildElement('Rhythms')!;
        const rhythm = rhythms.addElement('Rhythm');
        rhythm.attributes.set('id', '1000');
        rhythm.addElement('NoteValue').innerText = 'Quarter';
        rhythm.addElement('AugmentationDot').attributes.set('count', '1');
        for (const beat of root.findChildElement('Beats')!.getElementsByTagName('Beat')) {
            if (beat.findChildElement('GraceNotes') !== null) {
                beat.findChildElement('Rhythm')!.attributes.set('ref', '1000');
            }
        }

        const parser = new GpifParser();
        parser.parseXml(doc.toFormattedString('', true), new Settings());
        const values = parser.score.tracks[0].staves[0].bars.map(b =>
            b.voices[0].beats
                .filter(beat => beat.graceType !== GraceType.None)
                .map(beat => `${beat.duration as number}${'.'.repeat(beat.dots)}`)
                .join(' ')
        );
        expect(values).toEqual(['8', '16 16', '32 32 32', '8']);
    });

    it('grace', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/grace.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkGrace(score);
    });

    it('accentuations', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/accentuations.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkAccentuations(score, true);
    });

    it('harmonics', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/harmonics.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkHarmonics(score);
    });

    it('hammer', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/hammer.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkHammer(score);
    });

    it('bend', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/bends.gp');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].bendType).toBe(BendType.Bend);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].bendPoints!.length).toBe(2);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].bendPoints![0].offset).toBe(0);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].bendPoints![0].value).toBe(0);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].bendPoints![1].offset).toBe(60);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].bendPoints![1].value).toBe(4);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].bendType).toBe(BendType.Bend);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].bendPoints!.length).toBe(2);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].bendPoints![0].offset).toBe(0);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].bendPoints![0].value).toBe(0);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].bendPoints![1].offset).toBe(60);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].bendPoints![1].value).toBe(4);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendType).toBe(BendType.BendRelease);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints!.length).toBe(4);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints![0].offset).toBe(0);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints![0].value).toBe(0);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints![1].offset).toBe(30);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints![1].value).toBe(12);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints![2].offset).toBe(30);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints![2].value).toBe(12);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints![3].offset).toBe(60);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].bendPoints![3].value).toBe(6);
    });

    it('bends-advanced', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/bends-advanced.gp');
        const score: Score = reader.readScore();

        // Simple Standalone Bends

        // // Bar 1
        let note: Note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.BendRelease);
        expect(note.bendPoints!.length).toBe(4);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(10.2, 3);
        expect(note.bendPoints![1].value).toBe(4);
        expect(note.bendPoints![2].offset).toBeCloseTo(20.4, 3);
        expect(note.bendPoints![2].value).toBe(4);
        expect(note.bendPoints![3].offset).toBeCloseTo(30, 3);
        expect(note.bendPoints![3].value).toBe(0);

        // // Bar 2
        note = score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(59.4, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[1].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.BendRelease);
        expect(note.bendPoints!.length).toBe(4);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(10.2, 3);
        expect(note.bendPoints![1].value).toBe(4);
        expect(note.bendPoints![2].offset).toBeCloseTo(45.6, 3);
        expect(note.bendPoints![2].value).toBe(4);
        expect(note.bendPoints![3].offset).toBeCloseTo(59.4, 3);
        expect(note.bendPoints![3].value).toBe(0);

        // // Bar 3
        note = score.tracks[0].staves[0].bars[2].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Prebend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBeCloseTo(60, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[2].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.PrebendBend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(6);

        // // Bar 4
        note = score.tracks[0].staves[0].bars[3].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.PrebendRelease);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(0);

        // // Bar 5
        note = score.tracks[0].staves[0].bars[4].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(14.4, 3);
        expect(note.bendPoints![1].value).toBe(8);

        note = score.tracks[0].staves[0].bars[4].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.BendRelease);
        expect(note.bendPoints!.length).toBe(4);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(9, 3);
        expect(note.bendPoints![1].value).toBe(8);
        expect(note.bendPoints![2].offset).toBeCloseTo(20.4, 3);
        expect(note.bendPoints![2].value).toBe(8);
        expect(note.bendPoints![3].offset).toBeCloseTo(31.2, 3);
        expect(note.bendPoints![3].value).toBe(4);

        // // Bar 6
        note = score.tracks[0].staves[0].bars[5].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Prebend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(8);
        expect(note.bendPoints![1].offset).toBeCloseTo(60, 3);
        expect(note.bendPoints![1].value).toBe(8);

        note = score.tracks[0].staves[0].bars[5].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.PrebendBend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(8);
        expect(note.bendPoints![1].offset).toBeCloseTo(16.2, 3);
        expect(note.bendPoints![1].value).toBe(12);

        // // Bar 7
        note = score.tracks[0].staves[0].bars[6].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.PrebendRelease);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(8);
        expect(note.bendPoints![1].offset).toBeCloseTo(14.4, 3);
        expect(note.bendPoints![1].value).toBe(4);

        // // Bar 8
        note = score.tracks[0].staves[0].bars[7].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        // // Bar 9
        note = score.tracks[0].staves[0].bars[8].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.BendRelease);
        expect(note.bendPoints!.length).toBe(4);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(10.2, 3);
        expect(note.bendPoints![1].value).toBe(4);
        expect(note.bendPoints![2].offset).toBeCloseTo(20.4, 3);
        expect(note.bendPoints![2].value).toBe(4);
        expect(note.bendPoints![3].offset).toBeCloseTo(30, 3);
        expect(note.bendPoints![3].value).toBe(0);
        // Combined Bends

        // // Bar 10
        note = score.tracks[0].staves[0].bars[9].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[9].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.Release);
        expect(note.isContinuedBend).toBe(true);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(0);

        note = score.tracks[0].staves[0].bars[9].voices[0].beats[2].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.isContinuedBend).toBe(false);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        // // Bar 11
        note = score.tracks[0].staves[0].bars[10].voices[0].beats[0].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[10].voices[0].beats[1].notes[0];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.isContinuedBend).toBe(true);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(8);

        note = score.tracks[0].staves[0].bars[10].voices[0].beats[2].notes[0];
        expect(note.bendType).toBe(BendType.Release);
        expect(note.isContinuedBend).toBe(true);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(8);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[10].voices[0].beats[3].notes[0];
        expect(note.bendType).toBe(BendType.Release);
        expect(note.isContinuedBend).toBe(true);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(0);

        // Grace Bends

        // // Bar 12
        note = score.tracks[0].staves[0].bars[11].voices[0].beats[0].notes[0];
        expect(note.beat.graceType).toBe(GraceType.BeforeBeat);
        expect(note.beat.graceSlash).toBe(true);
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        // // Bar 13
        note = score.tracks[0].staves[0].bars[12].voices[0].beats[0].notes[0];
        expect(note.beat.graceType).toBe(GraceType.BeforeBeat);
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[12].voices[0].beats[1].notes[0];
        expect(note.isContinuedBend).toBe(true);
        expect(note.bendType).toBe(BendType.Hold);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBeCloseTo(60, 3);
        expect(note.bendPoints![1].value).toBe(4);

        // // Bar 14
        note = score.tracks[0].staves[0].bars[13].voices[0].beats[0].notes[0];
        expect(note.beat.graceType).toBe(GraceType.OnBeat);
        expect(note.beat.graceSlash).toBe(false);
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(18, 3);
        expect(note.bendPoints![1].value).toBe(1);

        note = score.tracks[0].staves[0].bars[13].voices[0].beats[1].notes[0];
        expect(note.isContinuedBend).toBe(true);
        expect(note.bendType).toBe(BendType.Hold);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(1);
        expect(note.bendPoints![1].offset).toBeCloseTo(60, 3);
        expect(note.bendPoints![1].value).toBe(1);

        // // Bar 15
        note = score.tracks[0].staves[0].bars[14].voices[0].beats[0].notes[0];
        expect(note.beat.graceType).toBe(GraceType.BeforeBeat);
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[14].voices[0].beats[1].notes[0];
        expect(note.fret).toBe(12);
        expect(note.isTieDestination).toBe(true);
        expect(note.isContinuedBend).toBe(true);
        expect(note.bendType).toBe(BendType.Hold);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(4);
        expect(note.bendPoints![1].offset).toBeCloseTo(60, 3);
        expect(note.bendPoints![1].value).toBe(4);

        note = score.tracks[0].staves[0].bars[14].voices[0].beats[1].notes[1];
        expect(note.fret).toBe(10);
        expect(note.isContinuedBend).toBe(false);
        expect(note.hasBend).toBe(false);
        expect(note.bendType).toBe(BendType.None);
        note = score.tracks[0].staves[0].bars[15].voices[0].beats[0].notes[0];
        expect(note.fret).toBe(10);
        expect(note.bendType).toBe(BendType.None);

        // // Bar 16
        note = score.tracks[0].staves[0].bars[15].voices[0].beats[0].notes[1];
        expect(note.bendType).toBe(BendType.Bend);
        expect(note.bendPoints!.length).toBe(2);
        expect(note.bendPoints![0].offset).toBeCloseTo(0, 3);
        expect(note.bendPoints![0].value).toBe(0);
        expect(note.bendPoints![1].offset).toBeCloseTo(15, 3);
        expect(note.bendPoints![1].value).toBe(4);
    });

    it('whammy-advanced', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/whammy-advanced.gp');
        const score: Score = reader.readScore();

        // Bar 1
        let beat: Beat = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.Dive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(0);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(45, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-4);

        beat = score.tracks[0].staves[0].bars[0].voices[0].beats[2];
        expect(beat.whammyBarType).toBe(WhammyType.PrediveDive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(-4);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(60, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-16);

        // Bar 2
        beat = score.tracks[0].staves[0].bars[1].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.Dip);
        expect(beat.whammyBarPoints!.length).toBe(3);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(0);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(15, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-16);
        expect(beat.whammyBarPoints![2].offset).toBeCloseTo(30, 3);
        expect(beat.whammyBarPoints![2].value).toBe(0);

        beat = score.tracks[0].staves[0].bars[1].voices[0].beats[2];
        expect(beat.whammyBarType).toBe(WhammyType.Dip);
        expect(beat.whammyBarPoints!.length).toBe(4);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(0);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(14.4, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-12);
        expect(beat.whammyBarPoints![2].offset).toBeCloseTo(31.8, 3);
        expect(beat.whammyBarPoints![2].value).toBe(-12);
        expect(beat.whammyBarPoints![3].offset).toBeCloseTo(53.4, 3);
        expect(beat.whammyBarPoints![3].value).toBe(0);

        // Bar 3
        beat = score.tracks[0].staves[0].bars[2].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.Dip);
        expect(beat.whammyBarPoints!.length).toBe(3);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(0);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(15, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-16);
        expect(beat.whammyBarPoints![2].offset).toBeCloseTo(30, 3);
        expect(beat.whammyBarPoints![2].value).toBe(0);

        beat = score.tracks[0].staves[0].bars[2].voices[0].beats[2];
        expect(beat.whammyBarType).toBe(WhammyType.Dip);
        expect(beat.whammyBarPoints!.length).toBe(4);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(0);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(14.4, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-12);
        expect(beat.whammyBarPoints![2].offset).toBeCloseTo(31.8, 3);
        expect(beat.whammyBarPoints![2].value).toBe(-12);
        expect(beat.whammyBarPoints![3].offset).toBeCloseTo(53.4, 3);
        expect(beat.whammyBarPoints![3].value).toBe(0);

        // Bar 4
        beat = score.tracks[0].staves[0].bars[3].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.Predive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(-8);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(60, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-8);

        // Bar 5
        beat = score.tracks[0].staves[0].bars[4].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.PrediveDive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(-4);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(30, 3);
        expect(beat.whammyBarPoints![1].value).toBe(0);

        // Bar 6
        beat = score.tracks[0].staves[0].bars[5].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.PrediveDive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(-4);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(29.4, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-12);

        beat = score.tracks[0].staves[0].bars[5].voices[0].beats[1];
        expect(beat.whammyBarType).toBe(WhammyType.Dive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(-12);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(45.6, 3);
        expect(beat.whammyBarPoints![1].value).toBe(0);

        // Bar 7
        beat = score.tracks[0].staves[0].bars[6].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.Dive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(0);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(45, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-4);

        beat = score.tracks[0].staves[0].bars[6].voices[0].beats[1];
        expect(beat.whammyBarType).toBe(WhammyType.Hold);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(-4);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(60, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-4);

        // Bar 8
        beat = score.tracks[0].staves[0].bars[7].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.Dive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(-4);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(46.2, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-12);

        beat = score.tracks[0].staves[0].bars[7].voices[0].beats[1];
        expect(beat.whammyBarType).toBe(WhammyType.Dive);
        expect(beat.whammyBarPoints!.length).toBe(2);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(-12);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(44.4, 3);
        expect(beat.whammyBarPoints![1].value).toBe(8);

        // Bar 9
        beat = score.tracks[0].staves[0].bars[8].voices[0].beats[0];
        expect(beat.whammyBarType).toBe(WhammyType.Dip);
        expect(beat.whammyBarPoints!.length).toBe(3);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(8);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(15, 3);
        expect(beat.whammyBarPoints![1].value).toBe(12);
        expect(beat.whammyBarPoints![2].offset).toBeCloseTo(30, 3);
        expect(beat.whammyBarPoints![2].value).toBe(0);

        beat = score.tracks[0].staves[0].bars[8].voices[0].beats[1];
        expect(beat.whammyBarType).toBe(WhammyType.Dip);
        expect(beat.whammyBarPoints!.length).toBe(3);
        expect(beat.whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(beat.whammyBarPoints![0].value).toBe(0);
        expect(beat.whammyBarPoints![1].offset).toBeCloseTo(15, 3);
        expect(beat.whammyBarPoints![1].value).toBe(-4);
        expect(beat.whammyBarPoints![2].offset).toBeCloseTo(30, 3);
        expect(beat.whammyBarPoints![2].value).toBe(0);
    });

    it('tremolo', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/tremolo.gp');
        const score: Score = reader.readScore();

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].whammyBarPoints!.length).toBe(3);

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].whammyBarPoints![0].value).toBe(0);

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].whammyBarPoints![1].offset).toBeCloseTo(30, 3);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].whammyBarPoints![1].value).toBe(-4);

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].whammyBarPoints![2].offset).toBeCloseTo(60, 3);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].whammyBarPoints![2].value).toBe(0);

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].whammyBarPoints!.length).toBe(2);

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].whammyBarPoints![0].value).toBe(-4);

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].whammyBarPoints![1].offset).toBeCloseTo(60, 3);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].whammyBarPoints![1].value).toBe(0);

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].whammyBarPoints!.length).toBe(2);

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].whammyBarPoints![0].value).toBe(0);

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].whammyBarPoints![1].offset).toBeCloseTo(30, 3);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].whammyBarPoints![1].value).toBe(-4);

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints!.length).toBe(4);

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints![0].offset).toBeCloseTo(0, 3);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints![0].value).toBe(-4);

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints![1].offset).toBeCloseTo(15, 3);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints![1].value).toBe(-12);

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints![2].offset).toBeCloseTo(30.6, 3);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints![2].value).toBe(-12);

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints![3].offset).toBeCloseTo(45, 3);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].whammyBarPoints![3].value).toBe(0);
    });

    it('slides', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/slides.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkSlides(score);
    });

    it('vibrato', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/vibrato.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkVibrato(score, VibratoType.Slight);
    });

    it('trills', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/trills.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTrills(score);
    });

    it('other-effects', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/other-effects.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkOtherEffects(score, true);
    });

    it('fingering', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/fingering.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkFingering(score);
    });

    it('stroke', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/strokes.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkStroke(score);
    });

    it('tuplets', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/tuplets.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTuplets(score);
    });

    it('ranges', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/ranges.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkRanges(score);
    });

    it('effects', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/effects.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkEffects(score);
    });

    it('serenade', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/serenade.gp');
        reader.readScore();
        // only Check reading
    });

    it('strings', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/strings.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkStrings(score);
    });

    it('key-signatures', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/key-signatures.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkKeySignatures(score);
    });

    it('chords', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/chords.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkChords(score);
    });

    it('colors', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/colors.gp');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkColors(score);
    });

    it('tremolo-vibrato', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/tremolo-vibrato.gp');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].vibrato).toBe(VibratoType.Slight);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].vibrato).toBe(VibratoType.Wide);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[1].vibrato).toBe(VibratoType.Slight);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].vibrato).toBe(VibratoType.Slight);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].vibrato).toBe(VibratoType.Wide);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].vibrato).toBe(VibratoType.Wide);
    });

    it('ottavia', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/ottavia.gp');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].clefOttava).toBe(Ottavia._8va);
        expect(score.tracks[0].staves[0].bars[1].clefOttava).toBe(Ottavia._8vb);
        expect(score.tracks[0].staves[0].bars[2].clefOttava).toBe(Ottavia._15ma);
        expect(score.tracks[0].staves[0].bars[3].clefOttava).toBe(Ottavia._15mb);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].ottava).toBe(Ottavia._8va);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[1].ottava).toBe(Ottavia._8vb);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[2].ottava).toBe(Ottavia._15ma);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[3].ottava).toBe(Ottavia._15mb);
    });

    it('simile-mark', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/simile-mark.gp');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].simileMark).toBe(SimileMark.None);
        expect(score.tracks[0].staves[0].bars[1].simileMark).toBe(SimileMark.Simple);
        expect(score.tracks[0].staves[0].bars[2].simileMark).toBe(SimileMark.None);
        expect(score.tracks[0].staves[0].bars[3].simileMark).toBe(SimileMark.None);
        expect(score.tracks[0].staves[0].bars[4].simileMark).toBe(SimileMark.FirstOfDouble);
        expect(score.tracks[0].staves[0].bars[5].simileMark).toBe(SimileMark.SecondOfDouble);
    });

    it('anacrusis', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/anacrusis.gp');
        const score: Score = reader.readScore();
        expect(score.masterBars[0].isAnacrusis).toBe(true);
        expect(score.masterBars[0].calculateDuration()).toBe(1920);
        expect(score.masterBars[1].calculateDuration()).toBe(3840);
    });

    it('left-hand-tap', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/left-hand-tap.gp');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].isLeftHandTapped).toBe(true);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].notes[0].isLeftHandTapped).toBe(true);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].notes[0].isLeftHandTapped).toBe(true);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[6].notes[0].isLeftHandTapped).toBe(true);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[9].notes[0].isLeftHandTapped).toBe(true);
    });

    it('fermata', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/fermata.gp');
        const score: Score = reader.readScore();
        expect(score.masterBars[0].fermata!.size).toBe(5);
        expect(score.masterBars[1].fermata!.size).toBe(5);
        expect(score.masterBars[2].fermata!.size).toBe(5); // Short
        const offsets = [
            0,
            (MidiUtils.QuarterTime * (1 / 2)) | 0,
            (MidiUtils.QuarterTime * (1 / 1)) | 0,
            (MidiUtils.QuarterTime * (2 / 1)) | 0,
            (MidiUtils.QuarterTime * (3 / 1)) | 0
        ];
        const types: FermataType[] = [FermataType.Short, FermataType.Medium, FermataType.Long];
        for (let i = 0; i < 3; i++) {
            const masterBar: MasterBar = score.masterBars[i];
            expect(masterBar.fermata!.size).toBe(5);
            for (const offset of offsets) {
                const fermata = masterBar.fermata!.get(offset);
                expect(fermata).toBeTruthy();
                expect(fermata!.type).toBe(types[i]);
            }
            const beats: Beat[] = score.tracks[0].staves[0].bars[i].voices[0].beats;
            for (const beat of beats) {
                const fermata = masterBar.fermata!.get(beat.playbackStart);
                const beatFermata = beat.fermata;
                expect(beatFermata).toBeTruthy();
                expect(fermata).toBeTruthy();
                expect(beatFermata!.type).toBe(types[i]);
                expect(fermata!.type).toBe(types[i]);
            }
        }
    });

    it('pick-slide', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/pick-slide.gp');
        const score: Score = reader.readScore();

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideUp
        );
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].fret).toBe(10);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].fret).toBe(10);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].fret).toBe(10);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[3].notes[0].fret).toBe(0);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideUp
        );
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].fret).toBe(0);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].notes[0].fret).toBe(10);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].notes[0].fret).toBe(10);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[3].notes[0].fret).toBe(5);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].notes[0].fret).toBe(20);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[1].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[1].notes[0].fret).toBe(12);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[2].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[2].notes[0].fret).toBe(5);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].notes[0].fret).toBe(0);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].notes[0].fret).toBe(20);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].notes[0].fret).toBe(12);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[2].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideUp
        );
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[2].notes[0].fret).toBe(5);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[3].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideUp
        );
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[3].notes[0].fret).toBe(10);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].notes[0].slideOutType).toBe(
            SlideOutType.PickSlideDown
        );
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].notes[0].fret).toBe(20);
    });

    it('beat-lyrics', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/beat-lyrics.gp');
        const score: Score = reader.readScore();
        const staff = score.tracks[0].staves[0];
        // the track text does not produce the lyrics of the beats, the beats win and the text is rebuilt
        expect(staff.lyrics!.length).toBe(1);
        const verse = staff.lyrics![0];
        expect(verse.text).toBe('This is a test+file for lyrics');
        expect(verse.getSyllableAt(staff.bars[0].voices[0].beats[0])).toBe('This');
        expect(verse.getSyllableAt(staff.bars[0].voices[0].beats[3])).toBe('test file');
        expect(verse.getSyllableAt(staff.bars[1].voices[0].beats[1])).toBe('lyrics');
        expect(verse.getSyllableAt(staff.bars[1].voices[0].beats[2])).toBe('');
    });

    it('lyrics-null', async () => {
        // five lines of blank text (some with line breaks) are no lyrics
        const score = (await prepareImporterWithFile('guitarpro7/lyrics-null.gp')).readScore();
        expect(score.tracks[0].staves[0].lyrics).toBe(null);
        const template = (await prepareImporterWithFile('guitarpro7/lyrics-template.gp')).readScore();
        for (const track of template.tracks) {
            expect(track.staves[0].lyrics).toBe(null);
        }
    });

    it('lyrics-per-track-decision', () => {
        const source = ScoreLoader.loadAlphaTex(`
            \\track "Consistent" \\instrument piano \\lyrics "[Chorus]Hal-le-lu-jah" C4 D4 E4 F4
            \\track "Changed" \\instrument piano \\lyrics "Joy to the world" C4 D4 E4 F4
            \\track "TextOnly" \\instrument piano \\lyrics "Ah_ _ men" C4 D4 E4 F4
        `);
        const doc = new XmlDocument();
        doc.parse(new GpifWriter().writeXml(source));
        const tracks = doc.firstElement!.findChildElement('Tracks')!.getElementsByTagName('Track');
        tracks[1].findChildElement('Lyrics')!.getElementsByTagName('Text', true)[0].setCData('Some other text');
        const textOnlyBeats = new Set<string>(
            source.tracks[2].staves[0].bars[0].voices[0].beats.map(b => b.id.toString())
        );
        for (const beat of doc.firstElement!.findChildElement('Beats')!.getElementsByTagName('Beat')) {
            const lyrics = beat.findChildElement('Lyrics');
            if (lyrics !== null && textOnlyBeats.has(beat.getAttribute('id'))) {
                // an element the parser does not know
                lyrics.localName = 'NoLyrics';
            }
        }

        const parser = new GpifParser();
        parser.parseXml(doc.toFormattedString('', true), new Settings());
        const score = parser.score;

        // the text produces the beat lyrics: kept with its comment
        expect(score.tracks[0].staves[0].lyrics!.map(v => v.text)).toEqual(['[Chorus]Hal-le-lu-jah']);
        // the beat lyrics differ from the text: the beat lyrics win, only for this track
        expect(score.tracks[1].staves[0].lyrics!.map(v => v.text)).toEqual(['Joy to the world']);
        // no beat lyrics: the text is used
        const textOnly = score.tracks[2].staves[0].lyrics![0];
        expect(textOnly.text).toBe('Ah_ _ men');
        expect(textOnly.getConnector(0)).toBe(LyricsConnector.Extender);
    });

    it('lyrics-beat-lines-literal', () => {
        const source = ScoreLoader.loadAlphaTex('\\track "T" \\instrument piano C4 D4 E4 F4');
        const sourceStaff = source.tracks[0].staves[0];
        const sourceVerse = sourceStaff.getOrAddVerse(0, 0, 0);
        sourceVerse.setSyllable(0, 'a\\b', LyricsConnector.Hyphen);
        sourceVerse.setSyllable(1, 'c~d');
        sourceVerse.setSyllable(2, 'e‿f', LyricsConnector.Extender);
        const doc = new XmlDocument();
        doc.parse(new GpifWriter().writeXml(source));
        // a text that differs from the beat lines, so the verse comes from the beat lines
        const tracks = doc.firstElement!.findChildElement('Tracks')!.getElementsByTagName('Track');
        tracks[0].findChildElement('Lyrics')!.getElementsByTagName('Text', true)[0].setCData('x');

        const parser = new GpifParser();
        parser.parseXml(doc.toFormattedString('', true), new Settings());
        const verse = parser.score.tracks[0].staves[0].lyrics![0];
        expect(verse.getSyllable(0)).toBe('a\\b');
        expect(verse.getConnector(0)).toBe(LyricsConnector.Hyphen);
        expect(verse.getSyllable(1)).toBe('c~d');
        expect(verse.getConnector(1)).toBe(LyricsConnector.None);
        expect(verse.getSyllable(2)).toBe('e‿f');
        expect(verse.getConnector(2)).toBe(LyricsConnector.Extender);
    });

    it('reused-bar-and-voice-ids', () => {
        const source = ScoreLoader.loadAlphaTex(`
            \\track "T"
            3.3.4 5.3.4 7.3.4 5.3.4 | \\clef F4 5.2.2 7.2.2 | 0.6.1 | 0.6.1 | 0.6.1
        `);
        const doc = new XmlDocument();
        doc.parse(new GpifWriter().writeXml(source));
        const root = doc.firstElement!;
        // the third and fourth measure use the bars of the first two, the fifth has an own bar with the first voice
        const barsOfMasterBars = root
            .findChildElement('MasterBars')!
            .getElementsByTagName('MasterBar')
            .map(m => m.findChildElement('Bars')!);
        barsOfMasterBars[2].innerText = barsOfMasterBars[0].innerText;
        barsOfMasterBars[3].innerText = barsOfMasterBars[1].innerText;
        const voicesOfBars = root
            .findChildElement('Bars')!
            .getElementsByTagName('Bar')
            .map(b => b.findChildElement('Voices')!);
        voicesOfBars[4].innerText = voicesOfBars[0].innerText;

        const parser = new GpifParser();
        parser.parseXml(doc.toFormattedString('', true), new Settings());

        const bars = parser.score.tracks[0].staves[0].bars;
        expect(bars.map(b => b.voices.length)).toEqual([1, 1, 1, 1, 1]);
        expect(bars.map(b => b.voices[0].beats.map(x => x.notes[0].fret.toString()).join(' '))).toEqual([
            '3 5 7 5',
            '5 7',
            '3 5 7 5',
            '5 7',
            '3 5 7 5'
        ]);
        expect(bars[1].clef).toBe(Clef.F4);
        expect(bars[3].clef).toBe(Clef.F4);
        expect(new Set<number>(bars.map(b => b.id)).size).toBe(5);
        for (let i = 0; i < bars.length; i++) {
            expect(bars[i].index).toBe(i);
            expect(bars[i].voices[0].bar === bars[i]).toBe(true);
            expect(bars[i].nextBar === (i < bars.length - 1 ? bars[i + 1] : null)).toBe(true);
        }
    });

    it('velocity-with-fraction', () => {
        const source = ScoreLoader.loadAlphaTex(
            ':4 0.6{playbackVelocity 60} 1.6{playbackVelocity 60} 2.6{playbackVelocity 60} 3.6{playbackVelocity 60}'
        );
        const doc = new XmlDocument();
        doc.parse(new GpifWriter().writeXml(source));
        const written = ['0.992188', '1.0', '1', '0'];
        const notes = doc.firstElement!.findChildElement('Notes')!.getElementsByTagName('Note');
        expect(notes.length).toBe(written.length);
        for (let i = 0; i < notes.length; i++) {
            notes[i].findChildElement('Velocity')!.innerText = written[i];
        }
        const parser = new GpifParser();
        parser.parseXml(doc.toFormattedString('', true), new Settings());

        const beats = parser.score.tracks[0].staves[0].bars[0].voices[0].beats;
        expect(beats.map(b => b.notes[0].playbackVelocity)).toEqual([null, null, 1, 0]);
    });

    it('track-mixer-roundtrip', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track "Full Left" { volume 16 balance 0 } 3.1.4 5.1.4 | 7.1.2
            \\track "Center" { volume 9 balance 8 } 0.6.2 3.6.2 | 0.6.1
            \\track "Right" { volume 2 balance 13 } 2.4.4 r.4 | 2.4.2
            \\track "Silent" { volume 0 balance 16 } 0.2.1 | 1.2.1
        `);
        const imported = prepareImporterWithBytes(new Gp7Exporter().export(score, null)).readScore();

        expect(imported.tracks.map(t => t.playbackInfo.volume)).toEqual([16, 9, 2, 0]);
        expect(imported.tracks.map(t => t.playbackInfo.balance)).toEqual([0, 8, 13, 16]);
    });

    it('track-mixer-channel-strip', () => {
        const unrelated = '0.5 0.5 0.5 0.5 0.5 0.5 0.5 0.5 0.5 1 0.5';
        const channelStrips = [
            `${unrelated} 0.33 0.71 0.5 0.5 0.5`,
            `${unrelated} 0.999 0.0624 0.5 0.5 0.5`,
            // unreadable values fall back to a centered pan and the Guitar Pro default volume
            `${unrelated} left loud 0.5 0.5 0.5`,
            // volume missing
            `${unrelated} 0.25`,
            // pan and volume missing
            unrelated
        ];
        const doc = new XmlDocument();
        doc.parse(
            new GpifWriter().writeXml(
                ScoreLoader.loadAlphaTex(`
                    \\track "A" 1.1.1
                    \\track "B" 1.2.1
                    \\track "C" 1.3.1
                    \\track "D" 1.4.1
                    \\track "E" 1.5.1
                `)
            )
        );
        const tracks = doc.firstElement!.findChildElement('Tracks')!.getElementsByTagName('Track');
        expect(tracks.length).toBe(channelStrips.length);
        for (let i = 0; i < tracks.length; i++) {
            const channelStrip = tracks[i].findChildElement('RSE')!.findChildElement('ChannelStrip')!;
            channelStrip.findChildElement('Parameters')!.innerText = channelStrips[i];
        }
        const parser = new GpifParser();
        parser.parseXml(doc.toFormattedString('', true), new Settings());
        const score = parser.score;

        const defaults = new PlaybackInformation();
        expect(score.tracks.map(t => t.playbackInfo.balance)).toEqual([5.28, 15.984, 8, 4, defaults.balance]);
        expect(score.tracks.map(t => t.playbackInfo.volume)).toEqual([11.36, 0.9984, 14.4, 14.4, defaults.volume]);
    });

    it('percussion-sound-program', async () => {
        const score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/visual-tests/special-tracks/percussion.gp')
        );
        // single percussion sounds store their percussion key as program (Cabasa 69, Maracas 70, Cowbell 56)
        expect(score.tracks.map(t => t.isPercussion)).toEqual([true, true, true]);
        expect(score.tracks.map(t => t.playbackInfo.program)).toEqual([0, 0, 0]);
    });

    it('program-change', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/program-change.gp');
        const score: Score = reader.readScore();

        expect(score.tracks[0].playbackInfo.program).toBe(25);
        const automation = score.tracks[0].staves[0].bars[2].voices[0].beats[0].getAutomation(
            AutomationType.Instrument
        );
        expect(automation).toBeTruthy();
        if (automation) {
            expect(automation.value).toBe(29);
        }
    });

    it('chord-no-diagram', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/chord-no-diagram.gp');
        const score: Score = reader.readScore();

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord).toBeTruthy();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.name).toBe('C');
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].chord!.strings.length).toBe(0);
    });

    it('layout-configuration', async () => {
        const track1 = (await prepareImporterWithFile('guitarpro7/layout-configuration-multi-track-1.gp')).readScore();
        const track2 = (await prepareImporterWithFile('guitarpro7/layout-configuration-multi-track-2.gp')).readScore();
        const trackAll = (
            await prepareImporterWithFile('guitarpro7/layout-configuration-multi-track-all.gp')
        ).readScore();
        const track1And3 = (
            await prepareImporterWithFile('guitarpro7/layout-configuration-multi-track-1-3.gp')
        ).readScore();

        GpImporterTestHelper.checkMultiTrackLayoutConfiguration(track1, track2, trackAll, track1And3);
    });

    it('slash', async () => {
        const score = (await prepareImporterWithFile('guitarpro7/slash.gp')).readScore();
        GpImporterTestHelper.checkSlash(score);
    });

    it('beaming-mode', async () => {
        const score = (await prepareImporterWithFile('guitarpro7/beaming-mode.gp')).readScore();

        // auto
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].preferredBeamDirection).toBe(BeamDirection.Up);

        // force
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].beamingMode).toBe(
            BeatBeamingMode.ForceMergeWithNext
        );
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].beamingMode).toBe(
            BeatBeamingMode.ForceMergeWithNext
        );
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].beamingMode).toBe(
            BeatBeamingMode.ForceMergeWithNext
        );
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[3].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[3].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[3].preferredBeamDirection).toBe(BeamDirection.Up);

        // break
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].beamingMode).toBe(BeatBeamingMode.ForceSplitToNext);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[1].beamingMode).toBe(BeatBeamingMode.ForceSplitToNext);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[1].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[1].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[2].beamingMode).toBe(BeatBeamingMode.ForceSplitToNext);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[2].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[2].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].preferredBeamDirection).toBe(BeamDirection.Up);

        // break secondary
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].beamingMode).toBe(
            BeatBeamingMode.ForceSplitOnSecondaryToNext
        );
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].preferredBeamDirection).toBe(BeamDirection.Up);

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[2].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[2].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[2].preferredBeamDirection).toBe(BeamDirection.Up);

        // invert to down
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].preferredBeamDirection).toBe(BeamDirection.Down);

        // invert to up
        expect(score.tracks[0].staves[0].bars[5].voices[0].beats[0].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[5].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[5].voices[0].beats[0].preferredBeamDirection).toBe(BeamDirection.Up);
    });

    it('percussion-clef-values', () => {
        const source = ScoreLoader.loadAlphaTex('\\clef neutral C4.1');
        const xml = new GpifWriter().writeXml(source).replace('<Clef>Neutral</Clef>', '<Clef>P</Clef>');
        expect(xml).toContain('<Clef>P</Clef>');

        const parser = new GpifParser();
        parser.parseXml(xml, new Settings());

        expect(parser.score.tracks[0].staves[0].bars[0].clef).toBe(Clef.Neutral);
    });

    it('drum-tabs-preserves-percussion-tab-data', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/drum-tabs.gp');
        const score: Score = reader.readScore();

        const staff = score.tracks[0].staves[0];
        expect(staff.isPercussion).toBe(true);
        expect(staff.tuning.length).toBe(6);
        expect(staff.tuning.some((t: number) => t !== 0)).toBe(false);

        const beats = staff.bars[0].voices[0].beats;
        expect(beats.length).toBe(16);

        const articulationIds = [29, 30, 31, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45];
        const articulationStrings = [1, 1, 1, 1, 1, 1, 1, 4, 4, 1, 1, 2, 5, 2, 5, 2];
        let noteIndex = 0;
        for (const beat of beats) {
            for (const note of beat.notes) {
                expect(note.isPercussion).toBe(true);
                expect(note.isStringed).toBe(false);
                expect(note.string).toBeGreaterThanOrEqual(1);
                expect(note.string).toBe(articulationStrings[noteIndex]);
                expect(PercussionMapper.getArticulation(note)!.id).toBe(articulationIds[noteIndex]);
                noteIndex++;
            }
        }
    });

    it('drum-tablature-follows-part-configuration', async () => {
        const data = await TestPlatform.loadFile('test-data/guitarpro7/drum-custom-lines.gp');
        const withPartConfiguration = ScoreLoader.loadScoreFromBytes(data, new Settings());
        expect(withPartConfiguration.tracks[0].staves[0].isPercussion).toBe(true);
        expect(withPartConfiguration.tracks[0].staves[0].showTablature).toBe(true);

        // score.gpif alone has no notation visibility: drum tablature stays hidden
        const parser = new GpifParser();
        parser.parseXml(GpImporterTestHelper.extractGpif(data), new Settings());
        expect(parser.score.tracks[0].staves[0].isPercussion).toBe(true);
        expect(parser.score.tracks[0].staves[0].showTablature).toBe(false);
    });

    it('drum-custom-lines-preserves-string-assignments', async () => {
        const reader = await prepareImporterWithFile('guitarpro7/drum-custom-lines.gp');
        const score: Score = reader.readScore();

        const staff = score.tracks[0].staves[0];
        expect(staff.isPercussion).toBe(true);
        expect(staff.showTablature).toBe(true);
        expect(staff.tuning.length).toBe(6);

        const beats = staff.bars[0].voices[0].beats;
        expect(beats.length).toBe(4);

        expect(beats[0].notes[0].string).toBe(5);
        expect(PercussionMapper.getArticulation(beats[0].notes[0])!.id).toBe(36);
        expect(beats[1].notes[0].string).toBe(4);
        expect(PercussionMapper.getArticulation(beats[1].notes[0])!.id).toBe(36);
        expect(beats[2].notes[0].string).toBe(3);
        expect(PercussionMapper.getArticulation(beats[2].notes[0])!.id).toBe(36);
        expect(beats[3].notes[0].string).toBe(2);
        expect(PercussionMapper.getArticulation(beats[3].notes[0])!.id).toBe(36);
    });
});

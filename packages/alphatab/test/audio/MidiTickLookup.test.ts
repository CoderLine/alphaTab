import { SyncPointMath } from '@coderline/alphasynth/player/SyncPointMath';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { Logger } from '@coderline/alphatab/Logger';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { BeatTickLookup } from '@coderline/alphatab/midi/BeatTickLookup';
import { MasterBarTickLookup, MasterBarTickLookupTempoChange } from '@coderline/alphatab/midi/MasterBarTickLookup';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import {
    MidiTickLookup,
    MidiTickLookupFindBeatResult,
    MidiTickLookupFindBeatResultCursorMode
} from '@coderline/alphatab/midi/MidiTickLookup';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { Bar } from '@coderline/alphatab/model/Bar';
import { Beat } from '@coderline/alphatab/model/Beat';
import { Duration } from '@coderline/alphatab/model/Duration';
import { MasterBar } from '@coderline/alphatab/model/MasterBar';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { Note } from '@coderline/alphatab/model/Note';
import { Score } from '@coderline/alphatab/model/Score';
import { Track } from '@coderline/alphatab/model/Track';
import { Voice } from '@coderline/alphatab/model/Voice';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import { Completion } from 'test/Completion';
import {
    type FlatMidiEvent,
    FlatMidiEventGenerator,
    FlatNoteEvent,
    FlatTempoEvent
} from 'test/audio/FlatMidiEventGenerator';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('MidiTickLookupTest', () => {
    function buildLookup(score: Score, settings: Settings): MidiTickLookup {
        const midiFile = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(midiFile);
        const midiFileGenerator = new MidiFileGenerator(score, settings, handler);
        midiFileGenerator.generate();
        return midiFileGenerator.tickLookup;
    }

    it('variant-a', () => {
        const lookup = new MidiTickLookup();

        const masterBarLookup = new MasterBarTickLookup();
        masterBarLookup.masterBar = new MasterBar();
        masterBarLookup.start = 0;
        masterBarLookup.tempoChanges.push(new MasterBarTickLookupTempoChange(0, 120));
        masterBarLookup.end = masterBarLookup.start + masterBarLookup.masterBar.calculateDuration();
        lookup.addMasterBar(masterBarLookup);

        const nb = new Beat();
        lookup.addBeat(nb, 0, MidiUtils.QuarterTime);

        expect(masterBarLookup.firstBeat).toBeTruthy();
        expect(masterBarLookup.firstBeat!.start).toBe(0);
        expect(masterBarLookup.firstBeat!.end).toBe(MidiUtils.QuarterTime);
        expect(masterBarLookup.firstBeat!.highlightedBeats.length).toBe(1);
        expect(masterBarLookup.firstBeat!.highlightedBeats[0].beat).toBe(nb);
    });

    function prepareVariantTest(): MidiTickLookup {
        const lookup = new MidiTickLookup();

        const masterBarLookup = new MasterBarTickLookup();
        masterBarLookup.masterBar = new MasterBar();
        masterBarLookup.start = 0;
        masterBarLookup.tempoChanges.push(new MasterBarTickLookupTempoChange(0, 120));
        masterBarLookup.end = masterBarLookup.start + masterBarLookup.masterBar.calculateDuration();
        lookup.addMasterBar(masterBarLookup);

        lookup.addBeat(new Beat(), MidiUtils.QuarterTime * 0, MidiUtils.QuarterTime);
        lookup.addBeat(new Beat(), MidiUtils.QuarterTime * 1, MidiUtils.QuarterTime);

        expect(masterBarLookup.firstBeat).toBeTruthy();
        expect(masterBarLookup.firstBeat!.start).toBe(0);
        expect(masterBarLookup.firstBeat!.end).toBe(MidiUtils.QuarterTime);
        expect(masterBarLookup.firstBeat!.highlightedBeats.length).toBe(1);

        expect(masterBarLookup.lastBeat).toBeTruthy();
        expect(masterBarLookup.lastBeat!.start).toBe(MidiUtils.QuarterTime);
        expect(masterBarLookup.lastBeat!.end).toBe(2 * MidiUtils.QuarterTime);
        expect(masterBarLookup.lastBeat!.highlightedBeats.length).toBe(1);

        expect(masterBarLookup.firstBeat!.nextBeat).toBe(masterBarLookup.lastBeat);

        return lookup;
    }

    it('variant-b', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, masterBar.lastBeat!.end, MidiUtils.QuarterTime);

        const n1 = masterBar.lastBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(nb);
        expect(n1.start).toBe(MidiUtils.QuarterTime * 2);
        expect(n1.end).toBe(MidiUtils.QuarterTime * 3);

        expect(l1).toBe(masterBar.firstBeat!);
        expect(l1.nextBeat).toBe(l2);
        expect(l2.nextBeat).toBe(n1);
    });

    it('variant-c', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, masterBar.lastBeat!.end + MidiUtils.QuarterTime, MidiUtils.QuarterTime);

        const n1 = masterBar.lastBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(nb);
        expect(n1.start).toBe(MidiUtils.QuarterTime * 2);
        expect(n1.end).toBe(MidiUtils.QuarterTime * 4);

        expect(l1).toBe(masterBar.firstBeat!);
        expect(l1.nextBeat).toBe(l2);
        expect(l2.nextBeat).toBe(n1);
        expect(n1).toBe(masterBar.lastBeat!);
    });

    it('variant-d', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start - MidiUtils.QuarterTime, MidiUtils.QuarterTime);

        const n1 = masterBar.firstBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(nb);
        expect(n1.start).toBe(-MidiUtils.QuarterTime);
        expect(n1.end).toBe(0);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-e', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start - MidiUtils.QuarterTime * 2, MidiUtils.QuarterTime * 2);

        const n1 = masterBar.firstBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(nb);
        expect(n1.start).toBe(-MidiUtils.QuarterTime * 2);
        expect(n1.end).toBe(0);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-f', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start - MidiUtils.QuarterTime * 0.5, MidiUtils.QuarterTime);

        const n1 = masterBar.firstBeat!;
        const n2 = n1.nextBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(nb);
        expect(n1.start).toBe(-MidiUtils.QuarterTime * 0.5);
        expect(n1.end).toBe(0);

        expect(n2.highlightedBeats.length).toBe(2);
        expect(n2.highlightedBeats[0].beat).toBe(l1.highlightedBeats[0].beat);
        expect(n2.highlightedBeats[1].beat).toBe(nb);
        expect(n2.start).toBe(0);
        expect(n2.end).toBe(MidiUtils.QuarterTime * 0.5);

        expect(l1.highlightedBeats.length).toBe(1);
        expect(l1.start).toBe(MidiUtils.QuarterTime * 0.5);
        expect(l1.end).toBe(MidiUtils.QuarterTime);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(n2);
        expect(n2.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-g', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start - MidiUtils.QuarterTime, MidiUtils.QuarterTime * 2);

        const n1 = masterBar.firstBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(nb);
        expect(n1.start).toBe(-MidiUtils.QuarterTime);
        expect(n1.end).toBe(0);

        expect(l1.highlightedBeats.length).toBe(2);
        expect(l1.highlightedBeats[1].beat).toBe(nb);
        expect(l1.start).toBe(0);
        expect(l1.end).toBe(MidiUtils.QuarterTime);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-h-variant-m', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start - MidiUtils.QuarterTime, MidiUtils.QuarterTime * 2.5);

        const n1 = masterBar.firstBeat!;
        const n2 = l1.nextBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(nb);
        expect(n1.start).toBe(-MidiUtils.QuarterTime);
        expect(n1.end).toBe(0);

        expect(l1.highlightedBeats.length).toBe(2);
        expect(l1.highlightedBeats[1].beat).toBe(nb);
        expect(l1.start).toBe(0);
        expect(l1.end).toBe(MidiUtils.QuarterTime);

        expect(n2.highlightedBeats.length).toBe(2);
        expect(n2.highlightedBeats[0].beat).toBe(l2.highlightedBeats[0].beat);
        expect(n2.highlightedBeats[1].beat).toBe(nb);
        expect(n2.start).toBe(MidiUtils.QuarterTime);
        expect(n2.end).toBe(MidiUtils.QuarterTime * 1.5);

        expect(l2.highlightedBeats.length).toBe(1);
        expect(l2.start).toBe(MidiUtils.QuarterTime * 1.5);
        expect(l2.end).toBe(MidiUtils.QuarterTime * 2);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(n2);
        expect(n2.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-i', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start + MidiUtils.QuarterTime * 0.5, MidiUtils.QuarterTime * 0.5);

        const n1 = masterBar.firstBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(l1.highlightedBeats[0].beat);
        expect(n1.start).toBe(0);
        expect(n1.end).toBe(MidiUtils.QuarterTime * 0.5);

        expect(l1.highlightedBeats.length).toBe(2);
        expect(l1.highlightedBeats[1].beat).toBe(nb);
        expect(l1.start).toBe(MidiUtils.QuarterTime * 0.5);
        expect(l1.end).toBe(MidiUtils.QuarterTime);

        expect(l2.highlightedBeats.length).toBe(1);
        expect(l2.start).toBe(MidiUtils.QuarterTime * 1);
        expect(l2.end).toBe(MidiUtils.QuarterTime * 2);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-j', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start + MidiUtils.QuarterTime * 0.25, MidiUtils.QuarterTime * 0.5);

        const n1 = masterBar.firstBeat!;
        const n2 = n1.nextBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(l1.highlightedBeats[0].beat);
        expect(n1.start).toBe(0);
        expect(n1.end).toBe(MidiUtils.QuarterTime * 0.25);

        expect(n2.highlightedBeats.length).toBe(2);
        expect(n2.highlightedBeats[0].beat).toBe(l1.highlightedBeats[0].beat);
        expect(n2.highlightedBeats[1].beat).toBe(nb);
        expect(n2.start).toBe(MidiUtils.QuarterTime * 0.25);
        expect(n2.end).toBe(MidiUtils.QuarterTime * 0.75);

        expect(l1.highlightedBeats.length).toBe(1);
        expect(l1.start).toBe(MidiUtils.QuarterTime * 0.75);
        expect(l1.end).toBe(MidiUtils.QuarterTime);

        expect(l2.highlightedBeats.length).toBe(1);
        expect(l2.start).toBe(MidiUtils.QuarterTime * 1);
        expect(l2.end).toBe(MidiUtils.QuarterTime * 2);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(n2);
        expect(n2.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-k-variant-m', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start + MidiUtils.QuarterTime * 0.25, MidiUtils.QuarterTime * 0.5);

        const n1 = masterBar.firstBeat!;
        const n2 = n1.nextBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(l1.highlightedBeats[0].beat);
        expect(n1.start).toBe(0);
        expect(n1.end).toBe(MidiUtils.QuarterTime * 0.25);

        expect(n2.highlightedBeats.length).toBe(2);
        expect(n2.highlightedBeats[0].beat).toBe(l1.highlightedBeats[0].beat);
        expect(n2.highlightedBeats[1].beat).toBe(nb);
        expect(n2.start).toBe(MidiUtils.QuarterTime * 0.25);
        expect(n2.end).toBe(MidiUtils.QuarterTime * 0.75);

        expect(l1.highlightedBeats.length).toBe(1);
        expect(l1.start).toBe(MidiUtils.QuarterTime * 0.75);
        expect(l1.end).toBe(MidiUtils.QuarterTime);

        expect(l2.highlightedBeats.length).toBe(1);
        expect(l2.start).toBe(MidiUtils.QuarterTime * 1);
        expect(l2.end).toBe(MidiUtils.QuarterTime * 2);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(n2);
        expect(n2.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-l', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start, MidiUtils.QuarterTime);

        expect(l1.highlightedBeats.length).toBe(2);
        expect(l1.highlightedBeats[1].beat).toBe(nb);

        expect(l1).toBe(masterBar.firstBeat!);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-m', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start, MidiUtils.QuarterTime * 0.5);

        const n1 = masterBar.firstBeat!;

        expect(n1.highlightedBeats.length).toBe(2);
        expect(n1.highlightedBeats[0].beat).toBe(l1.highlightedBeats[0].beat);
        expect(n1.highlightedBeats[1].beat).toBe(nb);
        expect(n1.start).toBe(0);
        expect(n1.end).toBe(MidiUtils.QuarterTime * 0.5);

        expect(l1.highlightedBeats.length).toBe(1);
        expect(l1.start).toBe(MidiUtils.QuarterTime * 0.5);
        expect(l1.end).toBe(MidiUtils.QuarterTime);

        expect(l2.highlightedBeats.length).toBe(1);
        expect(l2.start).toBe(MidiUtils.QuarterTime * 1);
        expect(l2.end).toBe(MidiUtils.QuarterTime * 2);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2).toBe(masterBar.lastBeat!);
    });

    it('variant-h-variant-n-variant-b', () => {
        const lookup = prepareVariantTest();
        const masterBar = lookup.masterBars[0];
        const l1 = masterBar.firstBeat!;
        const l2 = masterBar.lastBeat!;

        const nb = new Beat();
        lookup.addBeat(nb, l1.start - MidiUtils.QuarterTime, MidiUtils.QuarterTime * 4);

        const n1 = masterBar.firstBeat!;
        const n2 = l2.nextBeat!;

        expect(n1.highlightedBeats.length).toBe(1);
        expect(n1.highlightedBeats[0].beat).toBe(nb);
        expect(n1.start).toBe(-MidiUtils.QuarterTime);
        expect(n1.end).toBe(0);

        expect(l1.highlightedBeats.length).toBe(2);
        expect(l1.highlightedBeats[1].beat).toBe(nb);
        expect(l1.start).toBe(0);
        expect(l1.end).toBe(MidiUtils.QuarterTime);

        expect(l2.highlightedBeats.length).toBe(2);
        expect(l2.highlightedBeats[1].beat).toBe(nb);
        expect(l2.start).toBe(MidiUtils.QuarterTime * 1);
        expect(l2.end).toBe(MidiUtils.QuarterTime * 2);

        expect(n2.highlightedBeats.length).toBe(1);
        expect(n2.highlightedBeats[0].beat).toBe(nb);
        expect(n2.start).toBe(MidiUtils.QuarterTime * 2);
        expect(n2.end).toBe(MidiUtils.QuarterTime * 3);

        expect(n1).toBe(masterBar.firstBeat!);
        expect(n1.nextBeat).toBe(l1);
        expect(l1.nextBeat).toBe(l2);
        expect(l2.nextBeat).toBe(n2);
        expect(n2).toBe(masterBar.lastBeat!);
    });

    function beatWithFret(fret: number) {
        const b = new Beat();
        b.notes.push(new Note());
        b.notes[0].fret = fret;
        return b;
    }

    function idOfBeat(beat: Beat | null) {
        return beat ? beat.id : -1;
    }

    function prepareGraceMultiVoice(graceNoteOverlap: number, graceNoteDuration: number): MidiTickLookup {
        const lookup = new MidiTickLookup();

        const masterBar1Lookup = new MasterBarTickLookup();
        masterBar1Lookup.masterBar = new MasterBar();
        masterBar1Lookup.masterBar!.timeSignatureNumerator = 3;
        masterBar1Lookup.masterBar!.timeSignatureDenominator = 4;
        masterBar1Lookup.start = 0;
        masterBar1Lookup.tempoChanges.push(new MasterBarTickLookupTempoChange(0, 120));
        masterBar1Lookup.end = masterBar1Lookup.start + masterBar1Lookup.masterBar.calculateDuration();
        lookup.addMasterBar(masterBar1Lookup);

        // voice 0
        // - normal
        lookup.addBeat(beatWithFret(0), MidiUtils.QuarterTime * 0, MidiUtils.QuarterTime * 2);
        // - shortened due to grace
        lookup.addBeat(beatWithFret(1), MidiUtils.QuarterTime * 2, MidiUtils.QuarterTime - graceNoteOverlap);

        // voice 1
        // - normal
        lookup.addBeat(beatWithFret(2), MidiUtils.QuarterTime * 0, MidiUtils.QuarterTime * 3);

        const masterBar2Lookup = new MasterBarTickLookup();
        masterBar2Lookup.masterBar = new MasterBar();
        masterBar2Lookup.masterBar!.timeSignatureNumerator = 3;
        masterBar2Lookup.masterBar!.timeSignatureDenominator = 4;
        masterBar2Lookup.start = masterBar2Lookup.end;
        masterBar2Lookup.tempoChanges.push(new MasterBarTickLookupTempoChange(0, 120));
        masterBar2Lookup.end = masterBar2Lookup.start + masterBar2Lookup.masterBar.calculateDuration();
        lookup.addMasterBar(masterBar2Lookup);

        // grace note
        lookup.addBeat(beatWithFret(3), -graceNoteOverlap, graceNoteDuration);
        // normal note
        const onNoteSteal = -graceNoteOverlap + graceNoteDuration;
        lookup.addBeat(beatWithFret(4), onNoteSteal, MidiUtils.QuarterTime - onNoteSteal);

        return lookup;
    }

    it('grace-multivoice-full-in-previous-bar', () => {
        const lookup = prepareGraceMultiVoice(120, 120);

        //
        // validate first bar
        let current = lookup.masterBars[0].firstBeat!;

        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('0,2');
        expect(current.start).toBe(0);
        expect(current.duration).toBe(1920);

        current = current.nextBeat!;
        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('1,2');
        expect(current.start).toBe(1920);
        // quarter note ends earlier due to grace note
        expect(current.duration).toBe(840);

        current = current.nextBeat!;
        // on last slice we have the grace note but not the quarter note
        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('2,3');
        expect(current.start).toBe(2760);
        expect(current.duration).toBe(120);

        //
        // validate second bar
        current = lookup.masterBars[1].firstBeat!;

        // no grace note, normal quarter note
        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('4');
        expect(current.start).toBe(0);
        expect(current.duration).toBe(960);
    });

    it('grace-multivoice-with-overlap', () => {
        const lookup = prepareGraceMultiVoice(120, 240);

        //
        // validate first bar
        let current = lookup.masterBars[0].firstBeat!;

        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('0,2');
        expect(current.start).toBe(0);
        expect(current.duration).toBe(1920);

        current = current.nextBeat!;
        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('1,2');
        expect(current.start).toBe(1920);
        // quarter note ends earlier due to grace note
        expect(current.duration).toBe(840);

        current = current.nextBeat!;
        // on last slice we have the grace note but not the quarter note
        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('2,3');
        expect(current.start).toBe(2760);
        expect(current.duration).toBe(120);

        //
        // validate second bar
        current = lookup.masterBars[1].firstBeat!;

        // half the grace note
        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('3');
        expect(current.start).toBe(0);
        expect(current.duration).toBe(120);

        // no grace note, normal quarter note
        current = current.nextBeat!;
        expect(current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('4');
        expect(current.start).toBe(120);
        expect(current.duration).toBe(840);
    });

    it('cursor-snapping', async () => {
        const buffer = await TestPlatform.loadFile('test-data/audio/cursor-snapping.gp');
        const settings = new Settings();
        const score = ScoreLoader.loadScoreFromBytes(buffer, settings);
        const lookup = buildLookup(score, settings);

        const tracks = new Set<number>([0]);

        // initial lookup should detect correctly first rest on first voice
        // with the quarter rest on the second voice as next beat
        const firstBeat = lookup.findBeat(tracks, 0, null);

        expect(firstBeat!.beat.id).toBe(score.tracks[0].staves[0].bars[0].voices[0].beats[0].id);
        expect(firstBeat!.nextBeat!.beat.id).toBe(score.tracks[0].staves[0].bars[0].voices[1].beats[1].id);
        expect(firstBeat!.beat.duration).toBe(Duration.Whole);
        expect(firstBeat!.nextBeat!.beat.duration).toBe(Duration.Quarter);

        // Duration must only go to the next rest on the second voice despite the whole note
        expect(firstBeat!.duration).toBe(750);
        expect(firstBeat!.beatLookup.duration).toBe(960);

        // Still playing first beat
        const stillFirst = lookup.findBeat(tracks, 400, firstBeat);
        expect(stillFirst!.beat.id).toBe(score.tracks[0].staves[0].bars[0].voices[0].beats[0].id);
        expect(stillFirst!.nextBeat!.beat.id).toBe(score.tracks[0].staves[0].bars[0].voices[1].beats[1].id);
        expect(stillFirst!.beat.duration).toBe(Duration.Whole);
        expect(stillFirst!.nextBeat!.beat.duration).toBe(Duration.Quarter);
        expect(stillFirst!.duration).toBe(750);
        expect(stillFirst!.beatLookup.duration).toBe(960);

        // Now we're past the second rest heading to the third
        const secondBeat = lookup.findBeat(tracks, 970 /* after first quarter */, stillFirst);
        expect(secondBeat!.beat.id).toBe(score.tracks[0].staves[0].bars[0].voices[1].beats[1].id);
        expect(secondBeat!.nextBeat!.beat.id).toBe(score.tracks[0].staves[0].bars[0].voices[1].beats[2].id);
        expect(secondBeat!.beat.duration).toBe(Duration.Quarter);
        expect(secondBeat!.nextBeat!.beat.duration).toBe(Duration.Quarter);
        expect(secondBeat!.duration).toBe(750);
        expect(secondBeat!.beatLookup.duration).toBe(960);
    });

    it('before-beat-grace-later-bars', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex(
            '\\ts 2 4 1.1.2 | 2.1.4 3.1 | 4.1{gr} 5.1{gr} 6.1.2 | 7.1.4 8.1',
            settings
        );
        const lookup = buildLookup(score, settings);

        // bar 2 contains the grace notes which stole duration from fret 3 beat.
        const bar2 = lookup.masterBars[1];

        let current = bar2.firstBeat;
        expect(current!.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('2');
        expect(current!.start).toBe(0);
        expect(current!.duration).toBe(960);

        current = current!.nextBeat;
        expect(current!.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('3');
        expect(current!.start).toBe(960);
        expect(current!.duration).toBe(840); // 120 ticks stolen by grace beats

        current = current!.nextBeat;
        expect(current!.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('4');
        expect(current!.start).toBe(960 + 840);
        expect(current!.duration).toBe(60);

        current = current!.nextBeat;
        expect(current!.highlightedBeats.map(b => b.beat.notes[0].fret).join(',')).toBe('5');
        expect(current!.start).toBe(960 + 840 + 60);
        expect(current!.duration).toBe(60);
    });

    function describeBeats(lookup: MidiTickLookup, barIndex: number): string {
        const slices: string[] = [];
        let current = lookup.masterBars[barIndex].firstBeat;
        while (current) {
            const frets = current.highlightedBeats.map(b => b.beat.notes[0].fret).join(',');
            slices.push(`${frets}@${current.start}+${current.duration}`);
            current = current.nextBeat;
        }
        return slices.join(' ');
    }

    it('before-beat-grace-last-in-bar', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex(
            '\\ts 2 4 1.1.4 2.1.4 3.1{gr} 4.1{gr} | 5.1.2 | 6.1.4 7.1.4 8.1{gr} | 9.1{gr} 10.1.2',
            settings
        );
        const lookup = buildLookup(score, settings);

        expect(describeBeats(lookup, 0)).toBe('1@0+960 2@960+840 3@1800+60 4@1860+60');
        expect(describeBeats(lookup, 1)).toBe('5@0+1920');
        expect(describeBeats(lookup, 2)).toBe('6@0+960 7@960+720 8@1680+120 9@1800+120');
        expect(describeBeats(lookup, 3)).toBe('10@0+1920');
    });

    it('before-beat-grace-last-in-bar-with-second-voice', () => {
        const settings = new Settings();
        const score = ScoreLoader.loadAlphaTex(
            '\\ts 2 4 \\voice 1.1.4 2.1.4 3.1{gr} | 5.1.2 \\voice 11.1.2 | 12.1.2',
            settings
        );
        const lookup = buildLookup(score, settings);

        expect(describeBeats(lookup, 0)).toBe('1,11@0+960 2,11@960+840 3,11@1800+120');
        expect(describeBeats(lookup, 1)).toBe('5,12@0+1920');
    });

    function lookupTest(
        tex: string,
        ticks: number[],
        trackIndexes: number[],
        durations: number[],
        currentBeatIds: number[],
        nextBeatIds: number[],
        expectedCursorModes: MidiTickLookupFindBeatResultCursorMode[] | null = null,
        skipClean: boolean = false,
        prepareLookup: ((lookup: MidiTickLookup) => void) | null = null
    ) {
        const buffer = ByteBuffer.fromString(tex);
        const settings = new Settings();
        Beat.resetIds();
        const score = ScoreLoader.loadScoreFromBytes(buffer.getBuffer(), settings);
        const lookup = buildLookup(score, settings);

        const tracks = new Set<number>(trackIndexes);

        if (
            (trackIndexes.length === 1 &&
                score.stylesheet.perTrackMultiBarRest &&
                score.stylesheet.perTrackMultiBarRest!.has(trackIndexes[0])) ||
            score.stylesheet.multiTrackMultiBarRest
        ) {
            lookup.multiBarRestInfo = ModelUtils.buildMultiBarRestInfo(
                score.tracks.filter(t => tracks.has(t.index)),
                0,
                score.masterBars.length - 1,
                false
            );
        }

        if (prepareLookup) {
            prepareLookup(lookup);
        }

        let currentLookup: MidiTickLookupFindBeatResult | null = null;

        const actualIncrementalIds: number[] = [];
        const actualIncrementalNextIds: number[] = [];
        const actualIncrementalTickDurations: number[] = [];

        const actualCleanIds: number[] = [];
        const actualCleanNextIds: number[] = [];
        const actualCleanTickDurations: number[] = [];
        const actualCursorModes: MidiTickLookupFindBeatResultCursorMode[] = [];

        for (let i = 0; i < ticks.length; i++) {
            currentLookup = lookup.findBeat(tracks, ticks[i], currentLookup);

            Logger.info('Test', `Checking index ${i} with tick ${ticks[i]}`);
            expect(currentLookup).toBeTruthy();
            actualIncrementalIds.push(idOfBeat(currentLookup!.beat));
            actualIncrementalNextIds.push(idOfBeat(currentLookup!.nextBeat?.beat ?? null));
            actualIncrementalTickDurations.push(currentLookup!.tickDuration);
            actualCursorModes.push(currentLookup!.cursorMode);

            if (!skipClean) {
                const cleanLookup = lookup.findBeat(tracks, ticks[i], null);

                actualCleanIds.push(idOfBeat(cleanLookup?.beat ?? null));
                actualCleanNextIds.push(idOfBeat(cleanLookup?.nextBeat?.beat ?? null));
                actualCleanTickDurations.push(cleanLookup?.tickDuration ?? -1);
            }
        }

        expect(actualIncrementalIds.join(','), 'currentBeatIds mismatch').toBe(currentBeatIds.join(','));
        expect(actualIncrementalNextIds.join(','), 'nextBeatIds mismatch').toBe(nextBeatIds.join(','));
        expect(actualIncrementalTickDurations.join(','), 'durations mismatch').toBe(durations.join(','));
        if (expectedCursorModes) {
            expect(
                expectedCursorModes.map(m => MidiTickLookupFindBeatResultCursorMode[m]).join(','),
                'cursorModes mismatch'
            ).toBe(actualCursorModes.map(m => MidiTickLookupFindBeatResultCursorMode[m]).join(','));
        }

        if (!skipClean) {
            expect(actualCleanIds.join(','), 'cleanIds mismatch').toBe(currentBeatIds.join(','));
            expect(actualCleanNextIds.join(','), 'cleanNextIds mismatch').toBe(nextBeatIds.join(','));
            expect(actualCleanTickDurations.join(','), 'cleanTickDurations mismatch').toBe(durations.join(','));
        }
    }

    function nextBeatSearchTest(
        trackIndexes: number[],
        durations: number[],
        currentBeatFrets: number[],
        nextBeatFrets: number[]
    ) {
        lookupTest(
            `
            \\tempo 67
            .
            \\track "T01"
            \\ts 1 4 1.1.8 2.1.8 | 6.1.8 7.1.8 |
            \\track "T02"
            3.1.16 4.1.16 5.1.8 | 8.1.16 9.1.16 10.1.8
        `,
            [0, 120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200, 1320, 1440, 1560, 1680, 1800],
            trackIndexes,
            durations,
            currentBeatFrets,
            nextBeatFrets
        );
    }

    it('next-beat-search-multi-track', () => {
        nextBeatSearchTest(
            [0, 1],
            [240, 240, 240, 240, 480, 480, 480, 480, 240, 240, 240, 240, 480, 480, 480, 480],
            [0, 0, 5, 5, 1, 1, 1, 1, 2, 2, 8, 8, 3, 3, 3, 3],
            [5, 5, 1, 1, 2, 2, 2, 2, 8, 8, 3, 3, -1, -1, -1, -1]
        );
    });

    it('next-beat-search-track-1', () => {
        nextBeatSearchTest(
            [0],
            [480, 480, 480, 480, 480, 480, 480, 480, 480, 480, 480, 480, 480, 480, 480, 480],
            [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3],
            [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, -1, -1, -1, -1]
        );
    });

    it('lookup-triplet-feel-reference', () => {
        lookupTest(
            `\\ts 2 4
            1.1.4{tu 3} 2.1.8{tu 3} 3.1.4{tu 3} 4.1.8{tu 3} | 5.1.4{tu 3} 6.1.8{tu 3} 7.1.4{tu 3} 8.1.8{tu 3}`,
            [0, 640, 960, 1600, 1920, 2560, 2880, 3520],
            [0],
            [640, 320, 640, 320, 640, 320, 640, 320],
            [0, 1, 2, 3, 4, 5, 6, 7],
            [1, 2, 3, 4, 5, 6, 7, -1]
        );
    });

    it('lookup-triplet-feel-test', () => {
        lookupTest(
            `\\tf triplet-8th \\ts 2 4
            1.1.8 2.1.8 3.1.8 4.1.8 | 5.1.8 6.1.8 7.1.8 8.1.8`,
            [0, 640, 960, 1600, 1920, 2560, 2880, 3520],
            [0],
            [640, 320, 640, 320, 640, 320, 640, 320],
            [0, 1, 2, 3, 4, 5, 6, 7],
            [1, 2, 3, 4, 5, 6, 7, -1]
        );
    });

    it('incomplete', () => {
        lookupTest(
            `
            \\ts 4 4
            1.1.4 2.1.4 | 3.1.4 4.1.4
            `,
            [
                // first bar, real playback
                0, 480, 960, 1440,
                // gap
                1920, 2400, 2880, 3360,
                // second bar, real playback
                3840, 4320, 4800, 5280,
                // second gap
                5760, 6240, 6720, 7200
            ],
            [0],
            [960, 960, 2880, 2880, 2880, 2880, 2880, 2880, 960, 960, 2880, 2880, 2880, 2880, 2880, 2880],
            [
                // first bar, real playback
                0, 0, 1, 1,
                // gap
                1, 1, 1, 1,
                // second bar, real playback
                2, 2, 3, 3,
                // second gap
                3, 3, 3, 3
            ],
            [
                1, 1, 2, 2,

                2, 2, 2, 2,

                3, 3, -1, -1,

                -1, -1, -1, -1
            ],
            null,
            true
        );
    });

    it('empty-bar', () => {
        lookupTest(
            `
            \\ts 2 4
             | 1.1.1
            `,
            [
                // first bar (empty)
                0, 480, 960, 1440,
                // second bar, real playback
                1920, 2400, 2880, 3360
            ],
            [0],
            [1920, 1920, 1920, 1920, 1920, 1920, 1920, 1920],
            [
                // first bar (empty)
                0, 0, 0, 0,
                // second bar, real playback
                1, 1, 1, 1
            ],
            [1, 1, 1, 1, -1, -1, -1, -1]
        );
    });

    it('multibar-rest-single-rest', () => {
        lookupTest(
            `
            \\track { multiBarRest }
            \\ts 2 4
            1.1.4 2.1.4 |
            r | r | r | r |
            3.1.4 |
            r | r | r |
            \\ro r | r | r | \\rc 2 r |
            r
            `,
            // prettier-ignore
            [
                // 1st bar (two quarters)
                0, 480, 960, 1440,
                // 2nd bar (multirest start)
                1920, 2400, 2880, 3360,
                // 3rd bar (multirest with 2nd bar)
                3840, 4320, 4800, 5280,
                // 4th bar (multirest with 2nd bar)
                5760, 6240, 6720, 7200,
                // 5th bar (multirest with 2nd bar)
                7680, 8160, 8640, 9120,
                // 6th bar
                9600, 10080, 10560, 11040,
                // 7th bar (multirest start)
                11520, 12000, 12480, 12960,
                // 8th bar (multirest with 7th bar)
                13440, 13920, 14400, 14880,
                // 9th bar (multirest with 7th bar)
                15360, 15840, 16320, 16800,

                // 10th bar (multirest start - repeat open)
                17280, 17760, 18240, 18720,
                // 11th bar (multirest with 10th bar)
                19200, 19680, 20160, 20640,
                // 12th bar (multirest with 10th bar)
                21120, 21600, 22080, 22560,
                // 13th bar (multirest with 10th bar -  repeat close)
                23040, 23520, 24000, 24480,

                // 10th bar repated (multirest start - repeat open)
                24960, 25440, 25920, 26400,
                // 11th bar repated (multirest with 10th bar)
                26880, 27360, 27840, 28320,
                // 12th bar repated (multirest with 10th bar)
                28800, 29280, 29760, 30240,
                // 13th bar repated (multirest with 10th bar -  repeat close)
                30720, 31200, 31680, 32160,

                // 14th bar
                32640, 33120, 33600, 34080
            ],
            [0],
            // prettier-ignore
            [
                // 1st bar
                960,
                960,
                960,
                960,
                // 2nd bar - 5th bar (4 bars 2/4)
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                // 6th bar
                960 * 2,
                960 * 2,
                960 * 2,
                960 * 2,
                // 7th bar - 9th bar
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                960 * 2 * 3,
                // 10th - 13th bar
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                // 10th - 13th bar (repeated)
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                960 * 2 * 4,
                // 14th bar
                960 * 2,
                960 * 2,
                960 * 2,
                960 * 2
            ],
            // prettier-ignore
            [
                // first bar (empty)
                0, 0, 1, 1,
                // 2nd bar - 5th bar (4 bars 2/4)
                2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
                // 6th bar
                6, 6, 6, 6,
                // 7th bar - 9th bar
                7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
                // 10th-13th bar
                10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
                // 10th-13th bar (repeated)
                10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
                // 14th bar
                14, 14, 14, 14
            ],
            // prettier-ignore
            [
                // first bar (empty)
                1, 1, 2, 2,
                // 2nd bar - 5th bar (4 bars 2/4)
                6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
                // 6th bar
                7, 7, 7, 7,
                // 7th bar - 9th bar
                10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
                // 10th-13th bar
                10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
                // 10th-13th bar (repeated)
                14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14,
                // 14th bar
                -1, -1, -1, -1
            ],
            undefined,
            true
        );
    });

    it('multibar-rest-repeat', () => {
        lookupTest(
            `
            \\track { multiBarRest }
            \\ts 2 4
            \\ro r | r | \\rc 2 r |
            r
            `,
            // prettier-ignore
            [
                // 1st bar
                0, 960,
                // 2nd bar
                1920, 2880,
                // 3rd bar
                3840, 4800,
                // 1st bar (repated)
                5760, 6720,
                // 2nd bar (repeated)
                7680, 8640,
                // 3rd bar (repeated)
                9600, 10560,
                // 4th bar
                11520, 12480
            ],
            [0],
            // prettier-ignore
            [
                // 1st bar
                5760, 5760,
                // 2nd bar
                5760, 5760,
                // 3rd bar
                5760, 5760,
                // 1st bar (repated)
                5760, 5760,
                // 2nd bar (repeated)
                5760, 5760,
                // 3rd bar (repeated)
                5760, 5760,
                // 4th bar
                1920, 1920
            ],
            // prettier-ignore
            [
                // 1st bar
                0, 0,
                // 2nd bar
                0, 0,
                // 3rd bar
                0, 0,
                // 1st bar (repated)
                0, 0,
                // 2nd bar (repeated)
                0, 0,
                // 3rd bar (repeated)
                0, 0,
                // 4th bar
                3, 3
            ],
            // prettier-ignore
            [
                // 1st bar
                0, 0,
                // 2nd bar
                0, 0,
                // 3rd bar
                0, 0,
                // 1st bar (repated)
                3, 3,
                // 2nd bar (repeated)
                3, 3,
                // 3rd bar (repeated)
                3, 3,
                // 4th bar
                -1, -1
            ],
            [
                // 1st bar
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,

                // 2nd bar
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,

                // 3rd bar
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,

                // 1st bar (repated)
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                // 2nd bar (repeated)
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                // 3rd bar (repeated)
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,

                // 4th bar
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat
            ],
            true
        );
    });

    it('simple-repeat', () => {
        lookupTest(
            `
            C4.2 * 2 |
            C4.2 * 2 |
            \\ro 
            \\rc 2
            C4.2 * 2 |
            C4.2 * 2 |
            C4.2 * 2 |
            `,
            [
                // 1st bar
                0, 960, 1920, 2880,

                // 2nd bar
                3840, 4800, 5760, 6720,

                // 3rd bar
                7680, 8640, 9600, 10560,

                // 3rd bar (repeated)
                11520, 12480, 13440, 14400,

                // 4th bar
                15360, 16320, 17280, 18240,

                // 5th bar
                19200, 20160, 21120, 22080
            ],
            [0],
            [
                // 1st bar
                1920, 1920, 1920, 1920,
                // 2nd bar
                1920, 1920, 1920, 1920,
                // 3rd bar
                1920, 1920, 1920, 1920,
                // 3rd bar (repeated)
                1920, 1920, 1920, 1920,
                // 4th bar
                1920, 1920, 1920, 1920,
                // 5th bar
                1920, 1920, 1920, 1920
            ],
            [
                // 1st bar
                0, 0, 1, 1,
                // 2nd bar
                2, 2, 3, 3,
                // 3rd bar
                4, 4, 5, 5,
                // 3rd bar (repeated)
                4, 4, 5, 5,
                // 4th bar
                6, 6, 7, 7,
                // 5th bar
                8, 8, 9, 9
            ],
            [
                // 1st bar
                1, 1, 2, 2,
                // 2nd bar
                3, 3, 4, 4,
                // 3rd bar
                5, 5, 4, 4,
                // 3rd bar (repeated)
                5, 5, 6, 6,
                // 4th bar
                7, 7, 8, 8,
                // 5th bar
                9, 9, -1, -1
            ],
            [
                // 1st bar
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                // 2nd bar
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                // 3rd bar
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                // 3rd bar (repeated)
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                // 4th bar
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                // 5th bar
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat
            ],
            true
        );
    });

    it('resolves empty beat in mixed-content voice', () => {
        // Regression: in a voice that has both isEmpty and non-empty beats, the tick lookup
        // must still resolve the empty beats so click-to-seek / cursor navigation can land on
        // them. A previous filter in BeatTickLookup.highlightBeat excluded isEmpty beats from
        // non-empty voices, which broke cursor navigation to e.g. recording-grid slots after
        // the first note was recorded.
        const score = new Score();
        const track = new Track();
        track.ensureStaveCount(1);
        score.addTrack(track);
        const staff = track.staves[0];

        const masterBar = new MasterBar();
        score.addMasterBar(masterBar);
        const bar = new Bar();
        staff.addBar(bar);
        const voice = new Voice();
        bar.addVoice(voice);

        const emptyBeat = new Beat();
        emptyBeat.isEmpty = true;
        emptyBeat.duration = Duration.Quarter;
        voice.addBeat(emptyBeat);

        const noteBeat = new Beat();
        noteBeat.duration = Duration.Quarter;
        voice.addBeat(noteBeat);
        noteBeat.addNote(new Note());

        const settings = new Settings();
        score.finish(settings);

        const lookup = buildLookup(score, settings);

        // with the filter removed, an isEmpty beat in a mixed voice should still be findable
        expect(voice.isEmpty).toBe(false);
        const result = lookup.findBeat(new Set<number>([0]), 0);
        expect(result).not.toBe(null);
        expect(result!.beat).toBe(emptyBeat);
    });

    it('multi-beat empty voice produces non-overlapping slices', () => {
        // Regression: _generateBeat previously overrode every beat's audioDuration to
        // masterBarDuration whenever bar.isEmpty was true. That was right for the typical
        // "single whole-bar rest" placeholder case, but in a multi-beat empty voice
        // (e.g. a recording grid of isEmpty=true placeholder slots) it made every beat claim
        // the full bar - the resulting overlapping slices accumulated prior beats into each
        // subsequent slice's highlightedBeats, which broke cursor/highlighting logic.
        const score = new Score();
        const track = new Track();
        track.ensureStaveCount(1);
        score.addTrack(track);
        const staff = track.staves[0];

        const masterBar = new MasterBar();
        score.addMasterBar(masterBar);
        const bar = new Bar();
        staff.addBar(bar);
        const voice = new Voice();
        bar.addVoice(voice);

        const slotCount = 16;
        for (let i = 0; i < slotCount; i++) {
            const b = new Beat();
            b.duration = Duration.Sixteenth;
            b.isEmpty = true;
            voice.addBeat(b);
        }

        const settings = new Settings();
        score.finish(settings);
        expect(bar.isEmpty).toBe(true);
        expect(voice.beats.length).toBe(slotCount);

        const lookup = buildLookup(score, settings);
        const mbLookup = lookup.masterBars[0];

        let slice = mbLookup.firstBeat;
        let sliceIdx = 0;
        while (slice) {
            // every slice must contain exactly one beat - otherwise slices are overlapping
            // and the multi-beat empty voice has regressed.
            expect(slice.highlightedBeats.length, `slice ${sliceIdx} range [${slice.start},${slice.end})`).toBe(1);
            expect(slice.highlightedBeats[0].beat).toBe(voice.beats[sliceIdx]);
            slice = slice.nextBeat;
            sliceIdx++;
        }
        expect(sliceIdx).toBe(slotCount);

        // single-beat empty bar still gets the full-bar override (existing behaviour
        // preserved for the typical whole-bar-rest placeholder case).
        const singleBeatScore = new Score();
        const t = new Track();
        t.ensureStaveCount(1);
        singleBeatScore.addTrack(t);
        const mb2 = new MasterBar();
        singleBeatScore.addMasterBar(mb2);
        const bar2 = new Bar();
        t.staves[0].addBar(bar2);
        const v2 = new Voice();
        bar2.addVoice(v2);
        const placeholder = new Beat();
        placeholder.isEmpty = true;
        placeholder.duration = Duration.Quarter;
        v2.addBeat(placeholder);
        singleBeatScore.finish(settings);

        const singleLookup = buildLookup(singleBeatScore, settings);
        const singleMb = singleLookup.masterBars[0];
        expect(singleMb.firstBeat!.end - singleMb.firstBeat!.start).toBe(singleMb.end - singleMb.start);
    });

    describe('playback-range', () => {
        it('full-bar', () => {
            lookupTest(
                `
            C4.2 * 2 |
            C4.2 * 2 
            `,
                [
                    // 1st bar
                    0, 960, 1920, 2880
                ],
                [0],
                [
                    // 1st bar
                    1920, 1920, 1920, 1920
                ],
                [
                    // 1st bar
                    0, 0, 1, 1
                ],
                [
                    // 1st bar
                    1, 1, 2, 2
                ],
                [
                    // 1st bar
                    MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                    MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                    MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                    MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat
                ],
                true,
                lookup => {
                    // whole first bar
                    const range = new PlaybackRange();
                    range.startTick = 0;
                    range.endTick = 3840;
                    lookup.playbackRange = range;
                }
            );
        });

        it('mid-bar', () => {
            lookupTest(
                `
            C4.2 * 2 |
            C4.2 * 2 
            `,
                [
                    // 1st bar
                    0, 960, 1920, 2880,

                    // 2nd bar
                    3840, 4800
                ],
                [0],
                [
                    // 1st bar
                    1920, 1920, 1920, 1920,
                    // 2nd bar
                    1920, 1920
                ],
                [
                    // 1st bar
                    0, 0, 1, 1,
                    // 2nd bar
                    2, 2
                ],
                [
                    // 1st bar
                    1, 1, 2, 2,
                    // 2nd bar
                    3, 3
                ],
                [
                    // 1st bar
                    MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                    MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                    MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                    MidiTickLookupFindBeatResultCursorMode.ToNextBext,
                    // 2nd bar
                    MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat,
                    MidiTickLookupFindBeatResultCursorMode.ToEndOfBeat
                ],
                true,
                lookup => {
                    // whole first bar
                    const range = new PlaybackRange();
                    range.startTick = 0;
                    range.endTick = 5760;
                    lookup.playbackRange = range;
                }
            );
        });
    });

    it('swing-click-lookup', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';

        const score = ScoreLoader.loadAlphaTex(`\\tf triplet8th C4.8 * 8`, settings);
        const handler = new FlatMidiEventGenerator();
        const generator = new MidiFileGenerator(score, settings, handler);
        generator.generate();

        const noteEvents = handler.midiEvents.filter<FlatMidiEvent>(e => e instanceof FlatNoteEvent);
        expect(noteEvents.length).toBe(8);

        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;

        const facade = new TestPlatformFacade();
        facade.host.width = 1300;

        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        const api = TestUiFacade.createTestApi(facade, settings);

        const promise = new Completion<Score>();
        api.postRenderFinished.on(() => {
            promise.resolve(score);
        });
        api.error.on(e => promise.reject(e));
        api.renderScore(score, [0]);

        await promise.promise;

        for (let i = 0; i < beats.length; i++) {
            const range = generator.tickLookup.getRelativeBeatPlaybackRange(beats[i]);
            expect(range).not.toBeUndefined();

            const noteStart = noteEvents[i].tick;
            const noteEnd = noteEvents[i].tick + (noteEvents[i] as FlatNoteEvent).length;

            expect(range!.startTick).toBe(noteStart);
            expect(range!.endTick).toBe(noteEnd);

            const playbackRangePadding = 50; // small offset to avoid overshoot, see applyPlaybackRangeFromHighlight
            if (i < beats.length - 1) {
                api.highlightPlaybackRange(beats[i], beats[i + 1]);
                api.applyPlaybackRangeFromHighlight();

                expect(api.playbackRange!.startTick).toBe(noteStart);
                const nextNoteEnd = noteEvents[i + 1].tick + (noteEvents[i + 1] as FlatNoteEvent).length;
                expect(api.playbackRange!.endTick).toBe(nextNoteEnd - playbackRangePadding);
            }
        }
    });
});

describe('MidiTickLookupTimeTests', () => {
    function generate(score: Score): MidiFileGenerator {
        const generator = new MidiFileGenerator(score, new Settings(), new FlatMidiEventGenerator());
        generator.generate();
        return generator;
    }

    async function loadScore(file: string): Promise<Score> {
        const buffer = await TestPlatform.loadFile(file);
        return ScoreLoader.loadScoreFromBytes(buffer, new Settings());
    }

    /**
     * The song time of a tick read from the tempo events of the generated MIDI file.
     */
    function songTimeOfTick(handler: FlatMidiEventGenerator, tick: number): number {
        let time = 0;
        let previousTick = 0;
        let tempo = 120;
        for (const e of handler.midiEvents) {
            if (e instanceof FlatTempoEvent) {
                const tempoEvent = e as FlatTempoEvent;
                if (tempoEvent.tick >= tick) {
                    break;
                }
                time += MidiUtils.ticksToMillis(tempoEvent.tick - previousTick, tempo);
                previousTick = tempoEvent.tick;
                tempo = tempoEvent.tempo;
            }
        }
        return time + MidiUtils.ticksToMillis(tick - previousTick, tempo);
    }

    /** Some ticks spread over the song, before and after it, including fractional ones. */
    function sampleTicks(lookup: MidiTickLookup): number[] {
        const end = lookup.masterBars[lookup.masterBars.length - 1].end;
        const ticks: number[] = [-960, -0.5, end + 0.25, end + 1920];
        for (let i = 0; i < 200; i++) {
            ticks.push(((i * 7919.37) % end) + (i % 3) * 0.125);
        }
        return ticks;
    }

    it('song-times-tempo-changes', async () => {
        const score = await loadScore('test-data/visual-tests/effects-and-annotations/beat-tempo-change.gp');
        const handler = new FlatMidiEventGenerator();
        const generator = new MidiFileGenerator(score, null, handler);
        generator.generate();
        const lookup = generator.tickLookup;

        for (const bar of lookup.masterBars) {
            expect(bar.startTime).toBeCloseTo(songTimeOfTick(handler, bar.start), 9);
            expect(bar.endTime).toBeCloseTo(songTimeOfTick(handler, bar.end), 9);
            expect(bar.startSyncTime).toBe(bar.startTime);
            expect(bar.endSyncTime).toBe(bar.endTime);
            for (const change of bar.tempoChanges) {
                expect(lookup.tickToTime(change.tick)).toBeCloseTo(songTimeOfTick(handler, change.tick), 9);
            }
            let beat = bar.firstBeat;
            while (beat != null) {
                // slices are relative to their bar, in ticks and times
                expect(bar.startTime + beat.startTime).toBeCloseTo(songTimeOfTick(handler, bar.start + beat.start), 9);
                expect(bar.startTime + beat.endTime).toBeCloseTo(songTimeOfTick(handler, bar.start + beat.end), 9);
                beat = beat.nextBeat;
            }
        }

        // bar 0: two quarters at 120 BPM, two at 60 BPM
        expect(lookup.masterBars[1].startTime).toBeCloseTo(3000, 9);
        // bar 1 at 100 BPM, the 3rd quarter (tick 5760) is split by the change to 120 BPM at tick 6288
        const split = lookup.findBeat(new Set<number>([0]), 5760)!;
        expect(split.masterBar.startTime + split.beatLookup.startTime).toBeCloseTo(4200, 9);
        expect(split.beatLookup.startTime).toBeCloseTo(1200, 9);
        expect(lookup.tickToTime(6288)).toBeCloseTo(4530, 9);
        expect(split.beatLookup.endTime).toBeCloseTo(1755, 9);
        expect(split.duration).toBeCloseTo(555, 9);
    });

    it('tick-time-round-trip', async () => {
        const score = await loadScore('test-data/visual-tests/effects-and-annotations/beat-tempo-change.gp');
        const lookup = generate(score).tickLookup;

        const anchors: number[] = [];
        for (const bar of lookup.masterBars) {
            anchors.push(bar.start);
            for (const change of bar.tempoChanges) {
                anchors.push(change.tick);
            }
        }
        anchors.push(lookup.masterBars[lookup.masterBars.length - 1].end);

        for (const tick of anchors) {
            expect(lookup.timeToTick(lookup.tickToTime(tick))).toBe(tick);
            expect(lookup.timeToTick(lookup.tickToTime(tick, true), true)).toBe(tick);
        }
        for (const tick of sampleTicks(lookup)) {
            expect(lookup.timeToTick(lookup.tickToTime(tick))).toBeCloseTo(tick, 6);
            expect(lookup.tickToTime(tick, true)).toBe(lookup.tickToTime(tick));
        }

        // outside the song the first and last tempo continue (120 and 121 BPM)
        const end = lookup.masterBars[lookup.masterBars.length - 1].end;
        expect(lookup.tickToTime(-960)).toBeCloseTo(-500, 9);
        expect(lookup.timeToTick(-500)).toBeCloseTo(-960, 9);
        expect(lookup.tickToTime(end + 960)).toBeCloseTo(lookup.tickToTime(end) + 60000 / 121, 9);
        expect(lookup.timeToTick(lookup.tickToTime(end) + 60000 / 121)).toBeCloseTo(end + 960, 6);
    });

    it('repeats-first-occurrence', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\tempo 120
            .
            \\ro C4.4*4 | \\rc 2 C4.4 C4.4 C4.4 {tempo 60} C4.4 | C4.4*4
        `);
        const lookup = generate(score).tickLookup;

        expect(lookup.masterBars.map(b => b.masterBar.index).join(',')).toBe('0,1,0,1,2');
        // 2000 ms per bar at 120 BPM, the 2nd half of bar 1 and bar 2 at 60 BPM, bar 0 sets 120 BPM again
        expect(lookup.masterBars.map(b => b.startTime).join(',')).toBe('0,2000,5000,7000,10000');
        expect(lookup.masterBars[4].endTime).toBe(14000);

        let previousEnd = -1;
        for (const bar of lookup.masterBars) {
            expect(bar.startTime).toBeGreaterThanOrEqual(previousEnd);
            let slice = bar.firstBeat;
            while (slice != null) {
                expect(bar.startTime + slice.startTime).toBeGreaterThanOrEqual(previousEnd);
                expect(slice.endTime).toBeGreaterThan(slice.startTime);
                previousEnd = bar.startTime + slice.endTime;
                slice = slice.nextBeat;
            }
            expect(bar.endTime).toBe(previousEnd);
        }

        expect(lookup.getMasterBarStartTime(score.masterBars[0])).toBe(0);
        expect(lookup.getMasterBarStartTime(score.masterBars[1])).toBe(2000);
        expect(lookup.getMasterBarStartTime(score.masterBars[1], true)).toBe(2000);
        const beat = score.tracks[0].staves[0].bars[1].voices[0].beats[3];
        expect(lookup.getBeatStartTime(beat)).toBe(4000);
        expect(lookup.getBeatStartTime(beat)).toBe(
            lookup.masterBars[1].startTime + lookup.masterBars[1].lastBeat!.startTime
        );
        expect(lookup.masterBars[3].lastBeat!.startTime).toBe(9000 - 7000);
    });

    /** The recipe of the docs: the start tick of `beat` in pass `pass` (0 = first) of its bar, -1 if not played. */
    function beatStartInPass(lookup: MidiTickLookup, beat: Beat, pass: number): number {
        const range = lookup.getRelativeBeatPlaybackRange(beat);
        if (!range) {
            return -1;
        }
        let occurrence = 0;
        for (const bar of lookup.masterBars) {
            if (bar.masterBar === beat.voice.bar.masterBar) {
                if (occurrence === pass) {
                    return bar.start + range.startTick;
                }
                occurrence++;
            }
        }
        return -1;
    }

    it('beat-in-a-repeat-pass-and-song-length', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\tempo 120
            .
            \\ro C4.4*4 | \\rc 2 C4.4 C4.4 C4.4 {tempo 60} C4.4 | C4.4*4
        `);
        const generator = generate(score);
        const lookup = generator.tickLookup;
        const beat = score.tracks[0].staves[0].bars[1].voices[0].beats[1];
        // bars play 0, 1, 0, 1, 2 with 3840 ticks each
        expect(beatStartInPass(lookup, beat, 0)).toBe(3840 + 960);
        expect(beatStartInPass(lookup, beat, 1)).toBe(3 * 3840 + 960);
        expect(beatStartInPass(lookup, beat, 2)).toBe(-1);

        // the song length with repeats: the end of the last played bar
        const bars = lookup.masterBars;
        const last = bars[bars.length - 1];
        expect(last.endTime).toBe(14000);
        expect(lookup.tickToTime(last.end)).toBe(14000);
        expect(last.end).toBe(5 * 3840);
    });

    it('multi-bar-rest-duration-tempo-change', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\tempo 120
            .
            \\track { multiBarRest }
            C4.4*4 | r | \\tempo 60 r | r | C4.4*4
        `);
        const lookup = generate(score).tickLookup;
        // the layout ends a multi-bar rest at a tempo change, a custom grouping may span it
        const multiBarRestInfo = new Map<number, number[]>();
        multiBarRestInfo.set(1, [2, 3]);
        lookup.multiBarRestInfo = multiBarRestInfo;

        const rest = lookup.findBeat(new Set<number>([0]), 3840)!;
        expect(rest.masterBar.masterBar.index).toBe(1);
        expect(rest.tickDuration).toBe(3 * 3840);
        // one bar at 120 BPM and two at 60 BPM
        expect(rest.duration).toBe(2000 + 2 * 4000);
    });

    function expectMediaTimes(lookup: MidiTickLookup, syncPoints: BackingTrackSyncPoint[]) {
        const points = SynthMidiConverter.convertSyncPoints(syncPoints);
        const expectSyncTime = (tick: number, actual: number) => {
            const expected = SyncPointMath.synthTimeToSyncTimeMs(points, lookup.tickToTime(tick), 0, 0);
            expect(actual, `tick ${tick}`).toBeCloseTo(expected, 6);
        };
        for (const bar of lookup.masterBars) {
            expectSyncTime(bar.start, bar.startSyncTime);
            expectSyncTime(bar.end, bar.endSyncTime);
            let beat = bar.firstBeat;
            while (beat != null) {
                expectSyncTime(bar.start + beat.start, bar.startSyncTime + beat.startSyncTime);
                expectSyncTime(bar.start + beat.start, lookup.tickToTime(bar.start + beat.start, true));
                expectSyncTime(bar.start + beat.end, bar.startSyncTime + beat.endSyncTime);
                beat = beat.nextBeat;
            }
        }
        for (const tick of sampleTicks(lookup)) {
            if (tick >= 0) {
                expectSyncTime(tick, lookup.tickToTime(tick, true));
            }
            expect(lookup.timeToTick(lookup.tickToTime(tick, true), true)).toBeCloseTo(tick, 6);
        }
    }

    it('media-times-sync-point-file', async () => {
        const score = await loadScore('test-data/audio/syncpoints-testfile.gp');
        const generator = generate(score);
        expect(generator.syncPoints.length).toBeGreaterThan(2);
        expectMediaTimes(generator.tickLookup, generator.syncPoints);
    });

    it('media-times-sync-points-within-bar', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\tempo 120
            .
            C4.4*4 | C4.8*8 | C4.4 C4.4 {tempo 90} C4.4*2 | C4.4*4
            .
            \\sync 0 0 500
            \\sync 1 0 2800 0.25
            \\sync 1 0 3400 0.75
            \\sync 2 0 4500
        `);
        const generator = generate(score);
        const lookup = generator.tickLookup;
        expectMediaTimes(lookup, generator.syncPoints);

        // the sync points within bar 1 at ticks 4800 and 6720
        expect(lookup.tickToTime(4800, true)).toBeCloseTo(2800, 9);
        expect(lookup.tickToTime(6720, true)).toBeCloseTo(3400, 9);
        expect(lookup.timeToTick(3100, true)).toBeCloseTo(5760, 9);
        // bar 1 starts at song time 2000, between media time 500 at song time 0 and 2800 at song time 2500
        expect(lookup.masterBars[1].startSyncTime).toBeCloseTo(500 + (2000 / 2500) * 2300, 9);

        // without sync points the media time is the song time
        lookup.updateSyncPoints([]);
        for (const tick of sampleTicks(lookup)) {
            expect(lookup.tickToTime(tick, true)).toBe(lookup.tickToTime(tick));
            expect(lookup.timeToTick(tick, true)).toBe(lookup.timeToTick(tick));
        }
        for (const bar of lookup.masterBars) {
            expect(bar.startSyncTime).toBe(bar.startTime);
        }
    });

    function sweepFindBeatAtTime(lookup: MidiTickLookup, respectSyncPoints: boolean) {
        const tracks = new Set<number>([0]);
        let tickHint: MidiTickLookupFindBeatResult | null = null;
        let timeHint: MidiTickLookupFindBeatResult | null = null;
        for (const bar of lookup.masterBars) {
            let beat = bar.firstBeat;
            while (beat != null) {
                const start = bar.start + beat.start;
                const ticks = [start, start + 0.001, start + beat.duration / 2, bar.start + beat.end - 0.001];
                for (const tick of ticks) {
                    tickHint = lookup.findBeat(tracks, tick, tickHint);
                    timeHint = lookup.findBeat(
                        tracks,
                        lookup.timeToTick(lookup.tickToTime(tick, respectSyncPoints), respectSyncPoints),
                        timeHint
                    );
                    expect(timeHint !== null, `tick ${tick}`).toBe(tickHint !== null);
                    if (tickHint !== null) {
                        expect(timeHint!.beat.id, `tick ${tick}`).toBe(tickHint.beat.id);
                        expect(timeHint!.masterBar, `tick ${tick}`).toBe(tickHint.masterBar);
                    }
                }
                beat = beat.nextBeat;
            }
        }
    }

    /** Every played beat is found again at its start time. */
    function expectBeatsAtStartTime(score: Score, lookup: MidiTickLookup, respectSyncPoints: boolean) {
        let found = 0;
        for (const track of score.tracks) {
            const tracks = new Set<number>([track.index]);
            for (const staff of track.staves) {
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        for (const beat of voice.beats) {
                            if (!lookup.beatLookup.has(beat)) {
                                continue;
                            }
                            const time = lookup.getBeatStartTime(beat, respectSyncPoints);
                            const tick = lookup.timeToTick(time, respectSyncPoints);
                            expect(tick, `beat ${beat.id}`).toBe(lookup.getBeatStart(beat));
                            const result = lookup.findBeat(tracks, tick);
                            expect(result !== null, `beat ${beat.id}`).toBe(true);
                            expect(result!.beat.id, `beat ${beat.id}`).toBe(beat.id);
                            found++;
                        }
                    }
                }
            }
        }
        expect(found).toBeGreaterThan(10);
    }

    it('find-beat-at-time', async () => {
        const score = await loadScore('test-data/audio/syncpoints-testfile.gp');
        const lookup = generate(score).tickLookup;
        sweepFindBeatAtTime(lookup, false);
        sweepFindBeatAtTime(lookup, true);
        expectBeatsAtStartTime(score, lookup, false);
        expectBeatsAtStartTime(score, lookup, true);
    });

    it('lead-in-media-intro', () => {
        const leadInMediaStart = (syncTex: string) => {
            const score = ScoreLoader.loadAlphaTex(`\\tempo 120 . C4 {gr bb} C4.4*4 | C4.4*4 | C4.4*4 . ${syncTex}`);
            const lookup = generate(score).tickLookup;
            expect(lookup.tickShift).toBe(120);
            return lookup.tickToTime(-120, true);
        };
        // the lead-in of 62.5 ms continues the first sync segment (media at the song tempo) back from 1000 ms
        expect(leadInMediaStart('\\sync 0 0 1000 \\sync 1 0 3000')).toBeCloseTo(937.5, 9);
        // the media plays bar 0 at half tempo
        expect(leadInMediaStart('\\sync 0 0 1000 \\sync 1 0 5000')).toBeCloseTo(875, 9);
        // not before the media start
        expect(leadInMediaStart('\\sync 0 0 30 \\sync 1 0 2030')).toBe(0);
        // a first sync point after the first bar start: the lead-in starts the media
        expect(leadInMediaStart('\\sync 1 0 3000 \\sync 2 0 5000')).toBe(0);
        // without sync points
        expect(leadInMediaStart('')).toBe(0);
    });

    it('time-to-tick-non-finite', () => {
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4*4 | C4.4*4 . \\sync 0 0 1000 \\sync 1 0 4000');
        const lookup = generate(score).tickLookup;
        const empty = new MidiTickLookup();
        for (const flag of [false, true]) {
            expect(Number.isNaN(lookup.timeToTick(Number.NaN, flag))).toBe(true);
            expect(lookup.timeToTick(Number.POSITIVE_INFINITY, flag)).toBe(Number.POSITIVE_INFINITY);
            expect(lookup.timeToTick(-Number.POSITIVE_INFINITY, flag)).toBe(-Number.POSITIVE_INFINITY);
            expect(Number.isNaN(empty.timeToTick(Number.NaN, flag))).toBe(true);
            expect(empty.timeToTick(Number.POSITIVE_INFINITY, flag)).toBe(Number.POSITIVE_INFINITY);
        }
    });

    it('duration-without-lookup', () => {
        // a result constructed outside the lookup, as the constructor allowed before the lookup was passed
        const masterBar = new MasterBarTickLookup();
        masterBar.masterBar = new MasterBar();
        masterBar.start = 0;
        masterBar.end = 3840;
        masterBar.tempoChanges.push(new MasterBarTickLookupTempoChange(0, 60));
        masterBar.tempoChanges.push(new MasterBarTickLookupTempoChange(1920, 120));

        const result = new MidiTickLookupFindBeatResult(masterBar);
        result.beatLookup = new BeatTickLookup(0, 960);
        result.tickDuration = 960;
        result.calculateDuration();
        expect(result.duration).toBe(1000);
    });

    it('find-beat-at-time-lead-in', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\tempo 100
            .
            C4.8 {gr bb} C4.4 C4.8 C4.8 {tempo 70} C4.4 C4.8 |
            C4.8*3 C4.16 {gr bb} C4.4 C4.8*2 |
            C4.4 {tempo 133} C4.8 C4.8*5
            .
            \\sync 0 0 300
            \\sync 1 0 3100 0.3
            \\sync 2 0 5200
        `);
        const generator = generate(score);
        const lookup = generator.tickLookup;
        expect(lookup.tickShift).toBeGreaterThan(0);
        sweepFindBeatAtTime(lookup, false);
        sweepFindBeatAtTime(lookup, true);
        expectBeatsAtStartTime(score, lookup, false);
        expectBeatsAtStartTime(score, lookup, true);

        lookup.updateSyncPoints([]);
        expectBeatsAtStartTime(score, lookup, true);
    });
});

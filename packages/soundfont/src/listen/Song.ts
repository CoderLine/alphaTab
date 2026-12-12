import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { Settings } from '@coderline/alphatab/Settings';

/** A song to render: a display name and its Standard MIDI File. */
export interface Song {
    name: string;
    midi: Uint8Array;
}

const MidiExtensions = new Set(['.mid', '.midi', '.smf']);

/** A Standard MIDI File of a score file (Guitar Pro, MusicXML, ...) through alphaTab's importer and MIDI generator. */
export function scoreToMidi(score: Uint8Array): Uint8Array {
    Logger.logLevel = LogLevel.Error;
    const settings = new Settings();
    const s = ScoreLoader.loadScoreFromBytes(score, settings);
    const midi = new MidiFile();
    new MidiFileGenerator(s, settings, new AlphaSynthMidiFileHandler(midi, true)).generate();
    return midi.toBinary();
}

/** Loads a MIDI file as is, any other file as a score converted with `scoreToMidi`; the name is the file name without extension. */
export function loadSong(path: string): Song {
    const bytes = new Uint8Array(readFileSync(path));
    const ext = extname(path).toLowerCase();
    return {
        name: basename(path, extname(path)),
        midi: MidiExtensions.has(ext) ? bytes : scoreToMidi(bytes)
    };
}

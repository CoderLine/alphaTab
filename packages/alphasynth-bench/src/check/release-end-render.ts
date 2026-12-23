// Render entry of the release-end check (`release-end.mjs`), bundled once per engine build.

import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { DecodeRequestPlanner } from '@coderline/alphasynth/player/DecodeRequestPlanner';
import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile as AlphaTabMidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { Settings } from '@coderline/alphatab/Settings';

export const SAMPLE_RATE = 48000;
const FRAMES = 128;
const TAIL_SECONDS = 2;

export interface Rendered {
    /** Interleaved stereo output, song plus a 2 s tail. */
    samples: Float32Array;
    /** Sum of active voices over all blocks, in seconds of voice time. */
    voiceSeconds: number;
}

/** A Standard MIDI File of `score` (alphaTab importer and MIDI generator); `track` < 0 keeps all tracks. */
export function scoreToMidi(score: Uint8Array, track: number): Uint8Array {
    Logger.logLevel = LogLevel.Error;
    const settings = new Settings();
    const s = ScoreLoader.loadScoreFromBytes(score, settings);
    if (track >= 0) {
        s.tracks = [s.tracks[track]];
    }
    const midi = new AlphaTabMidiFile();
    new MidiFileGenerator(s, settings, new AlphaSynthMidiFileHandler(midi, true)).generate();
    return midi.toBinary();
}

/**
 * Renders `midi` through a fresh synthesizer; `effects` selects GS reverb Hall 2 + chorus 1 or no effects.
 * `channel` >= 0 plays only the notes of that MIDI channel (0-based). SF3 presets the song selects are
 * decoded before rendering.
 */
export function renderSong(bank: ArrayBuffer, midi: ArrayBuffer, effects: boolean, channel: number): Rendered {
    const synth = new Synthesizer(SAMPLE_RATE);
    const info = synth.loadSoundBank(bank);
    synth.reset();
    synth.setReverbType(effects ? 4 : -1);
    synth.setChorusType(effects ? 0 : -1);
    const midiFile = MidiParser.parse(midi);
    if (channel >= 0) {
        midiFile.events = midiFile.events.filter(e => e.type !== 'noteOn' || e.channel === channel);
    }
    if (synth.isSf3Bank(info.bankId)) {
        const decoder = new VorbisDecoder();
        const requests = DecodeRequestPlanner.fromEvents(
            midiFile.events,
            midiFile.portCount,
            BankSelectMode.Gs,
            null,
            new Map()
        );
        for (const r of requests) {
            const req = new SampleDecodeRequest();
            req.midiBank = r.midiBank;
            req.midiProgram = r.midiProgram;
            req.keys = r.keys;
            req.velocities = r.velocities;
            synth.decodeSamples(req, decoder);
        }
    }
    const sequencer = new MidiSequencer();
    sequencer.load(midiFile, SAMPLE_RATE);
    sequencer.play();

    const block = new Float32Array(FRAMES * 2);
    let out = new Float32Array(SAMPLE_RATE * 2 * 60);
    let voiceBlocks = 0;
    let endBlock = -1;
    let b = 0;
    for (; endBlock < 0 || b < endBlock; b++) {
        const ended = sequencer.advance(synth, FRAMES);
        synth.synthesize(block);
        if ((b + 1) * block.length > out.length) {
            const grown = new Float32Array(out.length * 2);
            grown.set(out);
            out = grown;
        }
        out.set(block, b * block.length);
        voiceBlocks += synth.activeVoiceCount;
        if (ended && endBlock < 0) {
            endBlock = b + 1 + Math.ceil((TAIL_SECONDS * SAMPLE_RATE) / FRAMES);
        }
    }
    return { samples: out.subarray(0, b * block.length), voiceSeconds: (voiceBlocks * FRAMES) / SAMPLE_RATE };
}

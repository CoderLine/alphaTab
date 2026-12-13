import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { DecodeRequestPlanner } from '@coderline/alphasynth/player/DecodeRequestPlanner';
import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import { PercussionBank } from 'src/manifest/Tiers';
import { channelFor, type Phrase } from 'src/measure/Phrase';

export interface BankPreset {
    bank: number;
    program: number;
    name: string;
}

export interface RenderResult {
    /** Interleaved stereo float samples. */
    samples: Float32Array;
    nanSamples: number;
}

const BlockFrames = 128;

/**
 * Renders phrases and songs through alphaSynth's `Synthesizer` with one bank, or a stack of banks
 * loaded in order (a later bank wins where two define the same bank and program). With `decodeAll`
 * every preset is decoded up front, as the A1 loudness measurement does; songs decode what they use.
 */
export class AlphaSynthEngine {
    readonly sampleRate: number;
    /** Every bank and program the loaded banks define, named after the bank that plays it. */
    readonly presets: Array<BankPreset>;
    private readonly _source: Synthesizer;

    constructor(banks: Uint8Array | ReadonlyArray<Uint8Array>, sampleRate: number = 44100, decodeAll: boolean = true) {
        this.sampleRate = sampleRate;
        this._source = new Synthesizer(sampleRate);
        const presets = new Map<number, BankPreset>();
        for (const bank of banks instanceof Uint8Array ? [banks] : banks) {
            const buffer = bank.slice().buffer as ArrayBuffer;
            for (const p of Sf2Reader.parse(buffer).presetHeaders.slice(0, -1)) {
                presets.set(p.bank * 128 + p.preset, { bank: p.bank, program: p.preset, name: p.name });
            }
            this._source.loadSoundBank(buffer);
        }
        this.presets = [...presets.values()];
        if (!decodeAll) {
            return;
        }
        const decoder = new VorbisDecoder();
        for (const p of this.presets) {
            const req = new SampleDecodeRequest();
            req.midiBank = p.bank;
            req.midiProgram = p.program;
            req.keys = null;
            this._source.decodeSamples(req, decoder);
        }
    }

    /** Plays `phrase` with `bank:program`; `effects` enables alphaTab's default GS reverb Hall 2 + chorus 1. */
    render(bank: number, program: number, phrase: Phrase, effects: boolean = false): RenderResult {
        const synth = new Synthesizer(this.sampleRate);
        synth.shareSoundBanks(this._source);
        synth.reset();
        synth.setReverbType(effects ? 4 : -1);
        synth.setChorusType(effects ? 0 : -1);
        const ch = channelFor(bank);
        if (bank !== PercussionBank) {
            synth.controlChange(ch, 0, bank);
        }
        synth.programChange(ch, program);
        const hold = Math.ceil((phrase.holdSeconds * this.sampleRate) / BlockFrames);
        const release = Math.ceil((phrase.releaseSeconds * this.sampleRate) / BlockFrames);
        const out = new Float32Array(phrase.notes.length * (hold + release) * BlockFrames * 2);
        const block = new Float32Array(BlockFrames * 2);
        let pos = 0;
        let nan = 0;
        const step = (): void => {
            synth.synthesize(block);
            for (let i = 0; i < block.length; i++) {
                if (Number.isNaN(block[i])) {
                    nan++;
                }
            }
            out.set(block, pos);
            pos += block.length;
        };
        for (const n of phrase.notes) {
            for (const k of n.keys) {
                synth.noteOn(ch, k, n.velocity);
            }
            for (let b = 0; b < hold; b++) {
                step();
            }
            for (const k of n.keys) {
                synth.noteOff(ch, k);
            }
            for (let b = 0; b < release; b++) {
                step();
            }
        }
        synth.destroy();
        return { samples: out, nanSamples: nan };
    }

    /**
     * Plays a Standard MIDI File with `MidiSequencer` as the alphaTab player does (GS bank select,
     * `effects`: reverb Hall 2 + chorus 1), decoding the presets it selects first, and keeps
     * `tailSeconds` after the sequence ends.
     */
    renderSong(midi: Uint8Array, effects: boolean = true, tailSeconds: number = 3): RenderResult {
        const file = MidiParser.parse(midi.slice().buffer as ArrayBuffer);
        const decoder = new VorbisDecoder();
        for (const r of DecodeRequestPlanner.fromEvents(file.events, file.portCount, BankSelectMode.Gs, null)) {
            const req = new SampleDecodeRequest();
            req.midiBank = r.midiBank;
            req.midiProgram = r.midiProgram;
            req.keys = r.keys;
            req.velocities = r.velocities;
            this._source.decodeSamples(req, decoder);
        }
        const synth = new Synthesizer(this.sampleRate);
        synth.shareSoundBanks(this._source);
        synth.reset();
        synth.setReverbType(effects ? 4 : -1);
        synth.setChorusType(effects ? 0 : -1);
        const sequencer = new MidiSequencer();
        sequencer.load(file, this.sampleRate);
        sequencer.play();
        const block = new Float32Array(BlockFrames * 2);
        let out = new Float32Array(this.sampleRate * 2 * 60);
        let nan = 0;
        let endBlock = -1;
        let b = 0;
        for (; endBlock < 0 || b < endBlock; b++) {
            const ended = sequencer.advance(synth, BlockFrames);
            synth.synthesize(block);
            for (let i = 0; i < block.length; i++) {
                if (Number.isNaN(block[i])) {
                    nan++;
                }
            }
            if ((b + 1) * block.length > out.length) {
                const grown = new Float32Array(out.length * 2);
                grown.set(out);
                out = grown;
            }
            out.set(block, b * block.length);
            if (ended && endBlock < 0) {
                endBlock = b + 1 + Math.ceil((tailSeconds * this.sampleRate) / BlockFrames);
            }
        }
        synth.destroy();
        return { samples: out.slice(0, b * block.length), nanSamples: nan };
    }

    /**
     * Plays `[startSeconds, startSeconds + seconds)` of a parsed MIDI file as {@link renderSong} does:
     * channel state is replayed up to `startSeconds - prerollSeconds` (clamped to 0), the preroll is
     * rendered and dropped. `voices` holds the active voice count per 128-frame block of the window.
     */
    renderWindow(
        file: MidiFile,
        startSeconds: number,
        seconds: number,
        prerollSeconds: number,
        effects: boolean = true
    ): RenderResult & { voices: Int32Array } {
        const decoder = new VorbisDecoder();
        for (const r of DecodeRequestPlanner.fromEvents(file.events, file.portCount, BankSelectMode.Gs, null)) {
            const req = new SampleDecodeRequest();
            req.midiBank = r.midiBank;
            req.midiProgram = r.midiProgram;
            req.keys = r.keys;
            req.velocities = r.velocities;
            this._source.decodeSamples(req, decoder);
        }
        const synth = new Synthesizer(this.sampleRate);
        synth.shareSoundBanks(this._source);
        synth.reset();
        synth.setReverbType(effects ? 4 : -1);
        synth.setChorusType(effects ? 0 : -1);
        const sequencer = new MidiSequencer();
        sequencer.load(file, this.sampleRate);
        sequencer.play();
        const from = Math.max(0, startSeconds - prerollSeconds);
        const prerollBlocks = Math.round(((startSeconds - from) * this.sampleRate) / BlockFrames);
        const windowBlocks = Math.round((seconds * this.sampleRate) / BlockFrames);
        if (from > 0 && sequencer.converter !== null) {
            sequencer.seek(sequencer.converter.samplesToTicks(Math.round(from * this.sampleRate)), synth);
        }
        const block = new Float32Array(BlockFrames * 2);
        const out = new Float32Array(windowBlocks * block.length);
        const voices = new Int32Array(windowBlocks);
        let nan = 0;
        for (let b = 0; b < prerollBlocks + windowBlocks; b++) {
            sequencer.advance(synth, BlockFrames);
            synth.synthesize(block);
            const w = b - prerollBlocks;
            if (w < 0) {
                continue;
            }
            for (let i = 0; i < block.length; i++) {
                if (Number.isNaN(block[i])) {
                    nan++;
                }
            }
            out.set(block, w * block.length);
            voices[w] = synth.activeVoiceCount;
        }
        synth.destroy();
        return { samples: out, nanSamples: nan, voices };
    }
}

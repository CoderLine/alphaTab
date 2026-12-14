import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { channelFor, PercussionBank, type Phrase } from 'src/search/Phrase';

const BlockFrames = 128;

/** Renders phrases through alphaSynth's `Synthesizer` with one bank, every preset decoded up front, effects off. */
export class AlphaSynthEngine {
    readonly sampleRate: number;
    private readonly _source: Synthesizer;

    constructor(bank: Uint8Array, sampleRate: number) {
        this.sampleRate = sampleRate;
        this._source = new Synthesizer(sampleRate);
        const buffer = bank.slice().buffer as ArrayBuffer;
        const presets = Sf2Reader.parse(buffer).presetHeaders.slice(0, -1);
        this._source.loadSoundBank(buffer);
        const decoder = new VorbisDecoder();
        for (const p of presets) {
            const req = new SampleDecodeRequest();
            req.midiBank = p.bank;
            req.midiProgram = p.preset;
            req.keys = null;
            this._source.decodeSamples(req, decoder);
        }
    }

    /** Plays `phrase` with `bank:program`; returns interleaved stereo float samples. */
    render(bank: number, program: number, phrase: Phrase): Float32Array {
        const synth = new Synthesizer(this.sampleRate);
        synth.shareSoundBanks(this._source);
        synth.reset();
        synth.setReverbType(-1);
        synth.setChorusType(-1);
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
        const step = (): void => {
            synth.synthesize(block);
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
        return out;
    }
}

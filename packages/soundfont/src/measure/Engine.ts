import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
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
 * Renders phrases through alphaSynth's `Synthesizer` with one bank loaded and every preset decoded
 * up front, as the A1 loudness measurement does.
 */
export class AlphaSynthEngine {
    readonly sampleRate: number;
    readonly presets: Array<BankPreset>;
    private readonly _source: Synthesizer;

    constructor(bank: Uint8Array, sampleRate: number = 44100) {
        this.sampleRate = sampleRate;
        const buffer = bank.slice().buffer as ArrayBuffer;
        const raw = Sf2Reader.parse(buffer);
        this.presets = raw.presetHeaders.slice(0, -1).map(p => ({ bank: p.bank, program: p.preset, name: p.name }));
        this._source = new Synthesizer(sampleRate);
        this._source.loadSoundBank(buffer);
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
}

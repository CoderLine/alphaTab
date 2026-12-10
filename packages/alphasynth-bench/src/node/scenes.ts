import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiFile } from '@coderline/alphasynth/player/MidiTypes';

export const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..');
export const SF3_PATH = resolve(REPO_ROOT, 'packages/alphasynth/test-data/core/FluidR3Mono_GM.sf3');
export const BENCH_DATA = resolve(REPO_ROOT, 'packages/alphasynth-bench/test-data');
export const SONG_PATHS: Record<string, string> = {
    'main-code': resolve(BENCH_DATA, 'korp-main-code.mid'),
    'theme-song': resolve(BENCH_DATA, 'nene-theme-song-8bit.mid'),
    'sf-spec-test': resolve(REPO_ROOT, 'packages/alphasynth/test-data/core/sf_spec_test.mid')
};

/** SoundFont a scene renders with; every scene uses `FluidR3Mono_GM.sf3`. */
export type BankKind = 'sf3';
export type Interpolation = 'linear' | 'cubic';

export interface PolyScene {
    family: 'poly';
    id: string;
    bank: BankKind;
    voices: number;
    effects: boolean;
    interpolation: Interpolation;
}

export interface SongScene {
    family: 'song';
    id: string;
    bank: BankKind;
    song: string;
    effects: boolean;
    interpolation: Interpolation;
}

export type Scene = PolyScene | SongScene;

/** Deterministic 32-bit PRNG (mulberry32); identical seeds give identical streams on every platform. */
export class Prng {
    private _state = 0;

    constructor(seed: number) {
        this._state = seed >>> 0;
    }

    /** Uniform float in [0, 1). */
    next(): number {
        this._state = (this._state + 0x6d2b79f5) >>> 0;
        let t = this._state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    /**
     * Uniform integer in [lo, hi]; the same stream as `lo + Math.floor(next() * (hi - lo + 1))`. Steps the
     * generator itself so that no floating-point value is returned across a call (V8 boxes such a
     * return value when the call is not inlined, which would show up in the allocation scenes).
     */
    int(lo: number, hi: number): number {
        this._state = (this._state + 0x6d2b79f5) >>> 0;
        let t = this._state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return lo + Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (hi - lo + 1));
    }
}

/** One GM instrument family used by the polyphony scenes. */
interface PartKind {
    name: string;
    weight: number;
    channels: number[];
    program: number;
    lowKey: number;
    highKey: number;
    /** Hold length in seconds before note-off; `Infinity` holds the note for the whole run (looping samples). */
    minHold: number;
    maxHold: number;
}

/**
 * GM parts mixed in every polyphony scene: piano (decaying, re-triggered), strings and a
 * filtered pad (looping, held), and GM drums on channel 10 (one-shots).
 */
export const PARTS: PartKind[] = [
    {
        name: 'piano',
        weight: 0.25,
        channels: [0, 1, 2, 15],
        program: 0,
        lowKey: 36,
        highKey: 96,
        minHold: 0.5,
        maxHold: 2
    },
    {
        name: 'strings',
        weight: 0.35,
        channels: [3, 4, 5, 6, 12, 13],
        program: 48,
        lowKey: 40,
        highKey: 88,
        minHold: Number.POSITIVE_INFINITY,
        maxHold: Number.POSITIVE_INFINITY
    },
    {
        name: 'pad',
        weight: 0.25,
        channels: [7, 8, 10, 11, 14],
        program: 89,
        lowKey: 36,
        highKey: 84,
        minHold: Number.POSITIVE_INFINITY,
        maxHold: Number.POSITIVE_INFINITY
    },
    { name: 'drums', weight: 0.15, channels: [9], program: 0, lowKey: 35, highKey: 81, minHold: 0.1, maxHold: 0.1 }
];

export const PAD_BRIGHTNESS_CC74 = 32;

/** Seeded note driver that keeps `synth.activeVoiceCount` topped up to the scene's voice target. */
export class PolyDriver {
    private readonly _rng: Prng;
    private readonly _held: Uint8Array = new Uint8Array(16 * 128);
    /** Pending note-offs: sample position, channel, key. */
    private readonly _offs: number[] = [];
    private _now = 0;
    noteOns = 0;

    constructor(
        private readonly _synth: Synthesizer,
        private readonly _target: number,
        seed: number,
        private readonly _sampleRate: number
    ) {
        this._rng = new Prng(seed);
    }

    /** Applies programs and controllers; call after `synth.reset()`. */
    setup(): void {
        for (const part of PARTS) {
            for (const ch of part.channels) {
                this._synth.programChange(ch, part.program);
                this._synth.controlChange(ch, 7, 100);
                if (part.name === 'pad') {
                    this._synth.controlChange(ch, 74, PAD_BRIGHTNESS_CC74);
                    this._synth.controlChange(ch, 71, 96);
                }
            }
        }
    }

    /** Fires due note-offs and tops voices up to the target. Advances the driver clock by `frames`. */
    step(frames: number): void {
        const offs = this._offs;
        let w = 0;
        for (let i = 0; i < offs.length; i += 3) {
            if (offs[i] <= this._now) {
                this._synth.noteOff(offs[i + 1], offs[i + 2]);
                this._held[offs[i + 1] * 128 + offs[i + 2]] = 0;
            } else {
                offs[w++] = offs[i];
                offs[w++] = offs[i + 1];
                offs[w++] = offs[i + 2];
            }
        }
        offs.length = w;

        let attempts = 0;
        while (this._synth.activeVoiceCount < this._target && attempts < 64) {
            attempts++;
            this._trigger();
        }
        this._now += frames;
    }

    private _trigger(): void {
        const r = this._rng.next();
        let acc = 0;
        let part = PARTS[PARTS.length - 1];
        for (const p of PARTS) {
            acc += p.weight;
            if (r < acc) {
                part = p;
                break;
            }
        }
        const ch = part.channels[this._rng.int(0, part.channels.length - 1)];
        const key = this._rng.int(part.lowKey, part.highKey);
        const vel = this._rng.int(64, 120);
        if (this._held[ch * 128 + key] !== 0) {
            return;
        }
        this._synth.noteOn(ch, key, vel);
        this.noteOns++;
        if (Number.isFinite(part.maxHold)) {
            const hold = part.minHold + this._rng.next() * (part.maxHold - part.minHold);
            this._held[ch * 128 + key] = 1;
            this._offs.push(this._now + Math.round(hold * this._sampleRate), ch, key);
        } else {
            this._held[ch * 128 + key] = 1;
        }
    }
}

/** Drives a parsed MIDI file through the public `MidiSequencer`. */
export class SongDriver {
    readonly sequencer: MidiSequencer = new MidiSequencer();

    constructor(
        private readonly _synth: Synthesizer,
        midi: MidiFile,
        sampleRate: number
    ) {
        this.sequencer.load(midi, sampleRate);
        this.sequencer.play();
    }

    step(frames: number): void {
        this.sequencer.advance(this._synth, frames);
    }
}

export function readArrayBuffer(path: string): ArrayBuffer {
    if (!existsSync(path)) {
        throw new Error(`${path} is missing`);
    }
    const raw = readFileSync(path);
    return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
}

export function loadSong(name: string): MidiFile {
    const path = SONG_PATHS[name];
    if (path === undefined) {
        throw new Error(`unknown song '${name}'`);
    }
    return MidiParser.parse(readArrayBuffer(path));
}

export function songFile(name: string): string {
    return basename(SONG_PATHS[name]);
}

/** A synthesizer with the SF3 bench bank loaded; presets are pre-decoded so no decode cost lands in the measured loop. */
export class LoadedBank {
    readonly synth: Synthesizer;
    readonly loadMs: number;
    decodeMs = 0;
    decodedPresets = 0;
    private readonly _decoded = new Set<number>();
    private readonly _decoder = new VorbisDecoder();

    /** `buffer` is the content of `FluidR3Mono_GM.sf3`; it is read from {@link SF3_PATH} when omitted. */
    constructor(sampleRate: number, buffer?: ArrayBuffer) {
        const t0 = performance.now();
        this.synth = new Synthesizer(sampleRate);
        this.synth.loadSoundBank(buffer ?? readArrayBuffer(SF3_PATH));
        this.loadMs = performance.now() - t0;
    }

    /** Decodes (bank, program); no-op for presets already decoded. */
    ensureDecoded(bank: number, program: number): void {
        const key = bank * 256 + program;
        if (this._decoded.has(key)) {
            return;
        }
        this._decoded.add(key);
        const t0 = performance.now();
        const req = new SampleDecodeRequest();
        req.midiBank = bank;
        req.midiProgram = program;
        this.synth.decodeSamples(req, this._decoder);
        this.decodeMs += performance.now() - t0;
        this.decodedPresets++;
    }

    ensurePolyPresets(): void {
        for (const part of PARTS) {
            this.ensureDecoded(part.name === 'drums' ? 128 : 0, part.program);
        }
    }

    /** Decodes every (bank, program) a MIDI file can select, plus the default drum kit. */
    ensureSongPresets(midi: MidiFile): void {
        const banks = new Int32Array(midi.portCount * 16);
        const programs = new Int32Array(midi.portCount * 16);
        for (let p = 0; p < midi.portCount; p++) {
            banks[p * 16 + 9] = 128;
        }
        this.ensureDecoded(0, 0);
        this.ensureDecoded(128, 0);
        for (const ev of midi.events) {
            if (ev.channel < 0 || ev.channel >= banks.length) {
                continue;
            }
            if (ev.type === 'controlChange' && ev.cc === 0) {
                banks[ev.channel] = ev.value;
            } else if (ev.type === 'programChange') {
                programs[ev.channel] = ev.program;
                this.ensureDecoded(banks[ev.channel], ev.program);
                if (ev.channel % 16 === 9) {
                    this.ensureDecoded(128, ev.program);
                }
            } else if (ev.type === 'percussionMode' && ev.mode !== 0) {
                banks[ev.channel] = 128;
                this.ensureDecoded(128, programs[ev.channel]);
            }
        }
    }
}

export interface MatrixOptions {
    quick: boolean;
}

export interface SkippedScene {
    id: string;
    reason: string;
    finding: string | null;
}

export const VOICE_COUNTS = [16, 32, 64, 128, 256];

function polyId(bank: BankKind, voices: number, effects: boolean, interp: Interpolation): string {
    return `poly-n${voices}-${bank}-${effects ? 'fx' : 'dry'}-${interp}`;
}

function songId(song: string, bank: BankKind, effects: boolean, interp: Interpolation): string {
    return `song-${song}-${bank}-${effects ? 'fx' : 'dry'}-${interp}`;
}

/**
 * Builds the scene matrix: linear and cubic interpolation for the polyphony scenes, linear for songs.
 */
export function buildMatrix(opts: MatrixOptions): { scenes: Scene[]; skipped: SkippedScene[] } {
    const scenes: Scene[] = [];
    const skipped: SkippedScene[] = [];
    const bank: BankKind = 'sf3';
    const fx = opts.quick ? [true] : [true, false];
    const songs = opts.quick ? ['main-code', 'theme-song'] : Object.keys(SONG_PATHS);
    for (const effects of fx) {
        for (const voices of VOICE_COUNTS) {
            scenes.push({
                family: 'poly',
                id: polyId(bank, voices, effects, 'linear'),
                bank,
                voices,
                effects,
                interpolation: 'linear'
            });
            if (!opts.quick) {
                scenes.push({
                    family: 'poly',
                    id: polyId(bank, voices, effects, 'cubic'),
                    bank,
                    voices,
                    effects,
                    interpolation: 'cubic'
                });
            }
        }
    }
    for (const song of songs) {
        scenes.push({
            family: 'song',
            id: songId(song, bank, true, 'linear'),
            bank,
            song,
            effects: true,
            interpolation: 'linear'
        });
    }
    return { scenes, skipped };
}

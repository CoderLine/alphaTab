// One side of an A/B run: the C1 64-voice poly scene (same PRNG/seed/parts as src/node/scenes.ts) rendered
// by whatever `@coderline/alphasynth` resolves to from this file's location (main tree or worktree).
// Modes:
//   (default)          timing: prints one JSON line {rtfMedian, nsPerVoiceSample, ...}
//   --dump <file.f32>  renders DUMP_SECS (default 3) s deterministically and writes raw Float32 stereo
// Env: VOICES (64), RUNS (5), SECS (2), FX (0|1), DUMP_SECS (3),
//      SONG (unset = poly scene; main-code | theme-song | sf-spec-test drives that MIDI file instead;
//      sf-spec-test renders with sf_spec_test.sf2, the others with FluidR3Mono_GM.sf3)
import { writeFileSync } from 'node:fs';
import * as os from 'node:os';
import { resolve } from 'node:path';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { LoadedBank, loadSong, PolyDriver, REPO_ROOT, readArrayBuffer, SongDriver } from '../node/scenes';

const sr = 48000;
const frames = 128;
const target = Number(process.env.VOICES ?? 64);
const fx = process.env.FX === '1';
const dumpIdx = process.argv.indexOf('--dump');

const song = process.env.SONG;
const midi = song ? loadSong(song) : null;

function loadSynth(): Synthesizer {
    if (song === 'sf-spec-test') {
        const s = new Synthesizer(sr);
        s.loadSoundBank(readArrayBuffer(resolve(REPO_ROOT, 'packages/alphasynth/test-data/core/sf_spec_test.sf2')));
        return s;
    }
    const bank = new LoadedBank(sr);
    if (midi) {
        bank.ensureSongPresets(midi);
    } else {
        bank.ensurePolyPresets();
    }
    return bank.synth;
}

const synth = loadSynth();
const out = new Float32Array(frames * 2);

interface Driver {
    noteOns: number;
    step(frames: number): void;
}

function fresh(): Driver {
    synth.reset();
    synth.setReverbType(fx ? 4 : -1);
    synth.setChorusType(fx ? 0 : -1);
    if (process.env.INTERP !== undefined) {
        synth.setInterpolationMode(Number(process.env.INTERP));
    }
    if (midi) {
        const s = new SongDriver(synth, midi, sr);
        return { noteOns: 0, step: (n: number) => s.step(n) };
    }
    const d = new PolyDriver(synth, target, 0x5eed, sr);
    d.setup();
    return d;
}

if (dumpIdx >= 0) {
    const secs = Number(process.env.DUMP_SECS ?? 3);
    const blocks = Math.ceil((secs * sr) / frames);
    const all = new Float32Array(blocks * frames * 2);
    const voices = new Int32Array(blocks);
    const d = fresh();
    for (let b = 0; b < blocks; b++) {
        d.step(frames);
        synth.synthesize(out);
        all.set(out, b * frames * 2);
        voices[b] = synth.activeVoiceCount;
    }
    writeFileSync(process.argv[dumpIdx + 1], Buffer.from(all.buffer));
    writeFileSync(`${process.argv[dumpIdx + 1]}.voices`, Buffer.from(voices.buffer));
    console.log(JSON.stringify({ dumped: process.argv[dumpIdx + 1], blocks, noteOns: d.noteOns }));
} else {
    const runs = Number(process.env.RUNS ?? 5);
    const secs = Number(process.env.SECS ?? 2);
    const rtfs: number[] = [];
    let vSum = 0;
    let vN = 0;
    for (let r = -1; r < runs; r++) {
        const d = fresh();
        for (let b = 0; b < Math.ceil((0.5 * sr) / frames); b++) {
            d.step(frames);
            synth.synthesize(out);
        }
        (globalThis as { gc?: () => void }).gc?.();
        const blocks = Math.ceil(((r < 0 ? 1 : secs) * sr) / frames);
        let ns = 0;
        for (let b = 0; b < blocks; b++) {
            d.step(frames);
            const t0 = process.hrtime.bigint();
            synth.synthesize(out);
            ns += Number(process.hrtime.bigint() - t0);
            if (r >= 0) {
                vSum += synth.activeVoiceCount;
                vN++;
            }
        }
        if (r >= 0) {
            rtfs.push(ns / 1e9 / ((blocks * frames) / sr));
        }
    }
    rtfs.sort((a, b) => a - b);
    const med = rtfs[rtfs.length >> 1];
    const meanVoices = vSum / vN;
    console.log(
        JSON.stringify({
            fx,
            rtfMedian: +med.toFixed(4),
            rtfMin: +rtfs[0].toFixed(4),
            meanVoices: +meanVoices.toFixed(1),
            nsPerVoiceSample: +((med * 1e9) / (meanVoices * sr)).toFixed(2),
            load1: +os.loadavg()[0].toFixed(1)
        })
    );
}

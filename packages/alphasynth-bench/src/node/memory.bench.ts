/**
 * Memory footprint and load-time probe for the shipped SoundFont test banks.
 *
 *   node --expose-gc --import tsx src/node/memory.bench.ts [--quick] [--out file.json]
 *
 * Each case runs in its own child process so heap numbers and peak RSS are not polluted by earlier
 * cases. Child mode: `--child '<json case>'` prints one JSON line.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { loadSong, REPO_ROOT, SongDriver } from './scenes';

const CORE = resolve(REPO_ROOT, 'packages/alphasynth/test-data/core');
const FILES: Record<string, string> = {
    'FluidR3Mono_GM.sf3': resolve(CORE, 'FluidR3Mono_GM.sf3'),
    'sonivox.sf2': resolve(CORE, 'sonivox.sf2')
};

interface Case {
    bank: string;
    song: string;
    seconds: number;
    decode: 'song' | 'none' | 'all';
}

const MB = 1024 * 1024;
const gc = (): void => {
    (globalThis as { gc?: () => void }).gc?.();
};
const mem = () => {
    gc();
    const m = process.memoryUsage();
    return {
        heapMB: +(m.heapUsed / MB).toFixed(1),
        externalMB: +(m.external / MB).toFixed(1),
        arrayBuffersMB: +(m.arrayBuffers / MB).toFixed(1),
        rssMB: +(m.rss / MB).toFixed(1)
    };
};

function runChild(c: Case): object {
    const sr = 48000;
    const path = FILES[c.bank];
    const out: Record<string, unknown> = { case: c, fileMB: +(statSync(path).size / MB).toFixed(2) };
    out.baseline = mem();

    let t0 = performance.now();
    let buf: ArrayBuffer | null = null;
    {
        const fd = openSync(path, 'r');
        const size = statSync(path).size;
        const ab = new ArrayBuffer(size);
        readSync(fd, new Uint8Array(ab), 0, size, 0);
        closeSync(fd);
        buf = ab;
    }
    out.readMs = +(performance.now() - t0).toFixed(1);
    out.afterRead = mem();

    const synth = new Synthesizer(sr);
    out.afterSynthCtor = mem();

    t0 = performance.now();
    synth.loadSoundBank(buf);
    out.loadMs = +(performance.now() - t0).toFixed(1);
    out.afterLoadSourceHeld = mem();
    buf = null;
    out.afterLoad = mem();

    const midi = loadSong(c.song);
    const decoder = new VorbisDecoder();
    const perPreset: number[] = [];
    const decoded = new Set<number>();
    const decode = (bank: number, program: number): void => {
        const key = bank * 256 + program;
        if (decoded.has(key)) {
            return;
        }
        decoded.add(key);
        const t = performance.now();
        const req = new SampleDecodeRequest();
        req.midiBank = bank;
        req.midiProgram = program;
        synth.decodeSamples(req, decoder);
        perPreset.push(performance.now() - t);
    };
    const isSf3 = c.bank.endsWith('.sf3');
    t0 = performance.now();
    if (isSf3 && c.decode !== 'none') {
        if (c.decode === 'all') {
            for (let p = 0; p < 128; p++) {
                decode(0, p);
                decode(128, p);
            }
        } else {
            const banks = new Int32Array(midi.portCount * 16);
            const programs = new Int32Array(midi.portCount * 16);
            for (let p = 0; p < midi.portCount; p++) {
                banks[p * 16 + 9] = 128;
            }
            decode(0, 0);
            decode(128, 0);
            for (const ev of midi.events) {
                if (ev.channel < 0 || ev.channel >= banks.length) {
                    continue;
                }
                if (ev.type === 'controlChange' && ev.cc === 0) {
                    banks[ev.channel] = ev.value;
                } else if (ev.type === 'programChange') {
                    programs[ev.channel] = ev.program;
                    decode(banks[ev.channel], ev.program);
                    if (ev.channel % 16 === 9) {
                        decode(128, ev.program);
                    }
                }
            }
        }
        out.decodeTotalMs = +(performance.now() - t0).toFixed(1);
        perPreset.sort((a, b) => a - b);
        out.decodePresets = perPreset.length;
        out.decodeMsPerPreset = perPreset.length
            ? {
                  min: +perPreset[0].toFixed(1),
                  p50: +perPreset[perPreset.length >> 1].toFixed(1),
                  p90: +perPreset[Math.floor(perPreset.length * 0.9)].toFixed(1),
                  max: +perPreset[perPreset.length - 1].toFixed(1)
              }
            : null;
    }
    out.afterDecode = mem();

    const driver = new SongDriver(synth, midi, sr);
    const frames = 128;
    const blocks = Math.ceil((c.seconds * sr) / frames);
    const buffer = new Float32Array(frames * 2);
    let peakVoices = 0;
    let sumSq = 0;
    let n = 0;
    t0 = performance.now();
    for (let b = 0; b < blocks; b++) {
        driver.step(frames);
        synth.synthesize(buffer);
        peakVoices = Math.max(peakVoices, synth.activeVoiceCount);
        for (let i = 0; i < buffer.length; i++) {
            sumSq += buffer[i] * buffer[i];
        }
        n += buffer.length;
    }
    out.renderMs = +(performance.now() - t0).toFixed(0);
    out.peakVoices = peakVoices;
    out.rms = +Math.sqrt(sumSq / n).toFixed(4);
    out.afterPlayback = mem();
    out.peakRssMB = +(process.resourceUsage().maxRSS / 1024).toFixed(1);
    return out;
}

function main(): void {
    const argv = process.argv.slice(2);
    const ci = argv.indexOf('--child');
    if (ci >= 0) {
        console.log(`@@${JSON.stringify(runChild(JSON.parse(argv[ci + 1]) as Case))}`);
        return;
    }
    const quick = argv.includes('--quick');
    const oi = argv.indexOf('--out');
    const here = dirname(fileURLToPath(import.meta.url));
    const seconds = quick ? 5 : 30;
    const song = quick ? 'theme-song' : 'main-code';
    const cases: Case[] = [
        { bank: 'sonivox.sf2', song, seconds, decode: 'none' },
        { bank: 'FluidR3Mono_GM.sf3', song, seconds, decode: 'song' },
        { bank: 'FluidR3Mono_GM.sf3', song, seconds, decode: 'none' },
        ...(quick ? [] : [{ bank: 'FluidR3Mono_GM.sf3', song, seconds, decode: 'all' } as Case])
    ];
    const results: object[] = [];
    for (const c of cases) {
        const r = spawnSync(
            'node',
            ['--expose-gc', '--import', 'tsx', resolve(here, 'memory.bench.ts'), '--child', JSON.stringify(c)],
            { encoding: 'utf8', timeout: 600000, cwd: resolve(here, '../..') }
        );
        const line = (r.stdout ?? '').split('\n').find(l => l.startsWith('@@'));
        if (!line) {
            throw new Error(`case ${JSON.stringify(c)} failed: ${r.status} ${(r.stderr ?? '').slice(-500)}`);
        }
        const res = JSON.parse(line.slice(2)) as Record<string, unknown>;
        results.push(res);
        console.log(JSON.stringify(res));
    }
    if (oi >= 0) {
        const f = resolve(argv[oi + 1]);
        mkdirSync(dirname(f), { recursive: true });
        writeFileSync(f, `${JSON.stringify({ quick, node: process.version, results }, null, 1)}\n`);
    }
}

main();

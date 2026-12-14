/**
 * Worker-blocking slices while SynthWorkerHandler decodes the SF3 presets of a song.
 *
 *   node --expose-gc --import tsx src/node/decode-slices.bench.ts [--song main-code]
 *
 * Every event-loop turn the handler schedules (decode slice or render burst) is timed separately.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { loadSong, REPO_ROOT } from './scenes';

const SR = 44100;
const SF3 = resolve(REPO_ROOT, 'packages/alphasynth/test-data/core/FluidR3Mono_GM.sf3');

class TimedOutput implements SynthWorkerOutput {
    readonly pending: Array<() => void> = [];
    readonly sliceMs: Array<number> = [];
    scheduleMicrotask(cb: () => void): void {
        this.pending.push(cb);
    }
    scheduleTimeout(cb: () => void): void {
        this.pending.push(cb);
    }
    sendToMain(_msg: AlphaSynthWorkerMessage): void {}
    drain(): void {
        while (this.pending.length > 0) {
            const cb = this.pending.shift()!;
            const t = performance.now();
            cb();
            this.sliceMs.push(performance.now() - t);
        }
    }
}

class NullSink implements ISynthAudioSink {
    epoch = 0;
    writableFrames = 1 << 20;
    queued = 0;
    write(_s: Float32Array, _f: number): void {}
    commit(): void {}
    flush(_fade: number): number {
        return ++this.epoch;
    }
    playOneShot(_s: Float32Array, _f: number, _fade: number): void {}
}

const songName = process.argv.includes('--song') ? process.argv[process.argv.indexOf('--song') + 1] : 'main-code';
const midi = loadSong(songName);
const out = new TimedOutput();
const handler = new SynthWorkerHandler(new VorbisDecoder());
handler.init(new NullSink() as ISynthAudioSink, SR, out);
const bytes = readFileSync(SF3);
const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: buf });

const banks = new Int32Array(midi.portCount * 16);
for (let p = 0; p < midi.portCount; p++) {
    banks[p * 16 + 9] = 128;
}
const seen = new Set<number>();
const requests: Array<{
    midiBank: number;
    midiProgram: number;
    keys: Int32Array | null;
    velocities: Int32Array | null;
}> = [];
const want = (b: number, p: number): void => {
    if (!seen.has(b * 256 + p)) {
        seen.add(b * 256 + p);
        requests.push({ midiBank: b, midiProgram: p, keys: null, velocities: null });
    }
};
for (const ev of midi.events) {
    if (ev.channel < 0 || ev.channel >= banks.length) {
        continue;
    }
    if (ev.type === 'controlChange' && ev.cc === 0) {
        banks[ev.channel] = ev.value;
    } else if (ev.type === 'programChange') {
        want(banks[ev.channel], ev.program);
        if (ev.channel % 16 === 9) {
            want(128, ev.program);
        }
    }
}

const t0 = performance.now();
handler.handleMessage({ cmd: 'alphasynth.decodeSamples', requests });
const enqueueMs = performance.now() - t0;
out.drain();
const totalMs = performance.now() - t0;
const s = [...out.sliceMs].sort((a, b) => a - b);
const q = (f: number): number => +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(2);
console.log(
    JSON.stringify({
        song: songName,
        presets: requests.length,
        enqueueMs: +enqueueMs.toFixed(2),
        totalMs: +totalMs.toFixed(0),
        slices: s.length,
        p50: q(0.5),
        p90: q(0.9),
        p99: q(0.99),
        max: +s[s.length - 1].toFixed(2),
        over10ms: s.filter(x => x > 10).length,
        pendingAfter: handler.pendingDecodeRequests
    })
);

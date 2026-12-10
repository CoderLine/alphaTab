/**
 * Allocation / GC probe for the render path.
 *
 *   node --expose-gc --import tsx packages/alphasynth-bench/src/node/alloc/alloc.bench.ts [--quick] [--out file.json] [--scene id]
 *
 * Each scene runs in a child process three times: pass "gc" counts GC events via --trace-gc (no profiler
 * overhead); pass "delta" measures exact allocated bytes as heap growth over a GC-free window (large
 * young generation); pass "heap" runs the V8 sampling heap profiler including collected objects, giving bytes allocated
 * and the top allocation sites. Warm-up audio is rendered before measurement starts.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { LoadedBank, loadSong, PolyDriver, Prng, readArrayBuffer, SF3_PATH, SongDriver } from '../scenes';

const SR = 48000;
const FRAMES = 128;
/** Young-generation semi-space for the `delta` pass; large enough that no GC runs in the window. */
const DELTA_SEMI_SPACE_MB = 256;

interface SceneDef {
    id: string;
    kind:
        | 'poly'
        | 'song'
        | 'worker'
        | 'mixed'
        | 'churn'
        | 'cc'
        | 'bend'
        | 'program'
        | 'sustain'
        | 'alloff'
        | 'seek'
        | 'growth'
        | 'decode';
    fx: boolean;
}

const SCENES: SceneDef[] = [
    { id: 'poly64-sf3-fx0', kind: 'poly', fx: false },
    { id: 'poly64-sf3-fx1', kind: 'poly', fx: true },
    { id: 'song-sf3-fx0', kind: 'song', fx: false },
    { id: 'song-sf3-fx1', kind: 'song', fx: true },
    { id: 'worker-sf3-fx1', kind: 'worker', fx: true },
    { id: 'worker-mixed-sf3-fx1', kind: 'mixed', fx: true },
    { id: 'ev-churn', kind: 'churn', fx: false },
    { id: 'ev-cc-storm', kind: 'cc', fx: false },
    { id: 'ev-pitchbend-storm', kind: 'bend', fx: false },
    { id: 'ev-program-change', kind: 'program', fx: false },
    { id: 'ev-sustain', kind: 'sustain', fx: false },
    { id: 'ev-all-notes-off', kind: 'alloff', fx: false },
    { id: 'ev-seek', kind: 'seek', fx: false },
    { id: 'ev-pool-growth', kind: 'growth', fx: false },
    { id: 'ev-sf3-decode', kind: 'decode', fx: false }
];

/** Runs scheduled tasks in FIFO order from a fixed ring, so the queue itself allocates nothing. */
class MockOutput implements SynthWorkerOutput {
    private readonly _queue: Array<(() => void) | null> = new Array<(() => void) | null>(64).fill(null);
    private _head = 0;
    private _tail = 0;
    messages = 0;
    sendToMain(_msg: AlphaSynthWorkerMessage): void {
        this.messages++;
    }
    scheduleMicrotask(cb: () => void): void {
        this._queue[this._tail] = cb;
        this._tail = (this._tail + 1) & 63;
        if (this._tail === this._head) {
            throw new Error('MockOutput queue overflow');
        }
    }
    scheduleTimeout(cb: () => void): void {
        this.scheduleMicrotask(cb);
    }
    run(): void {
        while (this._head !== this._tail) {
            const cb = this._queue[this._head]!;
            this._queue[this._head] = null;
            this._head = (this._head + 1) & 63;
            cb();
        }
    }
}

/** Allocation-free ring sink: the consumer side is `read` (one block at a time). */
class RingSink implements ISynthAudioSink {
    private readonly _data: Float32Array;
    private readonly _capacity: number;
    private _write = 0;
    private _read = 0;
    private _queued = 0;
    epoch = 0;
    played = 0;
    constructor(frames: number) {
        this._capacity = frames;
        this._data = new Float32Array(frames * 2);
    }
    get writableFrames(): number {
        return this._capacity - this._queued;
    }
    write(samples: Float32Array, frames: number): void {
        for (let i = 0; i < frames * 2; i++) {
            this._data[this._write] = samples[i];
            this._write = (this._write + 1) % this._data.length;
        }
        this._queued += frames;
    }
    commit(): void {}
    flush(_fadeFrames: number): number {
        this._queued = 0;
        this._read = this._write;
        this.played = 0;
        this.epoch++;
        return this.epoch;
    }
    playOneShot(_samples: Float32Array, _frames: number, _fadeFrames: number): void {}
    get queued(): number {
        return this._queued;
    }
    read(dest: Float32Array, frames: number): void {
        for (let i = 0; i < frames * 2; i++) {
            dest[i] = this._data[this._read];
            this._read = (this._read + 1) % this._data.length;
        }
        this._queued -= frames;
        this.played += frames;
    }
}

/** A clock at the frames the ring sink played, kept in a typed array so advancing it allocates nothing. */
class PlayedFramesClock {
    readonly frames = new Float64Array(1);
    now(): number {
        return (this.frames[0] / SR) * 1000;
    }
}

/** One measurable scene; `step` renders one 128-frame block (plus that block's events). */
interface Runner {
    step(): void;
}

function makeRunner(def: SceneDef): Runner {
    const rng = new Prng(1234);
    if (def.kind === 'worker' || def.kind === 'mixed') {
        const midi = loadSong('main-code');
        const h = new SynthWorkerHandler(new VorbisDecoder());
        const out = new MockOutput();
        const sink = new RingSink(Math.ceil((500 * SR) / 1000));
        // the song follows a media line on a clock that advances with the played audio
        const clock = new PlayedFramesClock();
        h.clock = clock;
        h.init(sink, SR, out);
        h.handleMessage({ cmd: 'alphasynth.loadBank', buffer: readArrayBuffer(SF3_PATH) });
        h.handleMessage({ cmd: 'alphasynth.setPortCount', count: midi.portCount });
        h.handleMessage({ cmd: 'alphasynth.setReverbType', type: 4 });
        h.handleMessage({ cmd: 'alphasynth.setChorusType', type: 0 });
        h.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        // Runs the decode slices the MIDI load scheduled, so no decode work lands in the measured window.
        out.run();
        if (def.kind === 'mixed') {
            // the first media line makes the handler follow lines
            h.handleMessage({
                cmd: 'alphasynth.mediaLine',
                line: { lineId: 1, mediaTimeMs: 0, observedAtMs: 0, rate: 1, moving: true, playing: true }
            });
        } else {
            // the timeline's play command; the handler answers with played reports
            h.handleMessage({ cmd: 'alphasynth.transport', action: TransportAction.Play, tick: 0, generation: 1 });
        }
        const dest = new Float32Array(FRAMES * 2);
        let sincePos = 0;
        return {
            step(): void {
                h.requestRender();
                out.run();
                if (sink.queued >= FRAMES) {
                    sink.read(dest, FRAMES);
                    clock.frames[0] += FRAMES;
                    sincePos += FRAMES;
                    // following a media line, frames are reported as often as the web consumer does
                    if (sincePos >= (def.kind === 'mixed' ? 1024 : SR / 10)) {
                        sincePos = 0;
                        h.onSamplesPlayed(sink.epoch, sink.played);
                    }
                }
                out.run();
            }
        };
    }

    const bank = new LoadedBank(SR);
    const synth = bank.synth;
    synth.setReverbType(def.fx ? 4 : -1);
    synth.setChorusType(def.fx ? 0 : -1);
    const buf = new Float32Array(FRAMES * 2);
    let block = 0;
    const baseCommon = (): Runner => {
        bank.ensurePolyPresets();
        const d = new PolyDriver(synth, 64, 42, SR);
        d.setup();
        return {
            step(): void {
                d.step(FRAMES);
                synth.synthesize(buf);
                block++;
            }
        };
    };

    switch (def.kind) {
        case 'poly':
            return baseCommon();
        case 'song': {
            const midi: MidiFile = loadSong('main-code');
            bank.ensureSongPresets(midi);
            const d = new SongDriver(synth, midi, SR);
            return {
                step(): void {
                    d.step(FRAMES);
                    synth.synthesize(buf);
                }
            };
        }
        case 'churn': {
            bank.ensurePolyPresets();
            const d = new PolyDriver(synth, 32, 7, SR);
            d.setup();
            // FIFO of (channel, key) pairs: 4 note-ons per block, the oldest 4 released once more than
            // 80 are held. A ring of 256 pairs never fills, so the driver allocates nothing.
            const live = new Int32Array(512);
            let head = 0;
            let count = 0;
            return {
                step(): void {
                    d.step(FRAMES);
                    for (let i = 0; i < 4; i++) {
                        const ch = rng.int(0, 15);
                        const key = rng.int(36, 96);
                        synth.noteOn(ch, key, rng.int(40, 127));
                        const at = ((head + count) & 255) * 2;
                        live[at] = ch;
                        live[at + 1] = key;
                        count++;
                    }
                    if (count > 80) {
                        for (let i = 0; i < 4; i++) {
                            synth.noteOff(live[head * 2], live[head * 2 + 1]);
                            head = (head + 1) & 255;
                        }
                        count -= 4;
                    }
                    synth.synthesize(buf);
                }
            };
        }
        case 'cc':
        case 'bend':
        case 'sustain':
        case 'alloff':
        case 'program': {
            if (def.kind === 'program') {
                for (let p = 0; p < 128; p++) {
                    bank.ensureDecoded(0, p);
                }
            }
            const inner = baseCommon();
            const Ccs = [1, 7, 10, 11, 71, 72, 73, 74, 91, 93];
            let n = 0;
            return {
                step(): void {
                    n++;
                    if (def.kind === 'cc') {
                        for (let ch = 0; ch < 16; ch++) {
                            synth.controlChange(ch, Ccs[n % Ccs.length], rng.int(0, 127));
                        }
                    } else if (def.kind === 'bend') {
                        for (let ch = 0; ch < 16; ch++) {
                            synth.pitchBend(ch, rng.int(0, 16383));
                        }
                    } else if (def.kind === 'program') {
                        const ch = rng.int(0, 14);
                        synth.programChange(ch, rng.int(0, 127));
                        synth.noteOn(ch, rng.int(40, 80), 90);
                    } else if (def.kind === 'sustain') {
                        if (n % 40 === 0) {
                            for (let ch = 0; ch < 16; ch++) {
                                synth.controlChange(ch, 64, (n / 40) % 2 === 0 ? 127 : 0);
                            }
                        }
                    } else if (n % 188 === 0) {
                        for (let ch = 0; ch < 16; ch++) {
                            synth.controlChange(ch, 123, 0);
                        }
                    }
                    inner.step();
                }
            };
        }
        case 'seek': {
            const midi = loadSong('main-code');
            bank.ensureSongPresets(midi);
            const d = new SongDriver(synth, midi, SR);
            let n = 0;
            return {
                step(): void {
                    n++;
                    if (n % 375 === 0) {
                        synth.resetForSeek();
                        d.sequencer.seek(rng.int(0, midi.durationTicks - 1), synth);
                    }
                    d.step(FRAMES);
                    synth.synthesize(buf);
                }
            };
        }
        case 'growth': {
            bank.ensureDecoded(0, 89);
            for (let ch = 0; ch < 16; ch++) {
                synth.programChange(ch, 89);
            }
            let n = 0;
            return {
                step(): void {
                    n++;
                    if (n % 4 === 0 && synth.activeVoiceCount < 560) {
                        for (let i = 0; i < 4; i++) {
                            synth.noteOn(rng.int(0, 8), rng.int(30, 100), 100);
                        }
                    }
                    synth.synthesize(buf);
                }
            };
        }
        case 'decode': {
            const decoder = new VorbisDecoder();
            const inner = baseCommon();
            let program = 0;
            let n = 0;
            return {
                step(): void {
                    n++;
                    if (n % 375 === 0 && program < 40) {
                        const req = new SampleDecodeRequest();
                        req.midiBank = 0;
                        req.midiProgram = program++;
                        synth.decodeSamples(req, decoder);
                    }
                    inner.step();
                }
            };
        }
    }
    throw new Error(def.kind);
}

interface HeapNode {
    callFrame: { functionName: string; url: string; lineNumber: number };
    selfSize: number;
    children: HeapNode[];
}

type AllocPass = 'gc' | 'heap' | 'delta';

/**
 * Renders `blocks` blocks. Warm-up and measured windows share this loop, and the warm-up calls it once
 * per audio second, so that the loop is optimised before the window: code compiled during the window
 * lands in the measured heap.
 */
function renderBlocks(runner: Runner, blocks: number): void {
    for (let i = 0; i < blocks; i++) {
        runner.step();
    }
}

function runChild(def: SceneDef, pass: AllocPass, warmupS: number, seconds: number): object {
    const runner = makeRunner(def);
    const warm = def.kind === 'growth' ? 0 : Math.ceil((warmupS * SR) / FRAMES);
    const perSecond = Math.ceil(SR / FRAMES);
    for (let done = 0; done < warm; done += perSecond) {
        renderBlocks(runner, Math.min(perSecond, warm - done));
    }
    (globalThis as { gc?: () => void }).gc?.();
    const blocks = Math.ceil((seconds * SR) / FRAMES);
    const res: Record<string, unknown> = { id: def.id, pass, seconds, blocks };

    if (pass === 'delta') {
        // Exact allocation: with a young generation larger than the window's allocation no GC
        // runs (the parent checks the --trace-gc lines between the markers), so the heap growth
        // over the window is the number of bytes allocated.
        console.log('@@START');
        // The first reading after the GC allocates more than later ones; an empty window then gives what
        // two readings allocate themselves.
        process.memoryUsage();
        const noiseBefore = process.memoryUsage().heapUsed;
        const noiseAfter = process.memoryUsage().heapUsed;
        const before = process.memoryUsage().heapUsed;
        renderBlocks(runner, blocks);
        const after = process.memoryUsage().heapUsed;
        console.log('@@END');
        res.deltaNoiseBytes = noiseAfter - noiseBefore;
        res.deltaBytes = after - before;
        res.deltaBytesPerAudioSecond = Math.round((after - before) / seconds);
        return res;
    }

    if (pass === 'gc') {
        console.log('@@START');
        const t0 = performance.now();
        for (let i = 0; i < blocks; i++) {
            runner.step();
        }
        res.wallMs = +(performance.now() - t0).toFixed(0);
        console.log('@@END');
        return res;
    }

    const session = new Session();
    session.connect();
    session.post('HeapProfiler.startSampling', {
        samplingInterval: 2048,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true
    });
    for (let i = 0; i < blocks; i++) {
        runner.step();
    }
    let profile: { head: HeapNode } | null = null;
    session.post('HeapProfiler.stopSampling', (err, r) => {
        if (err) {
            throw err;
        }
        profile = (r as unknown as { profile: { head: HeapNode } }).profile;
    });
    session.disconnect();
    const sites = new Map<string, number>();
    let total = 0;
    const walk = (n: HeapNode): void => {
        if (n.selfSize > 0) {
            const f = n.callFrame;
            const key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*packages\//, 'packages/')}:${f.lineNumber + 1}`;
            sites.set(key, (sites.get(key) ?? 0) + n.selfSize);
            total += n.selfSize;
        }
        for (const c of n.children) {
            walk(c);
        }
    };
    walk((profile as unknown as { head: HeapNode }).head);
    res.bytes = total;
    res.bytesPerAudioSecond = Math.round(total / seconds);
    res.bytesPerBlock = Math.round(total / blocks);
    res.topSites = [...sites.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([site, bytes]) => ({ site, bytesPerSecond: Math.round(bytes / seconds) }));
    return res;
}

interface GcStats {
    scavenge: number;
    markSweep: number;
    other: number;
    pauseMs: number;
    maxPauseMs: number;
    allocatedBytes: number;
}

/** Parses `--trace-gc` lines between the @@START and @@END markers. */
function parseTraceGc(stdout: string): GcStats {
    const st: GcStats = { scavenge: 0, markSweep: 0, other: 0, pauseMs: 0, maxPauseMs: 0, allocatedBytes: 0 };
    let on = false;
    const byIsolate = new Map<string, Array<string>>();
    for (const line of stdout.split('\n')) {
        if (line.startsWith('@@START')) {
            on = true;
        } else if (line.startsWith('@@END')) {
            on = false;
        }
        const iso = /^\[\d+:(0x[0-9a-f]+)\]/.exec(line);
        if (!on || !iso) {
            continue;
        }
        const arr = byIsolate.get(iso[1]) ?? [];
        arr.push(line);
        byIsolate.set(iso[1], arr);
    }
    let lines: Array<string> = [];
    for (const arr of byIsolate.values()) {
        if (arr.length > lines.length) {
            lines = arr;
        }
    }
    let prevAfter = -1;
    for (const line of lines) {
        const m =
            /ms: (\S+(?: \S+)?) ([\d.]+) \([\d.]+\) -> ([\d.]+) \([\d.]+\) MB, (?:[\d.]+ \/ [\d.]+ ms|([\d.]+) ms)?/.exec(
                line
            );
        const pm = /MB, ([\d.]+) \/ [\d.]+ ms/.exec(line);
        if (!m || !pm) {
            continue;
        }
        const kind = m[1];
        const pause = Number(pm[1]);
        if (kind.startsWith('Scavenge') || kind.startsWith('Minor')) {
            st.scavenge++;
        } else if (kind.startsWith('Mark-Compact') || kind.startsWith('Mark-sweep')) {
            st.markSweep++;
        } else {
            st.other++;
        }
        st.pauseMs += pause;
        st.maxPauseMs = Math.max(st.maxPauseMs, pause);
        if (prevAfter >= 0) {
            st.allocatedBytes += Math.max(0, Number(m[2]) - prevAfter) * 1048576;
        }
        prevAfter = Number(m[3]);
    }
    return st;
}

function main(): void {
    const argv = process.argv.slice(2);
    const ci = argv.indexOf('--child');
    if (ci >= 0) {
        const [id, pass, warm, secs] = argv[ci + 1].split(',');
        const def = SCENES.find(s => s.id === id)!;
        console.log(`@@${JSON.stringify(runChild(def, pass as AllocPass, Number(warm), Number(secs)))}`);
        return;
    }
    const quick = argv.includes('--quick');
    const only = argv.indexOf('--scene');
    const oi = argv.indexOf('--out');
    const here = dirname(fileURLToPath(import.meta.url));
    const warm = quick ? 1 : 3;
    const secs = quick ? 2 : 10;
    const results: object[] = [];
    for (const def of SCENES) {
        if (only >= 0 && argv[only + 1] !== def.id) {
            continue;
        }
        if (quick && !['poly64-sf3-fx1', 'song-sf3-fx1', 'worker-sf3-fx1', 'ev-churn'].includes(def.id)) {
            continue;
        }
        const merged: Record<string, unknown> = { id: def.id };
        for (const pass of ['gc', 'heap', 'delta']) {
            const s = def.kind === 'growth' ? (quick ? 3 : 8) : secs;
            const r = spawnSync(
                'node',
                [
                    '--expose-gc',
                    ...(pass === 'gc' || pass === 'delta' ? ['--trace-gc'] : []),
                    ...(pass === 'delta'
                        ? [
                              `--min-semi-space-size=${DELTA_SEMI_SPACE_MB}`,
                              `--max-semi-space-size=${DELTA_SEMI_SPACE_MB}`
                          ]
                        : []),
                    '--import',
                    'tsx',
                    resolve(here, 'alloc.bench.ts'),
                    '--child',
                    `${def.id},${pass},${warm},${s}`
                ],
                { encoding: 'utf8', timeout: 900000, cwd: resolve(here, '../../..') }
            );
            const line = (r.stdout ?? '').split('\n').find(l => l.startsWith('@@{'));
            if (!line) {
                throw new Error(`${def.id}/${pass} failed: ${(r.stderr ?? '').slice(-600)}`);
            }
            const parsed = JSON.parse(line.slice(2)) as Record<string, unknown>;
            if (pass === 'delta') {
                const g = parseTraceGc(r.stdout ?? '');
                parsed.deltaGcCount = g.scavenge + g.markSweep + g.other;
            }
            if (pass === 'gc') {
                parsed.gc = parseTraceGc(r.stdout ?? '');
                const g = parsed.gc as GcStats;
                const sec = parsed.seconds as number;
                parsed.gcBytesPerAudioSecond = Math.round(g.allocatedBytes / sec);
                parsed.scavengesPerAudioSecond = +(g.scavenge / sec).toFixed(2);
                parsed.markSweepPerAudioSecond = +(g.markSweep / sec).toFixed(3);
            }
            Object.assign(merged, parsed);
        }
        results.push(merged);
        const g = merged.gc as GcStats;
        console.log(
            `${def.id}: exact ${merged.deltaBytesPerAudioSecond} B/s (gcs in window ${merged.deltaGcCount}) | gc-measured ${merged.gcBytesPerAudioSecond} B/s, scav/s ${merged.scavengesPerAudioSecond}, ms/s ${merged.markSweepPerAudioSecond}, maxPause ${g.maxPauseMs.toFixed(2)} ms, totalPause ${g.pauseMs.toFixed(1)} ms | profiler ${merged.bytesPerAudioSecond} B/s ${merged.bytesPerBlock} B/block`
        );
    }
    if (oi >= 0) {
        const f = resolve(argv[oi + 1]);
        mkdirSync(dirname(f), { recursive: true });
        writeFileSync(f, `${JSON.stringify({ quick, node: process.version, results }, null, 1)}\n`);
    }
}

main();

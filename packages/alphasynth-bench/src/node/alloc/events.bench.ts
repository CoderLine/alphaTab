/**
 * Bytes allocated per MIDI event call and per voice-pool growth step, via the V8 sampling heap profiler
 * (collected objects included). Per-sample boxing allocated inside `synthesize` is excluded by only
 * counting profile nodes below the event entry point.
 *
 *   node --expose-gc --import tsx packages/alphasynth-bench/src/node/alloc/events.bench.ts [--out file.json]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector';
import { dirname, resolve } from 'node:path';
import type { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { LoadedBank, PARTS, Prng } from '../scenes';

interface HeapNode {
    callFrame: { functionName: string; url: string; lineNumber: number };
    selfSize: number;
    children: HeapNode[];
}

const SR = 48000;
const N = Number(process.env.N ?? 20000);

function profile(run: () => void, entry: string): { total: number; sites: Array<[string, number]> } {
    const session = new Session();
    session.connect();
    session.post('HeapProfiler.startSampling', {
        samplingInterval: 64,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true
    });
    run();
    let head: HeapNode | null = null;
    session.post('HeapProfiler.stopSampling', (_e, r) => {
        head = (r as unknown as { profile: { head: HeapNode } }).profile.head;
    });
    session.disconnect();
    const sites = new Map<string, number>();
    let total = 0;
    const walk = (n: HeapNode, inside: boolean): void => {
        const f = n.callFrame;
        const here = inside || (f.functionName === entry && f.url.includes('Synthesizer.ts'));
        if (here && n.selfSize > 0) {
            const key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*packages\//, 'packages/')}`;
            sites.set(key, (sites.get(key) ?? 0) + n.selfSize);
            total += n.selfSize;
        }
        for (const c of n.children) {
            walk(c, here);
        }
    };
    walk(head as unknown as HeapNode, false);
    return { total, sites: [...sites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4) };
}

function freshSynth(): Synthesizer {
    const bank = new LoadedBank(SR);
    bank.ensurePolyPresets();
    return bank.synth;
}

function main(): void {
    const rng = new Prng(5);
    const buf = new Float32Array(256);
    const out: Array<Record<string, unknown>> = [];
    const ops: Array<[string, (s: Synthesizer, i: number) => void]> = [
        [
            'noteOn',
            (s, i) => {
                s.noteOn(i % 16, 40 + (i % 48), 90);
                s.noteOff(i % 16, 40 + (i % 48));
                if (i % 8 === 7) {
                    s.synthesize(buf);
                }
            }
        ],
        [
            'noteOff',
            (s, i) => {
                s.noteOff(i % 16, 40 + (i % 48));
            }
        ],
        ['controlChange', (s, i) => s.controlChange(i % 16, 1 + (i % 100), i % 128)],
        ['pitchBend', (s, i) => s.pitchBend(i % 16, (i * 37) % 16384)],
        ['programChange', (s, i) => s.programChange(i % 16, i % 128)]
    ];
    for (const [name, fn] of ops) {
        const s = freshSynth();
        for (const part of PARTS) {
            for (const ch of part.channels) {
                s.programChange(ch, part.program);
            }
        }
        for (let i = 0; i < 48; i++) {
            s.noteOn(i % 9, 40 + i, 90);
        }
        s.synthesize(buf);
        for (let i = 0; i < 2000; i++) {
            fn(s, i);
        }
        (globalThis as { gc?: () => void }).gc?.();
        const r = profile(() => {
            for (let i = 0; i < N; i++) {
                fn(s, i);
            }
        }, name);
        out.push({
            op: name,
            calls: N,
            bytesPerCall: +(r.total / N).toFixed(1),
            top: r.sites.map(([k, v]) => `${k}=${(v / N).toFixed(1)}B/call`)
        });
        console.log(JSON.stringify(out[out.length - 1]));
    }

    // Pool growth: first render after a burst that forces 128 -> 512 voices.
    const s = freshSynth();
    for (let ch = 0; ch < 16; ch++) {
        s.programChange(ch, 89);
    }
    const size0 = s.voicePoolSize;
    let worstMs = 0;
    let growths = 0;
    let lastSize = size0;
    const gcb = (globalThis as { gc?: () => void }).gc;
    gcb?.();
    const rss0 = process.memoryUsage();
    for (let i = 0; i < 600; i++) {
        const t = performance.now();
        s.noteOn(rng.int(0, 8), rng.int(30, 100), 100);
        const dt = performance.now() - t;
        if (s.voicePoolSize !== lastSize) {
            growths++;
            lastSize = s.voicePoolSize;
            worstMs = Math.max(worstMs, dt);
        }
    }
    const m = process.memoryUsage();
    const grow = {
        op: 'poolGrowth',
        poolBefore: size0,
        poolAfter: s.voicePoolSize,
        growthEvents: growths,
        worstNoteOnMs: +worstMs.toFixed(3),
        heapDeltaKB: Math.round((m.heapUsed - rss0.heapUsed) / 1024),
        arrayBuffersDeltaKB: Math.round((m.arrayBuffers - rss0.arrayBuffers) / 1024)
    };
    console.log(JSON.stringify(grow));
    out.push(grow);

    const oi = process.argv.indexOf('--out');
    if (oi >= 0) {
        const f = resolve(process.argv[oi + 1]);
        mkdirSync(dirname(f), { recursive: true });
        writeFileSync(f, `${JSON.stringify({ node: process.version, results: out }, null, 1)}\n`);
    }
}

main();

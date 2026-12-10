// Dedicated-worker engine benchmark: renders 128-frame blocks of the C1 scenes and times each block.
// Protocol: main -> {cmd:'init', bankUrl, midiUrl}; worker -> {ev:'ready', loadMs}; main -> {cmd:'scene', ...}; worker -> {ev:'result', ...}.

import type { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import { LoadedBank, PolyDriver, SongDriver } from '../node/scenes';

interface SceneMsg {
    cmd: 'scene';
    id: string;
    family: 'poly' | 'song';
    voices: number;
    effects: boolean;
    seconds: number;
    runs: number;
    settleSeconds: number;
}

const SR = 48000;
const FRAMES = 128;
const scope = self as unknown as {
    postMessage(m: unknown): void;
    onmessage: ((e: MessageEvent) => void) | null;
};
let synth: Synthesizer | null = null;
let midi: ReturnType<typeof MidiParser.parse> | null = null;

function pct(sorted: Float64Array, p: number): number {
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function runOnce(s: SceneMsg, seconds: number): { ms: Float64Array; voices: number; checksum: number } {
    const sy = synth as Synthesizer;
    const out = new Float32Array(FRAMES * 2);
    let step: (n: number) => void;
    if (s.family === 'poly') {
        sy.portCount = 1;
        sy.reset();
        sy.setReverbType(s.effects ? 4 : -1);
        sy.setChorusType(s.effects ? 0 : -1);
        const d = new PolyDriver(sy, s.voices, 0x5eed, SR);
        d.setup();
        const settle = Math.ceil((s.settleSeconds * SR) / FRAMES);
        for (let b = 0; b < settle; b++) {
            d.step(FRAMES);
            sy.synthesize(out);
        }
        step = n => d.step(n);
    } else {
        const m = midi as NonNullable<typeof midi>;
        sy.portCount = m.portCount;
        sy.reset();
        sy.setReverbType(s.effects ? 4 : -1);
        sy.setChorusType(s.effects ? 0 : -1);
        const d = new SongDriver(sy, m, SR);
        step = n => d.step(n);
    }
    const blocks = Math.ceil((seconds * SR) / FRAMES);
    const ms = new Float64Array(blocks);
    let vSum = 0;
    let checksum = 0;
    for (let b = 0; b < blocks; b++) {
        const t0 = performance.now();
        step(FRAMES);
        sy.synthesize(out);
        ms[b] = performance.now() - t0;
        vSum += sy.activeVoiceCount;
        checksum += out[(b * 7) % out.length];
    }
    return { ms, voices: vSum / blocks, checksum };
}

function handleScene(s: SceneMsg): object {
    runOnce(s, 1);
    const perRunRtf: number[] = [];
    const all: Float64Array[] = [];
    let voices = 0;
    let checksum = 0;
    for (let r = 0; r < s.runs; r++) {
        const o = runOnce(s, s.seconds);
        let sum = 0;
        for (let i = 0; i < o.ms.length; i++) {
            sum += o.ms[i];
        }
        perRunRtf.push(sum / 1000 / ((o.ms.length * FRAMES) / SR));
        all.push(o.ms);
        voices += o.voices / s.runs;
        checksum = o.checksum;
    }
    const total = all.reduce((a, x) => a + x.length, 0);
    const merged = new Float64Array(total);
    let off = 0;
    for (const x of all) {
        merged.set(x, off);
        off += x.length;
    }
    merged.sort();
    const budget = (FRAMES / SR) * 1000;
    let over = 0;
    let sum = 0;
    for (let i = 0; i < merged.length; i++) {
        sum += merged[i];
        if (merged[i] > budget) {
            over++;
        }
    }
    perRunRtf.sort((a, b) => a - b);
    return {
        ev: 'result',
        id: s.id,
        family: s.family,
        voicesTarget: s.voices,
        voicesMean: voices,
        runs: s.runs,
        blocks: merged.length,
        rtfMedian: perRunRtf[perRunRtf.length >> 1],
        rtfMin: perRunRtf[0],
        rtfMax: perRunRtf[perRunRtf.length - 1],
        blockMs: {
            median: pct(merged, 50),
            mean: sum / merged.length,
            p95: pct(merged, 95),
            p99: pct(merged, 99),
            p999: pct(merged, 99.9),
            max: merged[merged.length - 1]
        },
        blocksOverBudget: over,
        blocksOver3xMedian: (() => {
            let n = 0;
            const lim = 3 * pct(merged, 50);
            for (let i = 0; i < merged.length; i++) {
                if (merged[i] > lim) {
                    n++;
                }
            }
            return n;
        })(),
        checksum,
        crossOriginIsolated: (self as unknown as { crossOriginIsolated: boolean }).crossOriginIsolated
    };
}

function init(bankUrl: string, midiUrl: string): Promise<number> {
    const t0 = performance.now();
    return Promise.all([fetch(bankUrl).then(r => r.arrayBuffer()), fetch(midiUrl).then(r => r.arrayBuffer())]).then(
        ([sf, mid]) => {
            const bank = new LoadedBank(SR, sf);
            midi = MidiParser.parse(mid);
            void MidiSequencer;
            const loadMs = performance.now() - t0;
            bank.ensurePolyPresets();
            bank.ensureSongPresets(midi);
            synth = bank.synth;
            return loadMs;
        }
    );
}

// Same code runs in a dedicated worker (message protocol) or on a page's main thread (`window.__bench`);
// CDP CPU throttling only reaches the latter.
if (typeof document === 'undefined') {
    scope.onmessage = (e: MessageEvent) => {
        const m = e.data;
        if (m.cmd === 'init') {
            init(m.bankUrl, m.midiUrl).then(loadMs => scope.postMessage({ ev: 'ready', loadMs }));
        } else if (m.cmd === 'scene') {
            scope.postMessage(handleScene(m as SceneMsg));
        }
    };
} else {
    (globalThis as unknown as { __bench: unknown }).__bench = { init, scene: handleScene };
}

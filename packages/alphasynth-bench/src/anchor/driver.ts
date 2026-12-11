// Engine-agnostic copy of the C1 poly scene (same PRNG, parts, seed, top-up rule).
import * as os from 'node:os';

export interface Engine {
    programChange(ch: number, p: number): void;
    cc(ch: number, c: number, v: number): void;
    noteOn(ch: number, k: number, v: number): void;
    noteOff(ch: number, k: number): void;
    /** Render 128 frames; returns a buffer whose samples are summed for RMS (outside timing). */
    render(): Float32Array;
    voices(): number;
}

class Prng {
    private s: number;
    constructor(seed: number) {
        this.s = seed >>> 0;
    }
    next(): number {
        this.s = (this.s + 0x6d2b79f5) >>> 0;
        let t = this.s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    int(lo: number, hi: number): number {
        return lo + Math.floor(this.next() * (hi - lo + 1));
    }
}

const PARTS = [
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
        minHold: Infinity,
        maxHold: Infinity
    },
    {
        name: 'pad',
        weight: 0.25,
        channels: [7, 8, 10, 11, 14],
        program: 89,
        lowKey: 36,
        highKey: 84,
        minHold: Infinity,
        maxHold: Infinity
    },
    { name: 'drums', weight: 0.15, channels: [9], program: 0, lowKey: 35, highKey: 81, minHold: 0.1, maxHold: 0.1 }
];

class Driver {
    rng: Prng;
    held = new Uint8Array(16 * 128);
    offs: number[] = [];
    now = 0;
    constructor(
        private e: Engine,
        private target: number,
        seed: number,
        private sr: number
    ) {
        this.rng = new Prng(seed);
    }
    setup(): void {
        for (const p of PARTS) {
            for (const ch of p.channels) {
                if (ch !== 9) {
                    this.e.programChange(ch, p.program);
                }
                this.e.cc(ch, 7, 100);
                if (p.name === 'pad' && process.env.NOPADCC !== '1') {
                    this.e.cc(ch, 74, 32);
                    this.e.cc(ch, 71, 96);
                }
            }
        }
    }
    step(frames: number): void {
        const o = this.offs;
        let w = 0;
        for (let i = 0; i < o.length; i += 3) {
            if (o[i] <= this.now) {
                this.e.noteOff(o[i + 1], o[i + 2]);
                this.held[o[i + 1] * 128 + o[i + 2]] = 0;
            } else {
                o[w++] = o[i];
                o[w++] = o[i + 1];
                o[w++] = o[i + 2];
            }
        }
        o.length = w;
        let a = 0;
        while (this.e.voices() < this.target && a < 64) {
            a++;
            this.trig();
        }
        this.now += frames;
    }
    trig(): void {
        const r = this.rng.next();
        let acc = 0;
        let part = PARTS[PARTS.length - 1];
        for (const p of PARTS) {
            acc += p.weight;
            if (r < acc) {
                part = p;
                break;
            }
        }
        const ch = part.channels[this.rng.int(0, part.channels.length - 1)];
        const key = this.rng.int(part.lowKey, part.highKey);
        const vel = this.rng.int(64, 120);
        if (this.held[ch * 128 + key] !== 0) {
            return;
        }
        this.e.noteOn(ch, key, vel);
        this.held[ch * 128 + key] = 1;
        if (Number.isFinite(part.maxHold)) {
            const hold = part.minHold + this.rng.next() * (part.maxHold - part.minHold);
            this.offs.push(this.now + Math.round(hold * this.sr), ch, key);
        }
    }
}

export function runAnchor(make: () => Engine, label: string): void {
    const sr = 48000;
    const frames = 128;
    const target = Number(process.env.VOICES ?? 64);
    const runs = Number(process.env.RUNS ?? 7);
    const secs = Number(process.env.SECS ?? 2);
    const rtfs: number[] = [];
    const renderOnly: number[] = [];
    let vSum = 0;
    let vN = 0;
    let vMax = 0;
    let sq = 0;
    let sqN = 0;
    let silentBlocks = 0;
    let blocksTot = 0;
    for (let r = -1; r < runs; r++) {
        const e = make();
        const d = new Driver(e, target, 0x5eed, sr);
        d.setup();
        for (let b = 0; b < Math.ceil((0.5 * sr) / frames); b++) {
            d.step(frames);
            e.render();
        }
        (globalThis as { gc?: () => void }).gc?.();
        const blocks = Math.ceil(((r < 0 ? 1 : secs) * sr) / frames);
        let ns = 0;
        let nsR = 0;
        for (let b = 0; b < blocks; b++) {
            const t0 = process.hrtime.bigint();
            d.step(frames);
            const t1 = process.hrtime.bigint();
            const out = e.render();
            const t2 = process.hrtime.bigint();
            ns += Number(t2 - t0);
            nsR += Number(t2 - t1);
            if (r >= 0) {
                const v = e.voices();
                vSum += v;
                vN++;
                vMax = Math.max(vMax, v);
                let s = 0;
                for (let i = 0; i < out.length; i++) {
                    s += out[i] * out[i];
                }
                sq += s;
                sqN += out.length;
                blocksTot++;
                if (s === 0) {
                    silentBlocks++;
                }
            }
        }
        if (r >= 0) {
            const audio = (blocks * frames) / sr;
            rtfs.push(ns / 1e9 / audio);
            renderOnly.push(nsR / 1e9 / audio);
        }
    }
    const med = (a: number[]) => a.slice().sort((x, y) => x - y)[a.length >> 1];
    console.log(
        JSON.stringify({
            engine: label,
            voicesTarget: target,
            rtfMedian: +med(rtfs).toFixed(4),
            renderOnlyRtf: +med(renderOnly).toFixed(4),
            rtfMin: +Math.min(...rtfs).toFixed(4),
            meanVoices: +(vSum / vN).toFixed(1),
            maxVoices: vMax,
            rms: +Math.sqrt(sq / sqN).toFixed(5),
            silentBlocks,
            blocks: blocksTot,
            load1: +os.loadavg()[0].toFixed(1)
        })
    );
}

import { InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import { type LoadedBank, PolyDriver, type Scene, SongDriver, songFile } from './scenes';

export interface BenchConfig {
    sampleRate: number;
    blockFrames: number;
    runs: number;
    warmupRuns: number;
    /** Measured audio per polyphony run, seconds. */
    measureSeconds: number;
    /** Untimed render before each polyphony run so the voice target is reached. */
    settleSeconds: number;
    /** Cap on rendered song audio per run, seconds. */
    songSeconds: number;
    seed: number;
}

export interface Stats {
    min: number;
    median: number;
    mean: number;
    p95: number;
    p99: number;
    max: number;
}

export interface SceneResult {
    id: string;
    family: 'poly' | 'song';
    bank: string;
    voices: number | null;
    song: string | null;
    effects: boolean;
    interpolation: string;
    runs: number;
    audioSecondsPerRun: number;
    blocksPerRun: number;
    rtf: { median: number; min: number; max: number; perRun: number[] };
    blockMs: Stats;
    blocksOverBudget: number;
    activeVoices: { min: number; mean: number; max: number };
    noteOnsPerRun: number;
    outputChecksum: number;
}

/** Nearest-rank percentile of an ascending-sorted array (p in 0..100). */
export function percentile(sorted: ArrayLike<number>, p: number): number {
    if (sorted.length === 0) {
        return Number.NaN;
    }
    const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
    return sorted[Math.min(rank, sorted.length) - 1];
}

export function stats(values: Float64Array): Stats {
    const sorted = Float64Array.from(values).sort();
    let sum = 0;
    for (let i = 0; i < sorted.length; i++) {
        sum += sorted[i];
    }
    return {
        min: sorted[0],
        median: percentile(sorted, 50),
        mean: sum / sorted.length,
        p95: percentile(sorted, 95),
        p99: percentile(sorted, 99),
        max: sorted[sorted.length - 1]
    };
}

interface RunOutput {
    blockNs: Float64Array;
    voices: Int32Array;
    noteOns: number;
    checksum: number;
}

/** Bank and (for song scenes) parsed MIDI shared by all runs of a scene. */
export interface SceneContext {
    bank: LoadedBank;
    midi: MidiFile | null;
}

function configureEffects(ctx: SceneContext, effects: boolean, interpolation: string): void {
    const synth = ctx.bank.synth;
    synth.setInterpolationMode(interpolation === 'cubic' ? InterpolationMode.Cubic : InterpolationMode.Linear);
    synth.setReverbType(effects ? 4 : -1);
    synth.setChorusType(effects ? 0 : -1);
}

/**
 * Renders one run of a scene and returns per-block wall time. Each block is `blockFrames` frames;
 * the timed region covers event dispatch (driver step / sequencer advance) plus `synthesize`.
 */
export function renderRun(scene: Scene, ctx: SceneContext, cfg: BenchConfig, seconds: number): RunOutput {
    const synth = ctx.bank.synth;
    const frames = cfg.blockFrames;
    const out = new Float32Array(frames * 2);
    let step: (n: number) => void;
    let noteOns: () => number;

    if (scene.family === 'poly') {
        if (synth.portCount !== 1) {
            synth.portCount = 1;
        }
        synth.reset();
        configureEffects(ctx, scene.effects, scene.interpolation);
        ctx.bank.ensurePolyPresets();
        const driver = new PolyDriver(synth, scene.voices, cfg.seed, cfg.sampleRate);
        driver.setup();
        const settleBlocks = Math.ceil((cfg.settleSeconds * cfg.sampleRate) / frames);
        for (let b = 0; b < settleBlocks; b++) {
            driver.step(frames);
            synth.synthesize(out);
        }
        step = (n: number) => driver.step(n);
        noteOns = () => driver.noteOns;
    } else {
        const midi = ctx.midi;
        if (midi === null) {
            throw new Error(`scene ${scene.id} needs a MIDI file`);
        }
        if (synth.portCount !== midi.portCount) {
            synth.portCount = midi.portCount;
        }
        synth.reset();
        configureEffects(ctx, scene.effects, scene.interpolation);
        ctx.bank.ensureSongPresets(midi);
        const driver = new SongDriver(synth, midi, cfg.sampleRate);
        step = (n: number) => driver.step(n);
        noteOns = () => 0;
    }

    const blocks = Math.ceil((seconds * cfg.sampleRate) / frames);
    const blockNs = new Float64Array(blocks);
    const voices = new Int32Array(blocks);
    const startNoteOns = noteOns();
    let checksum = 0;
    for (let b = 0; b < blocks; b++) {
        const t0 = process.hrtime.bigint();
        step(frames);
        synth.synthesize(out);
        const t1 = process.hrtime.bigint();
        blockNs[b] = Number(t1 - t0);
        voices[b] = synth.activeVoiceCount;
        checksum += out[(b * 7) % out.length];
    }
    return { blockNs, voices, noteOns: noteOns() - startNoteOns, checksum };
}

/** Audio length rendered per run for a scene, seconds. */
export function sceneSeconds(scene: Scene, ctx: SceneContext, cfg: BenchConfig): number {
    if (scene.family === 'poly') {
        return cfg.measureSeconds;
    }
    const midi = ctx.midi;
    if (midi === null) {
        return 0;
    }
    const probe = new SongDriver(ctx.bank.synth, midi, cfg.sampleRate);
    const songLen = probe.sequencer.durationSamples / cfg.sampleRate;
    return Math.min(songLen, cfg.songSeconds);
}

/** Warm-up plus `cfg.runs` measured runs, with a forced GC (when exposed) before each run. */
export function measureScene(scene: Scene, ctx: SceneContext, cfg: BenchConfig): SceneResult {
    const seconds = sceneSeconds(scene, ctx, cfg);
    const gc = (globalThis as { gc?: () => void }).gc;
    for (let w = 0; w < cfg.warmupRuns; w++) {
        renderRun(scene, ctx, cfg, Math.min(seconds, 1));
    }
    const perRun: number[] = [];
    const runs: RunOutput[] = [];
    for (let r = 0; r < cfg.runs; r++) {
        gc?.();
        const run = renderRun(scene, ctx, cfg, seconds);
        let ns = 0;
        for (let i = 0; i < run.blockNs.length; i++) {
            ns += run.blockNs[i];
        }
        perRun.push(ns / 1e9 / ((run.blockNs.length * cfg.blockFrames) / cfg.sampleRate));
        runs.push(run);
    }

    const blocksPerRun = runs[0].blockNs.length;
    const allMs = new Float64Array(blocksPerRun * runs.length);
    let vMin = Number.POSITIVE_INFINITY;
    let vMax = 0;
    let vSum = 0;
    for (let r = 0; r < runs.length; r++) {
        for (let i = 0; i < blocksPerRun; i++) {
            allMs[r * blocksPerRun + i] = runs[r].blockNs[i] / 1e6;
            const v = runs[r].voices[i];
            vMin = Math.min(vMin, v);
            vMax = Math.max(vMax, v);
            vSum += v;
        }
    }
    const budgetMs = (cfg.blockFrames / cfg.sampleRate) * 1000;
    let over = 0;
    for (let i = 0; i < allMs.length; i++) {
        if (allMs[i] > budgetMs) {
            over++;
        }
    }
    const sortedRtf = perRun.slice().sort((a, b) => a - b);
    return {
        id: scene.id,
        family: scene.family,
        bank: scene.bank,
        voices: scene.family === 'poly' ? scene.voices : null,
        song: scene.family === 'song' ? songFile(scene.song) : null,
        effects: scene.effects,
        interpolation: scene.interpolation,
        runs: runs.length,
        audioSecondsPerRun: (blocksPerRun * cfg.blockFrames) / cfg.sampleRate,
        blocksPerRun,
        rtf: { median: percentile(sortedRtf, 50), min: sortedRtf[0], max: sortedRtf[sortedRtf.length - 1], perRun },
        blockMs: stats(allMs),
        blocksOverBudget: over,
        activeVoices: { min: vMin, mean: vSum / allMs.length, max: vMax },
        noteOnsPerRun: runs[0].noteOns,
        outputChecksum: runs[0].checksum
    };
}

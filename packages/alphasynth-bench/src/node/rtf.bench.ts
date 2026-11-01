/**
 * Node real-time-factor benchmark for the alphasynth engine.
 *
 *   node --expose-gc --import tsx src/node/rtf.bench.ts [--quick] [--filter <substr>] [--runs N]
 *        [--seconds S] [--song-seconds S] [--out <file>] [--baseline] [--provisional]
 *
 * Writes `results/<timestamp>.json` (validated against `schema/rtf.schema.json`); `--baseline`
 * also copies it to `baselines/<hostname>-node.json`.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../../schema/validate.mjs';
import { collectEnvironment } from './env';
import { type BenchConfig, measureScene, type SceneResult } from './measure';
import { type BankKind, buildMatrix, LoadedBank, loadSong, REPO_ROOT } from './scenes';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

interface Args {
    quick: boolean;
    filter: string | null;
    runs: number | null;
    seconds: number | null;
    songSeconds: number | null;
    out: string | null;
    baseline: boolean;
    provisional: boolean;
}

function parseArgs(argv: string[]): Args {
    const a: Args = {
        quick: false,
        filter: null,
        runs: null,
        seconds: null,
        songSeconds: null,
        out: null,
        baseline: false,
        provisional: false
    };
    for (let i = 0; i < argv.length; i++) {
        const v = argv[i];
        const next = (): string => {
            const n = argv[++i];
            if (n === undefined) {
                throw new Error(`${v} needs a value`);
            }
            return n;
        };
        switch (v) {
            case '--quick':
                a.quick = true;
                break;
            case '--filter':
                a.filter = next();
                break;
            case '--runs':
                a.runs = Number(next());
                break;
            case '--seconds':
                a.seconds = Number(next());
                break;
            case '--song-seconds':
                a.songSeconds = Number(next());
                break;
            case '--out':
                a.out = next();
                break;
            case '--baseline':
                a.baseline = true;
                break;
            case '--provisional':
                a.provisional = true;
                break;
            default:
                throw new Error(`unknown argument '${v}'`);
        }
    }
    return a;
}

function fmt(n: number, d = 3): string {
    return n.toFixed(d);
}

function main(): void {
    const args = parseArgs(process.argv.slice(2));
    const cfg: BenchConfig = {
        sampleRate: 48000,
        blockFrames: 128,
        runs: args.runs ?? 10,
        warmupRuns: args.quick ? 1 : 2,
        measureSeconds: args.seconds ?? (args.quick ? 0.5 : 2),
        settleSeconds: args.quick ? 0.25 : 0.5,
        songSeconds: args.songSeconds ?? (args.quick ? 8 : 30),
        seed: 0x5eed
    };
    const started = Date.now();
    const env = collectEnvironment();
    const matrix = buildMatrix({ quick: args.quick });
    const scenes = matrix.scenes.filter(s => args.filter === null || s.id.includes(args.filter));
    if (scenes.length === 0) {
        throw new Error('no scenes selected');
    }

    const banks = new Map<BankKind, LoadedBank>();
    const songs = new Map<string, ReturnType<typeof loadSong>>();
    const results: SceneResult[] = [];
    const bankLoads: { bank: string; loadMs: number; decodeMs: number; decodedPresets: number }[] = [];
    console.log(
        `[rtf] ${args.quick ? 'quick' : 'full'} mode, ${scenes.length} scenes, ${cfg.runs} runs, ${env.cpuModel}`
    );
    console.log('[rtf] scene                                 rtf     p50ms   p99ms   maxms   voices(mean/max)');
    for (const scene of scenes) {
        let bank = banks.get(scene.bank);
        if (bank === undefined) {
            // One bank resident at a time keeps peak RSS at a single parsed SF2 (~125 MB of samples).
            for (const [k, b] of banks) {
                b.synth.destroy();
                banks.delete(k);
            }
            bank = new LoadedBank(scene.bank, cfg.sampleRate);
            banks.set(scene.bank, bank);
            bankLoads.push({ bank: scene.bank, loadMs: bank.loadMs, decodeMs: 0, decodedPresets: 0 });
        }
        let midi = null;
        if (scene.family === 'song') {
            midi = songs.get(scene.song) ?? loadSong(scene.song);
            songs.set(scene.song, midi);
        }
        const r = measureScene(scene, { bank, midi }, cfg);
        const load = bankLoads[bankLoads.length - 1];
        load.decodeMs = bank.decodeMs;
        load.decodedPresets = bank.decodedPresets;
        results.push(r);
        console.log(
            `[rtf] ${r.id.padEnd(37)} ${fmt(r.rtf.median, 4)}  ${fmt(r.blockMs.median)}   ${fmt(r.blockMs.p99)}   ${fmt(r.blockMs.max)}   ${fmt(r.activeVoices.mean, 1)}/${r.activeVoices.max}`
        );
    }

    const doc = {
        schemaVersion: 1,
        provisional: args.provisional,
        mode: args.quick ? 'quick' : 'full',
        createdAt: new Date(started).toISOString(),
        wallSeconds: (Date.now() - started) / 1000,
        command: `node --expose-gc --import tsx src/node/rtf.bench.ts ${process.argv.slice(2).join(' ')}`.trim(),
        config: { ...cfg, blockBudgetMs: (cfg.blockFrames / cfg.sampleRate) * 1000 },
        environment: env,
        bankLoads,
        scenes: results,
        skipped: matrix.skipped.filter(s => args.filter === null || s.id.includes(args.filter))
    };
    const schema = JSON.parse(readFileSync(resolve(PKG_ROOT, 'schema/rtf.schema.json'), 'utf8'));
    const errors = validate(schema, doc);
    if (errors.length > 0) {
        console.error(`[rtf] result does not match schema:\n  ${errors.join('\n  ')}`);
        process.exit(1);
    }
    const stamp = doc.createdAt.replace(/[:.]/g, '-');
    const outPath = args.out !== null ? resolve(process.cwd(), args.out) : resolve(PKG_ROOT, `results/${stamp}.json`);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`);
    console.log(`[rtf] wrote ${relative(REPO_ROOT, outPath)} (${fmt(doc.wallSeconds, 1)} s)`);
    if (args.baseline) {
        const basePath = resolve(PKG_ROOT, `baselines/${env.hostname}-node.json`);
        copyFileSync(outPath, basePath);
        console.log(`[rtf] baseline ${relative(REPO_ROOT, basePath)}`);
    }
}

main();

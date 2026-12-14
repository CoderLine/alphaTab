// Interleaved A/B: A = this repo's packages/alphasynth-bench, B = the same files inside a worktree whose
// packages/alphasynth/src carries a prototype patch. Rounds alternate ABBA so drift from other
// load on the machine hits both sides equally; the reported number is the median per-round B/A ratio.
// Usage: node packages/alphasynth-bench/src/micro/ab.mjs --wt out/c5-wt [--rounds 6] [--fx 0,1] [--diff] [--label x] [--out file.json]
// --diff writes the PCM dumps of both sides to packages/alphasynth-bench/out/ab-diff (gitignored).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = fileURLToPath(new URL('.', import.meta.url));
const benchA = resolve(here, '../..');
const repo = resolve(benchA, '../..');
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const wt = resolve(repo, arg('--wt', 'out/c5-wt'));
const rounds = Number(arg('--rounds', 6));
const fxList = arg('--fx', '0').split(',');
const label = arg('--label', 'candidate');
const outFile = arg('--out', null);
const benchB = join(wt, 'packages/alphasynth-bench');
cpSync(here, join(benchB, 'src/micro'), { recursive: true });

// --bundle: run each side as one esbuild file (the shape hosts ship) instead of unbundled under tsx.
const bundled = process.argv.includes('--bundle');
const entryOf = new Map();
function entry(benchDir) {
    if (!bundled) {
        return ['--import', 'tsx', 'src/micro/ab-scene.ts'];
    }
    if (!entryOf.has(benchDir)) {
        const outfile = join(benchDir, 'src/micro/ab-scene.bundle.mjs');
        buildSync({
            entryPoints: [join(benchDir, 'src/micro/ab-scene.ts')],
            outfile,
            bundle: true,
            format: 'esm',
            platform: 'node',
            target: 'node22',
            tsconfig: join(benchDir, 'tsconfig.json'),
            banner: {
                js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);"
            }
        });
        entryOf.set(benchDir, outfile);
    }
    return [entryOf.get(benchDir)];
}

function run(benchDir, env, extra = []) {
    const r = spawnSync('node', ['--expose-gc', ...entry(benchDir), ...extra], {
        cwd: benchDir,
        env: { ...process.env, ...env },
        encoding: 'utf8',
        timeout: 600000
    });
    const line = (r.stdout ?? '').split('\n').find(l => l.startsWith('{'));
    if (!line) {
        throw new Error(`ab-scene failed in ${benchDir}: ${r.status} ${(r.stderr ?? '').slice(-600)}`);
    }
    return JSON.parse(line);
}

const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
const result = { label, rounds, fx: {} };
for (const fx of fxList) {
    const env = { FX: fx, RUNS: process.env.RUNS ?? '5', SECS: process.env.SECS ?? '1.5' };
    const a = [];
    const b = [];
    const ratios = [];
    const minRatios = [];
    for (let r = 0; r < rounds; r++) {
        const order = r % 2 === 0 ? ['A', 'B'] : ['B', 'A'];
        const got = {};
        for (const side of order) {
            got[side] = run(side === 'A' ? benchA : benchB, env);
        }
        a.push(got.A);
        b.push(got.B);
        ratios.push(got.B.rtfMedian / got.A.rtfMedian);
        minRatios.push(got.B.rtfMin / got.A.rtfMin);
    }
    const entry = {
        rtfA: med(a.map(x => x.rtfMedian)),
        rtfB: med(b.map(x => x.rtfMedian)),
        rtfMinA: Math.min(...a.map(x => x.rtfMin)),
        rtfMinB: Math.min(...b.map(x => x.rtfMin)),
        nsPerVoiceSampleA: med(a.map(x => x.nsPerVoiceSample)),
        nsPerVoiceSampleB: med(b.map(x => x.nsPerVoiceSample)),
        ratioMedian: +med(ratios).toFixed(3),
        minRatioMedian: +med(minRatios).toFixed(3),
        ratioMin: +Math.min(...ratios).toFixed(3),
        ratioMax: +Math.max(...ratios).toFixed(3),
        voicesA: med(a.map(x => x.meanVoices)),
        voicesB: med(b.map(x => x.meanVoices)),
        load1: med(a.map(x => x.load1))
    };
    result.fx[fx] = entry;
    console.log(`${label} fx=${fx} ${JSON.stringify(entry)}`);
}

if (process.argv.includes('--diff')) {
    const dir = join(benchA, 'out/ab-diff');
    mkdirSync(dir, { recursive: true });
    for (const fx of fxList) {
        const fa = join(dir, `A-fx${fx}.f32`);
        const fb = join(dir, `B-${label}-fx${fx}.f32`);
        run(benchA, { FX: fx }, ['--dump', fa]);
        run(benchB, { FX: fx }, ['--dump', fb]);
        const r = spawnSync('node', [join(here, 'diff.mjs'), fa, fb], { encoding: 'utf8' });
        const d = JSON.parse(r.stdout.trim().split('\n').pop());
        result.fx[fx].diff = d;
        console.log(`${label} fx=${fx} diff ${JSON.stringify(d)}`);
    }
}
if (outFile) {
    let all = {};
    try {
        all = JSON.parse(readFileSync(outFile, 'utf8'));
    } catch {}
    all[label] = result;
    writeFileSync(outFile, `${JSON.stringify(all, null, 1)}\n`);
}

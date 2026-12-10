#!/usr/bin/env node
// Dead-weight removal experiments (WP D3). Each experiment copies packages/alphasynth/{src,package.json} into
// packages/alphasynth-bench/out/size-experiments/<id>/node_modules/@coderline/alphasynth, applies source/package.json edits to that copy only, bundles
// every entry + consumer scenario (esbuild and vite/rollup, minified) and reports gzip deltas against an unmodified copy.
// Writes out/size-experiments-report/experiments.{json,md}; removes out/size-experiments afterwards unless --keep (both under packages/alphasynth-bench, gitignored).
// Usage: node packages/alphasynth-bench/size/experiments/run-all.mjs [--keep] [--no-vite]
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import * as esbuild from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const BENCH = resolve(HERE, '../..');
const REPO = resolve(BENCH, '../..');
const PKG = join(REPO, 'packages/alphasynth');
const EXP_ROOT = join(BENCH, 'out/size-experiments');
const EVIDENCE = join(BENCH, 'out/size-experiments-report');
const ALPHATAB_ROOT = REPO;
const requireFromBench = createRequire(join(BENCH, 'package.json'));
const KEEP = process.argv.includes('--keep');
const NO_VITE = process.argv.includes('--no-vite');

const SCENARIO_DIRS = [join(BENCH, 'size/scenarios'), join(HERE, 'scenarios')];
const SKIP_SCENARIOS = new Set(['a-engine-only-deep']); // control scenario from D1; identical to a-engine-only
const ENTRIES = ['alphaSynth.worker', 'alphaSynth.worklet'];

// Enums outside the consumer-facing types (internal to the engine/player).
const INTERNAL_ENUMS = [
    ['core/metronome/CountInController.ts', 'CountInState'],
    ['core/synthesis/ModulatorProcessor.ts', 'ModulatorCurve'],
    ['core/synthesis/Envelope.ts', 'EnvelopeType'],
    ['player/SynthWorkerHandler.ts', 'GenerationPhase'],
    ['core/core/SynthTypes.ts', 'EnvelopePhase'],
    ['core/core/SynthTypes.ts', 'InterpolationMode'],
    ['core/core/SynthTypes.ts', 'SampleLinkType'],
    ['core/core/SynthTypes.ts', 'TransformType']
];

function gz(text) {
    return gzipSync(Buffer.from(text, 'utf8'), { level: 9 }).length;
}

/** Replaces `from` (string or RegExp) in a copied source file; throws when nothing matches so a stale experiment fails loudly. */
function edit(src, file, from, to, { all = false } = {}) {
    const path = join(src, file);
    const before = readFileSync(path, 'utf8');
    let after;
    let count;
    if (typeof from === 'string') {
        count = before.split(from).length - 1;
        after = all ? before.split(from).join(to) : before.replace(from, to);
    } else {
        count = (before.match(new RegExp(from.source, from.flags.includes('g') ? from.flags : `${from.flags}g`)) ?? [])
            .length;
        after = before.replace(from, to);
    }
    if (count === 0) {
        throw new Error(`experiment edit found no match in ${file}: ${String(from).slice(0, 80)}`);
    }
    writeFileSync(path, after);
    return count;
}

function walkTs(dir, out = []) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
            walkTs(p, out);
        } else if (e.name.endsWith('.ts')) {
            out.push(p);
        }
    }
    return out;
}

const FLOOR_DB_LITERAL = /static readonly floorDb: Float32Array = new Float32Array\(\[[\s\S]*?\]\);/;

/** Source edits; each returns a short note on what it changed. */
const TRANSFORMS = {
    noTesting: {
        desc: 'delete src/core/testing (SfSpecTestRunner + SfSpecTestResult)',
        apply(src) {
            rmSync(join(src, 'core/testing'), { recursive: true });
            return 'removed 2 files';
        }
    },
    sideEffects: {
        desc: 'package.json "sideEffects": [worker, worklet entry]',
        pkg(p) {
            p.sideEffects = ['./src/alphaSynth.worker.ts', './src/alphaSynth.worklet.ts'];
        }
    },
    workerVorbisInjected: {
        desc: 'SynthWorkerHandler receives its IOggVorbisDecoder from outside instead of `new VorbisDecoder()`',
        apply(src) {
            edit(
                src,
                'player/SynthWorkerHandler.ts',
                'this._vorbisDecoder = new VorbisDecoder();',
                'this._vorbisDecoder = (globalThis as unknown as { d: VorbisDecoder }).d;'
            );
            return 'static construction removed; import becomes type-only';
        }
    },
    floorDbComputed: {
        desc: 'VorbisLookupTables.floorDb computed at class load: exp((i-255)*k), k=-ln(1.0649863e-7)/255',
        apply(src) {
            edit(
                src,
                'core/audio/ogg/VorbisLookupTables.ts',
                FLOOR_DB_LITERAL,
                'static readonly floorDb: Float32Array = (() => { const t = new Float32Array(256); const k = -Math.log(1.0649863e-7) / 255; for (let i = 0; i < 256; i++) { t[i] = Math.exp((i - 255) * k); } return t; })();'
            );
            return '256-entry literal replaced by loop';
        }
    },
    floorDbHex: {
        desc: 'VorbisLookupTables.floorDb decoded from a 2048-char hex string of the float32 bit patterns (bit-exact)',
        apply(src) {
            const values = FloorDb.literalValues();
            const u32 = new Uint32Array(new Float32Array(values).buffer);
            const hex = Array.from(u32, v => v.toString(16).padStart(8, '0')).join('');
            edit(
                src,
                'core/audio/ogg/VorbisLookupTables.ts',
                FLOOR_DB_LITERAL,
                `static readonly floorDb: Float32Array = (() => { const s = '${hex}'; const u = new Uint32Array(256); for (let i = 0; i < 256; i++) { u[i] = parseInt(s.substring(i * 8, i * 8 + 8), 16); } return new Float32Array(u.buffer); })();`
            );
            return '256-entry literal replaced by hex string';
        }
    },
    errorsShort: {
        desc: 'every `new Error(...)` / `new RangeError(...)` message in src/core + src/player replaced by "E"',
        apply(src) {
            let n = 0;
            for (const f of walkTs(join(src, 'core')).concat(walkTs(join(src, 'player')))) {
                const before = readFileSync(f, 'utf8');
                const after = before.replace(
                    /new (Error|RangeError)\(\s*('(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)\s*\)/g,
                    (_m, cls) => {
                        n++;
                        return `new ${cls}('E')`;
                    }
                );
                if (after !== before) {
                    writeFileSync(f, after);
                }
            }
            return `${n} messages`;
        }
    },
    constEnumInternal: {
        desc: `\`const enum\` for the ${INTERNAL_ENUMS.length} engine-internal enums`,
        apply(src) {
            for (const [file, name] of INTERNAL_ENUMS) {
                edit(src, file, new RegExp(`^(export )?enum ${name} \\{`, 'm'), `$1const enum ${name} {`);
            }
            return `${INTERNAL_ENUMS.length} enums`;
        }
    },
    constEnumAll: {
        desc: '`const enum` for all 16 enums (upper bound; breaks runtime enum objects for consumers)',
        apply(src) {
            let n = 0;
            for (const f of walkTs(src)) {
                const before = readFileSync(f, 'utf8');
                const after = before.replace(/^(export )?enum (\w+) \{/gm, (_m, ex, name) => {
                    n++;
                    return `${ex ?? ''}const enum ${name} {`;
                });
                if (after !== before) {
                    writeFileSync(f, after);
                }
            }
            return `${n} enums`;
        }
    }
};

const EXPERIMENTS = [
    { id: 'baseline', transforms: [] },
    { id: 'no-testing', transforms: ['noTesting'], card: 1 },
    { id: 'sideeffects', transforms: ['sideEffects'], card: 2 },
    { id: 'worker-vorbis-injected', transforms: ['workerVorbisInjected'], card: 3 },
    { id: 'worker-vorbis-injected+sideeffects', transforms: ['workerVorbisInjected', 'sideEffects'], card: 3 },
    { id: 'floordb-computed', transforms: ['floorDbComputed'], card: 4 },
    { id: 'floordb-hex', transforms: ['floorDbHex'], card: 4 },
    { id: 'errors-short', transforms: ['errorsShort'], card: 5 },
    { id: 'const-enum-internal', transforms: ['constEnumInternal'], card: 6 },
    { id: 'const-enum-all', transforms: ['constEnumAll'], card: 6 },
    { id: 'const-enum-internal+sideeffects', transforms: ['constEnumInternal', 'sideEffects'], card: 6 },
    {
        id: 'combined-safe',
        transforms: ['noTesting', 'sideEffects', 'workerVorbisInjected', 'floorDbComputed', 'constEnumInternal'],
        card: 0
    }
];

/** floorDb literal parsing, formula exactness and init-time measurement. */
class FloorDb {
    static literalValues() {
        const text = readFileSync(join(PKG, 'src/core/audio/ogg/VorbisLookupTables.ts'), 'utf8');
        const body = FLOOR_DB_LITERAL.exec(text)[0];
        const nums = body
            .slice(body.indexOf('[') + 1, body.lastIndexOf(']'))
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
            .map(Number);
        if (nums.length !== 256) {
            throw new Error(`floorDb literal has ${nums.length} entries`);
        }
        return nums;
    }

    static analyse() {
        const lit = new Float32Array(FloorDb.literalValues());
        const k = -Math.log(1.0649863e-7) / 255;
        const build = () => {
            const t = new Float32Array(256);
            for (let i = 0; i < 256; i++) {
                t[i] = Math.exp((i - 255) * k);
            }
            return t;
        };
        const computed = build();
        let exact = 0;
        let maxUlp = 0;
        let maxRel = 0;
        const li = new Int32Array(lit.buffer);
        const ci = new Int32Array(computed.buffer);
        for (let i = 0; i < 256; i++) {
            if (li[i] === ci[i]) {
                exact++;
            }
            maxUlp = Math.max(maxUlp, Math.abs(li[i] - ci[i]));
            maxRel = Math.max(maxRel, Math.abs(computed[i] - lit[i]) / lit[i]);
        }
        const t0 = performance.now();
        build();
        const coldMs = performance.now() - t0;
        const runs = [];
        for (let r = 0; r < 200; r++) {
            const s = performance.now();
            build();
            runs.push(performance.now() - s);
        }
        runs.sort((a, b) => a - b);
        return { entries: 256, exactFloat32: exact, maxUlp, maxRel, coldMs, medianMs: runs[100] };
    }
}

function scenarios() {
    const list = [];
    for (const dir of SCENARIO_DIRS) {
        for (const f of readdirSync(dir).filter(x => x.endsWith('.ts'))) {
            const name = f.replace(/\.ts$/, '');
            if (!SKIP_SCENARIOS.has(name)) {
                list.push({ name, file: join(dir, f) });
            }
        }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
}

/** Copies the package (src + package.json) and scenarios into out/size-experiments/<id>, then applies the transforms. */
function prepare(exp) {
    const dir = join(EXP_ROOT, exp.id);
    rmSync(dir, { recursive: true, force: true });
    const pkgDir = join(dir, 'node_modules/@coderline/alphasynth');
    const src = join(pkgDir, 'src');
    cpSync(join(PKG, 'src'), src, { recursive: true });
    const pkg = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'));
    const notes = [];
    for (const id of exp.transforms) {
        const t = TRANSFORMS[id];
        if (t.pkg) {
            t.pkg(pkg);
        }
        if (t.apply) {
            notes.push(`${id}: ${t.apply(src)}`);
        }
    }
    writeFileSync(join(pkgDir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
    mkdirSync(join(dir, 'scenarios'), { recursive: true });
    const targets = ENTRIES.map(e => ({ name: e, file: join(src, `${e}.ts`) }));
    for (const s of scenarios()) {
        const file = join(dir, 'scenarios', `${s.name}.ts`);
        cpSync(s.file, file);
        targets.push({ name: `scenario:${s.name}`, file });
    }
    return { dir, pkgDir, targets, notes };
}

async function esbuildOne(dir, file, minify) {
    const r = await esbuild.build({
        entryPoints: [file],
        absWorkingDir: dir,
        bundle: true,
        minify,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        metafile: true,
        write: false,
        outfile: join(dir, 'dist/out.mjs'),
        logLevel: 'silent',
        legalComments: 'none'
    });
    return { text: r.outputFiles[0].text, metafile: r.metafile };
}

async function viteOne(build, dir, file) {
    const res = await build({
        configFile: false,
        envFile: false,
        root: dir,
        publicDir: false,
        logLevel: 'silent',
        build: {
            target: 'es2022',
            minify: 'esbuild',
            modulePreload: false,
            write: false,
            reportCompressedSize: false,
            emptyOutDir: false,
            rollupOptions: {
                input: file,
                preserveEntrySignatures: 'strict',
                output: { format: 'es', entryFileNames: 'out.mjs', inlineDynamicImports: true }
            }
        }
    });
    const chunks = (Array.isArray(res) ? res : [res]).flatMap(r => r.output).filter(o => o.type === 'chunk');
    return chunks.map(o => o.code).join('\n');
}

function modulesOf(metafile) {
    const out = Object.values(metafile.outputs)[0];
    return Object.fromEntries(Object.entries(out.inputs).map(([p, v]) => [p, v.bytesInOutput]));
}

/** Verifies every bundled module came from the experiment copy (guards against tsconfig paths leaking to the real src). */
function assertIsolated(dir, metafile, name) {
    const out = Object.values(metafile.outputs)[0];
    for (const p of Object.keys(out.inputs)) {
        const abs = resolve(dir, p);
        if (!abs.startsWith(dir)) {
            throw new Error(`${name}: module outside experiment copy: ${abs}`);
        }
    }
}

function srcRel(p) {
    const i = p.indexOf('@coderline/alphasynth/src/');
    return i >= 0 ? p.slice(i + '@coderline/alphasynth/src/'.length) : p.replace(/^scenarios\//, 'scenario/');
}

async function measure(build, exp) {
    const { dir, targets, notes } = prepare(exp);
    const result = { id: exp.id, transforms: exp.transforms, notes, targets: {} };
    for (const t of targets) {
        const min = await esbuildOne(dir, t.file, true);
        assertIsolated(dir, min.metafile, `${exp.id}/${t.name}`);
        const entry = {
            esbuildMin: Buffer.byteLength(min.text),
            esbuildGz: gz(min.text),
            modules: Object.fromEntries(
                Object.entries(modulesOf(min.metafile))
                    .filter(([, b]) => b > 0)
                    .map(([p, b]) => [srcRel(p), b])
            )
        };
        if (exp.id === 'baseline') {
            const raw = await esbuildOne(dir, t.file, false);
            entry.rawText = raw.text;
            entry.minText = min.text;
        }
        if (!NO_VITE) {
            const v = await viteOne(build, dir, t.file);
            entry.viteMin = Buffer.byteLength(v);
            if (exp.id === 'baseline') {
                entry.viteText = v;
            }
            entry.viteGz = gz(v);
        }
        result.targets[t.name] = entry;
    }
    return result;
}

/** Bytes (esbuild minified, per module) shared by two bundles. */
function overlap(a, b) {
    let bytes = 0;
    const shared = [];
    for (const [m, n] of Object.entries(a.modules)) {
        if (b.modules[m] !== undefined && !m.startsWith('scenario/')) {
            bytes += Math.min(n, b.modules[m]);
            shared.push(m);
        }
    }
    return { bytes, modules: shared.length, list: shared.sort() };
}

/** Gzip of a bundle restricted to the shared modules is not separable; report minified bytes and a proportional gz share. */
function gzShare(target, bytes) {
    return Math.round(target.esbuildGz * (bytes / target.esbuildMin));
}

async function minifyComparison(base) {
    const out = { terser: null, rows: [] };
    let terser;
    try {
        const req = createRequire(join(ALPHATAB_ROOT, 'package.json'));
        terser = await import(pathToFileURL(req.resolve('terser')).href);
        out.terser = JSON.parse(readFileSync(req.resolve('terser/package.json'), 'utf8')).version;
    } catch {
        return out;
    }
    const mangleOpts = { module: true, ecma: 2020, mangle: { properties: { regex: /^_/ } } };
    out.smoke = renderSmoke(
        base.targets['scenario:a-engine-only'].minText,
        (await terser.minify(base.targets['scenario:a-engine-only'].rawText, mangleOpts)).code
    );
    for (const name of [
        'alphaSynth.worker',
        'scenario:f-main-thread',
        'scenario:b-full-player',
        'scenario:a-engine-only'
    ]) {
        const t = base.targets[name];
        const plain = await terser.minify(t.rawText, { module: true, ecma: 2020 });
        // alphaTab tooling/src/vite.ts terserOptions: property mangling of `_`-prefixed members.
        const at = await terser.minify(t.rawText, {
            module: true,
            ecma: 2020,
            mangle: { properties: { regex: /^_/ } }
        });
        out.rows.push({
            target: name,
            rawGz: gz(t.rawText),
            esbuildGz: t.esbuildGz,
            terserGz: gz(plain.code),
            terserMangleUnderscoreGz: gz(at.code),
            terserMangleUnderscoreMin: Buffer.byteLength(at.code)
        });
    }
    return out;
}

/**
 * Renders the same 2 s note sequence with two builds of the engine-only scenario and compares the output bit-for-bit.
 * Guards the claim that alphaTab's terser options (property mangling of `_` members) keep the engine working.
 */
function renderSmoke(referenceText, candidateText) {
    const ref = join(EXP_ROOT, 'smoke-ref.mjs');
    const cand = join(EXP_ROOT, 'smoke-cand.mjs');
    writeFileSync(ref, referenceText);
    writeFileSync(cand, candidateText);
    const sf2 = join(PKG, 'test-data/core/sonivox.sf2');
    const script = `
import { readFileSync } from 'node:fs';
const sf2 = readFileSync(${JSON.stringify(sf2)});
async function render(url) {
    const m = await import(url);
    const s = new m.Synthesizer(44100);
    s.loadSoundBank(sf2.buffer.slice(sf2.byteOffset, sf2.byteOffset + sf2.byteLength));
    const out = new Float32Array(1024);
    const all = new Float32Array(1024 * 172);
    const progs = [0, 25, 40, 73];
    for (let c = 0; c < 4; c++) { s.programChange(c, progs[c]); s.noteOn(c, 60 + c * 4, 100); }
    s.noteOn(9, 36, 110); s.noteOn(9, 42, 90);
    for (let b = 0; b < 172; b++) {
        if (b === 80) { for (let c = 0; c < 4; c++) { s.noteOff(c, 60 + c * 4); } }
        s.synthesize(out); all.set(out, b * 1024);
    }
    return all;
}
const a = await render(${JSON.stringify(pathToFileURL(ref).href)});
const b = await render(${JSON.stringify(pathToFileURL(cand).href)});
let diff = 0, peak = 0;
for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) diff++; peak = Math.max(peak, Math.abs(a[i])); }
console.log(JSON.stringify({ samples: a.length, differing: diff, peak }));
`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    if (r.status !== 0) {
        return { error: (r.stderr ?? '').split('\n').slice(0, 3).join(' ') };
    }
    return JSON.parse(r.stdout.trim());
}

/** Wall-clock ms to import a minified bundle in a fresh node process (module evaluation incl. static table init). */
function evalMs(text, label) {
    const file = join(EXP_ROOT, `eval-${label}.mjs`);
    writeFileSync(file, text);
    const runs = [];
    for (let i = 0; i < 21; i++) {
        const r = spawnSync(
            process.execPath,
            [
                '--input-type=module',
                '-e',
                `const t=performance.now();await import(${JSON.stringify(pathToFileURL(file).href)});console.log(performance.now()-t);`
            ],
            { encoding: 'utf8' }
        );
        if (r.status !== 0) {
            return { error: (r.stderr ?? '').split('\n')[0] };
        }
        runs.push(Number(r.stdout.trim()));
    }
    runs.sort((a, b) => a - b);
    return { medianMs: runs[10], minMs: runs[0] };
}

function transpiledTestingBytes() {
    const rows = [];
    for (const [label, dir] of [
        ['csharp (staged)', 'out/transpile/csharp-staged-patched/src'],
        ['kotlin (staged)', 'out/transpile/kotlin-staged-patched/src'],
        ['csharp (pristine)', 'out/transpile/csharp-pristine-patched/src'],
        ['kotlin (pristine)', 'out/transpile/kotlin-pristine-patched/src']
    ]) {
        const abs = join(REPO, dir);
        if (!existsSync(abs)) {
            continue;
        }
        let total = 0;
        let testing = 0;
        let testingLines = 0;
        const walk = d => {
            for (const e of readdirSync(d, { withFileTypes: true })) {
                const p = join(d, e.name);
                if (e.isDirectory()) {
                    walk(p);
                } else {
                    const n = statSync(p).size;
                    total += n;
                    if (p.includes('/testing/')) {
                        testing += n;
                        testingLines += readFileSync(p, 'utf8').split('\n').length;
                    }
                }
            }
        };
        walk(abs);
        rows.push({ output: label, totalBytes: total, testingBytes: testing, testingLines });
    }
    const dts = join(PKG, 'dist/core/testing');
    const dtsBytes = existsSync(dts) ? readdirSync(dts).reduce((a, f) => a + statSync(join(dts, f)).size, 0) : null;
    const srcBytes = readdirSync(join(PKG, 'src/core/testing')).reduce(
        (a, f) => a + statSync(join(PKG, 'src/core/testing', f)).size,
        0
    );
    return { transpiled: rows, distDtsBytes: dtsBytes, srcBytes };
}

function enumCensus() {
    const files = walkTs(join(PKG, 'src'));
    const enums = [];
    for (const f of files) {
        for (const m of readFileSync(f, 'utf8').matchAll(/^(export )?(const )?enum (\w+) \{([\s\S]*?)^\}/gm)) {
            const members = m[4].split('\n').filter(l => /^\s*\w+\s*=/.test(l)).length;
            enums.push({ file: relative(join(PKG, 'src'), f), name: m[3], members, exported: Boolean(m[1]) });
        }
    }
    return enums;
}

/** Minified TS enum objects `(e=>(e[e.A=0]="A",…,e))(X||{})` left in a bundle: count, members, bytes, reverse-mapping bytes. */
function enumObjects(text) {
    let count = 0;
    let members = 0;
    let bytes = 0;
    let reverseBytes = 0;
    for (const m of text.matchAll(/\(([\w$]+)=>\(((?:\1\[\1\.[\w$]+=-?\d+\]="[\w$]+",)+)\1\)\)\([\w$.]+\|\|\{\}\)/g)) {
        count++;
        bytes += m[0].length;
        for (const mm of m[2].matchAll(/\[[\w$]+\.([\w$]+)=-?\d+\]="[\w$]+"/g)) {
            members++;
            // `e[e.A=0]="A"` vs forward-only `e.A=0`: brackets, `="`, name and closing quote.
            reverseBytes += mm[1].length + 5;
        }
    }
    const forwardOnly = text.replace(/([\w$]+)\[\1\.([\w$]+)=(-?\d+)\]="\2"/g, '$1.$2=$3');
    return { count, members, bytes, reverseBytes, reverseGz: gz(text) - gz(forwardOnly) };
}

function sign(n) {
    return n > 0 ? `+${n}` : `${n}`;
}

function renderMarkdown(data) {
    const L = [];
    const names = Object.keys(data.experiments[0].targets);
    L.push('# D3 dead-weight experiments');
    L.push('');
    L.push(
        `Generated by \`node packages/alphasynth-bench/size/experiments/run-all.mjs\` at \`${data.commit}\`; esbuild ${data.tools.esbuild}, vite ${data.tools.vite ?? 'skipped'}. Bundles: minified ESM es2022; gz = gzip -9 of the minified bundle, in bytes. Δ = experiment − baseline (negative = saving).`
    );
    L.push('');
    L.push('## Baseline (B gz; esbuild / vite)');
    L.push('');
    L.push('| Target | esbuild min | esbuild gz | vite gz |');
    L.push('|---|---:|---:|---:|');
    const base = data.experiments[0];
    for (const n of names) {
        const t = base.targets[n];
        L.push(`| ${n} | ${t.esbuildMin} | ${t.esbuildGz} | ${t.viteGz ?? '—'} |`);
    }
    L.push('');
    for (const engine of ['esbuild', 'vite']) {
        if (engine === 'vite' && data.tools.vite === null) {
            continue;
        }
        L.push(`## Δ gz bytes per experiment (${engine})`);
        L.push('');
        L.push(`| Experiment | ${names.map(n => n.replace('scenario:', '').replace('alphaSynth.', '')).join(' | ')} |`);
        L.push(`|---|${names.map(() => '---:').join('|')}|`);
        for (const e of data.experiments.slice(1)) {
            const cells = names.map(n => sign(e.targets[n][`${engine}Gz`] - base.targets[n][`${engine}Gz`]));
            L.push(`| ${e.id} | ${cells.join(' | ')} |`);
        }
        L.push('');
    }
    L.push('## Experiment definitions');
    L.push('');
    for (const e of data.experiments.slice(1)) {
        L.push(
            `- **${e.id}**: ${e.transforms.map(t => TRANSFORMS[t].desc).join(' + ')}${e.notes.length ? ` (${e.notes.join('; ')})` : ''}`
        );
    }
    L.push('');
    L.push('## Analyses');
    L.push('');
    const f = data.floorDb;
    L.push(
        `- floorDb formula vs literal: ${f.exactFloat32}/${f.entries} float32-exact, max ${f.maxUlp} ulp, max rel err ${f.maxRel.toExponential(2)}; build cost cold ${f.coldMs.toFixed(3)} ms, median ${f.medianMs.toFixed(4)} ms (node ${data.tools.node}).`
    );
    for (const [k, v] of Object.entries(data.evalTime)) {
        L.push(
            `- module evaluation ${k}: ${v.error ? v.error : `median ${v.medianMs.toFixed(2)} ms (min ${v.minMs.toFixed(2)}) over 21 fresh processes`}`
        );
    }
    for (const o of data.overlaps) {
        L.push(
            `- overlap ${o.a} ∩ ${o.b}: ${o.modules} modules, ${o.bytes} B min (≈${o.gzShare} B gz share of ${o.b})`
        );
    }
    const u = data.fullSurfaceOnly;
    L.push(
        `- full-surface-only modules (in h-full-surface, not in worker ∪ f-main-thread ∪ a-engine-only): ${u.list.length} modules, ${u.bytes} B min — ${u.list.join(', ')}`
    );
    const tt = data.testing;
    L.push(
        `- core/testing: src ${tt.srcBytes} B, dist .d.ts ${tt.distDtsBytes ?? 'n/a'} B; transpiled: ${tt.transpiled.map(r => `${r.output} ${r.testingBytes} B / ${r.testingLines} lines (${((100 * r.testingBytes) / r.totalBytes).toFixed(1)} % of src output)`).join('; ') || 'n/a (no out/transpile)'}`
    );
    L.push(
        `- enums: ${data.enums.length} total, ${data.enums.filter(e => e.exported).length} with \`export\`, ${INTERNAL_ENUMS.length} engine-internal, ${data.enums.reduce((a, e) => a + e.members, 0)} members`
    );
    L.push('');
    L.push(
        '## Enum objects left in minified bundles (count / members / bytes / reverse-mapping bytes / reverse-mapping gz)'
    );
    L.push('');
    L.push('| Target | esbuild | vite |');
    L.push('|---|---|---|');
    for (const [k, v] of Object.entries(data.enumObjects)) {
        const f = o => (o ? `${o.count} / ${o.members} / ${o.bytes} / ${o.reverseBytes} / ${o.reverseGz}` : '—');
        L.push(`| ${k} | ${f(v.esbuild)} | ${f(v.vite)} |`);
    }
    L.push('');
    L.push(
        `## Minifier comparison (gz bytes; terser ${data.minify.terser ?? 'not found'} from the alphaTab audit worktree)`
    );
    L.push('');
    L.push('| Target | unminified | esbuild | terser | terser + mangle `/^_/` props (alphaTab options) |');
    L.push('|---|---:|---:|---:|---:|');
    for (const r of data.minify.rows) {
        L.push(`| ${r.target} | ${r.rawGz} | ${r.esbuildGz} | ${r.terserGz} | ${r.terserMangleUnderscoreGz} |`);
    }
    const sm = data.minify.smoke;
    if (sm) {
        L.push('');
        L.push(
            `Render smoke (a-engine-only, sonivox.sf2, 4 programs + 2 drums, 2 s): ${sm.error ? `error ${sm.error}` : `${sm.differing} of ${sm.samples} samples differ between esbuild-minified and terser+mangle builds (peak ${sm.peak.toFixed(4)})`}.`
        );
    }
    L.push('');
    return L.join('\n');
}

async function main() {
    mkdirSync(EXP_ROOT, { recursive: true });
    // Shadows the repo-root tsconfig.json (whose paths point at the real src) for every experiment copy.
    writeFileSync(
        join(EXP_ROOT, 'tsconfig.json'),
        `${JSON.stringify({ compilerOptions: { target: 'ES2020', module: 'ESNext', strict: true } }, null, 2)}\n`
    );
    mkdirSync(EVIDENCE, { recursive: true });
    let build = null;
    let viteVersion = null;
    if (!NO_VITE) {
        const vite = await import(requireFromBench.resolve('vite'));
        build = vite.build;
        viteVersion = vite.version;
    }
    const commit = spawnSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
    try {
        const experiments = [];
        for (const exp of EXPERIMENTS) {
            const t0 = Date.now();
            experiments.push(await measure(build, exp));
            console.log(`${exp.id.padEnd(40)} ${((Date.now() - t0) / 1000).toFixed(1)} s`);
        }
        const base = experiments[0];
        const T = base.targets;
        const overlaps = [
            ['scenario:f-main-thread', 'alphaSynth.worker'],
            ['alphaSynth.worklet', 'alphaSynth.worker'],
            ['alphaSynth.worklet', 'scenario:f-main-thread']
        ].map(([a, b]) => {
            const o = overlap(T[a], T[b]);
            return { a, b, ...o, gzShare: gzShare(T[b], o.bytes) };
        });
        const used = new Set(
            ['alphaSynth.worker', 'scenario:f-main-thread', 'scenario:a-engine-only'].flatMap(n =>
                Object.keys(T[n].modules)
            )
        );
        const fullSurfaceOnly = Object.entries(T['scenario:h-full-surface'].modules).filter(([m]) => !used.has(m));
        const floorDb = FloorDb.analyse();
        const evalTime = {
            'a-engine-only baseline': evalMs(T['scenario:a-engine-only'].minText, 'core-baseline'),
            'a-engine-only floordb-computed': evalMs(
                (
                    await esbuildOne(
                        join(EXP_ROOT, 'floordb-computed'),
                        join(EXP_ROOT, 'floordb-computed/scenarios/a-engine-only.ts'),
                        true
                    )
                ).text,
                'core-floordb'
            )
        };
        const data = {
            commit,
            tools: { esbuild: esbuild.version, vite: viteVersion, node: process.version },
            experiments: experiments.map(e => ({
                ...e,
                targets: Object.fromEntries(
                    Object.entries(e.targets).map(([k, v]) => [
                        k,
                        { esbuildMin: v.esbuildMin, esbuildGz: v.esbuildGz, viteMin: v.viteMin, viteGz: v.viteGz }
                    ])
                )
            })),
            baselineModules: Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v.modules])),
            overlaps,
            fullSurfaceOnly: {
                bytes: fullSurfaceOnly.reduce((a, [, b]) => a + b, 0),
                list: fullSurfaceOnly.map(([m]) => m).sort()
            },
            floorDb,
            evalTime,
            testing: transpiledTestingBytes(),
            enums: enumCensus(),
            enumObjects: Object.fromEntries(
                Object.entries(T).map(([k, v]) => [
                    k,
                    { esbuild: enumObjects(v.minText), vite: v.viteText === undefined ? null : enumObjects(v.viteText) }
                ])
            ),
            minify: await minifyComparison(base)
        };
        writeFileSync(join(EVIDENCE, 'experiments.json'), `${JSON.stringify(data, null, 2)}\n`);
        const md = renderMarkdown(data);
        writeFileSync(join(EVIDENCE, 'experiments.md'), md);
        console.log(md);
    } finally {
        if (!KEEP) {
            rmSync(EXP_ROOT, { recursive: true, force: true });
        }
    }
}

await main();

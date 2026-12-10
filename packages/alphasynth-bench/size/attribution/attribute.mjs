#!/usr/bin/env node
// Per-module / per-folder size attribution for alphasynth bundles (WP D2).
// Writes attribution.md, attribution.json, the bundles, sourcemaps and treemaps to packages/alphasynth-bench/out/size/ (gitignored).
// Usage: node packages/alphasynth-bench/size/attribution/attribute.mjs [--no-treemap]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { decode } from '@jridgewell/sourcemap-codec';
import * as esbuild from 'esbuild';
import {
    isArrayLiteralExpression,
    isNoSubstitutionTemplateLiteral,
    isPropertyDeclaration,
    isSourceFile,
    isStringLiteral,
    isVariableDeclaration
} from 'typescript/ast';
import { API } from 'typescript/sync';

const HERE = dirname(fileURLToPath(import.meta.url));
const BENCH = resolve(HERE, '../..');
const REPO = resolve(BENCH, '../..');
const SRC = join(REPO, 'packages/alphasynth/src');
const OUT = join(BENCH, 'out/size');
const D1_SCENARIOS = join(BENCH, 'size/scenarios');
const requireFromBench = createRequire(join(BENCH, 'package.json'));
const noTreemap = process.argv.includes('--no-treemap');

const TARGETS = [
    { name: 'full-surface', file: join(D1_SCENARIOS, 'h-full-surface.ts'), label: 'scenario h: full surface' },
    { name: 'a-engine-only', file: join(D1_SCENARIOS, 'a-engine-only.ts'), label: 'scenario a: engine-only' },
    { name: 'b-full-player', file: join(D1_SCENARIOS, 'b-full-player.ts'), label: 'scenario b: full player' },
    { name: 'd-sf2-only', file: join(D1_SCENARIOS, 'd-sf2-only.ts'), label: 'scenario d: SF2-only' },
    { name: 'worker', file: join(SRC, 'alphaSynth.worker.ts'), label: 'alphaSynth.worker entry' },
    { name: 'worklet', file: join(SRC, 'alphaSynth.worklet.ts'), label: 'alphaSynth.worklet entry' },
    {
        name: 'm-main-thread-umbrella',
        file: join(HERE, 'scenarios/m-main-thread-umbrella.ts'),
        label: 'web main thread (SynthPlayer + AudioEngine)'
    },
    {
        name: 'm-main-thread-deep',
        file: join(HERE, 'scenarios/m-main-thread-deep.ts'),
        label: 'web main thread (SynthPlayer + AudioEngine, deep imports)'
    }
];
const REPORT_TARGETS = ['full-surface', 'a-engine-only', 'b-full-player', 'd-sf2-only'];
const TREEMAP_TARGETS = [
    { name: 'full-surface', file: join(D1_SCENARIOS, 'h-full-surface.ts') },
    { name: 'a-engine-only', file: join(D1_SCENARIOS, 'a-engine-only.ts') }
];
// A web deployment ships three bundles; modules present in more than one are downloaded twice.
const DEPLOYMENTS = [
    { name: 'web, main-thread consumer', bundles: ['m-main-thread-umbrella', 'worker', 'worklet'] },
    { name: 'web, deep main-thread imports', bundles: ['m-main-thread-deep', 'worker', 'worklet'] }
];

/** Folder buckets requested by the card; first match wins. `player/*` is split by role. */
const FOLDERS = [
    ['core/synthesis', /^core\/synthesis\//],
    ['core/soundfont', /^core\/soundfont\//],
    ['core/audio/ogg', /^core\/audio\/ogg\//],
    ['core/audio (wav, decode request)', /^core\/audio\//],
    ['core/effects', /^core\/effects\//],
    ['core/metronome', /^core\/metronome\//],
    ['core/testing', /^core\/testing\//],
    ['core/core (math, types, helpers)', /^core\/core\//],
    ['core/bank + playback + constants', /^core\//],
    ['player/worker (SynthWorkerHandler, protocol)', /^player\/SynthWorker/],
    [
        'player/sequencer + MIDI',
        /^player\/(MidiSequencer|MidiParser|MidiTypes|MidiEventType|MidiEventTypeCode|TickSampleConverter|SyncPointMath|BackingTrackSyncPoint|GmProgramNames)\.ts$/
    ],
    ['player/export (AudioExporter*, WavExporter)', /^player\/(AudioExport|WavExporter)/],
    ['webaudio/transport', /^webaudio\/(PortAudio|WebTransport|SynthProcessor|SynthWorkerHost)/],
    ['player/main-thread API (SynthPlayer, events)', /^player\//],
    ['webaudio', /^webaudio\//],
    ['entry glue (alphaSynth.*.ts)', /^alphaSynth\./],
    ['(esbuild runtime / unmapped)', /^\(unmapped\)$/],
    ['(entry export list)', /^\(entry export list\)$/],
    ['other', /.*/]
];

/** Hand-written "why is it big" notes for the top modules of the full-surface scenario (verified against source, see DETAILS). */
const WHY = {
    'player/SynthWorkerHandler.ts':
        'long class body: 35-case `handleMessage` switch (~230 lines) plus render loop, song switch, seek, playback-mode and external-sync orchestration (~25 methods of 15–145 lines); ~1.8 KB `alphasynth.*` command strings',
    'core/synthesis/Synthesizer.ts':
        'wide API: ~40 ISynthesizer methods (note/CC/RPN, GM/GS reset, master tune/volume ramp, mix/mute/solo/transpose, port reconfiguration, metronome/count-in) plus the `synthesize` render loop',
    'player/SynthPlayer.ts':
        'wide API: ~40 public methods, each a `postMessage` command wrapper, plus a ~110-line response `_handleMessage` switch; ~1.3 KB command strings',
    'player/MidiSequencer.ts':
        'many concerns in one class: tempo map, seek with channel-state replay, backing-track sync-point time mapping, event merge and metronome-click generation',
    'core/synthesis/Voice.ts':
        'two long methods: `noteOn` (~190 lines incl. SF2 key-scaling) and `updateParameters` (~350 lines, every SF2 §8.1.3 generator → DSP parameter conversion)',
    'core/audio/ogg/mdct/vorbis-mdct.ts':
        'algorithm body: hand-unrolled IMDCT butterflies (`_calcReverse` ~220 lines, step-3 loops)',
    'core/audio/ogg/VorbisLookupTables.ts':
        'literal table: `floorDb` = 256 float literals (5 240 B), reproducible bit-exactly from its documented formula (SIZE-200)',
    'core/audio/ogg/VorbisDecoder.ts':
        '`decode` is one ~250-line packet loop (floor, residue, inverse coupling, overlap-add) + ~110-line setup-header parser; 11 throw sites with messages',
    'core/soundfont/Sf2RegionResolver.ts':
        '`resolve` is one ~440-line static method (preset/instrument zone merge, SF2 §9.4) plus module-level default generator/modulator builders',
    'player/MidiParser.ts':
        '`_parseTrack` is a ~260-line SMF event switch; bundled only when a consumer imports `MidiParser` (absent from scenarios a/b/d)',
    'core/audio/ogg/VorbisCodebook.ts': 'algorithm body: Huffman tree build and lookup1/lookup2 VQ unpacking',
    'player/AudioExporterCore.ts': 'long class body: offline render loop and WAV/PCM chunk handling'
};

function relSrc(abs) {
    return abs.startsWith(SRC) ? relative(SRC, abs).replaceAll('\\', '/') : relative(REPO, abs).replaceAll('\\', '/');
}

function folderOf(path) {
    for (const [name, re] of FOLDERS) {
        if (re.test(path)) {
            return name;
        }
    }
    return 'other';
}

function gz(text) {
    return gzipSync(Buffer.from(text, 'utf8'), { level: 9 }).length;
}

async function bundle(target, plugins = [], tag = '') {
    const outfile = join(OUT, 'attribution', `${target.name}${tag}.min.mjs`);
    const result = await esbuild.build({
        entryPoints: [target.file],
        absWorkingDir: BENCH,
        bundle: true,
        minify: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        metafile: true,
        sourcemap: 'external',
        write: false,
        outfile,
        logLevel: 'silent',
        legalComments: 'none',
        plugins
    });
    mkdirSync(dirname(outfile), { recursive: true });
    let code = '';
    let map = null;
    for (const f of result.outputFiles) {
        writeFileSync(f.path, f.text);
        if (f.path.endsWith('.map')) {
            map = JSON.parse(f.text);
        } else {
            code = f.text;
        }
    }
    writeFileSync(join(OUT, 'attribution', `${target.name}${tag}.meta.json`), JSON.stringify(result.metafile));
    return { code, map, metafile: result.metafile, outfile };
}

/**
 * Splits the minified bundle into per-source spans using the sourcemap: each mapping segment owns the
 * generated text up to the next segment on the same line; segments without a source are "(unmapped)".
 */
function sliceBySource(code, map, outfile) {
    const sources = map.sources.map(s => relSrc(resolve(dirname(outfile), s)));
    const lines = code.split('\n');
    const decoded = decode(map.mappings);
    const spans = new Map();
    const order = [];
    const push = (key, text) => {
        if (!spans.has(key)) {
            spans.set(key, []);
        }
        spans.get(key).push(text);
        order.push([key, text]);
    };
    for (let li = 0; li < lines.length; li++) {
        const full = lines[li];
        const nl = li + 1 < lines.length ? '\n' : '';
        // The trailing `export{a as B,...}` list is entry glue; the sourcemap would otherwise credit it to the last module.
        const exp = /export\{[^{}]*\};?\s*$/.exec(full);
        const line = exp ? full.slice(0, exp.index) : full;
        const segs = (decoded[li] ?? []).filter(s => s[0] < line.length);
        if (segs.length === 0) {
            push('(unmapped)', line + (exp ? '' : nl));
        } else {
            if (segs[0][0] > 0) {
                push('(unmapped)', line.slice(0, segs[0][0]));
            }
            for (let si = 0; si < segs.length; si++) {
                const s = segs[si];
                const end = si + 1 < segs.length ? segs[si + 1][0] : line.length;
                const key = s.length > 1 ? sources[s[1]] : '(unmapped)';
                push(key, line.slice(s[0], end) + (si + 1 === segs.length && !exp ? nl : ''));
            }
        }
        if (exp) {
            push('(entry export list)', exp[0] + nl);
        }
    }
    return { spans, order };
}

/** Bytes of string/template literals and of numeric array literals inside a minified slice (heuristic). */
function literalStats(text) {
    let strings = 0;
    for (const m of text.matchAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g)) {
        strings += Buffer.byteLength(m[0]);
    }
    let numArrays = 0;
    for (const m of text.matchAll(/\[(?:-?[\d.]+(?:e[+-]?\d+)?,){7,}-?[\d.]+(?:e[+-]?\d+)?\]/g)) {
        numArrays += m[0].length;
    }
    return { stringLiteralBytes: strings, numericArrayBytes: numArrays };
}

function attribute(target, built) {
    const { code, map, metafile, outfile } = built;
    const { spans, order } = sliceBySource(code, map, outfile);
    const totalGzip = gz(code);
    const totalBytes = Buffer.byteLength(code);
    const outInputs = Object.values(metafile.outputs).find(o => o.entryPoint)?.inputs ?? {};
    const metaBytes = new Map(Object.entries(outInputs).map(([p, v]) => [relSrc(resolve(BENCH, p)), v.bytesInOutput]));
    const keys = new Set([...spans.keys(), ...[...metaBytes.entries()].filter(([, b]) => b > 0).map(([k]) => k)]);
    const modules = [];
    for (const key of keys) {
        const text = (spans.get(key) ?? []).join('');
        const leaveOut = order
            .filter(([k]) => k !== key)
            .map(([, t]) => t)
            .join('');
        modules.push({
            path: key,
            folder: folderOf(key),
            metaBytes: metaBytes.get(key) ?? 0,
            mappedBytes: Buffer.byteLength(text),
            isoGzip: text.length > 0 ? gz(text) : 0,
            marginalGzip: totalGzip - gz(leaveOut),
            ...literalStats(text)
        });
    }
    const isoSum = modules.reduce((a, m) => a + m.isoGzip, 0);
    for (const m of modules) {
        m.shareGzip = Math.round((m.isoGzip / isoSum) * totalGzip);
    }
    modules.sort((a, b) => b.mappedBytes - a.mappedBytes);

    const folderMap = new Map();
    for (const m of modules) {
        const f = folderMap.get(m.folder) ?? {
            folder: m.folder,
            modules: 0,
            metaBytes: 0,
            mappedBytes: 0,
            shareGzip: 0
        };
        f.modules++;
        f.metaBytes += m.metaBytes;
        f.mappedBytes += m.mappedBytes;
        f.shareGzip += m.shareGzip;
        folderMap.set(m.folder, f);
    }
    const folders = [...folderMap.values()];
    for (const f of folders) {
        const members = new Set(modules.filter(m => m.folder === f.folder).map(m => m.path));
        const own = order.filter(([k]) => members.has(k)).map(([, t]) => t);
        const rest = order.filter(([k]) => !members.has(k)).map(([, t]) => t);
        f.isoGzip = gz(own.join(''));
        f.marginalGzip = totalGzip - gz(rest.join(''));
    }
    folders.sort((a, b) => b.mappedBytes - a.mappedBytes);
    return {
        name: target.name,
        label: target.label,
        file: relative(REPO, target.file),
        totalBytes,
        totalGzip,
        metaBytesSum: modules.reduce((a, m) => a + m.metaBytes, 0),
        mappedBytesSum: modules.reduce((a, m) => a + m.mappedBytes, 0),
        modules,
        folders
    };
}

/** Large literal tables and strings in packages/alphasynth/src, measured as minified `x=<literal>` bytes. */
async function literalTables() {
    const files = [];
    const walk = dir => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
            const p = join(dir, e.name);
            if (e.isDirectory()) {
                walk(p);
            } else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) {
                files.push(p);
            }
        }
    };
    walk(SRC);
    const found = [];
    const api = new API({ cwd: REPO });
    try {
        for (const file of files) {
            using retained = api.createSourceFile(file, readFileSync(file, 'utf8'));
            const sf = retained.sourceFile;
            const visit = node => {
                const isArray = isArrayLiteralExpression(node) && node.elements.length >= 16;
                const isString =
                    (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node)) && node.text.length >= 200;
                if (isArray || isString) {
                    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
                    let owner = node.parent;
                    while (
                        owner &&
                        !isPropertyDeclaration(owner) &&
                        !isVariableDeclaration(owner) &&
                        !isSourceFile(owner)
                    ) {
                        owner = owner.parent;
                    }
                    const ownerName = owner && !isSourceFile(owner) && owner.name ? owner.name.getText() : '(inline)';
                    found.push({
                        file: relSrc(file),
                        line,
                        owner: ownerName,
                        kind: isArray ? 'array' : 'string',
                        elements: isArray ? node.elements.length : node.text.length,
                        sourceText: node.getText()
                    });
                    return;
                }
                node.forEachChild(visit);
            };
            visit(sf);
        }
    } finally {
        api.close();
    }
    for (const t of found) {
        const r = await esbuild.transform(`x=${t.sourceText};`, { minify: true, loader: 'ts' });
        const body = r.code.replace(/^x=/, '').replace(/;\s*$/, '');
        t.minBytes = Buffer.byteLength(body);
        t.minGzip = gz(body);
        t.sourceText = undefined;
    }
    return found.sort((a, b) => b.minBytes - a.minBytes);
}

const FLOOR_DB_FILE = join(SRC, 'core/audio/ogg/VorbisLookupTables.ts');
const FLOOR_DB_COMPUTED =
    '(() => { const t = new Float32Array(256); const k = -Math.log(1.0649863e-7) / 255; for (let i = 0; i < 256; i++) { t[i] = Math.exp((i - 255) * k); } return t; })()';

function floorDbLiteral(text) {
    const start = text.indexOf('new Float32Array([', text.indexOf('static readonly floorDb'));
    const end = text.indexOf('])', start) + 2;
    const values = text
        .slice(start + 18, end - 2)
        .split(',')
        .map(v => v.trim())
        .filter(v => v.length > 0)
        .map(Number);
    return { start, end, values };
}

/** What-if probe: VorbisLookupTables.floorDb computed from its documented formula instead of a 256-float literal. */
const floorDbComputedPlugin = {
    name: 'floor-db-computed',
    setup(build) {
        build.onLoad({ filter: /VorbisLookupTables\.ts$/ }, args => {
            const text = readFileSync(args.path, 'utf8');
            const lit = floorDbLiteral(text);
            return { contents: text.slice(0, lit.start) + FLOOR_DB_COMPUTED + text.slice(lit.end), loader: 'ts' };
        });
    }
};

/** Same predicate as D1 measure.mjs: every src module side-effect free except the worker/worklet entries. */
const SIDE_EFFECT_ENTRIES = [join(SRC, 'alphaSynth.worker.ts'), join(SRC, 'alphaSynth.worklet.ts')];
const isPureSrc = id => id.startsWith(SRC) && !SIDE_EFFECT_ENTRIES.includes(id);
const sideEffectsFalsePlugin = {
    name: 'side-effects-false',
    setup(build) {
        build.onResolve({ filter: /^@coderline\/alphasynth/ }, async args => {
            if (args.pluginData?.skip) {
                return undefined;
            }
            const r = await build.resolve(args.path, {
                kind: args.kind,
                importer: args.importer,
                resolveDir: args.resolveDir,
                pluginData: { skip: true }
            });
            return r.errors.length > 0 ? { errors: r.errors } : { path: r.path, sideEffects: !isPureSrc(r.path) };
        });
    }
};

async function floorDbProbe() {
    const lit = floorDbLiteral(readFileSync(FLOOR_DB_FILE, 'utf8'));
    const k = -Math.log(1.0649863e-7) / 255;
    let mismatches = 0;
    for (let i = 0; i < lit.values.length; i++) {
        if (Math.fround(lit.values[i]) !== Math.fround(Math.exp((i - 255) * k))) {
            mismatches++;
        }
    }
    const rows = [];
    for (const name of ['full-surface', 'a-engine-only', 'd-sf2-only', 'worker']) {
        const t = TARGETS.find(x => x.name === name);
        const base = await bundle(t, [], '.probe-base');
        const comp = await bundle(t, [floorDbComputedPlugin], '.probe-floordb');
        rows.push({
            target: name,
            baseBytes: Buffer.byteLength(base.code),
            baseGzip: gz(base.code),
            computedBytes: Buffer.byteLength(comp.code),
            computedGzip: gz(comp.code)
        });
    }
    return { entries: lit.values.length, float32Mismatches: mismatches, formula: FLOOR_DB_COMPUTED, rows };
}

async function viteMin(build, file, noSideEffects) {
    const res = await build({
        configFile: false,
        envFile: false,
        root: HERE,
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
                output: { format: 'es', entryFileNames: 'out.mjs', inlineDynamicImports: true },
                ...(noSideEffects ? { treeshake: { moduleSideEffects: id => !isPureSrc(id) } } : {})
            }
        }
    });
    const chunks = (Array.isArray(res) ? res : [res]).flatMap(r => r.output).filter(o => o.type === 'chunk');
    const code = chunks.map(o => o.code).join('\n');
    const modules = chunks.flatMap(o =>
        Object.entries(o.modules)
            .filter(([, m]) => m.renderedLength > 0)
            .map(([id]) => relSrc(id))
    );
    return {
        bytes: Buffer.byteLength(code),
        gzip: gz(code),
        modules: modules.length,
        hasSynthWorkerHandler: modules.includes('player/SynthWorkerHandler.ts'),
        hasSynthesizer: modules.includes('core/synthesis/Synthesizer.ts'),
        moduleList: modules.sort()
    };
}

/** Main-thread bundle cost with side-effect metadata (esbuild) and under vite/rollup, for the duplication finding. */
async function mainThreadProbe() {
    const { build } = await import(requireFromBench.resolve('vite'));
    const rows = [];
    for (const name of ['m-main-thread-umbrella', 'm-main-thread-deep', 'worker']) {
        const t = TARGETS.find(x => x.name === name);
        const se = await bundle(t, [sideEffectsFalsePlugin], '.probe-sideeffects');
        rows.push({
            target: name,
            esbuildSideEffectsFalse: { bytes: Buffer.byteLength(se.code), gzip: gz(se.code) },
            vite: await viteMin(build, t.file, false),
            viteModuleSideEffectsFalse: await viteMin(build, t.file, true)
        });
    }
    return rows;
}

function duplicates(results) {
    const byName = new Map(results.map(r => [r.name, r]));
    return DEPLOYMENTS.map(d => {
        const counts = new Map();
        for (const b of d.bundles) {
            for (const m of byName.get(b).modules) {
                if (m.path.startsWith('(') || m.mappedBytes === 0) {
                    continue;
                }
                const c = counts.get(m.path) ?? {
                    path: m.path,
                    bundles: [],
                    mappedBytes: m.mappedBytes,
                    shareGzip: m.shareGzip
                };
                c.bundles.push(b);
                counts.set(m.path, c);
            }
        }
        const shared = [...counts.values()]
            .filter(c => c.bundles.length > 1)
            .sort((a, b) => b.mappedBytes - a.mappedBytes);
        const total = d.bundles.reduce(
            (a, b) => ({ bytes: a.bytes + byName.get(b).totalBytes, gzip: a.gzip + byName.get(b).totalGzip }),
            { bytes: 0, gzip: 0 }
        );
        return {
            name: d.name,
            bundles: d.bundles.map(b => ({ name: b, bytes: byName.get(b).totalBytes, gzip: byName.get(b).totalGzip })),
            total,
            sharedModules: shared,
            duplicatedBytes: shared.reduce((a, c) => a + c.mappedBytes * (c.bundles.length - 1), 0),
            duplicatedGzipShare: shared.reduce((a, c) => a + c.shareGzip * (c.bundles.length - 1), 0)
        };
    });
}

async function treemaps() {
    const { build } = await import(requireFromBench.resolve('vite'));
    const { visualizer } = await import('rollup-plugin-visualizer');
    const files = [];
    for (const t of TREEMAP_TARGETS) {
        const filename = join(OUT, `treemap-${t.name}.html`);
        await build({
            configFile: false,
            envFile: false,
            root: HERE,
            publicDir: false,
            logLevel: 'silent',
            plugins: [
                visualizer({
                    filename,
                    template: 'treemap',
                    title: `alphasynth ${t.name} (minified, sourcemap-attributed)`,
                    sourcemap: true,
                    projectRoot: SRC
                })
            ],
            build: {
                target: 'es2022',
                minify: 'esbuild',
                sourcemap: true,
                modulePreload: false,
                write: false,
                reportCompressedSize: false,
                emptyOutDir: false,
                rollupOptions: {
                    input: t.file,
                    preserveEntrySignatures: 'strict',
                    output: { format: 'es', entryFileNames: 'out.mjs', inlineDynamicImports: true }
                }
            }
        });
        files.push(relative(REPO, filename));
    }
    return files;
}

function kb(n) {
    return (n / 1024).toFixed(1);
}

function renderMarkdown(data) {
    const L = [];
    const byName = new Map(data.targets.map(t => [t.name, t]));
    L.push('# alphasynth size attribution');
    L.push('');
    L.push(
        `Generated by \`node packages/alphasynth-bench/size/attribution/attribute.mjs\` at alphasynth \`${data.commit}\`; esbuild ${data.esbuild} (bundle + minify, ES2022, ESM, browser). The method is implemented in \`packages/alphasynth-bench/size/attribution/attribute.mjs\`.`
    );
    L.push('');
    L.push(
        "Columns: **min B** = esbuild metafile `bytesInOutput`; **gz share B** = gzip-9 of the module's sourcemap-attributed minified spans in isolation, scaled so all modules sum to the bundle gzip; **marginal gz B** = bundle gzip minus gzip of the bundle with that module's spans removed (what deleting it would save, ignoring cross-module identifiers). KiB = 1024 B."
    );
    L.push('');
    L.push('## Totals');
    L.push('');
    L.push('| Target | Modules | min KiB | gz KiB | sum bytesInOutput KiB | sourcemap-mapped KiB |');
    L.push('|---|---:|---:|---:|---:|---:|');
    for (const t of data.targets) {
        L.push(
            `| ${t.label} | ${t.modules.filter(m => !m.path.startsWith('(')).length} | ${kb(t.totalBytes)} | ${kb(t.totalGzip)} | ${kb(t.metaBytesSum)} | ${kb(t.mappedBytesSum)} |`
        );
    }
    L.push('');
    L.push('## By folder');
    L.push('');
    for (const name of REPORT_TARGETS) {
        const t = byName.get(name);
        L.push(`### ${t.label} — ${kb(t.totalBytes)} KiB min / ${kb(t.totalGzip)} KiB gz`);
        L.push('');
        L.push('| Folder | Modules | min B | % min | gz share B | % gz | isolated gz B | marginal gz B |');
        L.push('|---|---:|---:|---:|---:|---:|---:|---:|');
        for (const f of t.folders) {
            L.push(
                `| ${f.folder} | ${f.modules} | ${f.metaBytes || f.mappedBytes} | ${((100 * f.mappedBytes) / t.totalBytes).toFixed(1)} | ${f.shareGzip} | ${((100 * f.shareGzip) / t.totalGzip).toFixed(1)} | ${f.isoGzip} | ${f.marginalGzip} |`
            );
        }
        L.push('');
    }
    L.push('## Top 30 modules (full surface)');
    L.push('');
    L.push(
        '| # | Module | min B | gz share B | marginal gz B | string-literal B | numeric-array B | in a / b / d | Why big (top 10) |'
    );
    L.push('|---:|---|---:|---:|---:|---:|---:|:---:|---|');
    const full = byName.get('full-surface');
    const presence = (t, p) => (byName.get(t).modules.some(m => m.path === p && m.mappedBytes > 0) ? 'y' : '-');
    full.modules
        .filter(m => !m.path.startsWith('('))
        .sort((a, b) => b.metaBytes - a.metaBytes)
        .slice(0, 30)
        .forEach((m, i) => {
            L.push(
                `| ${i + 1} | ${m.path} | ${m.metaBytes} | ${m.shareGzip} | ${m.marginalGzip} | ${m.stringLiteralBytes} | ${m.numericArrayBytes} | ${presence('a-engine-only', m.path)} / ${presence('b-full-player', m.path)} / ${presence('d-sf2-only', m.path)} | ${i < 10 ? (WHY[m.path] ?? '') : ''} |`
            );
        });
    L.push('');
    L.push('## Top 15 modules per scenario (a, b, d)');
    L.push('');
    for (const name of REPORT_TARGETS.slice(1)) {
        const t = byName.get(name);
        L.push(
            `- **${t.label}**: ${t.modules
                .filter(m => !m.path.startsWith('('))
                .sort((a, b) => b.metaBytes - a.metaBytes)
                .slice(0, 15)
                .map(m => `${m.path.replace(/\.ts$/, '')} ${m.metaBytes}/${m.shareGzip}`)
                .join(', ')} (min B / gz share B)`
        );
    }
    L.push('');
    L.push('## Large literal tables and strings in src (≥16 array elements or ≥200-char strings)');
    L.push('');
    L.push('| Location | Owner | Kind | Elements/chars | min B | gz B (isolated) | in h / a / d |');
    L.push('|---|---|---|---:|---:|---:|:---:|');
    for (const t of data.literalTables) {
        L.push(
            `| ${t.file}:${t.line} | ${t.owner} | ${t.kind} | ${t.elements} | ${t.minBytes} | ${t.minGzip} | ${presence('full-surface', t.file)} / ${presence('a-engine-only', t.file)} / ${presence('d-sf2-only', t.file)} |`
        );
    }
    L.push('');
    L.push('## Duplicated modules across a web deployment (main thread + worker + worklet bundles)');
    L.push('');
    L.push(
        '| Deployment | Bundles (min KiB / gz KiB) | Total gz KiB | Shared modules | Duplicated min KiB | Duplicated gz share KiB |'
    );
    L.push('|---|---|---:|---:|---:|---:|');
    for (const d of data.duplicates) {
        L.push(
            `| ${d.name} | ${d.bundles.map(b => `${b.name} ${kb(b.bytes)}/${kb(b.gzip)}`).join('; ')} | ${kb(d.total.gzip)} | ${d.sharedModules.length} | ${kb(d.duplicatedBytes)} | ${kb(d.duplicatedGzipShare)} |`
        );
    }
    L.push('');
    for (const d of data.duplicates) {
        L.push(
            `- **${d.name}** shared: ${
                d.sharedModules
                    .slice(0, 12)
                    .map(c => `${c.path.replace(/\.ts$/, '')} ${c.mappedBytes} B ×${c.bundles.length}`)
                    .join(', ') || 'none'
            }${d.sharedModules.length > 12 ? `, … (${d.sharedModules.length - 12} more)` : ''}`
        );
    }
    L.push('');
    L.push('### Main-thread bundle probe (side-effect metadata / rollup)');
    L.push('');
    L.push(
        '| Bundle | esbuild min gz B | esbuild + sideEffects:false gz B | vite min gz B | vite + moduleSideEffects:false gz B | vite keeps Synthesizer / SynthWorkerHandler |'
    );
    L.push('|---|---:|---:|---:|---:|:---:|');
    for (const r of data.mainThreadProbe) {
        L.push(
            `| ${r.target} | ${byName.get(r.target).totalGzip} | ${r.esbuildSideEffectsFalse.gzip} | ${r.vite.gzip} | ${r.viteModuleSideEffectsFalse.gzip} | ${r.vite.hasSynthesizer ? 'y' : '-'} / ${r.vite.hasSynthWorkerHandler ? 'y' : '-'} |`
        );
    }
    const um = data.mainThreadProbe.find(r => r.target === 'm-main-thread-umbrella');
    const dp = data.mainThreadProbe.find(r => r.target === 'm-main-thread-deep');
    const extra = um.vite.moduleList.filter(m => !dp.vite.moduleList.includes(m));
    L.push('');
    L.push(`vite modules kept only by m-main-thread-umbrella: ${extra.join(', ') || 'none'}`);
    L.push('');
    L.push('## What-if: `VorbisLookupTables.floorDb` computed from its formula');
    L.push('');
    const fp = data.floorDbProbe;
    L.push(
        `Literal: ${fp.entries} entries; \`Math.fround(exp((i − 255)·k))\`, k = −ln(1.0649863e-7)/255, differs from the literal in ${fp.float32Mismatches} of ${fp.entries} float32 values. Probe = esbuild onLoad rewrite of the literal to \`${fp.formula}\` (production source untouched).`
    );
    L.push('');
    L.push('| Target | min B | min B computed | Δ min B | gz B | gz B computed | Δ gz B |');
    L.push('|---|---:|---:|---:|---:|---:|---:|');
    for (const r of fp.rows) {
        L.push(
            `| ${r.target} | ${r.baseBytes} | ${r.computedBytes} | ${r.computedBytes - r.baseBytes} | ${r.baseGzip} | ${r.computedGzip} | ${r.computedGzip - r.baseGzip} |`
        );
    }
    L.push('');
    L.push('## Engine-only (a) content check');
    L.push('');
    for (const line of data.engineOnlyCheck) {
        L.push(`- ${line}`);
    }
    L.push('');
    L.push('## Treemaps');
    L.push('');
    L.push(
        data.treemaps.length > 0
            ? `rollup-plugin-visualizer (vite app-mode build, minify esbuild, sourcemap-attributed sizes): ${data.treemaps.map(f => `\`${f}\``).join(', ')} (gitignored; regenerate with the command above).`
            : 'skipped (--no-treemap).'
    );
    L.push('');
    return L.join('\n');
}

function engineOnlyCheck(a) {
    const has = re => a.modules.filter(m => re.test(m.path) && m.mappedBytes > 0);
    const sum = list => list.reduce((s, m) => s + m.metaBytes, 0);
    const sumGz = list => list.reduce((s, m) => s + m.shareGzip, 0);
    const lines = [];
    const testing = has(/^core\/testing\//);
    lines.push(`core/testing (SfSpecTestRunner): ${testing.length === 0 ? 'absent' : `${sum(testing)} B present`}`);
    const web = has(/^webaudio\//);
    lines.push(`webaudio: ${web.length === 0 ? 'absent' : `${sum(web)} B present`}`);
    const player = has(/^player\//);
    lines.push(`player/*: ${player.length === 0 ? 'absent' : player.map(m => m.path).join(', ')}`);
    const metro = has(/^core\/metronome\//);
    lines.push(
        `core/metronome: ${sum(metro)} B min / ${sumGz(metro)} B gz share (${metro.map(m => m.path.replace(/^core\/metronome\//, '')).join(', ')}); constructed unconditionally by Synthesizer — alphaTab uses it (E1: metronome is generated internally), so needed`
    );
    const effects = has(/^core\/effects\//);
    lines.push(`core/effects: ${sum(effects)} B min / ${sumGz(effects)} B gz share (reverb, chorus, delay, chain)`);
    const ogg = has(/^core\/audio\/ogg\//);
    lines.push(`core/audio/ogg (SF3 Vorbis): ${sum(ogg)} B min / ${sumGz(ogg)} B gz share — needed only for SF3 banks`);
    return lines;
}

async function main() {
    mkdirSync(join(OUT, 'attribution'), { recursive: true });
    const commit = execFileSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD']).toString().trim();
    const results = [];
    for (const t of TARGETS) {
        const r = attribute(t, await bundle(t));
        results.push(r);
        console.log(
            `${t.name.padEnd(24)} min ${kb(r.totalBytes)} KiB gz ${kb(r.totalGzip)} KiB; mapped ${r.mappedBytesSum} / metafile ${r.metaBytesSum} B`
        );
    }
    const data = {
        commit,
        esbuild: esbuild.version,
        targets: results,
        literalTables: await literalTables(),
        duplicates: duplicates(results),
        engineOnlyCheck: engineOnlyCheck(results.find(r => r.name === 'a-engine-only')),
        floorDbProbe: await floorDbProbe(),
        mainThreadProbe: await mainThreadProbe(),
        treemaps: noTreemap ? [] : await treemaps()
    };
    writeFileSync(join(OUT, 'attribution.json'), `${JSON.stringify(data, null, 2)}\n`);
    writeFileSync(join(OUT, 'attribution.md'), renderMarkdown(data));
    console.log(
        `wrote ${relative(REPO, join(OUT, 'attribution.md'))}, attribution.json; treemaps: ${data.treemaps.join(', ') || 'none'}`
    );
}

await main();

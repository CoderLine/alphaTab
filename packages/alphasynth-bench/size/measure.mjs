#!/usr/bin/env node
// Bundle-size measurement for every alphasynth entry and consumer scenario (WP D1).
// Writes docs/audit/size/sizes.json + sizes.md; bundles and metafiles go to out/size/ (gitignored).
// Usage: node packages/alphasynth-bench/size/measure.mjs [--no-alphatab]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync, constants as zc } from 'node:zlib';
import * as esbuild from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const BENCH = resolve(HERE, '..');
const REPO = resolve(BENCH, '../..');
const SRC = join(REPO, 'packages/alphasynth/src');
const DIST = join(REPO, 'packages/alphasynth/dist');
const OUT = join(REPO, 'out/size');
const DOCS = join(REPO, 'docs/audit/size');
const ALPHATAB = join(REPO, 'packages/alphatab');
const requireFromBench = createRequire(join(BENCH, 'package.json'));

const ENTRIES = [
    { name: 'alphaSynth.main', file: join(SRC, 'alphaSynth.main.ts'), kind: 'entry' },
    { name: 'alphaSynth.core', file: join(SRC, 'alphaSynth.core.ts'), kind: 'entry' },
    { name: 'alphaSynth.worker', file: join(SRC, 'alphaSynth.worker.ts'), kind: 'entry' },
    { name: 'alphaSynth.worker.sf2', file: join(SRC, 'alphaSynth.worker.sf2.ts'), kind: 'entry' },
    { name: 'alphaSynth.worklet', file: join(SRC, 'alphaSynth.worklet.ts'), kind: 'entry' }
];
const SCENARIOS = readdirSync(join(HERE, 'scenarios'))
    .filter(f => f.endsWith('.ts'))
    .sort()
    .map(f => ({ name: `scenario:${f.replace(/\.ts$/, '')}`, file: join(HERE, 'scenarios', f), kind: 'scenario' }));

// Module groups that must NOT appear in a scenario's bundle (checked against the esbuild metafile).
const FORBIDDEN = {
    'alphaSynth.worker.sf2': [/^core\/audio\/ogg\//],
    'scenario:a-engine-only': [/^player\/(?!MidiTypes)/, /^webaudio\//, /^core\/testing\//],
    'scenario:a-engine-only-deep': [/^player\/(?!MidiTypes)/, /^webaudio\//, /^core\/testing\//],
    'scenario:d-sf2-only': [/^core\/audio\/ogg\//, /^player\//, /^webaudio\//, /^core\/testing\//],
    'scenario:c-worklet': [
        /^core\//,
        /^player\//,
        /^webaudio\/(?!SynthProcessor|PortAudioConsumer|WebTransportProtocol|worklet-globals)/
    ],
    'scenario:e-constants-only': [/^(?!core\/SynthConstants\.ts$)/],
    'alphaSynth.worklet': [
        /^core\//,
        /^player\//,
        /^webaudio\/(?!SynthProcessor|PortAudioConsumer|WebTransportProtocol|worklet-globals)/
    ],
    'alphaSynth.core': [/^player\//, /^webaudio\//]
};

const noAlphaTab = process.argv.includes('--no-alphatab');

function sizes(text) {
    const buf = Buffer.from(text, 'utf8');
    return {
        bytes: buf.length,
        gzip: gzipSync(buf, { level: 9 }).length,
        brotli: brotliCompressSync(buf, {
            params: {
                [zc.BROTLI_PARAM_QUALITY]: 11,
                [zc.BROTLI_PARAM_SIZE_HINT]: buf.length
            }
        }).length
    };
}

function relSrc(p, base = BENCH) {
    const abs = resolve(base, p);
    return abs.startsWith(SRC) ? relative(SRC, abs).replaceAll('\\', '/') : relative(REPO, abs).replaceAll('\\', '/');
}

// What `"sideEffects": ["./src/alphaSynth.worker.ts", "./src/alphaSynth.worklet.ts"]` in packages/alphasynth/package.json would do.
const SIDE_EFFECT_ENTRIES = [join(SRC, 'alphaSynth.worker.ts'), join(SRC, 'alphaSynth.worklet.ts')];
function isPureSrc(id) {
    return id.startsWith(SRC) && !SIDE_EFFECT_ENTRIES.includes(id);
}

/** Marks every non-entry module under packages/alphasynth/src as side-effect free. */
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
            if (r.errors.length > 0) {
                return { errors: r.errors };
            }
            return { path: r.path, sideEffects: !isPureSrc(r.path) };
        });
    }
};

/** Externalises every alphaTab module outside src/synth so only the synth folder itself is bundled. */
const alphaTabSynthOnlyPlugin = {
    name: 'alphatab-synth-only',
    setup(build) {
        const synthDir = join(ALPHATAB, 'src/synth');
        build.onResolve({ filter: /.*/ }, async args => {
            if (args.pluginData?.skip || args.kind === 'entry-point') {
                return undefined;
            }
            const r = await build.resolve(args.path, {
                kind: args.kind,
                importer: args.importer,
                resolveDir: args.resolveDir,
                pluginData: { skip: true }
            });
            if (r.errors.length > 0) {
                return { errors: r.errors };
            }
            return r.path.startsWith(synthDir) ? { path: r.path } : { path: args.path, external: true };
        });
    }
};

async function esbuildOne(
    target,
    { minify, sideEffectsFalse = false, stdin = null, absWorkingDir = BENCH, plugins = [] }
) {
    const result = await esbuild.build({
        ...(stdin ? { stdin } : { entryPoints: [target.file] }),
        absWorkingDir,
        bundle: true,
        minify,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        metafile: true,
        write: false,
        outfile: join(OUT, 'esbuild', `${target.name.replace(':', '_')}${minify ? '.min' : ''}.mjs`),
        logLevel: 'silent',
        legalComments: 'none',
        plugins: sideEffectsFalse ? [sideEffectsFalsePlugin, ...plugins] : plugins
    });
    const out = result.outputFiles[0];
    mkdirSync(dirname(out.path), { recursive: true });
    writeFileSync(out.path, out.text);
    return { text: out.text, metafile: result.metafile };
}

/** Groups metafile inputs by alphasynth sub-folder (two levels deep), in minified output bytes. */
function moduleBreakdown(metafile) {
    const output = Object.values(metafile.outputs)[0];
    const modules = Object.entries(output.inputs)
        .map(([p, v]) => ({ path: relSrc(p), bytes: v.bytesInOutput }))
        .filter(m => m.bytes > 0)
        .sort((a, b) => b.bytes - a.bytes);
    const groups = {};
    for (const m of modules) {
        const g = groupOf(m.path);
        groups[g] = (groups[g] ?? 0) + m.bytes;
    }
    return { modules, groups: sortGroups(groups) };
}

function groupOf(path) {
    const parts = path.split('/');
    return parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts.length === 2 ? parts[0] : '(root)';
}

function sortGroups(groups) {
    return Object.fromEntries(Object.entries(groups).sort((a, b) => b[1] - a[1]));
}

/**
 * Single-entry vite build. App mode (rollupOptions.input) instead of lib mode: in lib mode with ES format vite's
 * esbuild minifier keeps whitespace (to preserve pure annotations), which is measured separately by viteDistLayout.
 */
async function viteOne(build, target, { minify, noSideEffects = false }) {
    const res = await build({
        configFile: false,
        envFile: false,
        root: HERE,
        publicDir: false,
        logLevel: 'silent',
        build: {
            target: 'es2022',
            minify: minify ? 'esbuild' : false,
            modulePreload: false,
            write: false,
            reportCompressedSize: false,
            emptyOutDir: false,
            rollupOptions: {
                input: target.file,
                preserveEntrySignatures: 'strict',
                output: { format: 'es', entryFileNames: 'out.mjs', inlineDynamicImports: true },
                ...(noSideEffects ? { treeshake: { moduleSideEffects: id => !isPureSrc(id) } } : {})
            }
        }
    });
    const chunks = (Array.isArray(res) ? res : [res]).flatMap(r => r.output).filter(o => o.type === 'chunk');
    const groups = {};
    for (const c of chunks) {
        for (const [id, m] of Object.entries(c.modules)) {
            if (m.renderedLength > 0) {
                const g = groupOf(relSrc(id, REPO));
                groups[g] = (groups[g] ?? 0) + m.renderedLength;
            }
        }
    }
    return { code: chunks.map(o => o.code).join('\n'), groups: sortGroups(groups) };
}

/** Rebuilds the shipped packages/alphasynth vite layout (4 entries, shared chunks) without dts, into memory. */
async function viteDistLayout(build, minify) {
    const res = await build({
        configFile: false,
        envFile: false,
        root: join(REPO, 'packages/alphasynth'),
        publicDir: false,
        logLevel: 'silent',
        build: {
            lib: {
                entry: Object.fromEntries(ENTRIES.map(e => [e.name, e.file])),
                formats: ['es'],
                fileName: (_fmt, name) => `${name}.mjs`
            },
            minify: minify ? 'esbuild' : false,
            write: false,
            reportCompressedSize: false,
            emptyOutDir: false
        }
    });
    const outputs = (Array.isArray(res) ? res : [res]).flatMap(r => r.output).filter(o => o.type === 'chunk');
    const files = outputs.map(o => ({ file: o.fileName, ...sizes(o.code) })).sort((a, b) => b.bytes - a.bytes);
    return { files, total: sumSizes(files) };
}

function sumSizes(list) {
    return list.reduce((a, f) => ({ bytes: a.bytes + f.bytes, gzip: a.gzip + f.gzip, brotli: a.brotli + f.brotli }), {
        bytes: 0,
        gzip: 0,
        brotli: 0
    });
}

function existingDist() {
    if (!existsSync(DIST)) {
        return null;
    }
    const files = readdirSync(DIST)
        .filter(f => f.endsWith('.mjs') || f.endsWith('.js'))
        .map(f => ({ file: f, ...sizes(readFileSync(join(DIST, f), 'utf8')) }))
        .sort((a, b) => b.bytes - a.bytes);
    return { note: 'packages/alphasynth/dist as found on disk (may be stale)', files, total: sumSizes(files) };
}

/** alphaTab footprint: synth share of the full alphaTab.core bundle, plus synth/** bundled alone. */
async function alphaTabFootprint() {
    if (noAlphaTab || !existsSync(join(ALPHATAB, 'src/alphaTab.core.ts'))) {
        return { skipped: true };
    }
    const sha = execFileSync('git', ['-C', ALPHATAB, 'rev-parse', '--short', 'HEAD']).toString().trim();
    const full = await esbuildOne(
        { name: 'alphatab_core', file: join(ALPHATAB, 'src/alphaTab.core.ts') },
        { minify: true, absWorkingDir: ALPHATAB }
    );
    const output = Object.values(full.metafile.outputs)[0];
    const inputs = Object.entries(output.inputs).map(([p, v]) => ({
        path: relative(join(ALPHATAB, 'src'), resolve(ALPHATAB, p)).replaceAll('\\', '/'),
        bytes: v.bytesInOutput
    }));
    const total = inputs.reduce((a, i) => a + i.bytes, 0);
    const synthBytes = inputs.filter(i => i.path.startsWith('synth/')).reduce((a, i) => a + i.bytes, 0);
    const fullSizes = sizes(full.text);
    const synthOnly = await esbuildOne(
        { name: 'alphatab_synth_only' },
        {
            minify: true,
            plugins: [alphaTabSynthOnlyPlugin],
            absWorkingDir: ALPHATAB,
            stdin: {
                contents: "export * from '@coderline/alphatab/synth/_barrel';",
                resolveDir: ALPHATAB,
                sourcefile: 'synth-only.ts',
                loader: 'ts'
            }
        }
    );
    const synthOut = Object.values(synthOnly.metafile.outputs)[0];
    const synthGroups = {};
    for (const [p, v] of Object.entries(synthOut.inputs)) {
        const rp = relative(join(ALPHATAB, 'src'), resolve(ALPHATAB, p)).replaceAll('\\', '/');
        const g = groupOf(rp);
        synthGroups[g] = (synthGroups[g] ?? 0) + v.bytesInOutput;
    }
    return {
        commit: sha,
        method:
            'esbuild bundle+minify ES2022 of src/alphaTab.core.ts; synth share = sum(metafile bytesInOutput of src/synth/**) / sum(all inputs). ' +
            'Synth gzip/brotli estimated as share x full-bundle compressed size. Synth-only = bundle of `export * from synth/_barrel` with every module outside src/synth external (compressed standalone).',
        fullBundle: fullSizes,
        synthShare: {
            minifiedBytes: synthBytes,
            fraction: synthBytes / total,
            gzipEstimate: Math.round(fullSizes.gzip * (synthBytes / total)),
            brotliEstimate: Math.round(fullSizes.brotli * (synthBytes / total)),
            sourceFiles: inputs.filter(i => i.path.startsWith('synth/')).length
        },
        synthOnly: { ...sizes(synthOnly.text), groups: sortGroups(synthGroups) }
    };
}

function violations(name, breakdown) {
    const rules = FORBIDDEN[name] ?? [];
    return breakdown.modules
        .filter(m => !m.path.startsWith('packages/alphasynth-bench/') && rules.some(r => r.test(m.path)))
        .map(m => `${m.path} (${m.bytes} B)`);
}

function kb(n) {
    return (n / 1024).toFixed(1);
}

function renderMarkdown(data) {
    const L = [];
    L.push('# alphasynth bundle sizes');
    L.push('');
    L.push(
        `Generated by \`npm run size -w packages/alphasynth-bench\` at alphasynth \`${data.commit}\`; esbuild ${data.tools.esbuild}, vite ${data.tools.vite} (rollup ${data.tools.rollup}, minify: esbuild), node ${data.tools.node}. KiB = 1024 B; gzip level 9, brotli q11. Raw = bundled, unminified. Method: [DETAILS](../wp/D1/DETAILS.md).`
    );
    L.push('');
    L.push('## Per entry / scenario (esbuild, bundle + minify, ES2022, ESM)');
    L.push('');
    L.push(
        '| Target | Raw KiB | Min KiB | Min gz KiB | Min br KiB | Raw gz KiB | sideEffects:false min gz KiB | Modules |'
    );
    L.push('|---|---:|---:|---:|---:|---:|---:|---:|');
    for (const t of data.targets) {
        const e = t.esbuild;
        L.push(
            `| ${t.name} | ${kb(e.raw.bytes)} | ${kb(e.min.bytes)} | ${kb(e.min.gzip)} | ${kb(e.min.brotli)} | ${kb(e.raw.gzip)} | ${kb(e.minSideEffectsFalse.gzip)} | ${e.moduleCount} |`
        );
    }
    L.push('');
    L.push(
        '## Same targets via vite/rollup side config (app-mode single entry, preserveEntrySignatures strict, minify esbuild)'
    );
    L.push('');
    L.push(
        '| Target | Raw KiB | Raw gz KiB | Min KiB | Min gz KiB | Min br KiB | moduleSideEffects:false min gz KiB |'
    );
    L.push('|---|---:|---:|---:|---:|---:|---:|');
    for (const t of data.targets) {
        const v = t.vite;
        L.push(
            `| ${t.name} | ${kb(v.raw.bytes)} | ${kb(v.raw.gzip)} | ${kb(v.min.bytes)} | ${kb(v.min.gzip)} | ${kb(v.min.brotli)} | ${kb(v.minSideEffectsFalse.gzip)} |`
        );
    }
    L.push('');
    L.push('## Shipped vite layout (lib mode, 4 entries + shared chunks, as packages/alphasynth/vite.config.ts)');
    L.push('');
    L.push(
        'Lib-mode ES output keeps whitespace even with `minify` enabled (vite build.minify docs), hence the small minify gain.'
    );
    L.push('');
    L.push('| Variant | Files | Bytes KiB | gz KiB (sum of files) | br KiB |');
    L.push('|---|---:|---:|---:|---:|');
    for (const [k, v] of Object.entries(data.viteDist)) {
        if (v) {
            L.push(`| ${k} | ${v.files.length} | ${kb(v.total.bytes)} | ${kb(v.total.gzip)} | ${kb(v.total.brotli)} |`);
        }
    }
    L.push('');
    L.push('## Module groups (KiB; esbuild = minified bytes in output, vite = rendered bytes before minify)');
    L.push('');
    for (const t of data.targets) {
        const g = Object.entries(t.esbuild.groups)
            .map(([k, v]) => `${k} ${kb(v)}`)
            .join(', ');
        L.push(`- **${t.name}**: ${g}`);
        L.push(
            `  - vite rendered (pre-minify): ${Object.entries(t.vite.renderedGroups)
                .map(([k, v]) => `${k} ${kb(v)}`)
                .join(', ')}`
        );
        if (t.esbuild.violations.length > 0) {
            L.push(`  - unexpected modules: ${t.esbuild.violations.join('; ')}`);
        }
    }
    L.push('');
    L.push('## alphaTab current synth footprint');
    L.push('');
    const a = data.alphaTab;
    if (a.skipped) {
        L.push('skipped (alphaTab audit worktree not found or --no-alphatab).');
    } else {
        L.push(`alphaTab \`${a.commit}\`. ${a.method}`);
        L.push('');
        L.push('| Measure | Min KiB | gz KiB | br KiB |');
        L.push('|---|---:|---:|---:|');
        L.push(
            `| alphaTab.core full bundle | ${kb(a.fullBundle.bytes)} | ${kb(a.fullBundle.gzip)} | ${kb(a.fullBundle.brotli)} |`
        );
        L.push(
            `| src/synth/** share (${(a.synthShare.fraction * 100).toFixed(1)} %, ${a.synthShare.sourceFiles} files; gz/br estimated) | ${kb(a.synthShare.minifiedBytes)} | ~${kb(a.synthShare.gzipEstimate)} | ~${kb(a.synthShare.brotliEstimate)} |`
        );
        L.push(
            `| synth-only bundle (non-synth external) | ${kb(a.synthOnly.bytes)} | ${kb(a.synthOnly.gzip)} | ${kb(a.synthOnly.brotli)} |`
        );
        for (const n of ['scenario:a-engine-only', 'scenario:b-full-player', 'alphaSynth.worker']) {
            const t = data.targets.find(x => x.name === n);
            const d = t.esbuild.min.gzip - a.synthOnly.gzip;
            L.push(
                `| alphasynth ${n} (esbuild) | ${kb(t.esbuild.min.bytes)} | ${kb(t.esbuild.min.gzip)} (${d >= 0 ? '+' : ''}${kb(d)} vs synth-only) | ${kb(t.esbuild.min.brotli)} |`
            );
        }
        L.push('');
        L.push(
            `alphaTab synth-only groups (min KiB): ${Object.entries(a.synthOnly.groups)
                .map(([k, v]) => `${k} ${kb(v)}`)
                .join(', ')}`
        );
    }
    L.push('');
    return L.join('\n');
}

async function main() {
    mkdirSync(OUT, { recursive: true });
    mkdirSync(DOCS, { recursive: true });
    const { build, version: viteVersion } = await import(requireFromBench.resolve('vite'));
    const rollupVersion = JSON.parse(readFileSync(requireFromBench.resolve('rollup/package.json'), 'utf8')).version;
    const commit = execFileSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD']).toString().trim();

    const targets = [];
    for (const t of [...ENTRIES, ...SCENARIOS]) {
        const raw = await esbuildOne(t, { minify: false });
        const min = await esbuildOne(t, { minify: true });
        const minSe = await esbuildOne(t, { minify: true, sideEffectsFalse: true });
        const bd = moduleBreakdown(min.metafile);
        const viteRaw = await viteOne(build, t, { minify: false });
        const viteMin = await viteOne(build, t, { minify: true });
        const viteMinSe = await viteOne(build, t, { minify: true, noSideEffects: true });
        writeFileSync(join(OUT, `${t.name.replace(':', '_')}.meta.json`), JSON.stringify(min.metafile));
        targets.push({
            name: t.name,
            kind: t.kind,
            file: relative(REPO, t.file),
            esbuild: {
                raw: sizes(raw.text),
                min: sizes(min.text),
                minSideEffectsFalse: sizes(minSe.text),
                moduleCount: bd.modules.length,
                groups: bd.groups,
                modules: bd.modules,
                violations: violations(t.name, bd)
            },
            vite: {
                raw: sizes(viteRaw.code),
                min: sizes(viteMin.code),
                minSideEffectsFalse: sizes(viteMinSe.code),
                renderedGroups: viteMin.groups
            }
        });
        console.log(`${t.name.padEnd(32)} esbuild min gz ${kb(targets.at(-1).esbuild.min.gzip)} KiB`);
    }

    const data = {
        commit,
        tools: { esbuild: esbuild.version, vite: viteVersion, rollup: rollupVersion, node: process.version },
        targets,
        viteDist: {
            'rebuilt, minify:false (as shipped)': await viteDistLayout(build, false),
            'rebuilt, minify:esbuild': await viteDistLayout(build, true),
            'on-disk dist (may be stale)': existingDist()
        },
        alphaTab: await alphaTabFootprint()
    };
    writeFileSync(join(DOCS, 'sizes.json'), `${JSON.stringify(data, null, 2)}\n`);
    writeFileSync(join(DOCS, 'sizes.md'), renderMarkdown(data));
    const bad = targets.filter(t => t.esbuild.violations.length > 0).map(t => t.name);
    console.log(
        `wrote ${relative(REPO, join(DOCS, 'sizes.json'))}, sizes.md; scenarios with unexpected modules: ${bad.join(', ') || 'none'}`
    );
}

await main();

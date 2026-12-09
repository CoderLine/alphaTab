// Web transport benchmark (headless Chromium, real worker + AudioWorklet path, page served WITHOUT COOP/COEP).
//   node src/browser/transport/run-transport.mjs [--quick] [--out file.json] [--headed]
// Pass: zero underruns under main-thread jank (AudioWorklet), seek-to-sound < 30 ms,
// pause-to-silence <= 80 ms + 1 chunk, no cursor jumps, page not cross-origin isolated.
import { execSync } from 'node:child_process';
import { createReadStream, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import * as os from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../..');
const args = process.argv.slice(2);
const flag = k => args.includes(k);
const get = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const quick = flag('--quick');
const siteDir = resolve(here, '../../../out/transport-site');
const BANK = resolve(repo, 'packages/alphasynth/test-data/core/FluidR3Mono_GM.sf3');
const src = resolve(repo, 'packages/alphasynth/src');

const alias = {
    name: 'alphasynth-alias',
    setup(b) {
        b.onResolve({ filter: /^@coderline\/alphasynth(\/.*)?$/ }, a => {
            const sub = a.path.slice('@coderline/alphasynth'.length);
            return { path: resolve(src, `${sub === '' ? 'alphaSynth.main' : sub.slice(1)}.ts`) };
        });
    }
};

async function bundle(entry, outfile, format) {
    await build({
        entryPoints: [entry],
        bundle: true,
        format,
        platform: 'browser',
        target: 'es2022',
        outfile: resolve(siteDir, outfile),
        plugins: [alias],
        logLevel: 'error'
    });
}

function heavyJobsRunning() {
    try {
        return execSync('pgrep -af "dotnet|GradleDaemon" || true', { encoding: 'utf8' })
            .split('\n')
            .filter(l => l.trim() !== '' && !l.includes('pgrep')).length;
    } catch {
        return 0;
    }
}

async function waitQuiet() {
    for (let i = 0; i < 60; i++) {
        const heavy = heavyJobsRunning();
        if (heavy === 0 && os.loadavg()[0] <= 4) {
            return;
        }
        console.log(`waiting: ${heavy} dotnet/Gradle processes, load ${os.loadavg()[0].toFixed(2)}`);
        await new Promise(r => setTimeout(r, 10000));
    }
}

mkdirSync(siteDir, { recursive: true });
await bundle(resolve(here, 'transport-page.ts'), 'transport-page.js', 'iife');
await bundle(resolve(src, 'alphaSynth.worker.ts'), 'transport-worker.js', 'iife');
await bundle(resolve(src, 'alphaSynth.worklet.ts'), 'transport-worklet.js', 'esm');
writeFileSync(
    resolve(siteDir, 'index.html'),
    '<!doctype html><meta charset="utf-8"><title>transport</title><script src="/transport-page.js"></script><body>transport</body>'
);

// Deliberately no Cross-Origin-Opener-Policy / Cross-Origin-Embedder-Policy headers.
const server = createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const file = url === '/data/bank.sf3' ? BANK : resolve(siteDir, `.${url === '/' ? '/index.html' : url}`);
    try {
        const st = statSync(file);
        const type = file.endsWith('.js')
            ? 'text/javascript'
            : file.endsWith('.html')
              ? 'text/html'
              : 'application/octet-stream';
        res.writeHead(200, { 'content-type': type, 'content-length': st.size });
        createReadStream(file).pipe(res);
    } catch {
        res.writeHead(404).end();
    }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const runs = [
    {
        outputMode: 'worklet',
        jankMs: [100, 250, 500],
        phaseSeconds: quick ? 4 : 8,
        jankPeriodMs: 2000,
        steadySeconds: quick ? 4 : 6,
        seeks: quick ? 2 : 3
    },
    { outputMode: 'script', jankMs: [], phaseSeconds: 0, jankPeriodMs: 2000, steadySeconds: quick ? 3 : 4, seeks: 2 }
];

const results = [];
let browser = null;
let failed = null;
try {
    await waitQuiet();
    browser = await chromium.launch({
        headless: !flag('--headed'),
        args: ['--autoplay-policy=no-user-gesture-required']
    });
    for (const opts of runs) {
        const page = await (await browser.newContext()).newPage();
        page.on('console', m => console.error('console:', m.text()));
        page.on('pageerror', e => console.error('pageerror:', e.message));
        await page.goto(`${origin}/`);
        const r = await page.evaluate(o => window.__transport.run(o), { bankUrl: `${origin}/data/bank.sf3`, ...opts });
        results.push({ ...opts, ...r });
        await page.context().close();
    }
} catch (e) {
    failed = e;
    console.error(e);
} finally {
    await browser?.close().catch(() => {});
    server.close();
}

const fmt = a => a.map(v => (Number.isFinite(v) ? v.toFixed(1) : String(v))).join(', ');
const checks = [];
for (const r of results) {
    console.log(
        `${r.mode} @ ${r.sampleRate} Hz  isolated=${r.crossOriginIsolated} ${r.seconds.toFixed(1)} s  frames=${r.framesPlayed}`
    );
    console.log(
        `  msgs/s main ${r.msgsPerSec.main.toFixed(1)} worker ${r.msgsPerSec.worker.toFixed(1)} consumer ${r.msgsPerSec.consumer.toFixed(1)}`
    );
    console.log(`  steady underrun quanta ${r.steadyUnderrunQuanta}`);
    for (const p of r.phases) {
        console.log(
            `  main jank ${p.jankMs} ms x${p.janks}: underrun quanta ${p.underrunQuanta} (${p.underrunFrames} frames)`
        );
    }
    console.log(
        `  seek-to-sound ms [${fmt(r.seekToSoundMs)}] (audio clock flush->sound [${fmt(r.flushToSoundMs)}])  first cursor after seek - target ms [${fmt(r.seekFirstPosErrorMs)}]`
    );
    console.log(
        `  pause-to-silence ms [${fmt(r.pauseToSilenceMs)}] (audio clock flush->silence [${fmt(r.flushToSilenceMs)}]) limit ${(80 + r.chunkMs).toFixed(1)}`
    );
    console.log(
        `  cursor updates ${r.cursor.updates} jumps ${r.cursor.jumps} spread ${r.cursor.maxSpreadMs.toFixed(1)} ms`
    );
    const tag = r.mode;
    checks.push([`${tag}: page not cross-origin isolated`, r.crossOriginIsolated === false]);
    checks.push([`${tag}: audio played`, r.framesPlayed > r.sampleRate]);
    checks.push([`${tag}: no cursor jumps`, r.cursor.jumps === 0]);
    if (r.mode !== 'worklet') {
        // ScriptProcessor fallback: smoke only (main-thread consumer, 4096-frame callbacks).
        continue;
    }
    checks.push([`${tag}: no underruns in steady playback`, r.steadyUnderrunQuanta === 0]);
    checks.push([
        `${tag}: seek-to-sound < 30 ms`,
        r.seekToSoundMs.concat(r.flushToSoundMs).every(v => Number.isFinite(v) && v < 30)
    ]);
    checks.push([
        `${tag}: first cursor after seek within [-30, 300] ms of target`,
        r.seekFirstPosErrorMs.every(v => v >= -30 && v <= 300)
    ]);
    checks.push([
        `${tag}: pause-to-silence <= 80 ms + 1 chunk`,
        r.pauseToSilenceMs.concat(r.flushToSilenceMs).every(v => Number.isFinite(v) && v <= 80 + r.chunkMs)
    ]);
    checks.push([`${tag}: zero underruns under main-thread jank`, r.phases.every(p => p.underrunQuanta === 0)]);
}
for (const [name, ok] of checks) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
}
const outFile = resolve(
    get('--out', resolve(here, '../../../results', `transport-${new Date().toISOString().replace(/[:.]/g, '-')}.json`))
);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(
    outFile,
    JSON.stringify(
        {
            kind: 'web-transport',
            quick,
            date: new Date().toISOString(),
            chromium: browser ? browser.version() : null,
            host: { cpus: os.cpus()[0]?.model, load: os.loadavg(), node: process.version },
            results,
            checks: checks.map(([name, ok]) => ({ name, ok }))
        },
        null,
        1
    )
);
console.log('wrote', outFile);
process.exit(failed || results.length !== runs.length || checks.some(([, ok]) => !ok) ? 1 : 0);

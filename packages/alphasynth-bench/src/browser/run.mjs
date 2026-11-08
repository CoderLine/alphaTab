// Browser engine benchmark: dedicated worker in headless Chromium under CDP CPU throttling.
//   node src/browser/run.mjs [--quick] [--root <repo|worktree>] [--label current|patched]
//        [--throttle 1,4,6] [--voices 16,32,64,128] [--seconds S] [--runs N] [--song-seconds S] [--out file]
import { createReadStream, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import * as os from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { buildWorker } from './build.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');
const args = process.argv.slice(2);
const flag = k => args.includes(k);
const get = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const quick = flag('--quick');
const root = resolve(get('--root', repo));
const label = get('--label', 'current');
const throttles = get('--throttle', quick ? '1,4' : '1,4,6')
    .split(',')
    .map(Number);
const voiceList = get('--voices', quick ? '16,64' : '16,32,64,128')
    .split(',')
    .map(Number);
const seconds = Number(get('--seconds', quick ? 2 : 5));
const runs = Number(get('--runs', quick ? 1 : 3));
const songSeconds = Number(get('--song-seconds', quick ? 4 : 20));
const mode = get('--mode', 'page');
const noSong = flag('--no-song');
const siteDir = resolve(here, '../../out', `browser-site-${label}`);
const BANK = resolve(repo, 'packages/alphasynth/test-data/core/FluidR3Mono_GM.sf3');
const MIDI = resolve(repo, 'packages/comparison/test-data/Bad Apple feat. nomico (s__msgs).mid');

async function waitQuiet() {
    for (let i = 0; i < 24; i++) {
        if (os.loadavg()[0] <= 3.5) {
            return;
        }
        console.log('waiting for quiet, load', os.loadavg()[0].toFixed(2));
        await new Promise(r => setTimeout(r, 5000));
    }
}

await buildWorker(root, siteDir);

const server = createServer((req, res) => {
    if (process.env.DBG) {
        console.error('req', req.url);
    }
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const file =
        url === '/data/bank.sf3'
            ? BANK
            : url === '/data/song.mid'
              ? MIDI
              : resolve(siteDir, `.${url === '/' ? '/index.html' : url}`);
    try {
        const st = statSync(file);
        const type = file.endsWith('.js')
            ? 'text/javascript'
            : file.endsWith('.html')
              ? 'text/html'
              : 'application/octet-stream';
        res.writeHead(200, {
            'content-type': type,
            'content-length': st.size,
            'cross-origin-opener-policy': 'same-origin',
            'cross-origin-embedder-policy': 'require-corp',
            'cross-origin-resource-policy': 'same-origin'
        });
        createReadStream(file).pipe(res);
    } catch {
        res.writeHead(404).end();
    }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const results = [];
let browser = null;
let failed = null;
try {
    await waitQuiet();
    browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    for (const rate of throttles) {
        await waitQuiet();
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        page.on('crash', () => console.error('PAGE CRASH'));
        page.on('console', m => console.error('console:', m.text()));
        page.on('pageerror', e => console.error('pageerror:', e.message));
        await page.goto(`${origin}/`);
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate });
        const scenes = [];
        for (const v of voiceList) {
            scenes.push({
                id: `poly-n${v}`,
                family: 'poly',
                voices: v,
                effects: true,
                seconds,
                runs,
                settleSeconds: 0.5
            });
        }
        if (!noSong) {
            scenes.push({
                id: 'song-bad-apple',
                family: 'song',
                voices: 0,
                effects: true,
                seconds: songSeconds,
                runs: 1,
                settleSeconds: 0
            });
        }
        const out = await page.evaluate(
            async ({ origin, scenes, mode }) => {
                const res = [];
                let loadMs;
                if (mode === 'page') {
                    await new Promise((ok, no) => {
                        const sc = document.createElement('script');
                        sc.src = '/bench-worker.js';
                        sc.onload = ok;
                        sc.onerror = no;
                        document.head.append(sc);
                    });
                    loadMs = await window.__bench.init(`${origin}/data/bank.sf3`, `${origin}/data/song.mid`);
                    for (const s of scenes) {
                        await new Promise(r => setTimeout(r, 0));
                        res.push(window.__bench.scene({ cmd: 'scene', ...s }));
                    }
                    return { loadMs, res };
                }
                const w = new Worker('/bench-worker.js');
                w.onerror = e => console.log('worker error ' + e.message);
                const ready = new Promise(ok => {
                    w.onmessage = e => e.data.ev === 'ready' && ok(e.data.loadMs);
                });
                w.postMessage({ cmd: 'init', bankUrl: `${origin}/data/bank.sf3`, midiUrl: `${origin}/data/song.mid` });
                loadMs = await ready;
                for (const s of scenes) {
                    const r = await new Promise(ok => {
                        w.onmessage = e => e.data.ev === 'result' && ok(e.data);
                        w.postMessage({ cmd: 'scene', ...s });
                    });
                    res.push(r);
                }
                w.terminate();
                return { loadMs, res };
            },
            { origin, scenes, mode }
        );
        const workerSessions = [];
        console.log(`mode ${mode} throttle ${rate}x  load ${out.loadMs.toFixed(0)} ms`);
        for (const r of out.res) {
            console.log(
                `  ${r.id.padEnd(16)} voices ${r.voicesMean.toFixed(0).padStart(4)} rtf ${r.rtfMedian.toFixed(3)} block ms med ${r.blockMs.median.toFixed(3)} p99 ${r.blockMs.p99.toFixed(3)} max ${r.blockMs.max.toFixed(2)} over ${r.blocksOverBudget}/${r.blocks}`
            );
            results.push({ label, throttle: rate, mode, loadMs: out.loadMs, ...r });
        }
        await ctx.close();
    }
} catch (e) {
    failed = e;
    console.error(e);
} finally {
    await browser?.close().catch(() => {});
    server.close();
}
const outFile = resolve(
    get(
        '--out',
        resolve(here, '../../results', `browser-${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
    )
);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(
    outFile,
    JSON.stringify(
        {
            kind: 'browser-engine',
            label,
            quick,
            root,
            date: new Date().toISOString(),
            chromium: browser ? browser.version() : null,
            host: { cpus: os.cpus()[0]?.model, load: os.loadavg(), node: process.version },
            sampleRate: 48000,
            blockFrames: 128,
            budgetMs: (128 / 48000) * 1000,
            throttles,
            results
        },
        null,
        1
    )
);
console.log('wrote', outFile);
process.exit(failed || results.length === 0 ? 1 : 0);

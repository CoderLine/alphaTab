// Bundles the bench worker against the alphasynth sources of `--root` (default: this repo) into `--out`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');

export async function buildWorker(root, outDir) {
    const src = resolve(root, 'packages/alphasynth/src');
    mkdirSync(outDir, { recursive: true });
    const plugin = {
        name: 'alphasynth-alias',
        setup(b) {
            b.onResolve({ filter: /^@coderline\/alphasynth(\/.*)?$/ }, a => {
                const sub = a.path.slice('@coderline/alphasynth'.length);
                const p = sub === '' ? 'alphaSynth.main' : sub.slice(1);
                return { path: resolve(src, `${p}.ts`) };
            });
            b.onResolve({ filter: /^node:/ }, a => ({ path: a.path, namespace: 'stub' }));
            b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
                contents:
                    'export const existsSync=()=>true;export const readFileSync=()=>{};export const basename=()=>"";export const resolve=()=>"";export const fileURLToPath=()=>"";',
                loader: 'js'
            }));
        }
    };
    await build({
        entryPoints: [resolve(here, 'bench-worker.ts')],
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'es2022',
        outfile: resolve(outDir, 'bench-worker.js'),
        plugins: [plugin],
        define: { 'import.meta.url': '"file:///bench/"', 'import.meta.env': '{}' },
        logLevel: 'error'
    });
    writeFileSync(resolve(outDir, 'index.html'), '<!doctype html><title>bench</title><body>bench</body>');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const get = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
    await buildWorker(resolve(get('--root', repo)), resolve(get('--out', resolve(here, '../../out/browser-site'))));
}

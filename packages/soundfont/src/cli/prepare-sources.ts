import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { manifestByName } from 'src/manifests/Registry';
import { prepareSources } from 'src/sources/Sources';

const packageRoot = resolve(import.meta.dirname, '../..');
const invokedFrom = process.env.INIT_CWD ?? process.cwd();

const { values } = parseArgs({
    options: {
        manifest: { type: 'string', default: 'pilot' },
        sources: { type: 'string', default: resolve(packageRoot, 'cache/sources') },
        masters: { type: 'string', default: resolve(packageRoot, 'masters') },
        analyze: { type: 'boolean', default: false }
    }
});

try {
    const t0 = performance.now();
    const results = prepareSources(manifestByName(values.manifest!).manifest, {
        sourcesDir: resolve(invokedFrom, values.sources!),
        mastersRoot: resolve(invokedFrom, values.masters!),
        analyze: values.analyze!
    });
    let fetched = 0;
    let bytes = 0;
    for (const r of results) {
        bytes += r.sourceBytes;
        fetched += r.downloaded ? 1 : 0;
        const loop = r.analysis?.loop;
        console.log(
            `${r.file.padEnd(28)} ${String(r.frames).padStart(7)} fr ${r.channels}ch ${r.sampleRate} Hz  peak ${r.peakDb.toFixed(1).padStart(6)} dB  ${loop ? `loop ${loop.start}-${loop.end} err ${loop.error}` : 'no loop'}${r.analysis?.cents !== undefined ? `  ${r.analysis.cents} ct` : ''}${r.junction ? `  junction ${r.junction.before.toFixed(4)} -> ${r.junction.after.toFixed(4)} (xfade ${r.junction.crossfadeFrames} fr, corr ${r.junction.correlation.toFixed(2)}, level jump ${r.junction.levelJumpBefore.toFixed(2)} -> ${r.junction.levelJumpAfter.toFixed(2)} dB)` : ''}`
        );
    }
    console.log(
        `${results.length} masters, ${fetched} source files downloaded, ${(bytes / 1e6).toFixed(1)} MB of sources, ${Math.round(performance.now() - t0)} ms`
    );
} catch (e) {
    console.error((e as Error).message);
    process.exit(1);
}

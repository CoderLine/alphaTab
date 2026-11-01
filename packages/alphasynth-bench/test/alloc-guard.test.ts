// Zero-allocation guard for the steady-state render path: runs the alloc.bench `delta` pass (exact heap
// growth over a GC-free window) for the 64-voice poly scenes and fails above a small threshold.
// The warm-up lets V8 finish tiering up; before that, unoptimised frames box doubles and the measured
// rate reflects the JIT, not the engine. Measured after this warm-up: ~0.8 KB/s, about what the scene
// driver itself allocates (0.86 KB/s with voice rendering disabled).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SF2_PATH } from '../src/node/scenes';

const BENCH = resolve(__dirname, '../src/node/alloc/alloc.bench.ts');
const WARMUP_S = 10;
const WINDOW_S = 5;
const MAX_BYTES_PER_AUDIO_SECOND = 8 * 1024;

function measure(scene: string): { bytesPerSecond: number; gcs: number } {
    const r = spawnSync(
        'node',
        [
            '--expose-gc',
            '--trace-gc',
            '--min-semi-space-size=256',
            '--max-semi-space-size=256',
            '--import',
            'tsx',
            BENCH,
            '--child',
            `${scene},delta,${WARMUP_S},${WINDOW_S}`
        ],
        { encoding: 'utf8', timeout: 240_000, cwd: resolve(__dirname, '..') }
    );
    const out = r.stdout ?? '';
    const line = out.split('\n').find(l => l.startsWith('@@{'));
    if (!line) {
        throw new Error(`alloc child failed: ${(r.stderr ?? '').slice(-600)}`);
    }
    const window = out.slice(out.indexOf('@@START'), out.indexOf('@@END'));
    const gcs = window.split('\n').filter(l => /Scavenge|Mark-Compact|Minor/.test(l)).length;
    return {
        bytesPerSecond: (JSON.parse(line.slice(2)) as { deltaBytesPerAudioSecond: number }).deltaBytesPerAudioSecond,
        gcs
    };
}

// FluidR3Mono_GM.sf2 is not committed; `npm run test-data -w packages/alphasynth` provides it.
describe.skipIf(!existsSync(SF2_PATH))('steady-state render allocation', () => {
    for (const scene of ['poly64-sf2-fx0', 'poly64-sf2-fx1']) {
        it(`${scene} allocates < ${MAX_BYTES_PER_AUDIO_SECOND} B per audio second`, () => {
            const m = measure(scene);
            expect(m.gcs).toBe(0);
            expect(m.bytesPerSecond).toBeLessThan(MAX_BYTES_PER_AUDIO_SECOND);
        });
    }
});

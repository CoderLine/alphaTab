// Zero-allocation guard for the steady-state render path: runs the alloc.bench `delta` pass (exact heap
// growth over a GC-free window, minus what the two heap readings allocate themselves) and fails above a
// small threshold. Covered: the 64-voice poly scenes, the main-code song with effects (sequencer dispatch,
// note-on/off, envelopes, filters, reverb/chorus), the CC and pitch-bend storms (modulator
// re-evaluation every block on every voice) and the worker handler rendering that song while following a
// media line (the follower's decision and tempo every block).
//
// The warm-up lets V8 finish tiering up; before that, unoptimised frames box doubles and the measured
// rate reflects the JIT, not the engine. Functions that run once per note reach TurboFan late in a song
// (the last of them about 142 s into main-code), so the song window is 145–160 s. Measured after these
// warm-ups: song and CC storm 0 B; poly 190–290 B and pitch-bend storm 5.7 KB once per window, the same
// for 5 s and 20 s windows, so one-off allocations of the driver or the runtime rather than a rate. The
// threshold allows those, but not a per-block or per-note allocation in the engine: one boxed double per
// voice and block is ~380 KB/s in the poly scene, one per note-on ~1 KB/s in the song.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const BENCH = resolve(__dirname, '../src/node/alloc/alloc.bench.ts');
const MAX_BYTES_PER_AUDIO_SECOND = 512;

interface GuardScene {
    id: string;
    warmupS: number;
    windowS: number;
}

const SCENES: GuardScene[] = [
    { id: 'poly64-sf3-fx0', warmupS: 10, windowS: 5 },
    { id: 'poly64-sf3-fx1', warmupS: 10, windowS: 5 },
    { id: 'song-sf3-fx1', warmupS: 145, windowS: 15 },
    { id: 'ev-cc-storm', warmupS: 20, windowS: 20 },
    { id: 'ev-pitchbend-storm', warmupS: 20, windowS: 20 },
    { id: 'worker-mixed-sf3-fx1', warmupS: 145, windowS: 15 }
];

function measure(scene: GuardScene): { bytesPerSecond: number; gcs: number } {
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
            `${scene.id},delta,${scene.warmupS},${scene.windowS}`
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
    const res = JSON.parse(line.slice(2)) as { deltaBytes: number; deltaNoiseBytes: number; seconds: number };
    return { bytesPerSecond: (res.deltaBytes - res.deltaNoiseBytes) / res.seconds, gcs };
}

describe('steady-state render allocation', () => {
    for (const scene of SCENES) {
        it(`${scene.id} allocates < ${MAX_BYTES_PER_AUDIO_SECOND} B per audio second`, () => {
            const m = measure(scene);
            expect(m.gcs).toBe(0);
            expect(m.bytesPerSecond).toBeLessThan(MAX_BYTES_PER_AUDIO_SECOND);
        });
    }
});

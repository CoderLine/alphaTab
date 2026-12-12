import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PercussionBank } from 'src/manifest/Tiers';
import { ReferenceOffsetDb } from 'src/measure/Calibrate';
import type { AlphaSynthEngine } from 'src/measure/Engine';
import { drumPhrase, melodicPhrase, wavFloat32 } from 'src/measure/Phrase';

export interface LoudnessEntry {
    kind: 'program' | 'drum';
    /** Program number, or drum key for `drum`. */
    n: number;
    lufs: number;
    truePeak: number;
    nanSamples: number;
    /** Reference LUFS (GeneralUser by default), when the reference has the entry. */
    referenceLufs?: number;
    /** Distance to the target, the reference lowered by the measurement's offset. */
    deltaLu?: number;
}

export const DefaultReferencePath: string = join(
    homedir(),
    '.cache/at-soundfont/a1-teardown/data/loudness-generaluser-off.json'
);

/** Drum keys the A1 measurement covers. */
const DrumKeys: [number, number] = [27, 87];

/** Integrated loudness and true peak of a WAV (or another ffmpeg `format`) with ffmpeg's EBU R128 filter. */
export function ebur128(wav: Uint8Array, format: string = 'wav'): Promise<{ lufs: number; truePeak: number }> {
    return new Promise((resolvePromise, reject) => {
        const p = spawn('ffmpeg', [
            '-hide_banner',
            '-nostats',
            '-f',
            format,
            '-i',
            'pipe:0',
            '-filter_complex',
            'ebur128=peak=true',
            '-f',
            'null',
            '-'
        ]);
        const timer = setTimeout(() => p.kill('SIGKILL'), 60_000);
        let err = '';
        p.stderr.on('data', d => {
            err += d;
            if (err.length > 200000) {
                err = err.slice(-20000);
            }
        });
        p.on('error', e => {
            clearTimeout(timer);
            reject(e);
        });
        p.on('close', () => {
            clearTimeout(timer);
            const tail = err.slice(err.lastIndexOf('Summary:'));
            const i = /I:\s+(-?[0-9.]+|-inf) LUFS/.exec(tail);
            const tp = /True peak:\s+Peak:\s+(-?[0-9.]+|-inf) dBFS/.exec(tail);
            if (!i || !tp) {
                reject(new Error(`ebur128 parse failed: ${tail.slice(0, 300)}`));
            } else {
                resolvePromise({
                    lufs: i[1] === '-inf' ? Number.NEGATIVE_INFINITY : Number(i[1]),
                    truePeak: tp[1] === '-inf' ? Number.NEGATIVE_INFINITY : Number(tp[1])
                });
            }
        });
        p.stdin.on('error', () => {});
        p.stdin.end(wav);
    });
}

function loadReference(path: string | null): Map<string, number> {
    const map = new Map<string, number>();
    if (path === null || !existsSync(path)) {
        return map;
    }
    const data = JSON.parse(readFileSync(path, 'utf8')) as {
        results: Array<{ kind: string; n: number; lufs: number }>;
    };
    for (const r of data.results) {
        if (typeof r.lufs === 'number') {
            map.set(`${r.kind}:${r.n}`, r.lufs);
        }
    }
    return map;
}

/**
 * Measures the A1 phrase per melodic program of bank 0 and per drum key of kit 128:0 present in the
 * engine's bank, at most four ffmpeg processes at a time. Deltas refer to the reference minus `offsetDb`.
 */
export async function measureLoudness(
    engine: AlphaSynthEngine,
    effects: boolean,
    referencePath: string | null,
    offsetDb: number = ReferenceOffsetDb
): Promise<Array<LoudnessEntry>> {
    const reference = loadReference(referencePath);
    const jobs: Array<{ kind: 'program' | 'drum'; n: number; bank: number; program: number; key: number }> = [];
    for (const p of engine.presets) {
        if (p.bank === 0) {
            jobs.push({ kind: 'program', n: p.program, bank: 0, program: p.program, key: -1 });
        } else if (p.bank === PercussionBank && p.program === 0) {
            for (let key = DrumKeys[0]; key <= DrumKeys[1]; key++) {
                jobs.push({ kind: 'drum', n: key, bank: PercussionBank, program: 0, key });
            }
        }
    }
    jobs.sort((a, b) => (a.kind === b.kind ? a.n - b.n : a.kind === 'program' ? -1 : 1));

    const results: Array<LoudnessEntry> = [];
    const inflight = new Set<Promise<void>>();
    for (const j of jobs) {
        const phrase = j.kind === 'program' ? melodicPhrase() : drumPhrase(j.key);
        const r = engine.render(j.bank, j.program, phrase, effects);
        const entry: LoudnessEntry = {
            kind: j.kind,
            n: j.n,
            lufs: Number.NaN,
            truePeak: Number.NaN,
            nanSamples: r.nanSamples
        };
        results.push(entry);
        const p: Promise<void> = ebur128(wavFloat32(r.samples, engine.sampleRate))
            .then(m => {
                entry.lufs = m.lufs;
                entry.truePeak = m.truePeak;
                const ref = reference.get(`${j.kind}:${j.n}`);
                if (ref !== undefined && Number.isFinite(m.lufs)) {
                    entry.referenceLufs = ref;
                    entry.deltaLu = Number((m.lufs - ref + offsetDb).toFixed(2));
                }
            })
            .finally(() => inflight.delete(p));
        inflight.add(p);
        if (inflight.size >= 4) {
            await Promise.race(inflight);
        }
    }
    await Promise.all(inflight);
    return results;
}

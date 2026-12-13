import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PercussionBank } from 'src/manifest/Tiers';
import { ReferenceOffsetDb } from 'src/measure/Calibrate';
import type { AlphaSynthEngine } from 'src/measure/Engine';
import { drumPhrase, melodicPhrase, type Phrase, registerPhrase, wavFloat32 } from 'src/measure/Phrase';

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

/** Which phrase a melodic program is measured with: the A1 C3–C5 phrase or its register phrase. */
export type PhraseMethod = 'a1' | 'register';

/** The phrase `kind`/`n` is measured with under `method`; drum keys use the A1 drum phrase under both. */
export function loudnessPhrase(method: PhraseMethod, kind: 'program' | 'drum', n: number): Phrase {
    if (kind === 'drum') {
        return drumPhrase(n);
    }
    return method === 'register' ? registerPhrase(n) : melodicPhrase();
}

/**
 * Measures the phrase of `method` per melodic program of bank 0 and per drum key of kit 128:0 present
 * in the engine's bank, at most four ffmpeg processes at a time; `only` limits it to `kind:n` keys.
 * Entries carry no reference.
 */
export async function measurePhrases(
    engine: AlphaSynthEngine,
    effects: boolean,
    method: PhraseMethod,
    only?: ReadonlySet<string>
): Promise<Array<LoudnessEntry>> {
    const jobs: Array<{ kind: 'program' | 'drum'; n: number; bank: number; program: number }> = [];
    for (const p of engine.presets) {
        if (p.bank === 0) {
            jobs.push({ kind: 'program', n: p.program, bank: 0, program: p.program });
        } else if (p.bank === PercussionBank && p.program === 0) {
            for (let key = DrumKeys[0]; key <= DrumKeys[1]; key++) {
                jobs.push({ kind: 'drum', n: key, bank: PercussionBank, program: 0 });
            }
        }
    }
    jobs.sort((a, b) => (a.kind === b.kind ? a.n - b.n : a.kind === 'program' ? -1 : 1));

    const results: Array<LoudnessEntry> = [];
    const inflight = new Set<Promise<void>>();
    for (const j of jobs) {
        if (only !== undefined && !only.has(`${j.kind}:${j.n}`)) {
            continue;
        }
        const r = engine.render(j.bank, j.program, loudnessPhrase(method, j.kind, j.n), effects);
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

function withReference(entries: Array<LoudnessEntry>, reference: Map<string, number>, offsetDb: number): void {
    for (const e of entries) {
        const ref = reference.get(`${e.kind}:${e.n}`);
        if (ref !== undefined && Number.isFinite(ref) && Number.isFinite(e.lufs)) {
            e.referenceLufs = ref;
            e.deltaLu = Number((e.lufs - ref + offsetDb).toFixed(2));
        }
    }
}

/**
 * Measures the A1 phrase per melodic program of bank 0 and per drum key of kit 128:0 present in the
 * engine's bank. Deltas refer to the reference file's loudness minus `offsetDb`.
 */
export async function measureLoudness(
    engine: AlphaSynthEngine,
    effects: boolean,
    referencePath: string | null,
    offsetDb: number = ReferenceOffsetDb
): Promise<Array<LoudnessEntry>> {
    const results = await measurePhrases(engine, effects, 'a1');
    withReference(results, loadReference(referencePath), offsetDb);
    return results;
}

/**
 * Measures `engine`'s bank with the register phrases and the reference bank with the same phrases,
 * for the programs and drum keys of `engine`'s bank. Deltas refer to the reference minus `offsetDb`.
 */
export async function measureAgainstBank(
    engine: AlphaSynthEngine,
    reference: AlphaSynthEngine,
    effects: boolean,
    offsetDb: number = ReferenceOffsetDb
): Promise<Array<LoudnessEntry>> {
    const results = await measurePhrases(engine, effects, 'register');
    const wanted = new Set(results.map(r => `${r.kind}:${r.n}`));
    const ref = await measurePhrases(reference, effects, 'register', wanted);
    withReference(results, new Map(ref.map(r => [`${r.kind}:${r.n}`, r.lufs])), offsetDb);
    return results;
}

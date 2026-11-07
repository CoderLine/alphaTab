// Release-end acceptance check: renders songs with the engine as it is and with a reference build whose
// volume envelope ends at 96 dB (SF2 §9.1.7, FluidSynth), and fails when the shorter tails deviate
// audibly. Per song and effects setting (on: GS reverb Hall 2 + chorus 1, off: none):
//   (a) peak |current − reference| <= -60 dBFS
//   (b) deviation energy relative to the reference signal (errDb) <= -80 dB
//   (c) every 2048-frame window: deviation energy >= 30 dB below the window's reference energy,
//       or below -90 dBFS (RMS over both channels); an approximation of the masked threshold.
// Usage: node packages/alphasynth-bench/src/check/release-end.mjs [--song <file.mid>]... [--json <out.json>]
// Exit 0: all pass. Exit 1: a gate failed. Exit 2: missing input.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');
const bench = resolve(here, '../..');
const alphasynthSrc = resolve(repo, 'packages/alphasynth/src');
const bankPath = resolve(repo, 'packages/alphasynth/test-data/core/FluidR3Mono_GM.sf2');
const testData = resolve(repo, 'packages/alphatab/test-data');

const REFERENCE_END_CB = 960;
const GATE = { peakDbfs: -60, errDb: -80, window: 2048, belowSignalDb: 30, absoluteDbfs: -90 };

/** Scores in the repository (converted through alphaTab), then MIDI files used when present. */
const SONGS = [
    { name: 'nightwish.gp5', score: resolve(testData, 'guitarpro5/nightwish.gp5'), track: -1 },
    { name: 'canon.gp5 (solo)', score: resolve(testData, 'guitarpro5/canon.gp5'), track: 0 },
    { name: 'Dichterliebe01.xml', score: resolve(testData, 'musicxml-samples/Dichterliebe01.xml'), track: -1 },
    {
        name: 'Bad Apple',
        midi: resolve(repo, 'packages/comparison/test-data/Bad Apple feat. nomico (s__msgs).mid'),
        optional: true
    },
    { name: 'Canon Rock', midi: resolve(repo, 'packages/comparison/test-data/Canon Rock.mid'), optional: true }
];

async function bundle(outfile, endCb) {
    const plugins = [
        {
            name: 'alphasynth-main',
            setup(b) {
                b.onResolve({ filter: /^@coderline\/alphasynth$/ }, () => ({
                    path: resolve(alphasynthSrc, 'alphaSynth.main.ts')
                }));
                if (endCb !== null) {
                    b.onLoad({ filter: /[\\/]core[\\/]synthesis[\\/]Envelope\.ts$/ }, a => {
                        const text = readFileSync(a.path, 'utf8');
                        const pattern = /(private static readonly _endCb: number = )[0-9.]+;/;
                        if (!pattern.test(text)) {
                            throw new Error('Envelope._endCb not found; update the release-end check');
                        }
                        return { contents: text.replace(pattern, `$1${endCb}.0;`), loader: 'ts' };
                    });
                }
            }
        }
    ];
    await build({
        entryPoints: [resolve(here, 'release-end-render.ts')],
        outfile,
        bundle: true,
        format: 'esm',
        platform: 'node',
        target: 'node22',
        tsconfig: resolve(bench, 'tsconfig.json'),
        logLevel: 'warning',
        plugins
    });
    return import(pathToFileURL(outfile).href);
}

const toDb = x => (x > 0 ? 10 * Math.log10(x) : Number.NEGATIVE_INFINITY);

/** Gate metrics of `cur` against `ref` (interleaved stereo at `sampleRate`). */
export function compare(ref, cur, sampleRate) {
    const frames = Math.min(ref.length, cur.length) >> 1;
    let peak = 0;
    let refEnergy = 0;
    let devEnergy = 0;
    let worstMargin = Number.NEGATIVE_INFINITY;
    let worstAt = 0;
    let failedWindows = 0;
    for (let i = 0; i < 2 * frames; i++) {
        const d = cur[i] - ref[i];
        refEnergy += ref[i] * ref[i];
        devEnergy += d * d;
        if (Math.abs(d) > peak) {
            peak = Math.abs(d);
        }
    }
    const w = GATE.window;
    for (let start = 0; start + w <= frames; start += w) {
        let er = 0;
        let ed = 0;
        for (let i = 2 * start; i < 2 * (start + w); i++) {
            const d = cur[i] - ref[i];
            er += ref[i] * ref[i];
            ed += d * d;
        }
        if (ed === 0) {
            continue;
        }
        const n = 2 * w;
        const devDb = toDb(ed / n);
        const margin = Math.min(devDb - (toDb(er / n) - GATE.belowSignalDb), devDb - GATE.absoluteDbfs);
        if (margin > worstMargin) {
            worstMargin = margin;
            worstAt = start / sampleRate;
        }
        if (margin > 0) {
            failedWindows++;
        }
    }
    const peakDbfs = 20 * Math.log10(peak || 1e-30);
    const errDb = devEnergy === 0 ? Number.NEGATIVE_INFINITY : toDb(devEnergy / refEnergy);
    return {
        peakDbfs,
        errDb,
        worstWindowMarginDb: worstMargin,
        worstWindowAtS: worstAt,
        failedWindows,
        pass: !(peakDbfs > GATE.peakDbfs) && !(errDb > GATE.errDb) && failedWindows === 0
    };
}

const readAb = path => {
    const raw = readFileSync(path);
    return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
};

async function main(argv) {
    let jsonOut = null;
    const songs = SONGS.slice();
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--song') {
            const p = resolve(argv[++i] ?? '');
            songs.push({ name: basename(p), midi: p });
        } else if (argv[i] === '--json') {
            jsonOut = resolve(argv[++i] ?? '');
        } else {
            console.error(`unexpected argument '${argv[i]}'`);
            return 2;
        }
    }
    if (!existsSync(bankPath)) {
        console.error(`${bankPath} is missing; provide it with \`npm run test-data -w packages/alphasynth\``);
        return 2;
    }
    const dir = mkdtempSync(resolve(tmpdir(), 'release-end-'));
    try {
        const current = await bundle(resolve(dir, 'current.mjs'), null);
        const reference = await bundle(resolve(dir, 'reference.mjs'), REFERENCE_END_CB);
        const bank = readAb(bankPath);
        const rows = [];
        for (const song of songs) {
            const input = song.score ?? song.midi;
            if (!existsSync(input)) {
                if (song.optional) {
                    console.log(`skip ${song.name}: ${input} not present`);
                    continue;
                }
                console.error(`${input} is missing`);
                return 2;
            }
            const midi = song.score
                ? reference.scoreToMidi(new Uint8Array(readFileSync(input)), song.track).slice().buffer
                : readAb(input);
            for (const effects of [false, true]) {
                const ref = reference.renderSong(bank.slice(0), midi, effects);
                const cur = current.renderSong(bank.slice(0), midi, effects);
                const m = compare(ref.samples, cur.samples, current.SAMPLE_RATE);
                const row = {
                    song: song.name,
                    effects,
                    seconds: +(ref.samples.length / 2 / current.SAMPLE_RATE).toFixed(1),
                    voiceSecondsSavedPct: +(100 * (1 - cur.voiceSeconds / ref.voiceSeconds)).toFixed(1),
                    ...m
                };
                rows.push(row);
                const f = x => (Number.isFinite(x) ? x.toFixed(1) : String(x));
                console.log(
                    `${row.pass ? 'pass' : 'FAIL'}  ${song.name.padEnd(20)} fx ${effects ? 'on ' : 'off'}` +
                        `  peak ${f(m.peakDbfs)} dBFS  errDb ${f(m.errDb)} dB` +
                        `  worst window ${f(m.worstWindowMarginDb)} dB @ ${m.worstWindowAtS.toFixed(2)} s` +
                        `  voice time -${row.voiceSecondsSavedPct} %`
                );
            }
        }
        if (jsonOut !== null) {
            writeFileSync(jsonOut, JSON.stringify({ gate: GATE, referenceEndCb: REFERENCE_END_CB, rows }, null, 2));
        }
        const failed = rows.filter(r => !r.pass).length;
        console.log(
            failed === 0 ? `release-end check passed (${rows.length} renders)` : `${failed} of ${rows.length} failed`
        );
        return failed === 0 ? 0 : 1;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    process.exitCode = await main(process.argv.slice(2));
}

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { type IndexColumn, indexHtml, type ListeningRender, type OriginalRecording } from 'src/listen/IndexPage';
import { applyGain, encodeOgg, normalization } from 'src/listen/Normalize';
import type { Song } from 'src/listen/Song';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { ebur128 } from 'src/measure/Loudness';
import { wavFloat32 } from 'src/measure/Phrase';

/** A bank to compare, with the label shown in the index. */
export interface ListeningBank {
    label: string;
    /** Loaded in this order; a later bank wins where two define the same bank and program. */
    paths: Array<string>;
}

export interface ListeningOptions {
    banks: Array<ListeningBank>;
    songs: Array<Song>;
    outDir: string;
    /** Recordings per song name, copied unchanged next to the renders and listed in their row. */
    originals?: Map<string, string>;
    /** `true`: `<song>-<bank>.ogg` in `outDir`; otherwise `<song>/<bank>.ogg`. */
    flat?: boolean;
    title?: string;
    sampleRate?: number;
    targetLufs?: number;
    ceilingDbtp?: number;
    quality?: number;
    /** Called after each written render. */
    progress?: (render: ListeningRender) => void;
}

/** `renders.json`: what an index lists, kept so later runs into the same directory add to it. */
interface RendersFile {
    title: string;
    sampleRate: number;
    songs: Array<string>;
    banks: Array<ListeningBank>;
    renders: Array<ListeningRender>;
    originals: Array<OriginalRecording>;
}

export interface ListeningResult {
    indexPath: string;
    renders: Array<ListeningRender>;
    originals: Array<OriginalRecording>;
}

/**
 * `[label=]a.sf3[+b.sf3...]`: one bank, or a stack loaded in order. Without a label the last
 * bank's file name without extension is the label.
 */
export function parseBankArgument(arg: string): ListeningBank {
    const eq = arg.indexOf('=');
    const paths = (eq > 0 ? arg.slice(eq + 1) : arg).split('+').filter(p => p.length > 0);
    const label = eq > 0 ? arg.slice(0, eq) : fileStem(paths[paths.length - 1]);
    return { label, paths };
}

function fileStem(path: string): string {
    return basename(path, extname(path));
}

function indexColumn(bank: ListeningBank): IndexColumn {
    const stems = bank.paths.map(fileStem).reverse();
    return stems.length > 1 ? { label: bank.label, layers: stems } : { label: bank.label };
}

/** The previous `renders.json` of `outDir`; files written before stacks existed list one `path` per bank. */
function loadRendersFile(outDir: string): RendersFile | null {
    const path = join(outDir, 'renders.json');
    if (!existsSync(path)) {
        return null;
    }
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<Omit<RendersFile, 'banks'>> & {
        banks?: Array<{ label: string; paths?: Array<string>; path?: string }>;
    };
    const renders = raw.renders ?? [];
    return {
        title: raw.title ?? '',
        sampleRate: raw.sampleRate ?? 44100,
        songs: raw.songs ?? [...new Set(renders.map(r => r.song))],
        banks: (raw.banks ?? []).map(b => ({ label: b.label, paths: b.paths ?? (b.path ? [b.path] : []) })),
        renders,
        originals: raw.originals ?? []
    };
}

function mergeBy<T>(previous: Array<T>, next: Array<T>, key: (item: T) => string): Array<T> {
    const merged = new Map(previous.map(item => [key(item), item]));
    for (const item of next) {
        merged.set(key(item), item);
    }
    return [...merged.values()];
}

function fileSafe(s: string): string {
    return s.replace(/[^A-Za-z0-9._-]+/g, '_');
}

/**
 * Renders every song with every bank (alphaSynth, GS reverb Hall 2 + chorus 1), normalizes each
 * render with `normalization`, encodes it as Ogg Vorbis and writes `index.html` and `renders.json`
 * into `outDir`. Original recordings are copied byte for byte and only measured. An existing
 * `renders.json` in `outDir` is merged: its songs, banks, renders and originals stay listed unless
 * this run replaces them (same song, bank label or song × bank).
 */
export async function renderListening(options: ListeningOptions): Promise<ListeningResult> {
    const sampleRate = options.sampleRate ?? 44100;
    const renders: Array<ListeningRender> = [];
    for (const bank of options.banks) {
        const engine = new AlphaSynthEngine(
            bank.paths.map(p => new Uint8Array(readFileSync(p))),
            sampleRate,
            false
        );
        for (const song of options.songs) {
            const r = engine.renderSong(song.midi, true);
            const raw = await ebur128(wavFloat32(r.samples, sampleRate));
            const norm = normalization(raw.lufs, raw.truePeak, options.targetLufs, options.ceilingDbtp);
            const ogg = encodeOgg(applyGain(r.samples, norm.gainDb), sampleRate, options.quality);
            const file = options.flat
                ? `${fileSafe(song.name)}-${fileSafe(bank.label)}.ogg`
                : `${fileSafe(song.name)}/${fileSafe(bank.label)}.ogg`;
            const path = join(options.outDir, file);
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, ogg);
            const encoded = await ebur128(ogg, 'ogg');
            const render: ListeningRender = {
                song: song.name,
                bank: bank.label,
                file,
                seconds: Number((r.samples.length / 2 / sampleRate).toFixed(2)),
                rawLufs: raw.lufs,
                rawTruePeak: raw.truePeak,
                normalization: norm,
                lufs: encoded.lufs,
                truePeak: encoded.truePeak,
                nanSamples: r.nanSamples
            };
            renders.push(render);
            options.progress?.(render);
        }
    }
    const originals: Array<OriginalRecording> = [];
    for (const [song, source] of options.originals ?? []) {
        const name = `original${extname(source)}`;
        const file = options.flat ? `${fileSafe(song)}-${name}` : `${fileSafe(song)}/${name}`;
        const path = join(options.outDir, file);
        mkdirSync(dirname(path), { recursive: true });
        copyFileSync(source, path);
        const m = await ebur128(new Uint8Array(readFileSync(path)), extname(source).slice(1).toLowerCase());
        originals.push({ song, file, lufs: m.lufs, truePeak: m.truePeak });
    }
    const previous = loadRendersFile(options.outDir);
    const merged: RendersFile = {
        title: options.title ?? (previous?.title || 'alphaTab soundfont A/B'),
        sampleRate,
        songs: [...new Set([...(previous?.songs ?? []), ...options.songs.map(s => s.name)])],
        banks: mergeBy(previous?.banks ?? [], options.banks, b => b.label),
        renders: mergeBy(previous?.renders ?? [], renders, r => `${r.song}\u0000${r.bank}`),
        originals: mergeBy(previous?.originals ?? [], originals, o => o.song)
    };
    const indexPath = join(options.outDir, 'index.html');
    writeFileSync(
        indexPath,
        indexHtml(merged.title, merged.songs, merged.banks.map(indexColumn), merged.renders, merged.originals)
    );
    writeFileSync(join(options.outDir, 'renders.json'), `${JSON.stringify(merged, null, 1)}\n`);
    return { indexPath, renders, originals };
}

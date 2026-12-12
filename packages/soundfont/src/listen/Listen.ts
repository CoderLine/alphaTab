import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { indexHtml, type ListeningRender, type OriginalRecording } from 'src/listen/IndexPage';
import { applyGain, encodeOgg, normalization } from 'src/listen/Normalize';
import type { Song } from 'src/listen/Song';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { ebur128 } from 'src/measure/Loudness';
import { wavFloat32 } from 'src/measure/Phrase';

/** A bank to compare, with the label shown in the index. */
export interface ListeningBank {
    label: string;
    path: string;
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

export interface ListeningResult {
    indexPath: string;
    renders: Array<ListeningRender>;
    originals: Array<OriginalRecording>;
}

/** `label=path`, or a path labelled with its file name without extension. */
export function parseBankArgument(arg: string): ListeningBank {
    const eq = arg.indexOf('=');
    if (eq > 0) {
        return { label: arg.slice(0, eq), path: arg.slice(eq + 1) };
    }
    return { label: basename(arg, extname(arg)), path: arg };
}

function fileSafe(s: string): string {
    return s.replace(/[^A-Za-z0-9._-]+/g, '_');
}

/**
 * Renders every song with every bank (alphaSynth, GS reverb Hall 2 + chorus 1), normalizes each
 * render with `normalization`, encodes it as Ogg Vorbis and writes `index.html` and `renders.json`
 * into `outDir`. Original recordings are copied byte for byte and only measured.
 */
export async function renderListening(options: ListeningOptions): Promise<ListeningResult> {
    const sampleRate = options.sampleRate ?? 44100;
    const renders: Array<ListeningRender> = [];
    for (const bank of options.banks) {
        const engine = new AlphaSynthEngine(new Uint8Array(readFileSync(bank.path)), sampleRate, false);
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
    const indexPath = join(options.outDir, 'index.html');
    const title = options.title ?? 'alphaTab soundfont A/B';
    writeFileSync(
        indexPath,
        indexHtml(
            title,
            options.songs.map(s => s.name),
            options.banks.map(b => b.label),
            renders,
            originals
        )
    );
    writeFileSync(
        join(options.outDir, 'renders.json'),
        `${JSON.stringify({ title, sampleRate, banks: options.banks, renders, originals }, null, 1)}\n`
    );
    return { indexPath, renders, originals };
}

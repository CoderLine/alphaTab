import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseBankArgument, renderListening } from 'src/listen/Listen';
import { phraseSong } from 'src/listen/Phrases';
import { loadSong, type Song } from 'src/listen/Song';

/** npm runs workspace scripts in the package directory; relative arguments refer to where npm was started. */
const invokedFrom = process.env.INIT_CWD ?? process.cwd();

const { values } = parseArgs({
    options: {
        banks: { type: 'string' },
        songs: { type: 'string' },
        phrase: { type: 'string' },
        out: { type: 'string' },
        original: { type: 'string', multiple: true },
        flat: { type: 'boolean', default: false },
        title: { type: 'string' }
    }
});

const list = (v: string | undefined): Array<string> => (v ?? '').split(',').filter(s => s.length > 0);

if (!values.banks || !values.out || (!values.songs && !values.phrase)) {
    console.error(
        'usage: listen --banks <[label=]a.sf3[+b.sf3...],...> (--songs <song.mid|score.gp|score.musicxml,...> | --phrase <program,...>) --out <dir> [--original <song>=<recording.ogg>]... [--flat] [--title text]'
    );
    process.exit(2);
}

const banks = list(values.banks).map(parseBankArgument);
for (const b of banks) {
    b.paths = b.paths.map(p => resolve(invokedFrom, p));
    for (const p of b.paths) {
        if (!existsSync(p)) {
            console.error(`bank not found: ${p}`);
            process.exit(2);
        }
    }
}
const songs: Array<Song> = [
    ...list(values.songs).map(s => loadSong(resolve(invokedFrom, s))),
    ...list(values.phrase).map(p => phraseSong(Number(p)))
];

const originals = new Map<string, string>();
for (const o of values.original ?? []) {
    const eq = o.indexOf('=');
    const path = resolve(invokedFrom, o.slice(eq + 1));
    if (eq <= 0 || !existsSync(path)) {
        console.error(`--original expects <song>=<existing file>: ${o}`);
        process.exit(2);
    }
    originals.set(o.slice(0, eq), path);
}

const result = await renderListening({
    banks,
    songs,
    originals,
    outDir: resolve(invokedFrom, values.out),
    flat: values.flat,
    title: values.title,
    progress: r =>
        console.log(
            `${r.song.padEnd(24)} ${r.bank.padEnd(16)} ${r.seconds.toFixed(1).padStart(6)} s  raw ${r.rawLufs.toFixed(1)} LUFS ${r.rawTruePeak.toFixed(1)} dBTP  gain ${r.normalization.gainDb.toFixed(1)} dB (${r.normalization.boundBy})  ogg ${r.lufs.toFixed(1)} LUFS ${r.truePeak.toFixed(1)} dBTP${r.nanSamples > 0 ? `  NaN x${r.nanSamples}` : ''}`
        )
});
console.log(`wrote ${result.indexPath}`);

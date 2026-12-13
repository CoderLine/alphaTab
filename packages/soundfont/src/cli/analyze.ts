import { readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { analyzeSongs } from 'src/analyze/Analyze';
import { loadAnalyzedSong } from 'src/analyze/SongParts';
import { parseBankArgument } from 'src/listen/Listen';

const invokedFrom = process.env.INIT_CWD ?? process.cwd();

const { values } = parseArgs({
    options: {
        banks: { type: 'string' },
        songs: { type: 'string' },
        out: { type: 'string' },
        window: { type: 'string', default: '60' },
        excerpts: { type: 'string' },
        'excerpt-banks': { type: 'string' }
    }
});

const list = (v: string | undefined): Array<string> => (v ?? '').split(',').filter(s => s.length > 0);

if (!values.banks || !values.songs || !values.out) {
    console.error(
        'usage: analyze --banks <[label=]a.sf3[+b.sf3...],...> --songs <score,...> --out <data.json> [--window 60] [--excerpts <dir>] [--excerpt-banks label,...]'
    );
    process.exit(2);
}

const banks = list(values.banks).map(parseBankArgument);
for (const b of banks) {
    b.paths = b.paths.map(p => resolve(invokedFrom, p));
}
const songs = list(values.songs).map(s => {
    const path = resolve(invokedFrom, s);
    return loadAnalyzedSong(basename(path, extname(path)), new Uint8Array(readFileSync(path)));
});
const excerptBanks = list(values['excerpt-banks']);
const result = await analyzeSongs({
    banks,
    songs,
    windowSeconds: Number(values.window),
    excerptsDir: values.excerpts ? resolve(invokedFrom, values.excerpts) : undefined,
    excerptBanks: excerptBanks.length > 0 ? excerptBanks : undefined,
    progress: line => console.log(line)
});
writeFileSync(resolve(invokedFrom, values.out), `${JSON.stringify(result, null, 1)}\n`);
console.log(`wrote ${resolve(invokedFrom, values.out)}`);

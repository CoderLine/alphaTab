import { readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { songPartLevels } from 'src/analyze/Analyze';
import { loadAnalyzedSong } from 'src/analyze/SongParts';
import { type OutputName, OutputNames } from 'src/manifest/Model';
import { Manifests } from 'src/manifests/Registry';
import {
    type CombinedSuggestion,
    combineWithSongs,
    formatSongCheck,
    formatSuggestions,
    ReferenceOffsetDb,
    songDeviations,
    suggestAttenuation
} from 'src/measure/Calibrate';
import { AlphaSynthEngine } from 'src/measure/Engine';
import {
    DefaultReferencePath,
    type LoudnessEntry,
    measureAgainstBank,
    measureLoudness,
    type PhraseMethod
} from 'src/measure/Loudness';

const invokedFrom = process.env.INIT_CWD ?? process.cwd();
const repoRoot = resolve(import.meta.dirname, '../../../..');

const DefaultReferenceBank = resolve(repoRoot, 'website/static/files/soundfonts/GeneralUser-GS.v2.0.3.sf3');
const DefaultSongs = [
    'website/static/files/iron-waltz.gp',
    'packages/alphatab/test-data/guitarpro5/canon.gp5',
    'packages/alphatab/test-data/guitarpro4/fade-to-black.gp4',
    'website/static/files/Bach_Prelude_BWV999.gp',
    'website/static/files/pachelbel-canon-ensemble.gp',
    'packages/alphatab/test-data/musicxml-samples/Dichterliebe01.xml',
    'packages/alphatab/test-data/musicxml-samples/MozartPianoSonata.xml',
    'packages/alphatab/test-data/guitarpro5/nightwish.gp5'
].map(p => resolve(repoRoot, p));

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        manifest: { type: 'string', default: 'pilot' },
        method: { type: 'string', default: 'register' },
        'reference-bank': { type: 'string', default: DefaultReferenceBank },
        reference: { type: 'string', default: DefaultReferencePath },
        songs: { type: 'string' },
        window: { type: 'string', default: '60' },
        'song-cap': { type: 'string', default: '1.5' },
        tolerance: { type: 'string', default: '1' },
        headroom: { type: 'string', default: '2' },
        output: { type: 'string' },
        json: { type: 'string' }
    }
});

const manifest = Manifests[values.manifest!]?.manifest;
const method = values.method as PhraseMethod;
if (positionals.length !== 1 || manifest === undefined || (method !== 'register' && method !== 'a1')) {
    console.error(
        [
            `usage: calibrate [--manifest ${Object.keys(Manifests).join('|')}] <bank.sf2|bank.sf3|measure.json> [--output small|medium]`,
            '         [--method register|a1] [--reference-bank reference.sf3 (register)] [--reference loudness.json (a1)]',
            '         [--songs score,...|none] [--window 60] [--song-cap LU] [--tolerance LU] [--headroom dB] [--json out.json]',
            '  register (default): every program is measured in its register, the reference bank with the same phrases;',
            '  the songs (default: the 8 test songs) check the result in the mixes. a1: the C3–C5 phrase against a loudness file.'
        ].join('\n')
    );
    process.exit(2);
}

const input = resolve(invokedFrom, positionals[0]);
const referenceBank = resolve(invokedFrom, values['reference-bank']!);
const bankFile = !input.endsWith('.json');
let measured: Array<LoudnessEntry>;
if (!bankFile) {
    measured = (JSON.parse(readFileSync(input, 'utf8')) as { results: Array<LoudnessEntry> }).results;
} else {
    const engine = new AlphaSynthEngine(new Uint8Array(readFileSync(input)));
    measured =
        method === 'register'
            ? await measureAgainstBank(
                  engine,
                  new AlphaSynthEngine(new Uint8Array(readFileSync(referenceBank))),
                  false,
                  ReferenceOffsetDb
              )
            : await measureLoudness(engine, false, values.reference!, ReferenceOffsetDb);
}
const tolerance = Number(values.tolerance);
const output = (values.output ?? OutputNames.find(o => positionals[0].includes(`-${o}.`))) as OutputName | undefined;
const suggestions = suggestAttenuation(manifest, measured, {
    toleranceLu: tolerance,
    headroomDb: Number(values.headroom),
    output
});
console.log(
    `Suggested InitialAttenuation changes (${values.manifest} manifest, ${positionals[0]}, ${output ?? 'all'} instruments, ${method} phrases against ${method === 'register' ? basename(referenceBank) : values.reference}); the manifest is not changed.\n`
);
console.log(formatSuggestions(suggestions, tolerance));

let combined: Array<CombinedSuggestion> | undefined;
const songPaths = values.songs === 'none' ? [] : values.songs ? values.songs.split(',') : DefaultSongs;
if (bankFile && songPaths.length > 0) {
    const songs = songPaths.map(s => {
        const path = resolve(invokedFrom, s);
        return loadAnalyzedSong(basename(path, extname(path)), new Uint8Array(readFileSync(path)));
    });
    const window = Number(values.window);
    const levels = (path: string) =>
        songPartLevels(new AlphaSynthEngine(new Uint8Array(readFileSync(path)), 44100, false), songs, window);
    const deviations = songDeviations(await levels(input), await levels(referenceBank), ReferenceOffsetDb);
    combined = combineWithSongs(suggestions, deviations, { capLu: Number(values['song-cap']), toleranceLu: tolerance });
    console.log(
        `Song check: ${songs.length} songs, densest ${window} s windows, effects on, against ${basename(referenceBank)}.\n`
    );
    console.log(formatSongCheck(combined));
}
if (values.json) {
    writeFileSync(
        resolve(invokedFrom, values.json),
        `${JSON.stringify({ bank: input, method, output: output ?? null, measured, suggestions: combined ?? suggestions }, null, 1)}\n`
    );
}

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Manifests } from 'src/manifests/Registry';
import { formatSuggestions, suggestAttenuation } from 'src/measure/Calibrate';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { DefaultReferencePath, type LoudnessEntry, measureLoudness } from 'src/measure/Loudness';

const invokedFrom = process.env.INIT_CWD ?? process.cwd();

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        manifest: { type: 'string', default: 'pilot' },
        reference: { type: 'string', default: DefaultReferencePath },
        tolerance: { type: 'string', default: '1' },
        headroom: { type: 'string', default: '2' }
    }
});

const manifest = Manifests[values.manifest!]?.manifest;
if (positionals.length !== 1 || manifest === undefined) {
    console.error(
        `usage: calibrate [--manifest ${Object.keys(Manifests).join('|')}] <bank.sf2|bank.sf3|measure.json> [--reference loudness.json] [--tolerance LU] [--headroom dB]`
    );
    process.exit(2);
}

const input = resolve(invokedFrom, positionals[0]);
let measured: Array<LoudnessEntry>;
if (input.endsWith('.json')) {
    measured = (JSON.parse(readFileSync(input, 'utf8')) as { results: Array<LoudnessEntry> }).results;
} else {
    const engine = new AlphaSynthEngine(new Uint8Array(readFileSync(input)));
    measured = await measureLoudness(engine, false, values.reference!);
}
const tolerance = Number(values.tolerance);
const suggestions = suggestAttenuation(manifest, measured, {
    toleranceLu: tolerance,
    headroomDb: Number(values.headroom)
});
console.log(
    `Suggested InitialAttenuation changes (${values.manifest} manifest, ${positionals[0]}); the manifest is not changed.\n`
);
console.log(formatSuggestions(suggestions, tolerance));

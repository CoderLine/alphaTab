import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type OutputName, OutputNames } from 'src/manifest/Model';
import { Manifests } from 'src/manifests/Registry';
import { formatSuggestions, ReferenceOffsetDb, suggestAttenuation } from 'src/measure/Calibrate';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { DefaultReferencePath, type LoudnessEntry, measureLoudness } from 'src/measure/Loudness';

const invokedFrom = process.env.INIT_CWD ?? process.cwd();

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        manifest: { type: 'string', default: 'pilot' },
        reference: { type: 'string', default: DefaultReferencePath },
        tolerance: { type: 'string', default: '1' },
        headroom: { type: 'string', default: '2' },
        output: { type: 'string' }
    }
});

const manifest = Manifests[values.manifest!]?.manifest;
if (positionals.length !== 1 || manifest === undefined) {
    console.error(
        `usage: calibrate [--manifest ${Object.keys(Manifests).join('|')}] <bank.sf2|bank.sf3|measure.json> [--reference loudness.json] [--tolerance LU] [--headroom dB] [--output small|medium]`
    );
    process.exit(2);
}

const input = resolve(invokedFrom, positionals[0]);
let measured: Array<LoudnessEntry>;
if (input.endsWith('.json')) {
    measured = (JSON.parse(readFileSync(input, 'utf8')) as { results: Array<LoudnessEntry> }).results;
} else {
    const engine = new AlphaSynthEngine(new Uint8Array(readFileSync(input)));
    measured = await measureLoudness(engine, false, values.reference!, ReferenceOffsetDb);
}
const tolerance = Number(values.tolerance);
const output = (values.output ?? OutputNames.find(o => positionals[0].includes(`-${o}.`))) as OutputName | undefined;
const suggestions = suggestAttenuation(manifest, measured, {
    toleranceLu: tolerance,
    headroomDb: Number(values.headroom),
    output
});
console.log(
    `Suggested InitialAttenuation changes (${values.manifest} manifest, ${positionals[0]}, ${output ?? 'all'} instruments); the manifest is not changed.\n`
);
console.log(formatSuggestions(suggestions, tolerance));

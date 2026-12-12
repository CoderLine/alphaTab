import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { DefaultReferencePath, measureLoudness } from 'src/measure/Loudness';

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        effects: { type: 'boolean', default: false },
        reference: { type: 'string', default: DefaultReferencePath },
        json: { type: 'string' }
    }
});

if (positionals.length !== 1) {
    console.error('usage: measure <bank.sf2|bank.sf3> [--effects] [--reference loudness.json] [--json out.json]');
    process.exit(2);
}

const engine = new AlphaSynthEngine(new Uint8Array(readFileSync(positionals[0])));
const results = await measureLoudness(engine, values.effects!, values.reference!);
const silentFloor = -69;
console.log(`kind     n    LUFS     truePeak  reference  delta   (effects ${values.effects ? 'on' : 'off'})`);
for (const r of results) {
    if (r.kind === 'drum' && !(r.lufs > silentFloor)) {
        continue;
    }
    console.log(
        `${r.kind.padEnd(8)} ${String(r.n).padEnd(4)} ${r.lufs.toFixed(1).padStart(6)}   ${r.truePeak.toFixed(1).padStart(6)}    ${(r.referenceLufs?.toFixed(1) ?? '-').padStart(6)}    ${r.deltaLu === undefined ? '-' : (r.deltaLu > 0 ? '+' : '') + r.deltaLu.toFixed(1)}${r.nanSamples > 0 ? `  NaN x${r.nanSamples}` : ''}`
    );
}
if (values.json) {
    writeFileSync(
        values.json,
        `${JSON.stringify({ bank: positionals[0], effects: values.effects, reference: values.reference, results }, null, 1)}\n`
    );
}

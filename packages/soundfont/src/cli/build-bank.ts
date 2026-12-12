import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { BudgetGateError } from 'src/build/Budget';
import { buildOutput, formatBudget } from 'src/build/BuildBank';
import { DefaultRegisterPath } from 'src/build/Register';
import { ValidationError } from 'src/build/Validate';
import { type OutputName, OutputNames } from 'src/manifest/Model';
import { manifestByName } from 'src/manifests/Registry';

const packageRoot = resolve(import.meta.dirname, '../..');
/** npm runs workspace scripts in the package directory; relative arguments refer to where npm was started. */
const invokedFrom = process.env.INIT_CWD ?? process.cwd();

const { values } = parseArgs({
    options: {
        output: { type: 'string' },
        manifest: { type: 'string', default: 'demo' },
        out: { type: 'string', default: resolve(packageRoot, 'out') },
        register: { type: 'string', default: process.env.AT_SOUNDFONT_REGISTER ?? DefaultRegisterPath },
        masters: { type: 'string', default: resolve(packageRoot, 'masters') },
        'no-fluidsynth': { type: 'boolean', default: false }
    }
});

const outputs: Array<OutputName> =
    values.output === undefined ? [...OutputNames] : (values.output.split(',') as Array<OutputName>);
for (const o of outputs) {
    if (!OutputNames.includes(o)) {
        console.error(`unknown output ${o}; expected ${OutputNames.join('|')}`);
        process.exit(2);
    }
}

let selected: ReturnType<typeof manifestByName>;
try {
    selected = manifestByName(values.manifest!);
} catch (e) {
    console.error((e as Error).message);
    process.exit(2);
}

let failed = false;
for (const output of outputs) {
    const t0 = performance.now();
    try {
        const r = buildOutput({
            manifest: selected.manifest,
            output,
            outDir: resolve(invokedFrom, values.out!),
            mastersRoot: resolve(invokedFrom, values.masters!),
            registerPath: resolve(invokedFrom, values.register!),
            cacheDir: resolve(packageRoot, 'cache'),
            baseName: selected.baseName,
            fluidSynth: !values['no-fluidsynth']
        });
        console.log(formatBudget(r.budget));
        for (const v of r.validation) {
            const a = v.alphaSynth.map(p => `${p.bank}:${p.program} ${p.rmsDb.toFixed(1)} dB`).join(', ');
            const f = v.fluidSynth.map(p => `${p.bank}:${p.program} ${p.rmsDb.toFixed(1)} dB`).join(', ');
            console.log(`validated ${v.file}\n  alphaSynth RMS: ${a}\n  fluidsynth RMS: ${f}`);
        }
        console.log(`wrote ${r.sf2Path}, ${r.sf3Path}, ${r.noticePath}, ${r.provenancePath}`);
        console.log(`${output} built in ${Math.round(performance.now() - t0)} ms\n`);
    } catch (e) {
        failed = true;
        if (e instanceof BudgetGateError) {
            console.error(formatBudget(e.report));
        } else if (e instanceof ValidationError) {
            console.error(e.message);
        } else {
            console.error((e as Error).message);
        }
    }
}
process.exit(failed ? 1 : 0);

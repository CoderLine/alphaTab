import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { BuildCache } from 'src/build/Ffmpeg';
import { lowestInaudibleQuality } from 'src/reduce/Adaptive';
import { closedLoopQualities, type ItemVerdict } from 'src/reduce/Assign';
import { type Bank, readBank, stripBank, writeBank } from 'src/reduce/Bank';
import type { Difference } from 'src/reduce/Compare';
import { encodeBank, repackBank, trimAfterLoop } from 'src/reduce/Encode';
import { ClosedLoopNote, type ReduceManifest } from 'src/reduce/Manifest';
import { GeneralUserManifest } from 'src/reduce/manifests/GeneralUser';
import { fetchSource } from 'src/sources/Fetch';

/** npm runs workspace scripts in the package directory; relative arguments refer to where npm was started. */
const invokedFrom = process.env.INIT_CWD ?? process.cwd();
const packageRoot = resolve(import.meta.dirname, '../..');
const Manifests: Record<string, ReduceManifest> = { [GeneralUserManifest.name]: GeneralUserManifest };

const { values } = parseArgs({
    options: {
        manifest: { type: 'string', default: GeneralUserManifest.name },
        sources: { type: 'string', default: resolve(packageRoot, 'cache/sources') },
        sf2: { type: 'string' },
        sf3: { type: 'string' },
        out: { type: 'string' },
        qualities: { type: 'string', default: '2,3,4,5,6' },
        steps: { type: 'string', default: 'shipped' },
        relabel: { type: 'string' },
        'trim-qualities': { type: 'string', default: '' },
        verdicts: { type: 'string', default: '' }
    }
});
const manifest = Manifests[values.manifest];
const steps = new Set(values.steps.split(','));
const needsSf3 = steps.has('1') || steps.has('2');
if (!manifest || !values.out || (needsSf3 && !values.sf3)) {
    console.error(
        `usage: reduce-bank --out <dir> [--manifest ${Object.keys(Manifests).join('|')}] [--steps shipped,1,2,3,adaptive,closed-loop] [--sf2 <source.sf2>] [--sf3 <source.sf3>, for steps 1 and 2] [--qualities 2,3,...] [--verdicts a.json,...]`
    );
    process.exit(2);
}
const out = resolve(invokedFrom, values.out);
mkdirSync(out, { recursive: true });
const cache = new BuildCache(join(out, 'cache'));
const fetched = (spec: ReduceManifest['source']): string =>
    fetchSource(spec, resolve(invokedFrom, values.sources), { sha256: { ...manifest.sha256 }, masters: {} }).path;
const license = fetched(manifest.license);
const sizes: Array<Record<string, unknown>> = [];

function emit(name: string, bank: Bank, sf3: boolean, note: string): void {
    const { bytes, stats } = writeBank({ ...bank, info: manifest.relabel(bank.info, note) }, sf3);
    copyFileSync(license, join(out, manifest.licenseOutput));
    writeFileSync(join(out, name), bytes);
    const decodedBytes = bank.samples.reduce((n, s) => n + (s.pcm.length + 4) * 2, 0);
    sizes.push({ name, ...stats, mb: stats.bytes / 1e6, decodedMb: decodedBytes / 1e6, note });
    console.log(
        `${name.padEnd(28)} ${(stats.bytes / 1e6).toFixed(3).padStart(7)} MB  streams ${String(stats.streams).padStart(4)}  raw ${String(stats.rawSamples).padStart(4)}  shared ${stats.sharedSamples}  ${note}`
    );
}

if (values.relabel) {
    for (const entry of values.relabel.split(',')) {
        const [name, note] = entry.split('=');
        emit(name, readBank(join(out, name)), name.endsWith('.sf3'), note);
    }
    process.exit(0);
}

const fullSf2 = readBank(values.sf2 ? resolve(invokedFrom, values.sf2) : fetched(manifest.source));
const gmSf2 = stripBank(fullSf2, manifest.keep);
console.log(
    `source: ${fullSf2.hydra.presetHeaders.length - 1} presets, ${fullSf2.hydra.instHeaders.length - 1} instruments, ${fullSf2.samples.length} samples; kept: ${gmSf2.hydra.presetHeaders.length - 1} presets, ${gmSf2.hydra.instHeaders.length - 1} instruments, ${gmSf2.samples.length} samples`
);
const gmSf3 = values.sf3 ? stripBank(readBank(resolve(invokedFrom, values.sf3)), manifest.keep) : null;
if (gmSf3) {
    const frameMismatch = gmSf2.samples.filter((s, i) => s.pcm.length !== gmSf3.samples[i].pcm.length).length;
    console.log(`SF3 vs SF2 sample length mismatches: ${frameMismatch}`);
}

if (steps.has('shipped')) {
    const names = new Set(gmSf2.samples.map(s => s.name));
    const unassigned = [...names].filter(n => manifest.qualities[n] === undefined);
    const unknown = Object.keys(manifest.qualities).filter(n => !names.has(n));
    if (unassigned.length > 0 || unknown.length > 0) {
        console.error(
            `the stored qualities do not match the kept samples: without quality ${unassigned.join(', ') || '-'}; unknown ${unknown.join(', ') || '-'}`
        );
        process.exit(1);
    }
    emit(
        manifest.output,
        encodeBank(gmSf2, s => manifest.qualities[s.name], cache),
        true,
        ClosedLoopNote
    );
}
if (steps.has('1')) {
    emit('step1-gm.sf2', gmSf2, false, 'GM set, original PCM');
    emit('step1-gm.sf3', gmSf3!, true, "GM set, GeneralUser's streams unchanged");
}
if (steps.has('2')) {
    emit(
        'step2-gm-repack.sf3',
        repackBank(gmSf3!, 'alphaSynth+ffmpeg'),
        true,
        'streams re-packed losslessly, storage rule'
    );
}
if (steps.has('3')) {
    const trimmed = trimAfterLoop(gmSf2);
    console.log(`trim after loop: ${trimmed.trimmedFrames} frames dropped`);
    emit('step3-gm-trim.sf2', trimmed.bank, false, 'original PCM cut after the loop end of always-looping samples');
    for (const q of values['trim-qualities']
        .split(',')
        .filter(s => s.length > 0)
        .map(Number)) {
        emit(
            `step3-gm-trim-q${q}.sf3`,
            encodeBank(trimmed.bank, () => q, cache),
            true,
            `samples cut after the loop end of always-looping samples, re-encoded with libvorbis q${q} and re-packed losslessly`
        );
    }
    for (const q of values.qualities
        .split(',')
        .filter(s => s.length > 0)
        .map(Number)) {
        emit(
            `step3-gm-q${q}.sf3`,
            encodeBank(gmSf2, () => q, cache),
            true,
            `libvorbis q${q} from the SF2, re-packed, storage rule`
        );
    }
}
if (steps.has('adaptive')) {
    const trimmed = trimAfterLoop(gmSf2).bank;
    const ladder = [0, 1, 2, 3, 4, 5, 6];
    const chosen = trimmed.samples.map(s => ({ name: s.name, ...lowestInaudibleQuality(s, ladder, cache) }));
    const histogram = ladder.map(q => chosen.filter(c => c.quality === q).length);
    console.log(`adaptive quality per sample, q${ladder.join('/q')}: ${histogram.join('/')}`);
    writeFileSync(join(out, 'adaptive-quality.json'), JSON.stringify(chosen, null, 1));
    emit(
        'step3-gm-adaptive.sf3',
        encodeBank(trimmed, (_, i) => chosen[i].quality, cache),
        true,
        'samples cut after the loop end of always-looping samples, re-encoded per sample with the lowest libvorbis quality (q0-q6) whose error stays below its own masking threshold, re-packed losslessly'
    );
}
if (steps.has('closed-loop')) {
    const byItem = new Map<string, ItemVerdict>();
    for (const file of values.verdicts.split(',').filter(f => f.length > 0)) {
        const rows: Array<Difference & { item: string; bank: string }> = JSON.parse(
            readFileSync(resolve(invokedFrom, file), 'utf-8')
        ).rows;
        for (const r of rows) {
            const q = /^q(\d+)$/.exec(r.bank);
            if (q === null || r.item.startsWith('song')) {
                continue;
            }
            const v = byItem.get(r.item) ?? { item: r.item, byQuality: new Map<number, Difference>() };
            v.byQuality.set(Number(q[1]), r);
            byItem.set(r.item, v);
        }
    }
    const qualities = closedLoopQualities(gmSf2, [...byItem.values()], 4);
    const ladder = [...new Set(qualities)].sort((a, b) => a - b);
    console.log(
        `closed-loop quality per sample: ${ladder.map(q => `q${q} ${qualities.filter(x => x === q).length}`).join(', ')}`
    );
    writeFileSync(
        join(out, 'closed-loop-quality.json'),
        `${JSON.stringify(Object.fromEntries(gmSf2.samples.map((s, i) => [s.name, qualities[i]])), null, 4)}\n`
    );
    emit(
        'step3-gm-closed-loop.sf3',
        encodeBank(gmSf2, (_, i) => qualities[i], cache),
        true,
        ClosedLoopNote
    );
}
writeFileSync(join(out, `sizes-${values.steps.replaceAll(',', '')}.json`), JSON.stringify(sizes, null, 2));

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { BuildCache } from 'src/build/Ffmpeg';
import { type Bank, readBank, stripBank, writeBank } from 'src/reduce/Bank';
import { lowestInaudibleQuality } from 'src/reduce/Adaptive';
import { closedLoopQualities, type ItemVerdict } from 'src/reduce/Assign';
import type { Difference } from 'src/reduce/Compare';
import { encodeBank, repackBank, trimAfterLoop } from 'src/reduce/Encode';

/** npm runs workspace scripts in the package directory; relative arguments refer to where npm was started. */
const invokedFrom = process.env.INIT_CWD ?? process.cwd();

const { values } = parseArgs({
    options: {
        sf2: { type: 'string' },
        sf3: { type: 'string' },
        out: { type: 'string' },
        qualities: { type: 'string', default: '2,3,4,5,6' },
        steps: { type: 'string', default: '1,2,3' },
        relabel: { type: 'string' },
        'trim-qualities': { type: 'string', default: '' },
        verdicts: { type: 'string', default: '' }
    }
});
if (!values.sf2 || !values.sf3 || !values.out) {
    console.error(
        'usage: reduce-bank --sf2 <GeneralUser.sf2> --sf3 <GeneralUser.sf3> --out <dir> [--qualities 2,3,...]'
    );
    process.exit(2);
}
const out = resolve(invokedFrom, values.out);
mkdirSync(out, { recursive: true });
const cache = new BuildCache(join(out, 'cache'));
const SourceCommit = '684543d5e5efaef08d02be50dcda8d552478fa60';
const License = join(dirname(resolve(invokedFrom, values.sf2)), 'LICENSE.txt');
const gm = (bank: number, program: number): boolean => (bank === 0 && program < 128) || (bank === 128 && program === 0);
const sizes: Array<Record<string, unknown>> = [];

/** INFO of a reduced bank: GeneralUser's name, author credit and licence text, with what was changed. */
function subsetInfo(bank: Bank, note: string): Bank {
    return {
        ...bank,
        info: {
            ...bank.info,
            name: 'GeneralUser GS 2.0.3 (alphaTab GM subset)',
            engineers: 'S. Christian Collins',
            copyright: bank.info.copyright.length > 0 ? bank.info.copyright : '1997-2025 by S. Christian Collins',
            software: 'alphaTab reduce-bank',
            comment: `Reduced repack of GeneralUser GS 2.0.3 by S. Christian Collins: General MIDI bank 0 programs 0-127 and drum kit 128:0 only; ${note}. Original bank: https://github.com/mrbumpy409/GeneralUser-GS (commit ${SourceCommit}), https://www.schristiancollins.com. Original licence follows.\n\n${bank.info.comment.slice(bank.info.comment.indexOf('***'))}`
        }
    };
}

function emit(name: string, bank: Bank, sf3: boolean, note: string): void {
    const { bytes, stats } = writeBank(subsetInfo(bank, note), sf3);
    copyFileSync(License, join(out, 'LICENSE.txt'));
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

const fullSf2 = readBank(resolve(invokedFrom, values.sf2));
const fullSf3 = readBank(resolve(invokedFrom, values.sf3));
const gmSf2 = stripBank(fullSf2, gm);
const gmSf3 = stripBank(fullSf3, gm);
console.log(
    `GeneralUser: ${fullSf2.hydra.presetHeaders.length - 1} presets, ${fullSf2.hydra.instHeaders.length - 1} instruments, ${fullSf2.samples.length} samples; GM set: ${gmSf2.hydra.presetHeaders.length - 1} presets, ${gmSf2.hydra.instHeaders.length - 1} instruments, ${gmSf2.samples.length} samples`
);
const frameMismatch = gmSf2.samples.filter((s, i) => s.pcm.length !== gmSf3.samples[i].pcm.length).length;
console.log(`SF3 vs SF2 sample length mismatches: ${frameMismatch}`);

const steps = new Set(values.steps.split(','));
if (steps.has('1')) {
    emit('step1-gm.sf2', gmSf2, false, 'GM set, original PCM');
    emit('step1-gm.sf3', gmSf3, true, "GM set, GeneralUser's streams unchanged");
}
if (steps.has('2')) {
    emit(
        'step2-gm-repack.sf3',
        repackBank(gmSf3, 'alphaSynth+ffmpeg'),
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
        JSON.stringify(
            gmSf2.samples.map((s, i) => ({ name: s.name, quality: qualities[i] })),
            null,
            1
        )
    );
    emit(
        'step3-gm-closed-loop.sf3',
        encodeBank(gmSf2, (_, i) => qualities[i], cache),
        true,
        'samples re-encoded per sample with the lowest libvorbis quality at which every program or drum key using the sample renders within the masking threshold, re-packed losslessly'
    );
}
writeFileSync(join(out, `sizes-${values.steps.replaceAll(',', '')}.json`), JSON.stringify(sizes, null, 2));

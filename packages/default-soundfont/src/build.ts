import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readBank, stripBank, writeBank } from 'src/Bank';
import { encodeBank } from 'src/Encode';
import { BuildCache, requireLibvorbis, sha256 } from 'src/Ffmpeg';
import { CacheDir, fetchSources, keepPreset, readme, relabel, storedQualities } from 'src/GeneralUser';
import { validateWithAlphaSynth, validateWithFluidSynth } from 'src/Validate';

const target = resolve(import.meta.dirname, '../../alphatab/font/generaluser');

const { values } = parseArgs({ options: { fluidsynth: { type: 'boolean', default: false } } });

requireLibvorbis();
const sources = fetchSources();
const full = readBank(sources.sf2);
const gm = stripBank(full, keepPreset);
const qualities = storedQualities();
const names = new Set(gm.samples.map(s => s.name));
const unassigned = [...names].filter(n => qualities[n] === undefined);
const unknown = Object.keys(qualities).filter(n => !names.has(n));
if (unassigned.length > 0 || unknown.length > 0) {
    throw new Error(
        `the stored qualities do not match the kept samples (run search-qualities): without quality ${unassigned.join(', ') || '-'}; unknown ${unknown.join(', ') || '-'}`
    );
}

const encoded = encodeBank(gm, s => qualities[s.name], new BuildCache(join(CacheDir, 'vorbis')), true);
const { bytes, stats } = writeBank({ ...encoded, info: relabel(encoded.info) }, true);
validateWithAlphaSynth(bytes, encoded);

if (values.fluidsynth) {
    const staged = join(CacheDir, 'staging', 'default.sf3');
    mkdirSync(dirname(staged), { recursive: true });
    writeFileSync(staged, bytes);
    for (const warning of validateWithFluidSynth(staged)) {
        console.log(warning);
    }
}
const withoutTerminal = (records: number): number => records - 1;
const used = Object.values(qualities);
const readmeText = readme({
    source: {
        presets: withoutTerminal(full.hydra.presetHeaders.length),
        instruments: withoutTerminal(full.hydra.instHeaders.length),
        samples: full.samples.length,
        bytes: readFileSync(sources.sf2).length
    },
    kept: {
        presets: withoutTerminal(gm.hydra.presetHeaders.length),
        instruments: withoutTerminal(gm.hydra.instHeaders.length),
        samples: gm.samples.length
    },
    pcmSamples: encoded.samples.filter(s => s.ogg === null).length,
    minQuality: Math.min(...used),
    maxQuality: Math.max(...used),
    bytes: bytes.length
});

mkdirSync(target, { recursive: true });
writeFileSync(join(target, 'default.sf3'), bytes);
copyFileSync(sources.license, join(target, 'default-LICENSE.txt'));
writeFileSync(join(target, 'default-README.md'), readmeText);
console.log(
    `default.sf3: ${bytes.length} bytes, ${stats.streams} Vorbis streams, ${stats.rawSamples} PCM samples, sha256 ${sha256(bytes)}`
);
console.log(`written to ${target}`);

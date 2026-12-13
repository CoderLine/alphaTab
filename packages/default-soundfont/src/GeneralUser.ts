import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fetchPinned, type PinnedFile } from 'src/Fetch';
import type { Sf2Info } from 'src/Sf2Writer';

const Commit = '684543d5e5efaef08d02be50dcda8d552478fa60';
const Repository = `https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/${Commit}`;

/** GeneralUser GS 2.0.3 by S. Christian Collins as an SF2, the source of `default.sf3`. */
export const Source: PinnedFile = {
    url: `${Repository}/GeneralUser-GS.sf2`,
    sha256: '9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe'
};

/** The source's licence text, shipped unchanged as `default-LICENSE.txt`. */
export const License: PinnedFile = {
    url: `${Repository}/documentation/LICENSE.txt`,
    sha256: '7b32efefdf95ce38a043799f0659853ddc00fbaa14d8c50f0aca16b9b8b405be'
};

/** The package's git-ignored cache: downloaded sources and libvorbis streams. */
export const CacheDir: string = resolve(import.meta.dirname, '../cache');

/** Downloads the source bank and its licence into the cache when absent; both are checked against their sha256. */
export function fetchSources(): { sf2: string; license: string } {
    const dir = join(CacheDir, 'generaluser', Commit);
    return {
        sf2: fetchPinned(Source, join(dir, 'GeneralUser-GS.sf2')),
        license: fetchPinned(License, join(dir, 'LICENSE.txt'))
    };
}

/** The presets kept: General MIDI bank 0 programs 0-127 and drum kit 128:0. */
export function keepPreset(bank: number, program: number): boolean {
    return (bank === 0 && program < 128) || (bank === 128 && program === 0);
}

export const QualityFile: string = join(import.meta.dirname, 'generaluser.quality.json');

/** libvorbis quality per sample name of the kept samples, as `search-qualities` writes it. */
export function storedQualities(): Record<string, number> {
    return JSON.parse(readFileSync(QualityFile, 'utf-8'));
}

/** INFO of the reduced bank, from the INFO of the source. */
export function relabel(info: Sf2Info): Sf2Info {
    return {
        ...info,
        name: 'GeneralUser GS 2.0.3 (alphaTab GM subset)',
        engineers: 'S. Christian Collins',
        copyright: info.copyright.length > 0 ? info.copyright : '1997-2025 by S. Christian Collins',
        software: 'alphaTab default-soundfont build',
        comment: `Reduced repack of GeneralUser GS 2.0.3 by S. Christian Collins: General MIDI bank 0 programs 0-127 and drum kit 128:0 only; samples re-encoded per sample with the lowest libvorbis quality at which every program or drum key using the sample renders within the masking threshold, re-packed losslessly. Original bank: https://github.com/mrbumpy409/GeneralUser-GS (commit ${Commit}), https://www.schristiancollins.com. Original licence follows.\n\n${info.comment.slice(info.comment.indexOf('***'))}`
    };
}

/** Counts and sizes `default-README.md` states. */
export interface ReadmeFacts {
    source: { presets: number; instruments: number; samples: number; bytes: number };
    kept: { presets: number; instruments: number; samples: number };
    pcmSamples: number;
    minQuality: number;
    maxQuality: number;
    bytes: number;
}

/** The content of `default-README.md`. */
export function readme(f: ReadmeFacts): string {
    return `# default.sf3: alphaTab's default SoundFont

This README covers \`default.sf3\` only, the default SoundFont of alphaTab. Its licence is [default-LICENSE.txt](./default-LICENSE.txt). Other SoundFonts that ship next to it, such as \`sonivox.sf2\` and \`sonivox.sf3\`, have their own README and licence files.

\`default.sf3\` is a reduced repack of GeneralUser GS 2.0.3 by S. Christian Collins: its General MIDI set as a compressed SoundFont (SF3).

- Author: S. Christian Collins, https://www.schristiancollins.com
- Original bank: GeneralUser GS 2.0.3, \`GeneralUser-GS.sf2\` of https://github.com/mrbumpy409/GeneralUser-GS at commit \`${Commit}\` (sha256 \`${Source.sha256}\`)
- Licence: [default-LICENSE.txt](./default-LICENSE.txt), the unchanged licence of the original bank (GeneralUser GS License v2.0)

The file name says what the file is for, not which bank it holds, so it stays the same when a later alphaTab version ships a different default bank. The INFO chunk of the file names the bank and its version.

## What was changed

- Only the General MIDI set is kept: the 128 programs of bank 0 and drum kit 0 (bank 128). The GS variation banks, the other drum kits and the samples only they use are removed: ${f.kept.presets} of ${f.source.presets} presets, ${f.kept.instruments} of ${f.source.instruments} instruments and ${f.kept.samples} of ${f.source.samples} samples remain. Presets, instruments, generators, modulators and loop points are unchanged.
- Every sample is encoded from the original 16-bit PCM of the SF2 as Ogg Vorbis (libvorbis q${f.minQuality} to q${f.maxQuality}). Each sample gets the lowest quality at which every program or drum key that plays it, rendered in alphaSynth, stays within a masking model's threshold of the original (q${f.maxQuality} where even q${f.maxQuality} does not); the streams are re-packed losslessly. A sample whose stream would not be smaller than its PCM stays PCM (${f.pcmSamples} samples).
- The INFO chunk names the subset ("GeneralUser GS 2.0.3 (alphaTab GM subset)"), credits S. Christian Collins and carries the original licence text.

The result is ${(f.bytes / 1e6).toFixed(2)} MB, against ${(f.source.bytes / 1e6).toFixed(1)} MB of the original SF2 and 9.1 MB of the complete bank converted to SF3 (\`website/static/files/soundfonts/GeneralUser-GS.v2.0.3.sf3\`, the copy the alphaTab website plays).

## Rebuilding

The reduction is reproducible from the alphaTab repository: \`packages/default-soundfont\` pins the source and stores the quality per sample (\`src/generaluser.quality.json\`).

\`\`\`
npm run build-default-soundfont
\`\`\`

The command rebuilds \`default.sf3\`, \`default-LICENSE.txt\` and this README in place. \`packages/default-soundfont/README.md\` lists its requirements and describes how the qualities were searched and how to run the search again.

## Licence summary

GeneralUser GS may be used without restriction for music creation, private or commercial, and may be used in software projects, modified and repackaged. Its samples carry the usage rights of their sources, which allow full use in music production. The author asks that websites do not link directly to his download files: link to https://www.schristiancollins.com or provide a local copy, as alphaTab does with this file. The full terms are in [default-LICENSE.txt](./default-LICENSE.txt).

The licence covers this SoundFont only; alphaTab itself is licensed under the Mozilla Public License 2.0. It concerns applications that play with \`default.sf3\`; an application that loads a SoundFont of its own uses that SoundFont under its licence instead.
`;
}

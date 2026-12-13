import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReduceManifest } from 'src/reduce/Manifest';

const Commit = '684543d5e5efaef08d02be50dcda8d552478fa60';
const Repository = `https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/${Commit}`;

/** GeneralUser GS 2.0.3 by S. Christian Collins, reduced to General MIDI bank 0 and drum kit 128:0. */
export const GeneralUserManifest: ReduceManifest = {
    name: 'generaluser',
    output: 'default.sf3',
    source: { url: `${Repository}/GeneralUser-GS.sf2`, path: `generaluser/${Commit}/GeneralUser-GS.sf2` },
    license: { url: `${Repository}/documentation/LICENSE.txt`, path: `generaluser/${Commit}/LICENSE.txt` },
    licenseOutput: 'default-LICENSE.txt',
    sha256: {
        [`${Repository}/GeneralUser-GS.sf2`]: '9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe',
        [`${Repository}/documentation/LICENSE.txt`]: '7b32efefdf95ce38a043799f0659853ddc00fbaa14d8c50f0aca16b9b8b405be'
    },
    keep: (bank, program) => (bank === 0 && program < 128) || (bank === 128 && program === 0),
    qualities: JSON.parse(readFileSync(join(import.meta.dirname, 'generaluser.quality.json'), 'utf-8')),
    relabel: (info, note) => ({
        ...info,
        name: 'GeneralUser GS 2.0.3 (alphaTab GM subset)',
        engineers: 'S. Christian Collins',
        copyright: info.copyright.length > 0 ? info.copyright : '1997-2025 by S. Christian Collins',
        software: 'alphaTab reduce-bank',
        comment: `Reduced repack of GeneralUser GS 2.0.3 by S. Christian Collins: General MIDI bank 0 programs 0-127 and drum kit 128:0 only; ${note}. Original bank: https://github.com/mrbumpy409/GeneralUser-GS (commit ${Commit}), https://www.schristiancollins.com. Original licence follows.\n\n${info.comment.slice(info.comment.indexOf('***'))}`
    })
};

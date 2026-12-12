import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** One record of the source register (`register.json`). Only the fields the build uses are typed. */
export interface SourceRecord {
    id: string;
    name: string;
    url: string;
    rights_holder: string;
    license: string;
    license_url: string;
    /** Only `cleared` sources may be used. */
    status: string;
    status_reason: string;
}

export interface SourceRegister {
    path: string;
    records: Map<string, SourceRecord>;
    /** Directory holding `<id>.txt` licence snapshots. */
    snapshotDir: string;
}

/**
 * Samples rendered by this package's own generators. The build creates them from code, so they are
 * cleared by construction and need no register entry or licence snapshot.
 */
export const OwnWorkSource: SourceRecord = {
    id: 'alphatab-own-work',
    name: 'alphaTab generated waveforms',
    url: 'https://github.com/CoderLine/alphaTab/tree/develop/packages/soundfont',
    rights_holder: 'alphaTab contributors',
    license: 'CC0-1.0',
    license_url: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
    status: 'cleared',
    status_reason: 'Rendered by packages/soundfont/src/gen from code in this repository.'
};

export const DefaultRegisterPath: string = join(homedir(), '.cache/at-soundfont/a2-sources/register.json');

export function loadRegister(path: string): SourceRegister {
    const list = JSON.parse(readFileSync(path, 'utf8')) as Array<SourceRecord>;
    const records = new Map<string, SourceRecord>();
    for (const r of list) {
        records.set(r.id, r);
    }
    records.set(OwnWorkSource.id, OwnWorkSource);
    return { path, records, snapshotDir: join(dirname(path), 'license-snapshots') };
}

export function snapshotPath(register: SourceRegister, id: string): string | null {
    if (id === OwnWorkSource.id) {
        return null;
    }
    const p = join(register.snapshotDir, `${id}.txt`);
    return existsSync(p) ? p : null;
}

export class LicenceGateError extends Error {
    readonly offenders: Array<string>;

    constructor(offenders: Array<string>) {
        super(`Licence gate failed: ${offenders.length} source(s) not cleared\n  ${offenders.join('\n  ')}`);
        this.offenders = offenders;
    }
}

/**
 * Passes when every referenced source is `cleared` in the register.
 *
 * @param uses Source id to the sample ids that reference it.
 * @throws LicenceGateError listing each offending source, its status and the samples using it.
 */
export function licenceGate(register: SourceRegister, uses: Map<string, Array<string>>): void {
    const offenders: Array<string> = [];
    for (const [id, samples] of uses) {
        const r = register.records.get(id);
        const used = `used by ${samples.join(', ')}`;
        if (r === undefined) {
            offenders.push(`${id}: not in register ${register.path} (${used})`);
        } else if (r.status !== 'cleared') {
            offenders.push(`${id}: status ${r.status} - ${r.status_reason} (${used})`);
        }
    }
    if (offenders.length > 0) {
        throw new LicenceGateError(offenders);
    }
}

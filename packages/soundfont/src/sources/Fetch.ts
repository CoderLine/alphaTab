import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { FetchSpec, PartData } from 'src/sources/Model';

/** Downloads `url` to `dest`; throws on any failure. */
export type Downloader = (url: string, dest: string) => void;

const DownloadTimeoutSeconds = 600;

export const curlDownloader: Downloader = (url, dest) => {
    const r = spawnSync(
        'curl',
        ['-fsSL', '--retry', '2', '--max-time', String(DownloadTimeoutSeconds), '-o', dest, url],
        { timeout: (DownloadTimeoutSeconds + 30) * 1000 }
    );
    if (r.error) {
        throw new Error(`curl failed to run: ${r.error.message}`);
    }
    if (r.status !== 0) {
        throw new Error(`download of ${url} failed (curl exit ${r.status}): ${r.stderr.toString().slice(-500)}`);
    }
};

export class FetchError extends Error {}

export interface FetchResult {
    path: string;
    sha256: string;
    bytes: number;
    downloaded: boolean;
}

function fileSha256(path: string): { sha256: string; bytes: number } {
    const data = readFileSync(path);
    return { sha256: createHash('sha256').update(data).digest('hex'), bytes: data.length };
}

/**
 * Makes `spec` available in `cacheDir`, downloading it when absent. The file's sha256 must equal the
 * one `data` records for its URL; an unrecorded URL gets its sha256 recorded in `data`.
 *
 * @throws FetchError when the cached or downloaded file does not match the recorded sha256; a
 *   mismatching download is deleted.
 */
export function fetchSource(
    spec: FetchSpec,
    cacheDir: string,
    data: PartData,
    download: Downloader = curlDownloader
): FetchResult {
    const path = join(cacheDir, spec.path);
    let downloaded = false;
    if (!existsSync(path)) {
        mkdirSync(dirname(path), { recursive: true });
        const tmp = `${path}.${process.pid}.part`;
        try {
            download(spec.url, tmp);
            renameSync(tmp, path);
        } finally {
            rmSync(tmp, { force: true });
        }
        downloaded = true;
    }
    const { sha256, bytes } = fileSha256(path);
    const expected = data.sha256[spec.url];
    if (expected === undefined) {
        data.sha256[spec.url] = sha256;
    } else if (expected !== sha256) {
        if (downloaded) {
            rmSync(path, { force: true });
        }
        throw new FetchError(`${spec.url}: sha256 ${sha256} does not match the recorded ${expected} (${path})`);
    }
    return { path, sha256, bytes, downloaded };
}

/** Reads a part data file; a missing file is an empty record. */
export function loadPartData(path: string): PartData {
    if (!existsSync(path)) {
        return { sha256: {}, masters: {} };
    }
    const data = JSON.parse(readFileSync(path, 'utf8')) as Partial<PartData>;
    return { sha256: data.sha256 ?? {}, masters: data.masters ?? {} };
}

function sortedRecord<T>(record: Record<string, T>): Record<string, T> {
    const out: Record<string, T> = {};
    for (const key of Object.keys(record).sort()) {
        out[key] = record[key];
    }
    return out;
}

/** Writes a part data file with sorted keys, so re-recording unchanged data yields identical bytes. */
export function savePartData(path: string, data: PartData): void {
    const sorted: PartData = { sha256: sortedRecord(data.sha256), masters: sortedRecord(data.masters) };
    writeFileSync(path, `${JSON.stringify(sorted, null, 4)}\n`);
}

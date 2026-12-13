import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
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

/** Byte-range access to a remote file; both functions throw on any failure. */
export interface RangeReader {
    size(url: string): number;
    /** The `length` bytes from `start`. */
    read(url: string, start: number, length: number): Uint8Array;
}

function curlRun(args: Array<string>): Buffer {
    const r = spawnSync('curl', ['-fsSL', '--retry', '2', '--max-time', String(DownloadTimeoutSeconds), ...args], {
        timeout: (DownloadTimeoutSeconds + 30) * 1000,
        maxBuffer: 1 << 30
    });
    if (r.error) {
        throw new Error(`curl failed to run: ${r.error.message}`);
    }
    if (r.status !== 0) {
        throw new Error(`curl ${args.join(' ')} failed (exit ${r.status}): ${r.stderr.toString().slice(-500)}`);
    }
    return r.stdout;
}

export const curlRangeReader: RangeReader = {
    size(url) {
        const headers = curlRun(['-r', '0-0', '-D', '-', '-o', '/dev/null', url]).toString();
        const ranges = [...headers.matchAll(/^content-range:\s*bytes\s+0-0\/(\d+)/gim)];
        if (ranges.length === 0) {
            throw new Error(`${url}: the server does not report the file size for a range request`);
        }
        return Number(ranges[ranges.length - 1][1]);
    },
    read(url, start, length) {
        const out = curlRun(['-r', `${start}-${start + length - 1}`, url]);
        if (out.length !== length) {
            throw new Error(`${url}: range ${start}+${length} returned ${out.length} bytes`);
        }
        return out;
    }
};

export class FetchError extends Error {}

/** Longest zip end-of-central-directory record: 22 bytes plus a comment of at most 65535. */
const MaxEndRecordBytes = 22 + 65535;

/**
 * The decompressed entry `name` of the zip archive at `url`, read through three ranges: the archive
 * tail with the central directory, the entry's local header and its data. Stored and deflated entries
 * of non-zip64 archives are supported.
 *
 * @throws FetchError when the archive has no such entry, uses an unsupported feature or the entry fails its CRC.
 */
export function readZipEntry(url: string, name: string, ranges: RangeReader): Uint8Array {
    const size = ranges.size(url);
    const tailStart = Math.max(0, size - MaxEndRecordBytes - (1 << 16));
    const tail = Buffer.from(ranges.read(url, tailStart, size - tailStart));
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0) {
        throw new FetchError(`${url}: no zip end-of-central-directory record`);
    }
    const dirBytes = tail.readUInt32LE(end + 12);
    const dirOffset = tail.readUInt32LE(end + 16);
    if (dirOffset === 0xffffffff) {
        throw new FetchError(`${url}: zip64 archives are not supported`);
    }
    const dir =
        dirOffset >= tailStart
            ? tail.subarray(dirOffset - tailStart, dirOffset - tailStart + dirBytes)
            : Buffer.from(ranges.read(url, dirOffset, dirBytes));
    for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50; ) {
        const nameBytes = dir.readUInt16LE(p + 28);
        const next = p + 46 + nameBytes + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
        if (dir.toString('utf8', p + 46, p + 46 + nameBytes) !== name) {
            p = next;
            continue;
        }
        const method = dir.readUInt16LE(p + 10);
        const crc = dir.readUInt32LE(p + 16);
        const packed = dir.readUInt32LE(p + 20);
        const local = dir.readUInt32LE(p + 42);
        const header = Buffer.from(ranges.read(url, local, 30));
        const dataStart = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
        const raw = packed === 0 ? new Uint8Array(0) : ranges.read(url, dataStart, packed);
        let content: Uint8Array;
        if (method === 0) {
            content = raw;
        } else if (method === 8) {
            content = inflateRawSync(raw);
        } else {
            throw new FetchError(`${url}#${name}: unsupported compression method ${method}`);
        }
        if (crc32(content) !== crc || content.length !== dir.readUInt32LE(p + 24)) {
            throw new FetchError(`${url}#${name}: CRC or size mismatch`);
        }
        return content;
    }
    throw new FetchError(`${url}: no entry ${name}`);
}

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
 * Makes `spec` available in `cacheDir`, downloading it when absent (a `zipEntry` through `ranges`).
 * The file's sha256 must equal the one `data` records for its URL (with `#<zipEntry>`); an
 * unrecorded URL gets its sha256 recorded in `data`.
 *
 * @throws FetchError when the cached or downloaded file does not match the recorded sha256; a
 *   mismatching download is deleted.
 */
export function fetchSource(
    spec: FetchSpec,
    cacheDir: string,
    data: PartData,
    download: Downloader = curlDownloader,
    ranges: RangeReader = curlRangeReader
): FetchResult {
    const path = join(cacheDir, spec.path);
    const key = spec.zipEntry === undefined ? spec.url : `${spec.url}#${spec.zipEntry}`;
    let downloaded = false;
    if (!existsSync(path)) {
        mkdirSync(dirname(path), { recursive: true });
        const tmp = `${path}.${process.pid}.part`;
        try {
            if (spec.zipEntry === undefined) {
                download(spec.url, tmp);
            } else {
                writeFileSync(tmp, readZipEntry(spec.url, spec.zipEntry, ranges));
            }
            renameSync(tmp, path);
        } finally {
            rmSync(tmp, { force: true });
        }
        downloaded = true;
    }
    const { sha256, bytes } = fileSha256(path);
    const expected = data.sha256[key];
    if (expected === undefined) {
        data.sha256[key] = sha256;
    } else if (expected !== sha256) {
        if (downloaded) {
            rmSync(path, { force: true });
        }
        throw new FetchError(`${key}: sha256 ${sha256} does not match the recorded ${expected} (${path})`);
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

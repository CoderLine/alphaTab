import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { sha256 } from 'src/Ffmpeg';

/** A file at an immutable URL and the sha256 it must have. */
export interface PinnedFile {
    url: string;
    sha256: string;
}

const DownloadTimeoutSeconds = 600;

/**
 * Makes `file` available at `path`, downloading it with `curl` when absent, and returns `path`.
 *
 * @throws Error when the download fails or the file at `path` does not have the pinned sha256; a
 *   mismatching download is deleted.
 */
export function fetchPinned(file: PinnedFile, path: string): string {
    let downloaded = false;
    if (!existsSync(path)) {
        mkdirSync(dirname(path), { recursive: true });
        const tmp = `${path}.${process.pid}.part`;
        try {
            const r = spawnSync(
                'curl',
                ['-fsSL', '--retry', '2', '--max-time', String(DownloadTimeoutSeconds), '-o', tmp, file.url],
                { timeout: (DownloadTimeoutSeconds + 30) * 1000 }
            );
            if (r.error) {
                throw new Error(`curl failed to run: ${r.error.message}`);
            }
            if (r.status !== 0) {
                throw new Error(`download of ${file.url} failed (curl exit ${r.status}): ${r.stderr.toString()}`);
            }
            renameSync(tmp, path);
        } finally {
            rmSync(tmp, { force: true });
        }
        downloaded = true;
    }
    const actual = sha256(readFileSync(path));
    if (actual !== file.sha256) {
        if (downloaded) {
            rmSync(path, { force: true });
        }
        throw new Error(`${file.url}: sha256 ${actual} does not match the pinned ${file.sha256} (${path})`);
    }
    return path;
}

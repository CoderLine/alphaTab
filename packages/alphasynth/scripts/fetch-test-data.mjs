// Provides the test fixtures that are too large to commit (above GitHub's file size limit).
//
// Usage: node scripts/fetch-test-data.mjs [<source-dir>]
//        npm run test-data -w packages/alphasynth -- [<source-dir>]
//
// Each file is taken from <source-dir> (or the ALPHASYNTH_TEST_DATA_DIR environment variable) when
// given, otherwise downloaded from its URL. Every file is verified against its SHA-256 before it is
// placed in test-data/; a file already present with the right hash is kept.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const files = [
    {
        name: 'FluidR3Mono_GM.sf2',
        target: 'test-data/core/FluidR3Mono_GM.sf2',
        sha256: 'eaeeb55e65a25de3b2f89e051fa72f5ce0103a936dce58b6ff5d6cb5c975e7c9',
        // No public download location is set up yet; provide the file from a local directory.
        url: ''
    }
];

async function sha256Of(path) {
    const hash = createHash('sha256');
    await pipeline(createReadStream(path), hash);
    return hash.digest('hex');
}

async function provide(file, sourceDir) {
    const target = join(packageRoot, file.target);
    if (existsSync(target) && (await sha256Of(target)) === file.sha256) {
        console.log(`${file.target}: present`);
        return true;
    }

    const temp = `${target}.download`;
    rmSync(temp, { force: true });
    if (sourceDir) {
        const source = resolve(sourceDir, file.name);
        if (!existsSync(source)) {
            console.error(`${file.target}: ${source} does not exist`);
            return false;
        }
        console.log(`${file.target}: copying from ${source}`);
        await copyFile(source, temp);
    } else if (file.url) {
        console.log(`${file.target}: downloading ${file.url}`);
        const response = await fetch(file.url);
        if (!response.ok || !response.body) {
            console.error(`${file.target}: download failed with HTTP ${response.status}`);
            return false;
        }
        await pipeline(Readable.fromWeb(response.body), createWriteStream(temp));
    } else {
        console.error(
            `${file.target}: no download URL is configured. Provide the file from a local directory:\n` +
                `    npm run test-data -w packages/alphasynth -- <dir-containing-${file.name}>\n` +
                `  or set ALPHASYNTH_TEST_DATA_DIR=<dir>. Tests that need it are skipped while it is missing.`
        );
        return false;
    }

    const actual = await sha256Of(temp);
    if (actual !== file.sha256) {
        rmSync(temp, { force: true });
        console.error(`${file.target}: SHA-256 mismatch (expected ${file.sha256}, got ${actual})`);
        return false;
    }
    renameSync(temp, target);
    console.log(`${file.target}: ok`);
    return true;
}

const sourceDir = process.argv[2] ?? process.env.ALPHASYNTH_TEST_DATA_DIR;
let ok = true;
for (const file of files) {
    ok = (await provide(file, sourceDir)) && ok;
}
process.exit(ok ? 0 : 1);

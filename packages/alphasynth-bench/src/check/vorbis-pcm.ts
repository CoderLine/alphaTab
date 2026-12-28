/**
 * Bit-exactness check of the Vorbis decoder over whole SF3 banks, with the decode time.
 *
 *   npm run check:vorbis-pcm -w packages/alphasynth-bench [-- --runs N]
 *
 * Every compressed stream of each bank is decoded to its first channel, as the sound bank manager does,
 * and a SHA-256 is taken over the Int16 little-endian PCM of all streams in sample-header order. The
 * hashes must equal the recorded ones: a decoder change that alters any sample fails the check.
 * Exit 0: all hashes match. Exit 1: a hash differs. Exit 2: a bank file is missing.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { VorbisDecodeJob } from '@coderline/alphasynth/core/audio/ogg/VorbisDecodeJob';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { REPO_ROOT } from '../node/scenes';

interface Corpus {
    name: string;
    path: string;
    streams: number;
    frames: number;
    sha256: string;
}

const CORPORA: Corpus[] = [
    {
        name: 'FluidR3Mono_GM.sf3',
        path: 'packages/alphasynth/test-data/core/FluidR3Mono_GM.sf3',
        streams: 1037,
        frames: 62108877,
        sha256: '3da48924d5df7423448053da47e427a7adcaab28779063c848623c0a31727ef8'
    },
    {
        name: 'default.sf3',
        path: 'packages/alphatab/font/generaluser/default.sf3',
        streams: 728,
        frames: 14736544,
        sha256: '6823a16a4b6cd34eed9bee7e22da52bc16158d38a31bf1d616921b4752045ecf'
    },
    {
        name: 'GeneralUser-GS.v2.0.3.sf3',
        path: 'website/static/files/soundfonts/GeneralUser-GS.v2.0.3.sf3',
        streams: 920,
        frames: 16004511,
        sha256: '402d31b9fdfe457ea63b4ac6efd8b278207fb1268a9073bf6feb2134e5556e76'
    }
];

function streamsOf(bank: Uint8Array): Uint8Array[] {
    const raw = Sf2Reader.parse(bank.buffer.slice(bank.byteOffset, bank.byteOffset + bank.byteLength) as ArrayBuffer);
    const streams: Uint8Array[] = [];
    for (const s of raw.sampleHeaders) {
        const data = raw.smplRaw.subarray(s.start, s.end);
        if ((s.sampleType & 0x10) !== 0 && data.length >= 4) {
            streams.push(data);
        }
    }
    return streams;
}

const runsArg = process.argv.indexOf('--runs');
const runs = runsArg >= 0 ? Number(process.argv[runsArg + 1]) : 1;
let failed = false;
for (const corpus of CORPORA) {
    const file = resolve(REPO_ROOT, corpus.path);
    if (!existsSync(file)) {
        console.error(`${corpus.name}: missing ${file}`);
        process.exit(2);
    }
    const streams = streamsOf(new Uint8Array(readFileSync(file)));
    let best = Number.POSITIVE_INFINITY;
    let digest = '';
    let frames = 0;
    for (let r = 0; r < runs; r++) {
        const hash = createHash('sha256');
        frames = 0;
        const start = performance.now();
        for (const data of streams) {
            const job = new VorbisDecodeJob(data);
            while (!job.isDone) {
                job.step(2147483647);
            }
            const pcm = job.result as Int16Array;
            frames += pcm.length;
            hash.update(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
        }
        best = Math.min(best, performance.now() - start);
        digest = hash.digest('hex');
    }
    const ok = streams.length === corpus.streams && frames === corpus.frames && digest === corpus.sha256;
    failed ||= !ok;
    console.log(
        `${ok ? 'ok  ' : 'FAIL'} ${corpus.name}: ${streams.length} streams, ${frames} frames, sha256 ${digest}, decode ${best.toFixed(0)} ms`
    );
}
process.exit(failed ? 1 : 0);

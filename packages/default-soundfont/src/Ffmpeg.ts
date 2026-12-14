import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const TimeoutMs = 120_000;
const MaxBuffer = 1 << 30;

/** Runs `tool` and returns its stdout; throws on a non-zero exit. */
export function run(tool: string, args: Array<string>, input?: Uint8Array): Buffer {
    const r = spawnSync(tool, args, { input, maxBuffer: MaxBuffer, timeout: TimeoutMs });
    if (r.error) {
        throw new Error(`${tool} failed to run: ${r.error.message}`);
    }
    if (r.status !== 0) {
        throw new Error(`${tool} ${args.join(' ')} exited ${r.status}: ${r.stderr.toString().slice(-2000)}`);
    }
    return r.stdout;
}

export function sha256(data: Uint8Array | string): string {
    return createHash('sha256').update(data).digest('hex');
}

/** Content-addressed file cache: a key maps to the bytes its producer returned the first time. */
export class BuildCache {
    readonly dir: string;

    constructor(dir: string) {
        this.dir = dir;
        mkdirSync(dir, { recursive: true });
    }

    get(key: string, produce: () => Uint8Array): Uint8Array {
        const path = join(this.dir, `${sha256(key)}.bin`);
        if (existsSync(path)) {
            return new Uint8Array(readFileSync(path));
        }
        const data = produce();
        const tmp = `${path}.${process.pid}.tmp`;
        writeFileSync(tmp, data);
        renameSync(tmp, path);
        return data;
    }
}

/** Encodes one mono channel as an Ogg Vorbis stream with libvorbis; bit-exact flags keep the output reproducible. */
export function encodeVorbis(pcm: Int16Array, sampleRate: number, quality: number, cache: BuildCache): Uint8Array {
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    return cache.get(`vorbis:${sha256(bytes)}:${sampleRate}:${quality}:v1`, () =>
        run(
            'ffmpeg',
            [
                '-hide_banner',
                '-nostdin',
                '-v',
                'error',
                '-f',
                's16le',
                '-ar',
                String(sampleRate),
                '-ac',
                '1',
                '-i',
                'pipe:0',
                '-map_metadata',
                '-1',
                '-fflags',
                '+bitexact',
                '-flags:a',
                '+bitexact',
                '-c:a',
                'libvorbis',
                '-q:a',
                String(quality),
                '-f',
                'ogg',
                'pipe:1'
            ],
            bytes
        )
    );
}

/** Decodes an Ogg Vorbis stream with libvorbis (through ffmpeg) to 32-bit float PCM, start and end trimming applied. */
export function decodeWithLibvorbis(ogg: Uint8Array): Uint8Array {
    return run(
        'ffmpeg',
        [
            '-hide_banner',
            '-nostdin',
            '-v',
            'error',
            '-c:a',
            'libvorbis',
            '-f',
            'ogg',
            '-i',
            'pipe:0',
            '-f',
            'f32le',
            'pipe:1'
        ],
        ogg
    );
}

/** @throws Error naming what is missing when `ffmpeg` is not on `PATH` or lacks the libvorbis encoder and decoder. */
export function requireLibvorbis(): void {
    let codecs: string;
    try {
        codecs = run('ffmpeg', ['-hide_banner', '-codecs']).toString();
    } catch (e) {
        throw new Error(`ffmpeg with libvorbis is required on PATH: ${(e as Error).message}`);
    }
    const vorbis = codecs.split('\n').find(line => /^\s*\S+\s+vorbis\s/.test(line)) ?? '';
    if (!/encoders:[^)]*\blibvorbis\b/.test(vorbis) || !/decoders:[^)]*\blibvorbis\b/.test(vorbis)) {
        throw new Error(`ffmpeg on PATH lacks the libvorbis encoder or decoder: ${vorbis.trim() || 'no vorbis codec'}`);
    }
}

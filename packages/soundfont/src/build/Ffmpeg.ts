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

export interface DecodedMaster {
    /** One Int16Array per channel. */
    channels: Array<Int16Array>;
    sampleRate: number;
    /** Native rate of the master file, the unit of its loop points. */
    masterRate: number;
}

export function probeSampleRate(path: string): { sampleRate: number; channels: number } {
    const out = run('ffprobe', [
        '-v',
        'error',
        '-select_streams',
        'a:0',
        '-show_entries',
        'stream=sample_rate,channels',
        '-of',
        'json',
        path
    ]);
    const s = JSON.parse(out.toString()).streams[0];
    return { sampleRate: Number(s.sample_rate), channels: Number(s.channels) };
}

/** Decodes a master file to 16-bit PCM at `sampleRate` (ffmpeg swr resampler). */
export function decodeMaster(path: string, sampleRate: number, cache: BuildCache, masterSha: string): DecodedMaster {
    const probe = probeSampleRate(path);
    const pcm = cache.get(`master:${masterSha}:${sampleRate}:v1`, () =>
        run('ffmpeg', [
            '-hide_banner',
            '-nostdin',
            '-v',
            'error',
            '-i',
            path,
            '-af',
            `aresample=${sampleRate}:resampler=swr:filter_size=64:phase_shift=12:cutoff=0.96`,
            '-f',
            's16le',
            '-c:a',
            'pcm_s16le',
            'pipe:1'
        ])
    );
    const all = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.byteLength >> 1);
    const n = probe.channels;
    const frames = Math.floor(all.length / n);
    const channels: Array<Int16Array> = [];
    for (let c = 0; c < Math.min(n, 2); c++) {
        const ch = new Int16Array(frames);
        for (let i = 0; i < frames; i++) {
            ch[i] = all[i * n + c];
        }
        channels.push(ch);
    }
    return { channels, sampleRate, masterRate: probe.sampleRate };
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

/** Decodes an Ogg Vorbis stream with the given ffmpeg decoder (`vorbis` or `libvorbis`) to 32-bit float PCM, start and end trimming applied. */
export function decodeVorbisWithFfmpeg(ogg: Uint8Array, decoder: 'vorbis' | 'libvorbis'): Uint8Array {
    return run(
        'ffmpeg',
        [
            '-hide_banner',
            '-nostdin',
            '-v',
            'error',
            '-c:a',
            decoder,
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

export function runTool(tool: string, args: Array<string>): { status: number; stdout: string; stderr: string } {
    const r = spawnSync(tool, args, { maxBuffer: MaxBuffer, timeout: TimeoutMs });
    if (r.error) {
        throw new Error(`${tool} failed to run: ${r.error.message}`);
    }
    return { status: r.status ?? -1, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
}

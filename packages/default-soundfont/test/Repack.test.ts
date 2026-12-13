import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { parseOggStream, writeOggStream } from 'src/vorbis/OggPages';
import { type RepackResult, repackVorbisStream, tryRepackVorbisStream } from 'src/vorbis/repack';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const hasLibvorbis =
    spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout?.includes('libvorbis') ?? false;

interface Fixture {
    name: string;
    source: string;
    sampleRate: number;
    quality: number;
}

const fixtures: Fixture[] = [
    { name: 'tone', source: 'sine=frequency=440:duration=0.5', sampleRate: 22050, quality: 3 },
    { name: 'noise', source: 'anoisesrc=d=1.5:c=pink:a=0.3:seed=7', sampleRate: 44100, quality: 6 },
    { name: 'chirp', source: 'aevalsrc=0.5*sin(2*PI*(200+2000*t)*t):d=2', sampleRate: 44100, quality: 8 },
    { name: 'silence', source: 'anullsrc=r=22050:cl=mono:d=0.3', sampleRate: 22050, quality: 3 }
];

function decodeFfmpeg(file: string, decoder: string): Buffer {
    return execFileSync('ffmpeg', ['-v', 'error', '-c:a', decoder, '-i', file, '-f', 'f32le', '-'], {
        maxBuffer: 64 * 1024 * 1024
    });
}

describe.skipIf(!hasLibvorbis)('Vorbis repack', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vorbis-repack-'));
    const streams = new Map<string, Uint8Array>();
    const results = new Map<string, RepackResult>();

    beforeAll(() => {
        for (const f of fixtures) {
            const file = join(dir, `${f.name}.ogg`);
            execFileSync('ffmpeg', [
                '-v',
                'error',
                '-y',
                '-f',
                'lavfi',
                '-i',
                f.source,
                '-ac',
                '1',
                '-ar',
                String(f.sampleRate),
                '-c:a',
                'libvorbis',
                '-q:a',
                String(f.quality),
                '-map_metadata',
                '-1',
                '-fflags',
                '+bitexact',
                file
            ]);
            const data = new Uint8Array(readFileSync(file));
            streams.set(f.name, data);
            results.set(f.name, tryRepackVorbisStream(data));
        }
    });

    afterAll(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it.each(fixtures.map(f => f.name))('%s: decodes to identical PCM with alphaSynth', name => {
        const result = results.get(name)!;
        expect(result.repacked).toBe(true);
        expect(result.data.length).toBeLessThan(streams.get(name)!.length);
        const expected = new VorbisDecoder().decode(streams.get(name)!);
        const actual = new VorbisDecoder().decode(result.data);
        expect(actual.length).toBe(expected.length);
        expect(Buffer.from(actual.buffer).equals(Buffer.from(expected.buffer))).toBe(true);
    });

    it.each(fixtures.map(f => f.name))('%s: decodes to identical PCM with ffmpeg', name => {
        const repacked = join(dir, `${name}.repacked.ogg`);
        writeFileSync(repacked, results.get(name)!.data);
        for (const decoder of ['vorbis', 'libvorbis']) {
            const expected = decodeFfmpeg(join(dir, `${name}.ogg`), decoder);
            const actual = decodeFfmpeg(repacked, decoder);
            expect(actual.length).toBe(expected.length);
            expect(actual.equals(expected)).toBe(true);
        }
    });

    it.each(fixtures.map(f => f.name))('%s: keeps the packet to page assignment and granule positions', name => {
        const before = parseOggStream(streams.get(name)!).packets;
        const after = parseOggStream(results.get(name)!.data).packets;
        expect(after.map(p => [p.page, p.endsPage, p.pageGranule])).toEqual(
            before.map(p => [p.page, p.endsPage, p.pageGranule])
        );
    });

    it('shrinks the setup and comment headers', () => {
        for (const f of fixtures) {
            const result = results.get(f.name)!;
            if (!result.repacked) {
                throw new Error(`${f.name}: ${result.reason}`);
            }
            expect(result.stats.after.setup).toBeLessThan(result.stats.before.setup);
            expect(result.stats.after.comment).toBe(16);
            expect(result.stats.after.identification).toBe(result.stats.before.identification);
        }
    });

    it('rebuilds codebooks with zero or one used entry', () => {
        let unread = 0;
        let single = 0;
        for (const f of fixtures) {
            const result = results.get(f.name)!;
            if (result.repacked) {
                unread += result.stats.unreadCodebooks;
                single += result.stats.singleEntryCodebooks;
            }
        }
        expect(unread).toBeGreaterThan(0);
        expect(single).toBeGreaterThan(0);
    });

    it('returns the input unchanged when the stream is damaged', () => {
        const original = streams.get('noise')!;
        const damaged = original.slice();
        damaged[damaged.length - 10] ^= 0x40;
        const truncated = original.subarray(0, original.length - 100);
        for (const input of [damaged, truncated, new Uint8Array(0), new Uint8Array([1, 2, 3])]) {
            const result = tryRepackVorbisStream(input);
            expect(result.repacked).toBe(false);
            expect(result.data).toBe(input);
            expect(repackVorbisStream(input)).toBe(input);
        }
        const crc = tryRepackVorbisStream(damaged);
        expect(crc.repacked === false && crc.reason).toMatch(/CRC/);
    });
});

describe('Ogg page writer', () => {
    const big = new Uint8Array(255 * 300).fill(7);

    it('continues a long packet on pages without granule position', () => {
        const ogg = writeOggStream(5, [
            { data: new Uint8Array([1]), endsPage: true, granule: 0 },
            { data: big, endsPage: true, granule: 1234 }
        ])!;
        const stream = parseOggStream(ogg);
        expect(stream.serial).toBe(5);
        expect(stream.pageCount).toBe(3);
        expect(stream.packets.map(p => [p.page, p.pageGranule])).toEqual([
            [0, 0],
            [2, 1234]
        ]);
        expect(Buffer.from(stream.packets[1].data).equals(Buffer.from(big))).toBe(true);
    });

    it('refuses a layout that needs a page break after a packet not ending a page', () => {
        expect(
            writeOggStream(1, [
                { data: new Uint8Array([1]), endsPage: false, granule: -1 },
                { data: big, endsPage: true, granule: 10 }
            ])
        ).toBeNull();
        expect(writeOggStream(1, [{ data: new Uint8Array([1]), endsPage: false, granule: -1 }])).toBeNull();
    });
});

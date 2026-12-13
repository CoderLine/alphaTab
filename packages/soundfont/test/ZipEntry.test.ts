import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { FetchError, fetchSource, type RangeReader, readZipEntry } from 'src/sources/Fetch';
import type { PartData } from 'src/sources/Model';
import { removeDir, tempDir } from 'test/Fixtures';
import { describe, expect, it } from 'vitest';

/** A zip archive of `entries`, the first stored, the others deflated. */
function zip(entries: Array<{ name: string; data: Buffer }>): Buffer {
    const locals: Array<Buffer> = [];
    const central: Array<Buffer> = [];
    let offset = 0;
    entries.forEach((e, i) => {
        const method = i === 0 ? 0 : 8;
        const packed = method === 0 ? e.data : deflateRawSync(e.data);
        const name = Buffer.from(e.name);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(method, 8);
        local.writeUInt32LE(crc32(e.data), 14);
        local.writeUInt32LE(packed.length, 18);
        local.writeUInt32LE(e.data.length, 22);
        local.writeUInt16LE(name.length, 26);
        locals.push(local, name, packed);
        const dir = Buffer.alloc(46);
        dir.writeUInt32LE(0x02014b50, 0);
        dir.writeUInt16LE(method, 10);
        dir.writeUInt32LE(crc32(e.data), 16);
        dir.writeUInt32LE(packed.length, 20);
        dir.writeUInt32LE(e.data.length, 24);
        dir.writeUInt16LE(name.length, 28);
        dir.writeUInt32LE(offset, 42);
        central.push(dir, name);
        offset += 30 + name.length + packed.length;
    });
    const dir = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, dir, end]);
}

function reader(archive: Buffer): RangeReader & { reads: number } {
    return {
        reads: 0,
        size: () => archive.length,
        read(_url, start, length) {
            this.reads++;
            return archive.subarray(start, start + length);
        }
    };
}

describe('zip entries', () => {
    const a = Buffer.from('stored entry');
    const b = Buffer.from('deflated entry '.repeat(100));
    const archive = zip([
        { name: 'a.wav', data: a },
        { name: 'dir/b.wav', data: b }
    ]);

    it('reads stored and deflated entries by range', () => {
        expect(Buffer.from(readZipEntry('u', 'a.wav', reader(archive)))).toEqual(a);
        expect(Buffer.from(readZipEntry('u', 'dir/b.wav', reader(archive)))).toEqual(b);
        expect(() => readZipEntry('u', 'missing.wav', reader(archive))).toThrow(FetchError);
        const corrupt = Buffer.from(archive);
        corrupt[30 + 'a.wav'.length] ^= 0xff;
        expect(() => readZipEntry('u', 'a.wav', reader(corrupt))).toThrow(FetchError);
    });

    it('caches an entry and records its sha256 under the archive URL and entry name', () => {
        const dir = tempDir('zip-entry');
        try {
            const data: PartData = { sha256: {}, masters: {} };
            const spec = { url: 'https://example.org/set.zip', path: 'set/b.wav', zipEntry: 'dir/b.wav' };
            const ranges = reader(archive);
            const noDownload = (): void => {
                throw new Error('unexpected download');
            };
            const first = fetchSource(spec, dir, data, noDownload, ranges);
            expect(first.downloaded).toBe(true);
            expect(readFileSync(join(dir, spec.path))).toEqual(b);
            expect(data.sha256['https://example.org/set.zip#dir/b.wav']).toBe(first.sha256);
            const reads = ranges.reads;
            expect(fetchSource(spec, dir, data, noDownload, ranges).downloaded).toBe(false);
            expect(ranges.reads).toBe(reads);
        } finally {
            removeDir(dir);
        }
    });
});

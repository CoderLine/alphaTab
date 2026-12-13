import { OggReader } from '@coderline/alphasynth/core/audio/ogg/OggReader';
import { VorbisLookupTables } from '@coderline/alphasynth/core/audio/ogg/VorbisLookupTables';
import { describe, expect, it } from 'vitest';

// ============================================================
// Helpers to build minimal hand-crafted OGG pages
// ============================================================

/**
 * @internal
 */
class OggReaderTestHelpers {
    /** Computes OGG CRC32 over a complete page (bytes 22-25 must be zeroed before calling). */
    static computeOggCrc(page: Uint8Array): number {
        const table = VorbisLookupTables.crc32Table;
        let crc = 0;
        for (let i = 0; i < page.length; i++) {
            crc = ((crc << 8) ^ table[((crc >>> 24) ^ page[i]) & 0xff]) | 0;
        }
        return crc >>> 0;
    }

    /**
     * Builds one OGG page from a lacing table and data.
     *
     * @param headerType  0x02=BOS, 0x04=EOS, 0x00=continuation.
     * @param granuleLo   Low 32 bits of granule position.
     * @param lacingTable Segment length bytes (each 0-255).
     * @param body        The page body bytes (must sum to sum of lacing table).
     */
    static buildPage(headerType: number, granuleLo: number, lacingTable: Array<number>, body: Uint8Array): Uint8Array {
        const nseg = lacingTable.length;
        const headerSize = 27 + nseg;
        const page = new Uint8Array(headerSize + body.length);

        // Capture pattern.
        page[0] = 0x4f;
        page[1] = 0x67;
        page[2] = 0x67;
        page[3] = 0x53;
        page[4] = 0; // version
        page[5] = headerType;
        // Granule position (LE 64-bit).
        page[6] = granuleLo & 0xff;
        page[7] = (granuleLo >>> 8) & 0xff;
        page[8] = (granuleLo >>> 16) & 0xff;
        page[9] = (granuleLo >>> 24) & 0xff;
        page[10] = 0;
        page[11] = 0;
        page[12] = 0;
        page[13] = 0; // high word = 0
        // Serial (LE 32-bit) — arbitrary.
        page[14] = 1;
        page[15] = 0;
        page[16] = 0;
        page[17] = 0;
        // Sequence number.
        page[18] = 0;
        page[19] = 0;
        page[20] = 0;
        page[21] = 0;
        // CRC placeholder (bytes 22-25 = 0 during computation).
        page[22] = 0;
        page[23] = 0;
        page[24] = 0;
        page[25] = 0;
        page[26] = nseg;
        for (let i = 0; i < nseg; i++) {
            page[27 + i] = lacingTable[i];
        }
        page.set(body, headerSize);

        const crc = OggReaderTestHelpers.computeOggCrc(page);
        page[22] = crc & 0xff;
        page[23] = (crc >>> 8) & 0xff;
        page[24] = (crc >>> 16) & 0xff;
        page[25] = (crc >>> 24) & 0xff;
        return page;
    }

    /** Concatenates multiple Uint8Arrays into one. */
    static concat(arrays: Array<Uint8Array>): Uint8Array {
        const total = arrays.reduce((s, a) => s + a.length, 0);
        const out = new Uint8Array(total);
        let pos = 0;
        for (const a of arrays) {
            out.set(a, pos);
            pos += a.length;
        }
        return out;
    }
}

// ============================================================
// Tests
// ============================================================

describe('OggReader', () => {
    it('throws on non-OGG input', () => {
        expect(() => new OggReader(new Uint8Array([0, 1, 2, 3]))).toThrow('OggS');
    });

    it('parses a single page with 3 packets', () => {
        // 3 packets: 4, 3, 5 bytes each.  Lacing: [4, 3, 5] (all < 255 → 3 packet ends).
        const body = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
        const lacing = [4, 3, 5];
        const page = OggReaderTestHelpers.buildPage(0x02 | 0x04, 0, lacing, body); // BOS+EOS
        const reader = new OggReader(page);
        expect(reader.packetCount).toBe(3);
        expect(reader.getPacket(0)).toEqual(new Uint8Array([1, 2, 3, 4]));
        expect(reader.getPacket(1)).toEqual(new Uint8Array([5, 6, 7]));
        expect(reader.getPacket(2)).toEqual(new Uint8Array([8, 9, 10, 11, 12]));
    });

    it('reassembles a packet split across two pages', () => {
        // Packet is 300 bytes: first page has a 255-byte segment (continuation) + 45-byte segment (end).
        const pktData = new Uint8Array(300);
        for (let i = 0; i < 300; i++) {
            pktData[i] = i & 0xff;
        }

        // Page 1: one segment of 255 bytes (lace=255 means continuation).
        const page1 = OggReaderTestHelpers.buildPage(0x02, 0, [255], pktData.subarray(0, 255));
        // Page 2: one segment of 45 bytes (lace=45 < 255 means end of packet); EOS.
        const page2 = OggReaderTestHelpers.buildPage(0x04, 300, [45], pktData.subarray(255, 300));

        const reader = new OggReader(OggReaderTestHelpers.concat([page1, page2]));
        expect(reader.packetCount).toBe(1);
        expect(reader.getPacket(0)).toEqual(pktData);
    });

    it('keeps packets around a page-spanning packet in order', () => {
        // Page 1: packet A (2 bytes), then the first 255 bytes of packet B. Page 2: the last 10 bytes of B,
        // then packet C (3 bytes).
        const body1 = new Uint8Array(257);
        body1[0] = 0xa0;
        body1[1] = 0xa1;
        for (let i = 0; i < 255; i++) {
            body1[2 + i] = i & 0xff;
        }
        const body2 = new Uint8Array(13);
        for (let i = 0; i < 10; i++) {
            body2[i] = (255 + i) & 0xff;
        }
        body2[10] = 0xc0;
        body2[11] = 0xc1;
        body2[12] = 0xc2;
        const page1 = OggReaderTestHelpers.buildPage(0x02, 0, [2, 255], body1);
        const page2 = OggReaderTestHelpers.buildPage(0x04, 100, [10, 3], body2);

        const reader = new OggReader(OggReaderTestHelpers.concat([page1, page2]));
        expect(reader.packetCount).toBe(3);
        expect(reader.getPacket(0)).toEqual(new Uint8Array([0xa0, 0xa1]));
        const b = reader.getPacket(1);
        expect(b.length).toBe(265);
        for (let i = 0; i < 265; i++) {
            expect(b[i]).toBe(i & 0xff);
        }
        expect(reader.getPacket(2)).toEqual(new Uint8Array([0xc0, 0xc1, 0xc2]));
        expect(reader.packetLength(2)).toBe(3);
        expect(reader.packetBytes(2)[reader.packetOffset(2)]).toBe(0xc0);
    });

    it('returns correct finalGranulePosition from the last EOS page', () => {
        const body = new Uint8Array([0xaa]);
        const page = OggReaderTestHelpers.buildPage(0x02 | 0x04, 12345, [1], body);
        const reader = new OggReader(page);
        expect(reader.finalGranulePosition).toBe(12345);
    });

    it('throws on CRC mismatch', () => {
        const body = new Uint8Array([1, 2, 3]);
        const page = OggReaderTestHelpers.buildPage(0x02 | 0x04, 0, [3], body);
        // Corrupt a data byte.
        page[page.length - 1] ^= 0xff;
        expect(() => new OggReader(page)).toThrow('CRC');
    });

    it('throws RangeError for out-of-bounds packet index', () => {
        const body = new Uint8Array([1]);
        const page = OggReaderTestHelpers.buildPage(0x02 | 0x04, 0, [1], body);
        const reader = new OggReader(page);
        expect(() => reader.getPacket(99)).toThrow(RangeError);
    });
});

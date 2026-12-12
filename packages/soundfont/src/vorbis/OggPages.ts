import { VorbisLookupTables } from '@coderline/alphasynth/core/audio/ogg/VorbisLookupTables';

/** One complete packet of a logical Ogg stream with the page it completes on. */
export interface OggPacket {
    data: Uint8Array;
    /** Index of the page this packet completes on. */
    page: number;
    /** Granule position of that page; -1 if another packet completes later on that page. */
    pageGranule: number;
    /** True if this is the last packet completing on its page. */
    endsPage: boolean;
}

/** The packets of one logical Ogg stream (Ogg framing, RFC 3533). */
export interface OggLogicalStream {
    serial: number;
    packets: OggPacket[];
    pageCount: number;
}

/** A packet to place into pages. */
export interface OggOutputPacket {
    data: Uint8Array;
    /** Ends the page after this packet; the page then carries `granule`. */
    endsPage: boolean;
    granule: number;
}

const maxSegmentsPerPage = 255;

/**
 * Parses a single logical Ogg stream. Throws on bad capture patterns, CRC mismatches, multiplexed
 * or truncated input, a granule position outside the safe integer range, or trailing data.
 */
export function parseOggStream(data: Uint8Array): OggLogicalStream {
    const packets: OggPacket[] = [];
    let serial = -1;
    let offset = 0;
    let pending: Uint8Array[] = [];
    let pendingLength = 0;
    let sawEos = false;
    let pageIndex = 0;
    while (offset < data.length) {
        if (sawEos) {
            throw new Error('Ogg: data after EOS page');
        }
        if (offset + 27 > data.length) {
            throw new Error('Ogg: truncated page header');
        }
        if (
            data[offset] !== 0x4f ||
            data[offset + 1] !== 0x67 ||
            data[offset + 2] !== 0x67 ||
            data[offset + 3] !== 0x53
        ) {
            throw new Error('Ogg: lost sync');
        }
        if (data[offset + 4] !== 0) {
            throw new Error('Ogg: bad version');
        }
        const headerType = data[offset + 5];
        const continued = (headerType & 0x01) !== 0;
        if (((headerType & 0x02) !== 0) !== (pageIndex === 0)) {
            throw new Error('Ogg: BOS flag misplaced');
        }
        sawEos = (headerType & 0x04) !== 0;
        const granule = readGranule(data, offset + 6);
        const pageSerial = readLe32(data, offset + 14);
        if (pageIndex === 0) {
            serial = pageSerial;
        } else if (pageSerial !== serial) {
            throw new Error('Ogg: multiplexed streams are not supported');
        }
        const storedCrc = readLe32(data, offset + 22);
        const segments = data[offset + 26];
        const headerSize = 27 + segments;
        if (offset + headerSize > data.length) {
            throw new Error('Ogg: truncated lacing table');
        }
        let bodySize = 0;
        for (let s = 0; s < segments; s++) {
            bodySize += data[offset + 27 + s];
        }
        const pageSize = headerSize + bodySize;
        if (offset + pageSize > data.length) {
            throw new Error('Ogg: truncated page body');
        }
        if (oggCrc(data, offset, pageSize) !== storedCrc) {
            throw new Error('Ogg: CRC mismatch');
        }
        if (continued !== pending.length > 0) {
            throw new Error('Ogg: continuation flag mismatch');
        }
        const firstOnPage = packets.length;
        let pos = offset + headerSize;
        for (let s = 0; s < segments; s++) {
            const len = data[offset + 27 + s];
            pending.push(data.subarray(pos, pos + len));
            pendingLength += len;
            pos += len;
            if (len < 255) {
                packets.push({
                    data: concat(pending, pendingLength),
                    page: pageIndex,
                    pageGranule: -1,
                    endsPage: false
                });
                pending = [];
                pendingLength = 0;
            }
        }
        if (packets.length > firstOnPage) {
            const last = packets[packets.length - 1];
            last.pageGranule = granule;
            last.endsPage = true;
        } else if (granule !== -1) {
            throw new Error('Ogg: granule on page without packet end');
        }
        offset += pageSize;
        pageIndex++;
    }
    if (!sawEos) {
        throw new Error('Ogg: missing EOS page');
    }
    if (pending.length > 0) {
        throw new Error('Ogg: unterminated packet');
    }
    return { serial, packets, pageCount: pageIndex };
}

/**
 * Lays out packets into Ogg pages that end exactly after the packets marked `endsPage`, so every
 * page completes the given packets and carries the given granule position. A packet that does not
 * fit into 255 lacing values continues on pages without granule position (-1). The first page
 * carries BOS, the last EOS; the last packet must end a page. Returns null if a page would need
 * to break after a packet that does not end a page.
 */
export function writeOggStream(serial: number, packets: OggOutputPacket[]): Uint8Array | null {
    if (packets.length === 0 || !packets[packets.length - 1].endsPage) {
        return null;
    }
    const pages: Uint8Array[] = [];
    let lacing: number[] = [];
    let body: Uint8Array[] = [];
    let completed = false;
    let continued = false;

    const flush = (granule: number, isLast: boolean): void => {
        pages.push(buildPage(serial, pages.length, granule, continued, pages.length === 0, isLast, lacing, body));
        lacing = [];
        body = [];
        completed = false;
    };

    for (let p = 0; p < packets.length; p++) {
        const packet = packets[p];
        const data = packet.data;
        let pos = 0;
        let segmentsLeft = Math.floor(data.length / 255) + 1;
        while (segmentsLeft > 0) {
            if (lacing.length === maxSegmentsPerPage) {
                if (completed) {
                    return null;
                }
                flush(-1, false);
                continued = true;
            }
            const len = Math.min(255, data.length - pos);
            lacing.push(len);
            body.push(data.subarray(pos, pos + len));
            pos += len;
            segmentsLeft--;
        }
        completed = true;
        if (packet.endsPage) {
            flush(packet.granule, p === packets.length - 1);
            continued = false;
        }
    }
    let total = 0;
    for (const page of pages) {
        total += page.length;
    }
    const out = new Uint8Array(total);
    let o = 0;
    for (const page of pages) {
        out.set(page, o);
        o += page.length;
    }
    return out;
}

function buildPage(
    serial: number,
    sequence: number,
    granule: number,
    continued: boolean,
    bos: boolean,
    eos: boolean,
    lacing: number[],
    body: Uint8Array[]
): Uint8Array {
    let bodySize = 0;
    for (const b of body) {
        bodySize += b.length;
    }
    const page = new Uint8Array(27 + lacing.length + bodySize);
    page[0] = 0x4f;
    page[1] = 0x67;
    page[2] = 0x67;
    page[3] = 0x53;
    page[4] = 0;
    page[5] = (continued ? 0x01 : 0) | (bos ? 0x02 : 0) | (eos ? 0x04 : 0);
    writeGranule(page, 6, granule);
    writeLe32(page, 14, serial);
    writeLe32(page, 18, sequence);
    page[26] = lacing.length;
    for (let i = 0; i < lacing.length; i++) {
        page[27 + i] = lacing[i];
    }
    let pos = 27 + lacing.length;
    for (const b of body) {
        page.set(b, pos);
        pos += b.length;
    }
    writeLe32(page, 22, oggCrc(page, 0, page.length));
    return page;
}

function oggCrc(data: Uint8Array, offset: number, length: number): number {
    const table = VorbisLookupTables.crc32Table;
    let crc = 0;
    for (let i = 0; i < length; i++) {
        const byte = i >= 22 && i <= 25 ? 0 : data[offset + i];
        crc = ((crc << 8) ^ table[((crc >>> 24) ^ byte) & 0xff]) | 0;
    }
    return crc >>> 0;
}

function readLe32(data: Uint8Array, offset: number): number {
    return (data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24)) >>> 0;
}

function writeLe32(data: Uint8Array, offset: number, value: number): void {
    data[offset] = value & 0xff;
    data[offset + 1] = (value >>> 8) & 0xff;
    data[offset + 2] = (value >>> 16) & 0xff;
    data[offset + 3] = (value >>> 24) & 0xff;
}

function readGranule(data: Uint8Array, offset: number): number {
    const lo = readLe32(data, offset);
    const hi = readLe32(data, offset + 4);
    if (hi === 0xffffffff && lo === 0xffffffff) {
        return -1;
    }
    if (hi >= 0x200000) {
        throw new Error('Ogg: granule position out of range');
    }
    return hi * 0x100000000 + lo;
}

function writeGranule(data: Uint8Array, offset: number, granule: number): void {
    if (granule === -1) {
        writeLe32(data, offset, 0xffffffff);
        writeLe32(data, offset + 4, 0xffffffff);
        return;
    }
    writeLe32(data, offset, granule % 0x100000000);
    writeLe32(data, offset + 4, Math.floor(granule / 0x100000000));
}

function concat(parts: Uint8Array[], length: number): Uint8Array {
    if (parts.length === 1) {
        return parts[0];
    }
    const out = new Uint8Array(length);
    let pos = 0;
    for (const p of parts) {
        out.set(p, pos);
        pos += p.length;
    }
    return out;
}

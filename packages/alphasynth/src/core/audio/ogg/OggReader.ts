import { VorbisLookupTables } from '@coderline/alphasynth/core/audio/ogg/VorbisLookupTables';

/**
 * Demultiplexes a raw OGG bitstream into a flat ordered list of logical packets
 * (OGG framing spec, Vorbis I spec §A).
 *
 * OGG pages carry a lacing table that describes segment lengths. Segments of 255 bytes
 * are continued into the next segment; a segment < 255 bytes terminates a packet.
 * This reader reassembles those segments into complete packets and exposes them by index.
 *
 * CRC32 is verified for each page using the OGG polynomial 0x04C11DB7.
 *
 * @internal
 */
export class OggReader {
    private readonly _packets: Array<Uint8Array>;
    private _finalGranulePosition: number;

    constructor(data: Uint8Array) {
        this._packets = [] as Uint8Array[];
        this._finalGranulePosition = 0;
        this._parse(data);
    }

    /** Total number of reassembled logical packets. */
    get packetCount(): number {
        return this._packets.length;
    }

    /**
     * Returns the packet at the given index.
     *
     * @param index Zero-based packet index.
     * @returns The packet bytes as a Uint8Array.
     */
    getPacket(index: number): Uint8Array {
        if (index < 0 || index >= this._packets.length) {
            throw new RangeError(`Ogg: packet ${index} out of range`);
        }
        return this._packets[index];
    }

    /**
     * The granule position from the last EOS page, equal to the total number of
     * decoded PCM frames. Used to trim the IMDCT overlap-add tail.
     */
    get finalGranulePosition(): number {
        return this._finalGranulePosition;
    }

    private _parse(data: Uint8Array): void {
        if (data.length < 4 || data[0] !== 0x4f || data[1] !== 0x67 || data[2] !== 0x67 || data[3] !== 0x53) {
            throw new Error('Ogg: missing OggS');
        }

        let offset = 0;
        // Accumulate segments for the current in-progress packet.
        let packetBuf: Array<Uint8Array> = [] as Uint8Array[];
        let packetByteLen = 0;

        while (offset < data.length) {
            // Minimum page header size: 27 bytes.
            if (offset + 27 > data.length) {
                break;
            }

            // Verify capture pattern.
            if (
                data[offset] !== 0x4f ||
                data[offset + 1] !== 0x67 ||
                data[offset + 2] !== 0x67 ||
                data[offset + 3] !== 0x53
            ) {
                throw new Error(`Ogg: lost sync at ${offset}`);
            }

            // Version must be 0.
            if (data[offset + 4] !== 0) {
                throw new Error('Ogg: bad version');
            }

            const headerType = data[offset + 5];
            const isEos = (headerType & 0x04) !== 0;

            // Granule position: two 32-bit LE words (low then high).
            // For audio, granule positions fit in 32 bits in practice (4 billion samples ≈ 24 hours).
            const granLo = this._readLe32(data, offset + 6);
            const granHi = this._readLe32(data, offset + 10);
            // If the high word is non-zero, clamp to max safe integer (extraordinary edge case).
            if (granHi !== 0 || granLo < 0) {
                this._finalGranulePosition = 0x7fffffff;
            } else {
                this._finalGranulePosition = granLo;
            }

            // Stored CRC at bytes 22–25 (LE). We zero these when computing.
            const storedCrc = this._readLe32(data, offset + 22);

            const nseg = data[offset + 26];
            const headerSize = 27 + nseg;
            if (offset + headerSize > data.length) {
                break;
            }

            // Compute page body size from lacing table.
            let bodySize = 0;
            for (let s = 0; s < nseg; s++) {
                bodySize += data[offset + 27 + s];
            }
            const pageSize = headerSize + bodySize;
            if (offset + pageSize > data.length) {
                break;
            }

            // Verify CRC: zero out stored CRC bytes, compute over entire page, restore.
            const crc = this._computeCrc(data, offset, pageSize);
            if (crc !== storedCrc) {
                throw new Error(`Ogg: CRC mismatch at ${offset}`);
            }

            // Walk the lacing table, assembling packets.
            let dataOffset = offset + headerSize;
            for (let s = 0; s < nseg; s++) {
                const segLen = data[offset + 27 + s];
                if (segLen > 0) {
                    packetBuf.push(data.subarray(dataOffset, dataOffset + segLen));
                    packetByteLen += segLen;
                }
                dataOffset += segLen;

                // A segment < 255 bytes terminates the current packet.
                if (segLen < 255) {
                    if (packetByteLen > 0) {
                        this._packets.push(this._mergeSegments(packetBuf, packetByteLen));
                    }
                    packetBuf = [] as Uint8Array[];
                    packetByteLen = 0;
                }
            }

            if (isEos) {
                break;
            }
            offset += pageSize;
        }

        // Any leftover segment data at EOS is a final partial packet.
        if (packetByteLen > 0) {
            this._packets.push(this._mergeSegments(packetBuf, packetByteLen));
        }
    }

    private _mergeSegments(segments: Array<Uint8Array>, totalLen: number): Uint8Array {
        if (segments.length === 1) {
            return segments[0];
        }
        const out = new Uint8Array(totalLen);
        let pos = 0;
        for (let i = 0; i < segments.length; i++) {
            out.set(segments[i], pos);
            pos += segments[i].length;
        }
        return out;
    }

    private _readLe32(data: Uint8Array, offset: number): number {
        return (data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24)) >>> 0;
    }

    /**
     * Computes OGG CRC32 over a page. The four CRC bytes at positions 22–25
     * within the page are treated as zero during computation (OGG spec §A).
     *
     * @returns Computed CRC as an unsigned 32-bit integer.
     */
    private _computeCrc(data: Uint8Array, pageOffset: number, pageSize: number): number {
        const table = VorbisLookupTables.crc32Table;
        let crc = 0;
        for (let i = 0; i < pageSize; i++) {
            const pos = pageOffset + i;
            // Bytes 22–25 are zeroed for CRC computation.
            const relPos = pos - pageOffset;
            const byte = relPos >= 22 && relPos <= 25 ? 0 : data[pos];
            crc = ((crc << 8) ^ table[((crc >>> 24) ^ byte) & 0xff]) | 0;
        }
        return crc >>> 0;
    }
}

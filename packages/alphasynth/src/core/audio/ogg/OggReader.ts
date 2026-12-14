import { VorbisLookupTables } from '@coderline/alphasynth/core/audio/ogg/VorbisLookupTables';

/**
 * Demultiplexes a raw OGG bitstream into a flat ordered list of logical packets
 * (OGG framing spec, Vorbis I spec §A).
 *
 * OGG pages carry a lacing table that describes segment lengths. Segments of 255 bytes
 * are continued into the next segment; a segment < 255 bytes terminates a packet.
 * A packet within one page is referenced in place in the input; only a packet that continues
 * on a later page is copied, into one spill buffer shared by all such packets. Packets are
 * exposed as (bytes, offset, length) so reading them allocates nothing.
 *
 * CRC32 is verified for each page using the OGG polynomial 0x04C11DB7.
 *
 * @internal
 */
export class OggReader {
    private readonly _data: Uint8Array;
    private _spill: Uint8Array = new Uint8Array(0);
    private _spillUsed: number = 0;
    private _packetCount: number = 0;
    private _offsets: Int32Array = new Int32Array(16);
    private _lengths: Int32Array = new Int32Array(16);
    // 1 when the packet lives in `_spill`, 0 when it lives in `_data`.
    private _spilled: Uint8Array = new Uint8Array(16);
    private _finalGranulePosition: number;

    constructor(data: Uint8Array) {
        this._data = data;
        this._finalGranulePosition = 0;
        this._parse(data);
    }

    /** Total number of reassembled logical packets. */
    get packetCount(): number {
        return this._packetCount;
    }

    /**
     * Returns a view of the packet at the given index.
     *
     * @param index Zero-based packet index.
     */
    getPacket(index: number): Uint8Array {
        const offset = this.packetOffset(index);
        return this.packetBytes(index).subarray(offset, offset + this._lengths[index]);
    }

    /** The buffer holding the packet at `index`, starting at {@link packetOffset}. */
    packetBytes(index: number): Uint8Array {
        this._checkIndex(index);
        return this._spilled[index] !== 0 ? this._spill : this._data;
    }

    /** The offset of the packet at `index` in {@link packetBytes}. */
    packetOffset(index: number): number {
        this._checkIndex(index);
        return this._offsets[index];
    }

    /** The length in bytes of the packet at `index`. */
    packetLength(index: number): number {
        this._checkIndex(index);
        return this._lengths[index];
    }

    /**
     * The granule position from the last EOS page, equal to the total number of
     * decoded PCM frames. Used to trim the IMDCT overlap-add tail.
     */
    get finalGranulePosition(): number {
        return this._finalGranulePosition;
    }

    private _checkIndex(index: number): void {
        if (index < 0 || index >= this._packetCount) {
            throw new RangeError(`Ogg: packet ${index} out of range`);
        }
    }

    private _parse(data: Uint8Array): void {
        if (data.length < 4 || data[0] !== 0x4f || data[1] !== 0x67 || data[2] !== 0x67 || data[3] !== 0x53) {
            throw new Error('Ogg: missing OggS');
        }

        let offset = 0;
        // The packet in progress: `packetLen` bytes from `packetStart` of the input, or from
        // `packetStart` of the spill buffer once it continues on another page.
        let packetStart = 0;
        let packetLen = 0;
        let inSpill = false;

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
                    if (packetLen === 0) {
                        packetStart = dataOffset;
                    } else if (!inSpill && packetStart + packetLen !== dataOffset) {
                        // The packet continues on this page: move its first part to the spill buffer.
                        packetStart = this._appendSpill(data, packetStart, packetLen);
                        inSpill = true;
                    }
                    if (inSpill) {
                        this._appendSpill(data, dataOffset, segLen);
                    }
                    packetLen += segLen;
                }
                dataOffset += segLen;

                // A segment < 255 bytes terminates the current packet.
                if (segLen < 255) {
                    if (packetLen > 0) {
                        this._addPacket(packetStart, packetLen, inSpill);
                    }
                    packetLen = 0;
                    inSpill = false;
                }
            }

            if (isEos) {
                break;
            }
            offset += pageSize;
        }

        // Any leftover segment data at EOS is a final partial packet.
        if (packetLen > 0) {
            this._addPacket(packetStart, packetLen, inSpill);
        }
    }

    private _addPacket(offset: number, length: number, inSpill: boolean): void {
        const index = this._packetCount;
        if (index === this._offsets.length) {
            const capacity = index * 2;
            const offsets = new Int32Array(capacity);
            offsets.set(this._offsets);
            this._offsets = offsets;
            const lengths = new Int32Array(capacity);
            lengths.set(this._lengths);
            this._lengths = lengths;
            const spilled = new Uint8Array(capacity);
            spilled.set(this._spilled);
            this._spilled = spilled;
        }
        this._offsets[index] = offset;
        this._lengths[index] = length;
        this._spilled[index] = inSpill ? 1 : 0;
        this._packetCount = index + 1;
    }

    /** Copies `length` bytes at `offset` of `data` to the end of the spill buffer; returns where they start. */
    private _appendSpill(data: Uint8Array, offset: number, length: number): number {
        const start = this._spillUsed;
        const needed = start + length;
        if (needed > this._spill.length) {
            const doubled = this._spill.length * 2;
            const grown = new Uint8Array(needed > doubled ? needed : doubled);
            grown.set(this._spill);
            this._spill = grown;
        }
        const spill = this._spill;
        for (let i = 0; i < length; i++) {
            spill[start + i] = data[offset + i];
        }
        this._spillUsed = needed;
        return start;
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

import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';

/**
 * Temporary entry used while building the overflow decode table.
 *
 * @internal
 */
class CodebookOverflowEntry {
    readonly code: number;
    readonly length: number;
    readonly entry: number;

    constructor(code: number, length: number, entry: number) {
        this.code = code;
        this.length = length;
        this.entry = entry;
    }
}

/**
 * Vorbis codebook: Huffman scalar decoder with optional VQ vector lookup (Vorbis I spec §3).
 *
 * Each codebook is parsed once from the setup header. At parse time the canonical
 * Huffman decode table and, if present, the VQ vector table are fully pre-built.
 * During audio packet decoding, `decodeScalar` returns an entry index and
 * `addVQ` adds the pre-reconstructed float vector of the decoded entry to a residue vector.
 *
 * Fast decoding uses a direct table of `2^min(12, longest codeword)` entries for codewords up to
 * 12 bits long; longer codewords fall back to a linear search in the overflow list.
 *
 * @internal
 */
export class VorbisCodebook {
    /** Upper bound on the fast table's index width; longer codewords use the overflow list. */
    private static readonly _maxFastBits: number = 12;

    private _dimensions: int32 = 0;
    private _entries: number = 0;
    // Codeword lengths per entry (0 = unused/sparse).
    private _lengths: Uint8Array = new Uint8Array(0);

    // Fast decode table: entries with codeword length ≤ `_fastBits`, indexed by the next `_fastBits` stream bits.
    // Each slot stores (entryIndex << 5) | length, or -1 if unused.
    private _fast: Int32Array = new Int32Array(0);
    private _fastBits: int32 = 0;

    // Overflow table for codewords longer than `_fastBits`.
    private _overflowCodes: Int32Array = new Int32Array(0);
    private _overflowLengths: Uint8Array = new Uint8Array(0);
    private _overflowEntries: Int32Array = new Int32Array(0);
    private _overflowCount: int32 = 0;

    // VQ vector table: _vqTable[e * _dimensions + d] = float value for entry e dimension d.
    private _vqTable: Float32Array = new Float32Array(0);
    private _hasVQ: boolean = false;

    /** Number of scalar dimensions per decoded symbol. */
    get dimensions(): int32 {
        return this._dimensions;
    }

    /** True if this codebook carries a VQ vector lookup table. */
    get hasVQ(): boolean {
        return this._hasVQ;
    }

    /**
     * Parses this codebook from the Vorbis setup header bit stream (spec §3.2).
     *
     * @param reader Bit reader positioned at the start of a codebook entry.
     */
    parse(reader: VorbisBitReader): void {
        // Sync pattern must be 0x564342 ('BCV' in little-endian) — spec §3.2.1.
        const sync = reader.readBits(24);
        if (sync !== 0x564342) {
            throw new Error(`Vorbis: bad codebook sync pattern ${sync}`);
        }

        this._dimensions = reader.readBits(16) | 0;
        this._entries = reader.readBits(24);

        const ordered = reader.readFlag();
        this._lengths = new Uint8Array(this._entries);

        if (ordered) {
            // Ordered codeword lengths (spec §3.2.1): read initial length, then
            // cumulative run counts at each successive length.
            let currentEntry = 0;
            let currentLength = reader.readBits(5) + 1;
            while (currentEntry < this._entries) {
                const number = reader.readBits(VorbisBitReader.ilog(this._entries - currentEntry));
                for (let i = 0; i < number; i++) {
                    this._lengths[currentEntry++] = currentLength;
                }
                currentLength++;
            }
        } else {
            const sparse = reader.readFlag();
            for (let i = 0; i < this._entries; i++) {
                if (sparse) {
                    const used = reader.readFlag();
                    if (used) {
                        this._lengths[i] = reader.readBits(5) + 1;
                    } else {
                        this._lengths[i] = 0; // unused entry
                    }
                } else {
                    this._lengths[i] = reader.readBits(5) + 1;
                }
            }
        }

        this._buildDecodeTable();

        // VQ lookup (spec §3.3).
        const lookupType = reader.readBits(4);
        if (lookupType === 0) {
            this._hasVQ = false;
        } else if (lookupType === 1 || lookupType === 2) {
            this._hasVQ = true;
            const minLo = reader.readBits(16);
            const minHi = reader.readBits(16);
            const minimumValue = VorbisCodebook._float32Unpack(minLo | (minHi << 16));
            const deltaLo = reader.readBits(16);
            const deltaHi = reader.readBits(16);
            const deltaValue = VorbisCodebook._float32Unpack(deltaLo | (deltaHi << 16));
            const valueBits = reader.readBits(4) + 1;
            const sequenceP = reader.readFlag();

            let multiplicandCount: number;
            if (lookupType === 1) {
                multiplicandCount = VorbisCodebook._lookup1Values(this._entries, this._dimensions);
            } else {
                multiplicandCount = this._entries * this._dimensions;
            }

            const multiplicands = new Float32Array(multiplicandCount);
            for (let i = 0; i < multiplicandCount; i++) {
                multiplicands[i] = reader.readBits(valueBits);
            }

            this._buildVQTable(lookupType, minimumValue, deltaValue, sequenceP, multiplicands);
        } else {
            throw new Error('Vorbis: bad lookup');
        }
    }

    /**
     * Decodes one scalar entry index from the audio packet bit stream.
     *
     * Uses a two-level strategy: for codewords up to 12 bits, a direct lookup table
     * gives O(1) decode. Longer codewords fall back to a linear search
     * in the overflow list (uncommon in practice).
     *
     * @param reader Bit reader positioned within an audio packet.
     * @returns The decoded entry index.
     */
    decodeScalar(reader: VorbisBitReader): int32 {
        // Peek without consuming; the fast table tells us the true codeword length.
        const peek: int32 = reader.peekBits(this._fastBits);
        const fastVal: int32 = this._fast[peek];
        if (fastVal >= 0) {
            reader.consumeBits(fastVal & 0x1f);
            // non-negative, so the signed shift is the unsigned one
            return fastVal >> 5;
        }
        return this._decodeOverflow(reader, peek);
    }

    /**
     * Decodes a codeword longer than the fast table's index width, whose first `_fastBits` bits
     * `peek` are buffered but not consumed.
     */
    private _decodeOverflow(reader: VorbisBitReader, peek: int32): int32 {
        // Consume the peeked bits, then read additional bits one length at a time.
        const fastBits: int32 = this._fastBits;
        reader.consumeBits(fastBits);
        let code: int32 = peek;
        let len: int32 = fastBits;
        for (let i = 0; i < this._overflowCount; i++) {
            const olen: int32 = this._overflowLengths[i];
            const extraBits: int32 = olen - len;
            if (extraBits > 0) {
                code = code | (reader.readBits(extraBits) << len);
                len = olen;
            }
            if (code === this._overflowCodes[i]) {
                return this._overflowEntries[i];
            }
        }
        throw new Error('Vorbis: no codeword');
    }

    /**
     * Decodes one entry and adds its VQ vector to `out[pos..]`, at most up to `end` (exclusive).
     * Requires {@link hasVQ}.
     *
     * @param reader Bit reader positioned within an audio packet.
     */
    addVQ(reader: VorbisBitReader, out: Float32Array, pos: int32, end: int32): void {
        const dims: int32 = this._dimensions;
        const table = this._vqTable;
        const offset: int32 = this.decodeScalar(reader) * dims;
        const count: int32 = end - pos < dims ? end - pos : dims;
        for (let j = 0; j < count; j++) {
            out[pos + j] += table[offset + j];
        }
    }

    /**
     * Decodes entries and adds their VQ vectors to `out[pos..end)` one after another, the last
     * vector cut at `end` (residue type 1 partition, spec §8.6.3). Requires {@link hasVQ}.
     */
    addVQRange(reader: VorbisBitReader, out: Float32Array, pos: int32, end: int32): void {
        const dims: int32 = this._dimensions;
        const table = this._vqTable;
        let p: int32 = pos;
        if (dims === 2) {
            const whole: int32 = end - ((end - pos) & 1);
            for (; p < whole; p += 2) {
                const offset: int32 = this.decodeScalar(reader) << 1;
                out[p] += table[offset];
                out[p + 1] += table[offset + 1];
            }
        } else if (dims === 4) {
            const whole: int32 = end - ((end - pos) & 3);
            for (; p < whole; p += 4) {
                const offset: int32 = this.decodeScalar(reader) << 2;
                out[p] += table[offset];
                out[p + 1] += table[offset + 1];
                out[p + 2] += table[offset + 2];
                out[p + 3] += table[offset + 3];
            }
        }
        for (; p < end; p += dims) {
            this.addVQ(reader, out, p, end);
        }
    }

    /**
     * Returns the VQ table value for a given entry index and dimension.
     * Used by type 0 residue decoding which needs per-dimension access.
     */
    getVQValue(entry: number, dim: number): number {
        return this._vqTable[entry * this._dimensions + dim];
    }

    // -------------------------------------------------------------------------
    // Private helpers
    // -------------------------------------------------------------------------

    private _buildDecodeTable(): void {
        // Assign Huffman codewords per Vorbis spec §3.2.1: iterate entries in
        // INDEX ORDER (0, 1, 2, …), assigning each used entry the lowest
        // available codeword of its required length.
        //
        // Algorithm: maintain `available[depth]` — the next free codeword at each
        // depth, stored MSB-aligned in 32 bits.  When a codeword of length L is
        // consumed at depth Z ≤ L, the sibling subtrees at depths Z+1 … L become
        // available (they split off from the parent node).

        // available[d] holds the next free code at depth d, MSB-aligned in 32 bits.
        // A value of 0 means "no code available at this depth."
        const available = new Int32Array(33);

        // Find the first used entry to seed the tree.
        let firstUsed = -1;
        for (let i = 0; i < this._entries; i++) {
            if (this._lengths[i] > 0) {
                firstUsed = i;
                break;
            }
        }
        if (firstUsed < 0) {
            // All entries unused — empty codebook.
            this._fastBits = 1;
            this._fast = new Int32Array(2).fill(-1);
            this._overflowCount = 0;
            this._overflowCodes = new Int32Array(0);
            this._overflowLengths = new Uint8Array(0);
            this._overflowEntries = new Int32Array(0);
            return;
        }

        // Seed: the first entry gets codeword 0 of its length.
        // Mark depths 1 … firstLen as having one code available (the right child
        // of the root at each level).
        const firstLen = this._lengths[firstUsed];
        for (let d = 1; d <= firstLen; d++) {
            available[d] = (1 << (32 - d)) >>> 0;
        }

        // Collect assigned codewords: entry → MSB-first code.
        const codes = new Int32Array(this._entries);
        codes[firstUsed] = 0; // first entry gets code 0
        let maxLength = firstLen;

        // Assign codewords to remaining entries in index order.
        for (let entry = firstUsed + 1; entry < this._entries; entry++) {
            const len = this._lengths[entry];
            if (len <= 0) {
                continue;
            }

            if (len > maxLength) {
                maxLength = len;
            }

            // Walk up from the requested depth to find the shallowest available node.
            let z = len;
            while (z > 0 && available[z] === 0) {
                z--;
            }
            if (z === 0) {
                throw new Error('Vorbis: bad Huffman tree');
            }

            // Take the available code at depth z.
            const code = available[z];
            available[z] = 0;

            // Store the code (convert from MSB-aligned to right-aligned MSB-first).
            codes[entry] = code >>> (32 - len);

            // If we took a code at a shallower depth than needed (z < len),
            // the sibling nodes at depths z+1 … len become newly available.
            if (z !== len) {
                for (let d = len; d > z; d--) {
                    available[d] = (code + (1 << (32 - d))) >>> 0;
                }
            }
        }

        // Build fast table (for lengths ≤ _maxFastBits) and overflow list.
        const fastBits = maxLength < VorbisCodebook._maxFastBits ? maxLength : VorbisCodebook._maxFastBits;
        this._fastBits = fastBits | 0;
        this._fast = new Int32Array(1 << fastBits).fill(-1);
        const overflowList: Array<CodebookOverflowEntry> = [];

        for (let entry = 0; entry < this._entries; entry++) {
            const len = this._lengths[entry];
            if (len <= 0) {
                continue;
            }

            const msb = codes[entry];
            if (len <= fastBits) {
                const fill = fastBits - len;
                const base = this._reverseBits(msb, len);
                const count = 1 << fill;
                for (let j = 0; j < count; j++) {
                    this._fast[base | (j << len)] = (entry << 5) | len;
                }
            } else {
                overflowList.push(new CodebookOverflowEntry(msb, len, entry));
            }
        }

        overflowList.sort((a, b) => a.length - b.length);
        this._overflowCount = overflowList.length;
        this._overflowCodes = new Int32Array(this._overflowCount);
        this._overflowLengths = new Uint8Array(this._overflowCount);
        this._overflowEntries = new Int32Array(this._overflowCount);
        for (let i = 0; i < this._overflowCount; i++) {
            this._overflowCodes[i] = this._reverseBits(overflowList[i].code, overflowList[i].length);
            this._overflowLengths[i] = overflowList[i].length;
            this._overflowEntries[i] = overflowList[i].entry;
        }
    }

    private _buildVQTable(
        lookupType: number,
        minimumValue: number,
        deltaValue: number,
        sequenceP: boolean,
        multiplicands: Float32Array
    ): void {
        this._vqTable = new Float32Array(this._entries * this._dimensions);
        const lookupValues = lookupType === 1 ? VorbisCodebook._lookup1Values(this._entries, this._dimensions) : 0; // not used for type 2

        for (let entry = 0; entry < this._entries; entry++) {
            let last = 0.0;

            if (lookupType === 1) {
                // Implicit indexing: multi-dimensional base expansion (spec §3.3).
                let indexDivisor = 1;
                for (let dim = 0; dim < this._dimensions; dim++) {
                    const mIdx = Math.floor(entry / indexDivisor) % lookupValues;
                    const val = minimumValue + multiplicands[mIdx] * deltaValue + last;
                    this._vqTable[entry * this._dimensions + dim] = val;
                    if (sequenceP) {
                        last = val;
                    }
                    indexDivisor *= lookupValues;
                }
            } else {
                // Explicit: entry × dimensions multiplicands (spec §3.3).
                const base = entry * this._dimensions;
                for (let dim = 0; dim < this._dimensions; dim++) {
                    const val = minimumValue + multiplicands[base + dim] * deltaValue + last;
                    this._vqTable[entry * this._dimensions + dim] = val;
                    if (sequenceP) {
                        last = val;
                    }
                }
            }
        }
    }

    /**
     * Reverses the lowest `len` bits of `code`.
     * Vorbis canonical codes are MSB-first; the bitstream is LSB-first.
     * Reversing the code lets us compare directly against bits read from the stream.
     */
    private _reverseBits(code: number, len: number): number {
        let c: int32 = code | 0;
        const n: int32 = len | 0;
        let r: int32 = 0;
        for (let i = 0; i < n; i++) {
            r = (r << 1) | (c & 1);
            c = (c >>> 1) | 0;
        }
        return r;
    }

    /**
     * Unpacks a Vorbis-encoded 32-bit float (spec §3.2.1).
     * Bits 0–20: mantissa, bit 21: sign, bits 22–31: exponent (biased by 788).
     */
    private static _float32Unpack(x: number): number {
        const mantissa = x & 0x1fffff;
        const sign = (x >>> 31) & 1;
        const exponent = (x >>> 21) & 0x3ff;
        let val = mantissa * Math.pow(2, exponent - 788);
        if (sign !== 0) {
            val = -val;
        }
        return val;
    }

    /**
     * Computes the number of VQ multiplicands for lookup type 1 (spec §3.3).
     * Returns `r` such that `r^dimensions <= entries < (r+1)^dimensions`.
     */
    static _lookup1Values(entries: number, dimensions: number): number {
        let r = Math.floor(Math.pow(entries, 1.0 / dimensions));
        // Ensure r is not too large due to floating-point imprecision.
        while (Math.pow(r + 1, dimensions) <= entries) {
            r++;
        }
        // Ensure r is not too small.
        while (Math.pow(r, dimensions) > entries) {
            r--;
        }
        return r;
    }
}

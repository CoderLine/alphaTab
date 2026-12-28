import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';

/**
 * Scratch arrays of codebook parsing, owned by one decode job and reused for each of its codebooks.
 *
 * @internal
 */
export class VorbisCodebookScratch {
    /** Per codeword length: the number of codewords, then the next overflow slot. */
    readonly lengthSlots: Int32Array = new Int32Array(33);
    /** Per tree depth: the free codeword, LSB-first, or 0. */
    readonly available: Int32Array = new Int32Array(33);
    /** Per entry of the codebook being parsed: the codeword length, 0 if unused. */
    lengths: Uint8Array = new Uint8Array(0);
    /** The dequantised multiplicands of the lookup type 1 codebook being parsed. */
    values: Float64Array = new Float64Array(0);
    /** Per dimension: the multiplicand index of the VQ entry being built. */
    digits: Int32Array = new Int32Array(0);
}

/**
 * Vorbis codebook: Huffman scalar decoder with optional VQ vector lookup (Vorbis I spec §3).
 *
 * Each codebook is parsed once from the setup header. At parse time the canonical
 * Huffman decode table and, if present, the VQ vector table are fully pre-built.
 * During audio packet decoding, `decodeScalar` returns an entry index and
 * `addVQ` adds the pre-reconstructed float vector of the decoded entry to a residue vector.
 *
 * Fast decoding uses a direct table of `2^min(10, longest codeword)` entries for codewords up to
 * 10 bits long; longer codewords fall back to a linear search in the overflow list.
 *
 * @internal
 */
export class VorbisCodebook {
    /** Upper bound on the fast table's index width; longer codewords use the overflow list. */
    private static readonly _maxFastBits: int32 = 10;

    private _dimensions: int32 = 0;
    private _entries: number = 0;

    // Fast decode table: entries with codeword length ≤ `_fastBits`, indexed by the next `_fastBits` stream bits.
    // Each slot stores (entryIndex << 5) | length, or 0 if no such codeword starts with the slot's bits.
    private _fast!: Int32Array;
    private _fastBits: int32 = 0;

    // Codewords longer than `_fastBits` by ascending length, as pairs of the codeword and
    // (entryIndex << 6) | length; null if there are none.
    private _overflow: Int32Array | null = null;

    // VQ vector table: _vqTable[e * _dimensions + d] = float value for entry e dimension d.
    // Only assigned when `_hasVQ`.
    private _vqTable!: Float32Array;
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
     * @param scratch Scratch arrays, shared by the codebooks of one stream.
     */
    parse(reader: VorbisBitReader, scratch: VorbisCodebookScratch): void {
        // Sync pattern must be 0x564342 ('BCV' in little-endian) — spec §3.2.1.
        const sync = reader.readBits(24);
        if (sync !== 0x564342) {
            throw new Error(`Vorbis: bad codebook sync pattern ${sync}`);
        }

        this._dimensions = reader.readBits(16) | 0;
        this._entries = reader.readBits(24);

        const ordered = reader.readFlag();
        if (scratch.lengths.length < this._entries) {
            scratch.lengths = new Uint8Array(this._entries);
        }
        const lengths = scratch.lengths;

        if (ordered) {
            // Ordered codeword lengths (spec §3.2.1): read initial length, then
            // cumulative run counts at each successive length.
            let currentEntry = 0;
            let currentLength = reader.readBits(5) + 1;
            while (currentEntry < this._entries) {
                const number = reader.readBits(VorbisBitReader.ilog(this._entries - currentEntry));
                for (let i = 0; i < number; i++) {
                    lengths[currentEntry++] = currentLength;
                }
                currentLength++;
            }
        } else {
            const sparse = reader.readFlag();
            for (let i = 0; i < this._entries; i++) {
                if (sparse) {
                    const used = reader.readFlag();
                    if (used) {
                        lengths[i] = reader.readBits(5) + 1;
                    } else {
                        lengths[i] = 0; // unused entry
                    }
                } else {
                    lengths[i] = reader.readBits(5) + 1;
                }
            }
        }

        this._buildDecodeTable(lengths, scratch);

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

            if (lookupType === 1) {
                const lookupValues: int32 = VorbisCodebook._lookup1Values(this._entries, this._dimensions) | 0;
                // Dequantised multiplicands, kept in double precision like the sums of spec §3.3.
                if (scratch.values.length < lookupValues) {
                    scratch.values = new Float64Array(lookupValues);
                }
                const values = scratch.values;
                for (let i: int32 = 0; i < lookupValues; i++) {
                    values[i] = minimumValue + reader.readBits(valueBits) * deltaValue;
                }
                this._buildLookup1Table(lengths, values, lookupValues, scratch, sequenceP);
            } else {
                this._readLookup2Table(reader, minimumValue, deltaValue, valueBits, sequenceP);
            }
        } else {
            throw new Error('Vorbis: bad lookup');
        }
    }

    /**
     * Decodes one scalar entry index from the audio packet bit stream.
     *
     * Uses a two-level strategy: for codewords up to 10 bits, a direct lookup table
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
        if (fastVal !== 0) {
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
        const overflow = this._overflow;
        if (overflow !== null) {
            const end: int32 = overflow.length;
            for (let i: int32 = 0; i < end; i += 2) {
                const value: int32 = overflow[i + 1];
                const olen: int32 = value & 0x3f;
                const extraBits: int32 = olen - len;
                if (extraBits > 0) {
                    code = code | (reader.readBits(extraBits) << len);
                    len = olen;
                }
                if (code === overflow[i]) {
                    return value >> 6;
                }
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

    private _buildDecodeTable(lengths: Uint8Array, scratch: VorbisCodebookScratch): void {
        // Codewords are assigned per Vorbis spec §3.2.1: in entry index order, each used entry takes
        // the lowest free codeword of its length. `available[d]` is the free codeword at depth d (0 if
        // none), kept LSB-first like the bit stream, so the taken codeword indexes the fast table directly.
        const entries: int32 = this._entries | 0;
        const lengthSlots = scratch.lengthSlots;
        lengthSlots.fill(0);
        let firstUsed: int32 = -1;
        let maxLength: int32 = 0;
        for (let entry: int32 = 0; entry < entries; entry++) {
            const len: int32 = lengths[entry];
            if (len > 0) {
                if (firstUsed < 0) {
                    firstUsed = entry;
                }
                if (len > maxLength) {
                    maxLength = len;
                }
                lengthSlots[len]++;
            }
        }

        const fastBits: int32 =
            maxLength === 0 ? 1 : maxLength < VorbisCodebook._maxFastBits ? maxLength : VorbisCodebook._maxFastBits;
        const fastSize: int32 = 1 << fastBits;
        // 0 marks a slot without a codeword of at most `fastBits` bits: a slot value has a non-zero length.
        const fast = new Int32Array(fastSize);
        this._fastBits = fastBits;
        this._fast = fast;

        // The overflow list holds the longer codewords by ascending length, then entry.
        let overflowCount: int32 = 0;
        for (let len: int32 = fastBits + 1; len <= maxLength; len++) {
            const count: int32 = lengthSlots[len];
            lengthSlots[len] = overflowCount;
            overflowCount += count;
        }
        const overflow = overflowCount > 0 ? new Int32Array(overflowCount * 2) : null;
        this._overflow = overflow;
        if (firstUsed < 0) {
            return;
        }

        const available = scratch.available;
        available.fill(0);
        for (let entry: int32 = firstUsed; entry < entries; entry++) {
            const len: int32 = lengths[entry];
            if (len === 0) {
                continue;
            }
            let code: int32 = 0;
            if (entry === firstUsed) {
                // The first entry takes the all-zero codeword; the right sibling at every depth above stays free.
                for (let d: int32 = 1; d <= len; d++) {
                    available[d] = 1 << (d - 1);
                }
            } else {
                let z: int32 = len;
                while (z > 0 && available[z] === 0) {
                    z--;
                }
                if (z === 0) {
                    throw new Error('Vorbis: bad Huffman tree');
                }
                code = available[z];
                available[z] = 0;
                // Taking a node shallower than `len` frees the right siblings on the path down to `len`.
                for (let d: int32 = len; d > z; d--) {
                    available[d] = code | (1 << (d - 1));
                }
            }

            if (len <= fastBits) {
                const value: int32 = (entry << 5) | len;
                const step: int32 = 1 << len;
                for (let slot: int32 = code; slot < fastSize; slot += step) {
                    fast[slot] = value;
                }
            } else {
                const slot: int32 = lengthSlots[len];
                lengthSlots[len] = slot + 1;
                overflow![slot * 2] = code;
                overflow![slot * 2 + 1] = (entry << 6) | len;
            }
        }
    }

    /**
     * Builds the VQ table of lookup type 1 (spec §3.3): dimension d of an entry takes the multiplicand
     * of the entry's d-th base-`lookupValues` digit.
     */
    private _buildLookup1Table(
        lengths: Uint8Array,
        values: Float64Array,
        lookupValues: int32,
        scratch: VorbisCodebookScratch,
        sequenceP: boolean
    ): void {
        const entries: int32 = this._entries | 0;
        const dims: int32 = this._dimensions;
        const table = new Float32Array(entries * dims);
        // The digits of `entry`, least significant first.
        if (scratch.digits.length < dims) {
            scratch.digits = new Int32Array(dims);
        }
        const digits = scratch.digits;
        digits.fill(0, 0, dims);
        for (let entry: int32 = 0; entry < entries; entry++) {
            // An entry without a codeword is never decoded, so its vector stays zero.
            if (lengths[entry] !== 0) {
                const base: int32 = entry * dims;
                let last = 0.0;
                for (let d: int32 = 0; d < dims; d++) {
                    const val = values[digits[d]] + last;
                    table[base + d] = val;
                    if (sequenceP) {
                        last = val;
                    }
                }
            }
            for (let d: int32 = 0; d < dims; d++) {
                const digit: int32 = digits[d] + 1;
                if (digit < lookupValues) {
                    digits[d] = digit;
                    break;
                }
                digits[d] = 0;
            }
        }
        this._vqTable = table;
    }

    /** Reads the multiplicands of lookup type 2 (spec §3.3), one per entry and dimension, into the VQ table. */
    private _readLookup2Table(
        reader: VorbisBitReader,
        minimumValue: number,
        deltaValue: number,
        valueBits: number,
        sequenceP: boolean
    ): void {
        const entries: int32 = this._entries | 0;
        const dims: int32 = this._dimensions;
        const table = new Float32Array(entries * dims);
        for (let entry: int32 = 0; entry < entries; entry++) {
            const base: int32 = entry * dims;
            let last = 0.0;
            for (let d: int32 = 0; d < dims; d++) {
                const val = minimumValue + reader.readBits(valueBits) * deltaValue + last;
                table[base + d] = val;
                if (sequenceP) {
                    last = val;
                }
            }
        }
        this._vqTable = table;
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

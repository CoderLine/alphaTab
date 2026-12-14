import type { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';
import type { VorbisCodebook } from '@coderline/alphasynth/core/audio/ogg/VorbisCodebook';

/**
 * Vorbis residue decoder supporting types 0, 1, and 2 (Vorbis I spec §8).
 *
 * Residue vectors carry the frequency-domain noise/detail that, combined with
 * the floor curve via dot product, reconstructs the full spectrum before IMDCT.
 *
 * Type 2 (most common in SF3 files) interleaves all channel vectors, decodes
 * them as a single type-1 stream, then deinterleaves the result back per channel.
 *
 * The residue partition cascade works in up to 8 passes. In each pass, a "classbook"
 * codebook decodes partition class assignments; each class slot then selects a
 * data codebook from a per-(class, pass) table.
 *
 * @internal
 */
export class VorbisResidue {
    private _type: int32 = 0;
    private _begin: int32 = 0;
    private _end: int32 = 0;
    private _partitionSize: int32 = 0;
    private _classifications: int32 = 0;
    private _classbookIdx: int32 = 0;
    // books[classification * 8 + pass] = codebook index or -1.
    private _books: Int32Array = new Int32Array(0);

    // Partition classes of the packet in progress: [channel * _classStride + partition].
    private _classes: Int32Array = new Int32Array(0);
    private _classStride: int32 = 0;
    // Type 0 entry indices of one partition.
    private _entryCache: Int32Array = new Int32Array(0);
    // Type 2 interleaved vector of all channels.
    private _interleaved: Float32Array = new Float32Array(0);

    /**
     * Parses this residue configuration from the setup header (spec §8.6.1) and allocates the
     * scratch buffers of its packet decode.
     *
     * @param reader    Bit reader positioned at the start of this residue config.
     * @param type      Residue type (0, 1, or 2).
     * @param codebooks Global codebook array from the setup header.
     * @param maxN      Largest block size of the stream (blocksize1).
     * @param channels  Number of audio channels of the stream.
     */
    parse(
        reader: VorbisBitReader,
        type: number,
        codebooks: Array<VorbisCodebook>,
        maxN: number,
        channels: number
    ): void {
        this._type = type | 0;
        this._begin = reader.readBits(24) | 0;
        this._end = reader.readBits(24) | 0;
        this._partitionSize = (reader.readBits(24) + 1) | 0;
        this._classifications = (reader.readBits(6) + 1) | 0;
        this._classbookIdx = reader.readBits(8) | 0;

        // Residue cascade book table: _classifications rows × 8 passes.
        const residueBooks = new Uint8Array(this._classifications);
        for (let c = 0; c < this._classifications; c++) {
            let highBits = 0;
            const lowBits = reader.readBits(3);
            const bitFlag = reader.readFlag();
            if (bitFlag) {
                highBits = reader.readBits(5);
            }
            residueBooks[c] = (highBits << 3) | lowBits;
        }

        this._books = new Int32Array(this._classifications * 8).fill(-1);
        for (let c = 0; c < this._classifications; c++) {
            const cascade = residueBooks[c];
            for (let pass = 0; pass < 8; pass++) {
                if ((cascade >>> pass) & 1) {
                    this._books[c * 8 + pass] = reader.readBits(8);
                }
            }
        }

        // Scratch for the largest packet: type 2 decodes one vector of all channels.
        const maxHalfN = maxN >> 1;
        const vectors = type === 2 ? 1 : channels;
        const vectorSize = type === 2 ? maxHalfN * channels : maxHalfN;
        const end = this._end < vectorSize ? this._end : vectorSize;
        const maxPartitions = end > this._begin ? Math.ceil((end - this._begin) / this._partitionSize) : 0;
        const classbookDim = this._classbookIdx < codebooks.length ? codebooks[this._classbookIdx].dimensions : 1;
        const classWords = Math.ceil(maxPartitions / classbookDim);
        this._classStride = (classWords * classbookDim) | 0;
        this._classes = new Int32Array(vectors * this._classStride);
        this._entryCache = new Int32Array(type === 0 ? this._partitionSize : 0);
        this._interleaved = new Float32Array(type === 2 && channels > 1 ? maxHalfN * channels : 0);
    }

    /**
     * Decodes residue vectors for all channels (spec §8.6.2).
     *
     * Output arrays must be pre-zeroed by the caller. The `doNotDecode` flag
     * suppresses decoding for muted channels (floor returned null for them).
     *
     * @param reader      Bit reader positioned within the current audio packet.
     * @param codebooks   Global codebook array from the setup header.
     * @param channels    Number of channels in this mapping submap.
     * @param n           Current block size, at most the `maxN` given to {@link parse}.
     * @param doNotDecode Per-channel mute flags (1 = skip this channel); at least `channels` entries.
     * @param output      Pre-zeroed output: output[ch] is a Float32Array of at least n/2 elements.
     */
    decode(
        reader: VorbisBitReader,
        codebooks: Array<VorbisCodebook>,
        channels: number,
        n: number,
        doNotDecode: Uint8Array,
        output: Array<Float32Array>
    ): void {
        const halfN: int32 = n >> 1;
        const classbook = codebooks[this._classbookIdx];
        const dim: int32 = classbook.dimensions;

        // Type 2 limits and partitions apply to the interleaved vector of all channels.
        const actualSize: int32 = this._type === 2 ? (halfN * channels) | 0 : halfN;
        const actualEnd: int32 = this._end < actualSize ? this._end : actualSize;
        const begin: int32 = this._begin < actualSize ? this._begin : actualSize;
        if (begin >= actualEnd) {
            return;
        }

        const partitions: int32 = Math.ceil((actualEnd - begin) / this._partitionSize) | 0;

        if (this._type === 2) {
            // Type 2: all channels interleaved into one virtual channel.
            // Only decode if at least one channel is not muted.
            let allMuted = true;
            for (let ch = 0; ch < channels; ch++) {
                if (doNotDecode[ch] === 0) {
                    allMuted = false;
                    break;
                }
            }
            if (allMuted) {
                return;
            }

            if (channels === 1) {
                // The interleaved vector of one channel is the channel itself.
                this._decodeType01(reader, codebooks, classbook, dim, 1, partitions, begin, actualEnd, null, output);
                return;
            }

            const combinedLen: int32 = (halfN * channels) | 0;
            const combined = this._interleaved;
            combined.fill(0, 0, combinedLen);
            this._decodeType01(reader, codebooks, classbook, dim, 1, partitions, begin, actualEnd, null, null);

            // Deinterleave combined into per-channel output.
            for (let i = 0; i < combinedLen; i++) {
                const ch = i % channels;
                const pos = (i / channels) | 0;
                output[ch][pos] += combined[i];
            }
        } else {
            // Types 0 and 1: each channel decoded independently.
            this._decodeType01(
                reader,
                codebooks,
                classbook,
                dim,
                channels,
                partitions,
                begin,
                actualEnd,
                doNotDecode,
                output
            );
        }
    }

    // -------------------------------------------------------------------------
    // Private helpers
    // -------------------------------------------------------------------------

    /**
     * Core decode loop shared by type 0/1 and by type 2 as one virtual channel. Decodes the
     * partition cascade over all passes (spec §8.6.2).
     *
     * @param doNotDecode Per-channel mute flags, or null when no channel is muted.
     * @param output      Per-channel vectors, or null to decode one virtual channel into `_interleaved`.
     */
    private _decodeType01(
        reader: VorbisBitReader,
        codebooks: Array<VorbisCodebook>,
        classbook: VorbisCodebook,
        classbookDim: int32,
        channels: number,
        partitions: int32,
        begin: int32,
        end: int32,
        doNotDecode: Uint8Array | null,
        output: Array<Float32Array> | null
    ): void {
        const classifications: int32 = this._classifications;
        const books = this._books;
        const partitionSize: int32 = this._partitionSize;
        const classes = this._classes;
        const classStride: int32 = this._classStride;
        const type: int32 = this._type;

        // Combined pass + partition loop (spec §8.6.2, matching NVorbis structure).
        // Classification scalars are decoded on pass 0, interleaved with data decoding, and
        // reused for passes 1-7.
        for (let pass = 0; pass < 8; pass++) {
            let partIdx: int32 = 0;
            while (partIdx < partitions) {
                // On pass 0, decode classification for this group of partitions.
                if (pass === 0) {
                    for (let ch = 0; ch < channels; ch++) {
                        if (doNotDecode !== null && doNotDecode[ch] !== 0) {
                            continue;
                        }
                        let t: int32 = classbook.decodeScalar(reader);
                        const base: int32 = ch * classStride + partIdx;
                        for (let d: int32 = classbookDim - 1; d >= 0; d--) {
                            classes[base + d] = t % classifications;
                            t = (t / classifications) | 0;
                        }
                    }
                }

                // Decode data for each partition in this group.
                for (let dim = 0; dim < classbookDim && partIdx < partitions; dim++, partIdx++) {
                    for (let ch = 0; ch < channels; ch++) {
                        if (doNotDecode !== null && doNotDecode[ch] !== 0) {
                            continue;
                        }

                        const cls: int32 = classes[ch * classStride + partIdx];
                        const bookIdx: int32 = books[cls * 8 + pass];
                        if (bookIdx < 0) {
                            continue;
                        }

                        const book = codebooks[bookIdx];
                        const out = output === null ? this._interleaved : output[ch];
                        const partStart: int32 = begin + partIdx * partitionSize;
                        const partEnd: int32 = partStart + partitionSize < end ? partStart + partitionSize : end;

                        if (type === 0) {
                            // Type 0: dimension-major placement.
                            const d: int32 = book.dimensions;
                            const len: int32 = partEnd - partStart;
                            const steps: int32 = (len / d) | 0;
                            const entryCache = this._entryCache;
                            for (let s = 0; s < steps; s++) {
                                entryCache[s] = book.decodeScalar(reader);
                            }
                            let offset: int32 = partStart;
                            for (let di = 0; di < d; di++) {
                                for (let s = 0; s < steps; s++, offset++) {
                                    out[offset] += book.getVQValue(entryCache[s], di);
                                }
                            }
                        } else if (book.hasVQ) {
                            // Type 1 (and type 2 via virtual channel): sequential placement.
                            book.addVQRange(reader, out, partStart, partEnd);
                        } else {
                            for (let pos = partStart; pos < partEnd; pos++) {
                                out[pos] += book.decodeScalar(reader);
                            }
                        }
                    }
                }
            }
        }
    }
}

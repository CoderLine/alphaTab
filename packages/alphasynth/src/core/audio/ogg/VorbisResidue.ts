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
    private _type: number = 0;
    private _begin: number = 0;
    private _end: number = 0;
    private _partitionSize: number = 0;
    private _classifications: number = 0;
    private _classbookIdx: number = 0;
    // books[classification * 8 + pass] = codebook index or -1.
    private _books: Int32Array = new Int32Array(0);

    /**
     * Parses this residue configuration from the setup header (spec §8.6.1).
     *
     * @param reader    Bit reader positioned at the start of this residue config.
     * @param type      Residue type (0, 1, or 2).
     */
    parse(reader: VorbisBitReader, type: number): void {
        this._type = type;
        this._begin = reader.readBits(24);
        this._end = reader.readBits(24);
        this._partitionSize = reader.readBits(24) + 1;
        this._classifications = reader.readBits(6) + 1;
        this._classbookIdx = reader.readBits(8);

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
     * @param n           Current block size.
     * @param doNotDecode Per-channel mute flags (1 = skip this channel).
     * @param output      Pre-zeroed output: output[ch] is Float32Array of length n/2.
     */
    decode(
        reader: VorbisBitReader,
        codebooks: Array<VorbisCodebook>,
        channels: number,
        n: number,
        doNotDecode: Uint8Array,
        output: Array<Float32Array>
    ): void {
        const halfN = n >> 1;
        const classbook = codebooks[this._classbookIdx];
        const dim = classbook.dimensions;

        // Type 2 limits and partitions apply to the interleaved vector of all channels.
        const actualSize = this._type === 2 ? halfN * channels : halfN;
        const actualEnd = this._end < actualSize ? this._end : actualSize;
        const begin = this._begin < actualSize ? this._begin : actualSize;
        if (begin >= actualEnd) {
            return;
        }

        const partitions = Math.ceil((actualEnd - begin) / this._partitionSize);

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

            // Allocate a combined scratch buffer for the interleaved decode.
            const combinedLen = halfN * channels;
            const combined = new Float32Array(combinedLen);
            const dnd = new Uint8Array(1); // single virtual channel, never muted
            dnd[0] = 0;
            const combinedOut = [combined];

            this._decodeType01(
                reader,
                codebooks,
                classbook,
                dim,
                1,
                partitions,
                begin,
                actualEnd,
                this._partitionSize,
                dnd,
                combinedOut
            );

            // Deinterleave combined into per-channel output.
            for (let i = 0; i < combinedLen; i++) {
                const ch = i % channels;
                const pos = (i / channels) | 0;
                if (pos < halfN) {
                    output[ch][pos] += combined[i];
                }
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
                this._partitionSize,
                doNotDecode,
                output
            );
        }
    }

    // -------------------------------------------------------------------------
    // Private helpers
    // -------------------------------------------------------------------------

    /**
     * Core decode loop shared by type 0/1 (and type 2 treats channels=1 with
     * scaled dimensions). Decodes the partition cascade over `passes` (spec §8.6.2).
     */
    private _decodeType01(
        reader: VorbisBitReader,
        codebooks: Array<VorbisCodebook>,
        classbook: VorbisCodebook,
        classbookDim: number,
        channels: number,
        partitions: number,
        begin: number,
        end: number,
        partitionSize: number,
        doNotDecode: Uint8Array,
        output: Array<Float32Array>
    ): void {
        const classifications = this._classifications;
        const books = this._books;

        // Per-channel classification cache: classifs[ch][entryGroup] = Int32Array of classbookDim classes.
        // Populated on pass 0, reused for passes 1-7.
        const classWordCount = ((partitions + classbookDim - 1) / classbookDim) | 0;
        const classifs: Array<Array<Int32Array>> = [];
        for (let ch = 0; ch < channels; ch++) {
            const groups: Array<Int32Array> = [];
            for (let g = 0; g < classWordCount; g++) {
                groups.push(new Int32Array(classbookDim));
            }
            classifs.push(groups);
        }

        // Combined pass + partition loop (spec §8.6.2, matching NVorbis structure).
        // Classification scalars are decoded on pass 0, interleaved with data decoding.
        for (let pass = 0; pass < 8; pass++) {
            let partIdx = 0;
            let entryIdx = 0;
            while (partIdx < partitions) {
                // On pass 0, decode classification for this group of partitions.
                if (pass === 0) {
                    for (let ch = 0; ch < channels; ch++) {
                        if (doNotDecode[ch] !== 0) {
                            continue;
                        }
                        const temp = classbook.decodeScalar(reader);
                        let t = temp;
                        for (let d = classbookDim - 1; d >= 0; d--) {
                            classifs[ch][entryIdx][d] = t % classifications;
                            t = (t / classifications) | 0;
                        }
                    }
                }

                // Decode data for each partition in this group.
                for (let dim = 0; dim < classbookDim && partIdx < partitions; dim++, partIdx++) {
                    for (let ch = 0; ch < channels; ch++) {
                        if (doNotDecode[ch] !== 0) {
                            continue;
                        }

                        const cls = classifs[ch][entryIdx][dim];
                        const bookIdx = books[cls * 8 + pass];
                        if (bookIdx < 0) {
                            continue;
                        }

                        const book = codebooks[bookIdx];
                        const out = output[ch];
                        const partStart = begin + partIdx * partitionSize;
                        const partEnd = partStart + partitionSize < end ? partStart + partitionSize : end;

                        if (this._type === 0) {
                            // Type 0: dimension-major placement.
                            const d = book.dimensions;
                            const len = partEnd - partStart;
                            const steps = (len / d) | 0;
                            const entryCache = new Int32Array(steps);
                            for (let s = 0; s < steps; s++) {
                                entryCache[s] = book.decodeScalar(reader);
                            }
                            let offset = partStart;
                            for (let di = 0; di < d; di++) {
                                for (let s = 0; s < steps; s++, offset++) {
                                    out[offset] += book.getVQValue(entryCache[s], di);
                                }
                            }
                        } else {
                            // Type 1 (and type 2 via virtual channel): sequential placement.
                            let pos = partStart;
                            while (pos < partEnd) {
                                if (book.hasVQ) {
                                    const vec = book.decodeVQ(reader)!;
                                    const d = book.dimensions;
                                    for (let j = 0; j < d && pos + j < partEnd; j++) {
                                        out[pos + j] += vec[j];
                                    }
                                    pos += d;
                                } else {
                                    out[pos] += book.decodeScalar(reader);
                                    pos++;
                                }
                            }
                        }
                    }
                }
                entryIdx++;
            }
        }
    }
}

import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';
import { VorbisCodebook, VorbisCodebookScratch } from '@coderline/alphasynth/core/audio/ogg/VorbisCodebook';
import { VorbisResidue } from '@coderline/alphasynth/core/audio/ogg/VorbisResidue';
import { describe, expect, it } from 'vitest';

// ============================================================
// Helpers
// ============================================================

/**
 * @record
 *
 * @internal
 */
interface CodebookBuildResult {
    book: VorbisCodebook;
    codebits: Array<number>;
}

/**
 * @internal
 */
class VorbisResidueTestHelpers {
    static writeBits(acc: Array<number>, value: number, n: number): void {
        for (let i = 0; i < n; i++) {
            acc.push((value >>> i) & 1);
        }
    }

    static packBits(bits: Array<number>): Uint8Array {
        const bytes = new Uint8Array(Math.ceil(bits.length / 8));
        for (let i = 0; i < bits.length; i++) {
            if (bits[i]) {
                bytes[i >> 3] |= 1 << (i & 7);
            }
        }
        return bytes;
    }

    /**
     * Builds a minimal VQ codebook: 1 dimension, N entries all with codeword length
     * ceil(log2(N)), lookup type 2 with deltaValue=1 (vector[e] = [e]).
     *
     * Codeword for entry e is the N-bit number with only bit e set, so decoding
     * is deterministic (entry e is encoded as the bit-reversed canonical code for e).
     */
    static buildScalarCodebook(entries: number): CodebookBuildResult {
        // Use a simple flat-length codebook (all entries same length).
        const bitLen = Math.max(VorbisBitReader.ilog(entries - 1), 1);
        const bits: Array<number> = [];
        VorbisResidueTestHelpers.writeBits(bits, 0x564342, 24); // sync
        VorbisResidueTestHelpers.writeBits(bits, 1, 16); // dimensions = 1
        VorbisResidueTestHelpers.writeBits(bits, entries, 24); // entries count
        VorbisResidueTestHelpers.writeBits(bits, 0, 1); // ordered = false
        VorbisResidueTestHelpers.writeBits(bits, 0, 1); // sparse = false
        for (let i = 0; i < entries; i++) {
            VorbisResidueTestHelpers.writeBits(bits, bitLen - 1, 5);
        }
        VorbisResidueTestHelpers.writeBits(bits, 2, 4); // lookup type 2
        // minimumValue = 0 (encoded as Vorbis float32 = 0).
        VorbisResidueTestHelpers.writeBits(bits, 0, 32);
        // deltaValue = 1.0: mantissa=1, exponent=788 → (788<<21)|1 (spec §3.2.1)
        VorbisResidueTestHelpers.writeBits(bits, (788 << 21) | 1, 32);
        VorbisResidueTestHelpers.writeBits(bits, 3, 4); // valueBits = 4 (entries ≤ 16)
        VorbisResidueTestHelpers.writeBits(bits, 0, 1); // sequenceP = false
        // 1 multiplicand per entry: [0, 1, 2, ...] (truncated to 4 bits)
        for (let i = 0; i < entries; i++) {
            VorbisResidueTestHelpers.writeBits(bits, i, 4);
        }

        const book = new VorbisCodebook();
        book.parse(new VorbisBitReader(VorbisResidueTestHelpers.packBits(bits)), new VorbisCodebookScratch());
        return { book, codebits: [] };
    }

    /**
     * Builds a residue config byte stream.
     * Uses 1 classification, 1 partition, classbook = codebook index 0.
     * Only pass 0 has a book (book index 1 — must be supplied in the codebooks array).
     */
    static buildResidueSetupStream(begin: number, end: number, partitionSize: number): Uint8Array {
        const bits: Array<number> = [];
        VorbisResidueTestHelpers.writeBits(bits, begin, 24); // begin
        VorbisResidueTestHelpers.writeBits(bits, end, 24); // end
        VorbisResidueTestHelpers.writeBits(bits, partitionSize - 1, 24); // partitionSize-1
        VorbisResidueTestHelpers.writeBits(bits, 0, 6); // classifications-1 = 0 (1 class)
        VorbisResidueTestHelpers.writeBits(bits, 0, 8); // classbook index = 0
        // Classification cascade for class 0: lowBits=0b001 (pass 0 enabled).
        VorbisResidueTestHelpers.writeBits(bits, 0b001, 3);
        VorbisResidueTestHelpers.writeBits(bits, 0, 1); // high bits flag = 0
        // pass 0 book for class 0: index 1
        VorbisResidueTestHelpers.writeBits(bits, 1, 8);
        return VorbisResidueTestHelpers.packBits(bits);
    }
}

describe('VorbisResidue', () => {
    describe('type 1 — scalar placement', () => {
        it('places decoded scalars at correct positions in output vector', () => {
            // Codebook 0: classbook (1 entry, 1 dim, scalar) — always decodes to 0.
            // Codebook 1: 4-entry VQ codebook, 1 dim, vectors = [0,1,2,3].
            const classbookBits: Array<number> = [];
            VorbisResidueTestHelpers.writeBits(classbookBits, 0x564342, 24);
            VorbisResidueTestHelpers.writeBits(classbookBits, 1, 16); // dim=1
            VorbisResidueTestHelpers.writeBits(classbookBits, 1, 24); // entries=1
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 1); // ordered=false
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 1); // sparse=false
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 5); // len[0]=1
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 4); // lookup type=0
            const classbook = new VorbisCodebook();
            classbook.parse(
                new VorbisBitReader(VorbisResidueTestHelpers.packBits(classbookBits)),
                new VorbisCodebookScratch()
            );

            const result1 = VorbisResidueTestHelpers.buildScalarCodebook(4);
            const databook = result1.book;

            const codebooks = [classbook, databook];

            // Setup residue: type 1, begin=0, end=4, partitionSize=4.
            const setupBytes = VorbisResidueTestHelpers.buildResidueSetupStream(0, 4, 4);
            const residue = new VorbisResidue();
            residue.parse(new VorbisBitReader(setupBytes), 1, codebooks, 8, 1);

            // Build an audio data stream that encodes entries [2, 3, 1, 0].
            // Codebook 0 (classbook, 1 entry): decoded as 0 (maps to class 0, partition 0).
            // Codebook 1 (data, 4 entries, codeword bitLen=2):
            //   entry 0: code=0b00, entry 1: code=0b01, entry 2: code=0b10, entry 3: code=0b11
            // We want to decode [2, 3, 1, 0].
            // First: class symbol from classbook (entry 0, codeword len=1, code=0b0).
            // Then 4 data symbols from databook (len=2 each).
            // Canonical codes for 4-entry uniform codebook (len=2):
            // entry0=0b00→rev=0b00, entry1=0b01→rev=0b10, entry2=0b10→rev=0b01, entry3=0b11→rev=0b11
            const audioBits: Array<number> = [];
            VorbisResidueTestHelpers.writeBits(audioBits, 0b0, 1); // classbook entry 0
            VorbisResidueTestHelpers.writeBits(audioBits, 0b01, 2); // databook entry 2 (rev of 0b10)
            VorbisResidueTestHelpers.writeBits(audioBits, 0b11, 2); // databook entry 3 (rev of 0b11)
            VorbisResidueTestHelpers.writeBits(audioBits, 0b10, 2); // databook entry 1 (rev of 0b01)
            VorbisResidueTestHelpers.writeBits(audioBits, 0b00, 2); // databook entry 0 (rev of 0b00)

            const output = [new Float32Array(4)];
            const dnd = new Uint8Array([0]);
            residue.decode(
                new VorbisBitReader(VorbisResidueTestHelpers.packBits(audioBits)),
                codebooks,
                1,
                8,
                dnd,
                output
            );

            // VQ vectors: entry e → vector = [e * 1.0 + 0.0] = [e].
            expect(output[0][0]).toBeCloseTo(2, 4);
            expect(output[0][1]).toBeCloseTo(3, 4);
            expect(output[0][2]).toBeCloseTo(1, 4);
            expect(output[0][3]).toBeCloseTo(0, 4);
        });
    });

    describe('doNotDecode flag', () => {
        it('leaves channel residue as zero when doNotDecode=true', () => {
            const classbookBits: Array<number> = [];
            VorbisResidueTestHelpers.writeBits(classbookBits, 0x564342, 24);
            VorbisResidueTestHelpers.writeBits(classbookBits, 1, 16);
            VorbisResidueTestHelpers.writeBits(classbookBits, 1, 24);
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 1);
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 1);
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 5);
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 4);
            const classbook = new VorbisCodebook();
            classbook.parse(
                new VorbisBitReader(VorbisResidueTestHelpers.packBits(classbookBits)),
                new VorbisCodebookScratch()
            );

            const result2 = VorbisResidueTestHelpers.buildScalarCodebook(4);
            const databook = result2.book;
            const codebooks = [classbook, databook];

            const setupBytes = VorbisResidueTestHelpers.buildResidueSetupStream(0, 4, 4);
            const residue = new VorbisResidue();
            residue.parse(new VorbisBitReader(setupBytes), 1, codebooks, 8, 1);

            const output = [new Float32Array(4)];
            const dnd = new Uint8Array([1]); // muted
            residue.decode(new VorbisBitReader(new Uint8Array(16)), codebooks, 1, 8, dnd, output);

            // All zeros.
            for (let i = 0; i < 4; i++) {
                expect(output[0][i]).toBe(0);
            }
        });
    });

    describe('begin/end range restriction', () => {
        it('values outside [begin, end) remain zero', () => {
            const classbookBits: Array<number> = [];
            VorbisResidueTestHelpers.writeBits(classbookBits, 0x564342, 24);
            VorbisResidueTestHelpers.writeBits(classbookBits, 1, 16);
            VorbisResidueTestHelpers.writeBits(classbookBits, 1, 24);
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 1);
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 1);
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 5);
            VorbisResidueTestHelpers.writeBits(classbookBits, 0, 4);
            const classbook = new VorbisCodebook();
            classbook.parse(
                new VorbisBitReader(VorbisResidueTestHelpers.packBits(classbookBits)),
                new VorbisCodebookScratch()
            );

            const result3 = VorbisResidueTestHelpers.buildScalarCodebook(4);
            const databook = result3.book;
            const codebooks = [classbook, databook];

            // begin=2, end=4 — only positions 2 and 3 should be set.
            const bits: Array<number> = [];
            VorbisResidueTestHelpers.writeBits(bits, 2, 24); // begin=2
            VorbisResidueTestHelpers.writeBits(bits, 4, 24); // end=4
            VorbisResidueTestHelpers.writeBits(bits, 1, 24); // partitionSize-1=1 → size=2
            VorbisResidueTestHelpers.writeBits(bits, 0, 6); // classifications-1=0
            VorbisResidueTestHelpers.writeBits(bits, 0, 8); // classbook=0
            VorbisResidueTestHelpers.writeBits(bits, 0b001, 3); // pass 0 enabled for class 0
            VorbisResidueTestHelpers.writeBits(bits, 0, 1);
            VorbisResidueTestHelpers.writeBits(bits, 1, 8); // data book = 1
            const residue = new VorbisResidue();
            residue.parse(new VorbisBitReader(VorbisResidueTestHelpers.packBits(bits)), 1, codebooks, 16, 1);

            const audioBits: Array<number> = [];
            VorbisResidueTestHelpers.writeBits(audioBits, 0b0, 1); // classbook entry 0
            VorbisResidueTestHelpers.writeBits(audioBits, 0b11, 2); // data entry 3 (rev of 0b11)
            VorbisResidueTestHelpers.writeBits(audioBits, 0b01, 2); // data entry 2 (rev of 0b10)

            const output = [new Float32Array(8)];
            const dnd = new Uint8Array([0]);
            residue.decode(
                new VorbisBitReader(VorbisResidueTestHelpers.packBits(audioBits)),
                codebooks,
                1,
                16,
                dnd,
                output
            );

            // Positions 0,1 should remain 0.
            expect(output[0][0]).toBe(0);
            expect(output[0][1]).toBe(0);
            // Positions 2,3 should have decoded values.
            expect(output[0][2]).toBeCloseTo(3, 4);
            expect(output[0][3]).toBeCloseTo(2, 4);
            // Positions 4+ should be zero.
            for (let i = 4; i < 8; i++) {
                expect(output[0][i]).toBe(0);
            }
        });
    });
});

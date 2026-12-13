import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';
import { VorbisCodebook, VorbisCodebookScratch } from '@coderline/alphasynth/core/audio/ogg/VorbisCodebook';
import { describe, expect, it } from 'vitest';

// ============================================================
// Helpers to build minimal codebook bit streams
// ============================================================

/**
 * @internal
 */
class VorbisCodebookTestHelpers {
    /** Writes an n-bit value (LSB-first) into an accumulator array. */
    static writeBits(acc: Array<number>, value: number, n: number): void {
        for (let i = 0; i < n; i++) {
            acc.push((value >>> i) & 1);
        }
    }

    /** Packs an array of individual bits into bytes (LSB-first). */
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
     * Builds a minimal Vorbis codebook byte stream with unordered dense lengths.
     *
     * @param dimensions   Number of dimensions.
     * @param lengths      Codeword length per entry (1-32; 0 = sparse/unused).
     * @param lookupType   0 = no VQ.
     */
    static buildCodebookStream(dimensions: number, lengths: Array<number>, lookupType: number = 0): Uint8Array {
        const bits: Array<number> = [];
        // Sync pattern 0x564342 (24 bits, LSB-first).
        VorbisCodebookTestHelpers.writeBits(bits, 0x564342, 24);
        // Dimensions (16 bits).
        VorbisCodebookTestHelpers.writeBits(bits, dimensions, 16);
        // Entries (24 bits).
        VorbisCodebookTestHelpers.writeBits(bits, lengths.length, 24);
        // ordered = false.
        VorbisCodebookTestHelpers.writeBits(bits, 0, 1);
        // sparse = false.
        VorbisCodebookTestHelpers.writeBits(bits, 0, 1);
        // Per-entry lengths (5 bits each, stored as length-1).
        for (const len of lengths) {
            VorbisCodebookTestHelpers.writeBits(bits, len - 1, 5);
        }
        // Lookup type (4 bits).
        VorbisCodebookTestHelpers.writeBits(bits, lookupType, 4);
        return VorbisCodebookTestHelpers.packBits(bits);
    }
}

// ============================================================
// Tests
// ============================================================

describe('VorbisCodebook', () => {
    describe('sync pattern validation', () => {
        it('throws on invalid sync pattern', () => {
            const bits: Array<number> = [];
            VorbisCodebookTestHelpers.writeBits(bits, 0xffffff, 24); // wrong sync
            const bytes = VorbisCodebookTestHelpers.packBits(bits);
            const book = new VorbisCodebook();
            expect(() => book.parse(new VorbisBitReader(bytes), new VorbisCodebookScratch())).toThrow('sync pattern');
        });
    });

    describe('unordered dense encoding', () => {
        it('parses a simple 4-entry codebook and decodes symbols', () => {
            // 4 entries with lengths [2,3,3,2] — matches Vorbis spec §3.2.1 example.
            // Codewords assigned in ENTRY ORDER (spec §3.2.1):
            //   entry 0 (len=2): 0b00  → reversed = 0b00
            //   entry 1 (len=3): 0b010 → reversed = 0b010
            //   entry 2 (len=3): 0b011 → reversed = 0b110
            //   entry 3 (len=2): 0b10  → reversed = 0b01
            const stream = VorbisCodebookTestHelpers.buildCodebookStream(1, [2, 3, 3, 2]);
            const book = new VorbisCodebook();
            book.parse(new VorbisBitReader(stream), new VorbisCodebookScratch());

            const dataBits: Array<number> = [];
            VorbisCodebookTestHelpers.writeBits(dataBits, 0b00, 2); // entry 0: code 0b00 → rev = 0b00
            VorbisCodebookTestHelpers.writeBits(dataBits, 0b010, 3); // entry 1: code 0b010 → rev = 0b010
            VorbisCodebookTestHelpers.writeBits(dataBits, 0b110, 3); // entry 2: code 0b011 → rev = 0b110
            VorbisCodebookTestHelpers.writeBits(dataBits, 0b01, 2); // entry 3: code 0b10 → rev = 0b01
            const dataBytes = VorbisCodebookTestHelpers.packBits(dataBits);
            const reader = new VorbisBitReader(dataBytes);

            expect(book.decodeScalar(reader)).toBe(0);
            expect(book.decodeScalar(reader)).toBe(1);
            expect(book.decodeScalar(reader)).toBe(2);
            expect(book.decodeScalar(reader)).toBe(3);
        });
    });

    describe('codeword lengths beyond the fast table width', () => {
        it('decodes every entry of a skewed tree with lengths 1..15, 16, 16', () => {
            const lengths: Array<number> = [];
            for (let len = 1; len <= 15; len++) {
                lengths.push(len);
            }
            lengths.push(16);
            lengths.push(16);
            const book = new VorbisCodebook();
            book.parse(
                new VorbisBitReader(VorbisCodebookTestHelpers.buildCodebookStream(1, lengths)),
                new VorbisCodebookScratch()
            );

            // Spec §3.2.1 assignment: entry k (k < 16) is k ones then a zero; the last entry is sixteen ones.
            const bits: Array<number> = [];
            const order: Array<number> = [16, 0, 15, 13, 12, 11, 5, 14, 1, 16, 12, 13];
            for (const entry of order) {
                const ones = entry === 16 ? 16 : entry;
                for (let i = 0; i < ones; i++) {
                    bits.push(1);
                }
                if (entry !== 16) {
                    bits.push(0);
                }
            }
            const reader = new VorbisBitReader(VorbisCodebookTestHelpers.packBits(bits));
            for (const entry of order) {
                expect(book.decodeScalar(reader)).toBe(entry);
            }
        });
    });

    describe('ordered length encoding', () => {
        it('correctly reconstructs per-entry lengths from cumulative counts', () => {
            // Ordered codebook: lengths = [1,2,3,3].
            // Canonical codes: entry0=0b0(len1), entry1=0b10(len2), entry2=0b110(len3), entry3=0b111(len3).
            // Bit-reversed stream codes: entry0=0b0, entry1=0b01.
            const bits: Array<number> = [];
            VorbisCodebookTestHelpers.writeBits(bits, 0x564342, 24); // sync
            VorbisCodebookTestHelpers.writeBits(bits, 1, 16); // dimensions = 1
            VorbisCodebookTestHelpers.writeBits(bits, 4, 24); // entries = 4
            VorbisCodebookTestHelpers.writeBits(bits, 1, 1); // ordered = true
            VorbisCodebookTestHelpers.writeBits(bits, 0, 5); // initial length - 1 = 0, so currentLength starts at 1
            // 1 entry at length 1: ilog(4-0)=3 bits
            VorbisCodebookTestHelpers.writeBits(bits, 1, VorbisBitReader.ilog(4 - 0));
            // 1 entry at length 2: ilog(4-1)=2 bits
            VorbisCodebookTestHelpers.writeBits(bits, 1, VorbisBitReader.ilog(4 - 1));
            // 2 entries at length 3: ilog(4-2)=2 bits
            VorbisCodebookTestHelpers.writeBits(bits, 2, VorbisBitReader.ilog(4 - 2));
            VorbisCodebookTestHelpers.writeBits(bits, 0, 4); // lookup type = 0

            const book = new VorbisCodebook();
            book.parse(new VorbisBitReader(VorbisCodebookTestHelpers.packBits(bits)), new VorbisCodebookScratch());

            // entry0: code 0b0(len1) → rev=0b0. entry1: code 0b10(len2) → rev=0b01.
            const dataBits: Array<number> = [];
            VorbisCodebookTestHelpers.writeBits(dataBits, 0b0, 1); // entry 0
            VorbisCodebookTestHelpers.writeBits(dataBits, 0b01, 2); // entry 1
            const reader = new VorbisBitReader(VorbisCodebookTestHelpers.packBits(dataBits));
            expect(book.decodeScalar(reader)).toBe(0);
            expect(book.decodeScalar(reader)).toBe(1);
        });
    });

    describe('lookup1Values', () => {
        it('returns correct value for (entries=4, dimensions=2) → 2', () => {
            expect(VorbisCodebook._lookup1Values(4, 2)).toBe(2);
        });

        it('returns correct value for (entries=8, dimensions=3) → 2', () => {
            expect(VorbisCodebook._lookup1Values(8, 3)).toBe(2);
        });

        it('returns correct value for (entries=27, dimensions=3) → 3', () => {
            expect(VorbisCodebook._lookup1Values(27, 3)).toBe(3);
        });

        it('returns correct value for (entries=100, dimensions=2) → 10', () => {
            expect(VorbisCodebook._lookup1Values(100, 2)).toBe(10);
        });

        it('handles non-perfect-power entries correctly', () => {
            // entries=5, dimensions=2: floor(sqrt(5))=2, 2^2=4<=5, 3^2=9>5 → r=2
            expect(VorbisCodebook._lookup1Values(5, 2)).toBe(2);
        });
    });

    describe('VQ lookup type 2 (explicit)', () => {
        it('reconstructs vectors correctly', () => {
            // 2 entries, 2 dimensions, lookup type 2, minimumValue=0, deltaValue=1, valueBits=4
            // multiplicands: [0,1, 2,3] → entry0=[0,1], entry1=[2,3]
            const bits: Array<number> = [];
            VorbisCodebookTestHelpers.writeBits(bits, 0x564342, 24); // sync
            VorbisCodebookTestHelpers.writeBits(bits, 2, 16); // dimensions = 2
            VorbisCodebookTestHelpers.writeBits(bits, 2, 24); // entries = 2
            VorbisCodebookTestHelpers.writeBits(bits, 0, 1); // ordered = false
            VorbisCodebookTestHelpers.writeBits(bits, 0, 1); // sparse = false
            VorbisCodebookTestHelpers.writeBits(bits, 0, 5); // len[0] = 1
            VorbisCodebookTestHelpers.writeBits(bits, 1, 5); // len[1] = 2
            VorbisCodebookTestHelpers.writeBits(bits, 2, 4); // lookup type = 2
            // minimumValue = 0.0: mantissa=0 → result always 0 regardless of exponent.
            VorbisCodebookTestHelpers.writeBits(bits, 0, 32); // minimumValue = 0
            // deltaValue = 1.0: val = mantissa * 2^(exp - 788) (Vorbis spec §3.2.1).
            // mantissa=1, exp=788 → 1 * 2^0 = 1.0.
            VorbisCodebookTestHelpers.writeBits(bits, (788 << 21) | 1, 32); // deltaValue = 1.0
            VorbisCodebookTestHelpers.writeBits(bits, 3, 4); // valueBits = 4
            VorbisCodebookTestHelpers.writeBits(bits, 0, 1); // sequenceP = false
            // 2*2 = 4 multiplicands, each 4 bits.
            VorbisCodebookTestHelpers.writeBits(bits, 0, 4); // mult[0] = 0
            VorbisCodebookTestHelpers.writeBits(bits, 1, 4); // mult[1] = 1
            VorbisCodebookTestHelpers.writeBits(bits, 2, 4); // mult[2] = 2
            VorbisCodebookTestHelpers.writeBits(bits, 3, 4); // mult[3] = 3

            const book = new VorbisCodebook();
            book.parse(new VorbisBitReader(VorbisCodebookTestHelpers.packBits(bits)), new VorbisCodebookScratch());

            // Entry 0 (codeword 0, len 1), then entry 1 (codeword 10, len 2, sent LSB first).
            const dataBits: Array<number> = [];
            VorbisCodebookTestHelpers.writeBits(dataBits, 0b0, 1);
            VorbisCodebookTestHelpers.writeBits(dataBits, 0b01, 2);
            const reader = new VorbisBitReader(VorbisCodebookTestHelpers.packBits(dataBits));
            const out = new Float32Array([10, 20, 30, 40]);
            book.addVQ(reader, out, 0, 4);
            expect(out[0]).toBe(10);
            expect(out[1]).toBe(21);
            expect(out[2]).toBe(30);
            // The vector [2, 3] is cut at `end`.
            book.addVQ(reader, out, 2, 3);
            expect(out[2]).toBe(32);
            expect(out[3]).toBe(40);
        });
    });
});

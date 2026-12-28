import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';
import { describe, expect, it } from 'vitest';

describe('VorbisBitReader', () => {
    describe('ilog', () => {
        it('returns 0 for 0', () => {
            expect(VorbisBitReader.ilog(0)).toBe(0);
        });

        it('returns 1 for 1', () => {
            expect(VorbisBitReader.ilog(1)).toBe(1);
        });

        it('returns 8 for 255', () => {
            expect(VorbisBitReader.ilog(255)).toBe(8);
        });

        it('returns 9 for 256', () => {
            expect(VorbisBitReader.ilog(256)).toBe(9);
        });

        it('returns correct values for powers of 2', () => {
            expect(VorbisBitReader.ilog(2)).toBe(2);
            expect(VorbisBitReader.ilog(4)).toBe(3);
            expect(VorbisBitReader.ilog(8)).toBe(4);
            expect(VorbisBitReader.ilog(1024)).toBe(11);
        });
    });

    describe('readBits (LSB-first)', () => {
        it('reads individual flag bits LSB-first', () => {
            // Byte 0xA3 = 0b10100011 → LSB-first bits: 1,1,0,0,0,1,0,1
            const reader = new VorbisBitReader(new Uint8Array([0xa3]));
            expect(reader.readBits(1)).toBe(1);
            expect(reader.readBits(1)).toBe(1);
            expect(reader.readBits(1)).toBe(0);
            expect(reader.readBits(1)).toBe(0);
            expect(reader.readBits(1)).toBe(0);
            expect(reader.readBits(1)).toBe(1);
            expect(reader.readBits(1)).toBe(0);
            expect(reader.readBits(1)).toBe(1);
        });

        it('reads a 3-bit value', () => {
            // 0x05 = 0b00000101 → first 3 bits (LSB-first) = 0b101 = 5
            const reader = new VorbisBitReader(new Uint8Array([0x05]));
            expect(reader.readBits(3)).toBe(5);
        });

        it('reads a 5-bit value', () => {
            // 0x15 = 0b00010101 → first 5 bits (LSB-first) = 0b10101 = 21
            const reader = new VorbisBitReader(new Uint8Array([0x15]));
            expect(reader.readBits(5)).toBe(21);
        });

        it('reads an 8-bit value spanning a single byte', () => {
            const reader = new VorbisBitReader(new Uint8Array([0xab]));
            expect(reader.readBits(8)).toBe(0xab);
        });

        it('reads a 15-bit value spanning two bytes', () => {
            // Two bytes: [0xCD, 0x42] → 0x42CD in LE = 17101 (15 bits: 0b010_0010_1100_1101 = 0x22CD & 0x7FFF)
            // 15 bits = 0x42CD & 0x7FFF = 0x02CD = 717
            const reader = new VorbisBitReader(new Uint8Array([0xcd, 0x42]));
            expect(reader.readBits(15)).toBe(0x42cd & 0x7fff);
        });

        it('reads a 24-bit value spanning three bytes', () => {
            const reader = new VorbisBitReader(new Uint8Array([0x56, 0x43, 0x42]));
            // LE 24-bit: 0x424356
            expect(reader.readBits(24)).toBe(0x424356);
        });

        it('returns zero-padded bits past end of stream', () => {
            const reader = new VorbisBitReader(new Uint8Array([0xff]));
            reader.readBits(8); // consume all
            expect(reader.readBits(4)).toBe(0);
        });
    });

    describe('readFlag', () => {
        it('reads boolean flags correctly', () => {
            // 0b00000110 → flags: 0, 1, 1, 0...
            const reader = new VorbisBitReader(new Uint8Array([0x06]));
            expect(reader.readFlag()).toBe(false);
            expect(reader.readFlag()).toBe(true);
            expect(reader.readFlag()).toBe(true);
            expect(reader.readFlag()).toBe(false);
        });
    });

    describe('readSignedBits', () => {
        it('returns positive value when sign bit is 0', () => {
            // 3 bits of 0b011 = 3 (positive)
            const reader = new VorbisBitReader(new Uint8Array([0x03]));
            expect(reader.readSignedBits(3)).toBe(3);
        });

        it('returns negative value when sign bit is 1', () => {
            // 3 bits of 0b110 = 6 unsigned; sign-extended from bit 2 → -2
            const reader = new VorbisBitReader(new Uint8Array([0x06]));
            expect(reader.readSignedBits(3)).toBe(-2);
        });
    });

    describe('peekBits / consumeBits', () => {
        it('peekBits does not advance the cursor', () => {
            const reader = new VorbisBitReader(new Uint8Array([0xab]));
            const v1 = reader.peekBits(4);
            const v2 = reader.peekBits(4);
            expect(v1).toBe(v2);
        });

        it('consumeBits advances past peeked bits', () => {
            // 0xAB = 0b10101011 → first 4 bits (LSB) = 0b1011 = 11; next 4 = 0b1010 = 10
            const reader = new VorbisBitReader(new Uint8Array([0xab]));
            expect(reader.peekBits(4)).toBe(0x0b);
            reader.consumeBits(4);
            expect(reader.readBits(4)).toBe(0x0a);
        });
    });

    describe('alignToByte', () => {
        it('discards remaining bits in current byte', () => {
            // Read 3 bits, align, then read full next byte.
            const reader = new VorbisBitReader(new Uint8Array([0xff, 0xab]));
            reader.readBits(3);
            reader.alignToByte();
            expect(reader.readBits(8)).toBe(0xab);
        });

        it('does nothing when already byte-aligned', () => {
            const reader = new VorbisBitReader(new Uint8Array([0xab]));
            reader.readBits(8);
            reader.alignToByte(); // no-op
            expect(reader.isEof).toBe(true);
        });
    });

    describe('isEof', () => {
        it('is false before consuming all bits', () => {
            const reader = new VorbisBitReader(new Uint8Array([0x01]));
            expect(reader.isEof).toBe(false);
        });

        it('is true after consuming all bits', () => {
            const reader = new VorbisBitReader(new Uint8Array([0x01]));
            reader.readBits(8);
            expect(reader.isEof).toBe(true);
        });
    });
});

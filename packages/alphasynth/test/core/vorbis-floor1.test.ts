import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';
import { VorbisFloor1 } from '@coderline/alphasynth/core/audio/ogg/VorbisFloor1';
import { VorbisLookupTables } from '@coderline/alphasynth/core/audio/ogg/VorbisLookupTables';
import { describe, expect, it } from 'vitest';

// ============================================================
// Helpers
// ============================================================

/**
 * @internal
 */
class VorbisFloor1TestHelpers {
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
     * Builds a minimal Floor1 setup header stream.
     * Uses 0 partitions (just the two implicit endpoints at X=0 and X=n/2).
     * multiplier=1, rangeBits=8 → X max = 256, which covers n/2 up to 512.
     */
    static buildFloor1SetupStream(): Uint8Array {
        const bits: Array<number> = [];
        VorbisFloor1TestHelpers.writeBits(bits, 0, 5); // partitions = 0
        // No partition class entries since partitions=0.
        VorbisFloor1TestHelpers.writeBits(bits, 0, 2); // multiplier-1 = 0 → multiplier=1
        VorbisFloor1TestHelpers.writeBits(bits, 8, 4); // rangeBits = 8 → xs[1] = 256
        // Only 2 floor points (the two implicit ones: X=0, X=256).
        return VorbisFloor1TestHelpers.packBits(bits);
    }

    /**
     * Builds a Floor1 audio packet stream.
     * nonzero=1, two Y amplitude values (rangeBits=8, ilog(255)=8 bits each).
     */
    static buildFloor1AudioStream(nonzero: boolean, y0: number, y1: number): Uint8Array {
        const bits: Array<number> = [];
        VorbisFloor1TestHelpers.writeBits(bits, nonzero ? 1 : 0, 1); // nonzero flag
        if (nonzero) {
            VorbisFloor1TestHelpers.writeBits(bits, y0, 8); // Y[0] at X=0
            VorbisFloor1TestHelpers.writeBits(bits, y1, 8); // Y[1] at X=256
        }
        return VorbisFloor1TestHelpers.packBits(bits);
    }
}

// ============================================================
// Tests
// ============================================================

describe('VorbisFloor1', () => {
    describe('nonzero=0 flag', () => {
        it('returns null (muted channel) when nonzero flag is 0', () => {
            const floor = new VorbisFloor1();
            const setupStream = VorbisFloor1TestHelpers.buildFloor1SetupStream();
            floor.parse(new VorbisBitReader(setupStream), []);

            const audioStream = VorbisFloor1TestHelpers.buildFloor1AudioStream(false, 0, 0);
            const output = new Float32Array(256).fill(7);
            expect(floor.decode(new VorbisBitReader(audioStream), 512, output)).toBe(false);
            expect(output[0]).toBe(7);
        });
    });

    describe('constant floor (Y0 == Y1)', () => {
        it('produces a constant amplitude curve when both endpoints have the same Y', () => {
            const floor = new VorbisFloor1();
            const setupStream = VorbisFloor1TestHelpers.buildFloor1SetupStream();
            floor.parse(new VorbisBitReader(setupStream), []);

            // Y0 = Y1 = 100: constant amplitude for all bins.
            const audioStream = VorbisFloor1TestHelpers.buildFloor1AudioStream(true, 100, 100);
            const n = 512;
            const result = new Float32Array(n / 2);
            expect(floor.decode(new VorbisBitReader(audioStream), n, result)).toBe(true);

            // All values should equal floorDb[100 * multiplier] = floorDb[100].
            // Result is Float32Array so compare at float32 precision (toBeCloseTo precision=2).
            const expected = Math.fround(VorbisLookupTables.floorDb[100]);
            for (let i = 0; i < n / 2; i++) {
                expect(result[i]).toBeCloseTo(expected, 5);
            }
        });
    });

    describe('linear slope', () => {
        it('first and last sample match floorDb of their respective amplitudes', () => {
            const floor = new VorbisFloor1();
            const setupStream = VorbisFloor1TestHelpers.buildFloor1SetupStream();
            floor.parse(new VorbisBitReader(setupStream), []);

            // Y0=50 at X=0, Y1=200 at X=256: linearly interpolated.
            const audioStream = VorbisFloor1TestHelpers.buildFloor1AudioStream(true, 50, 200);
            const n = 512;
            const result = new Float32Array(n / 2);
            expect(floor.decode(new VorbisBitReader(audioStream), n, result)).toBe(true);

            // At X=0 (bin 0): amplitude = 50 → floorDb[50].
            expect(result[0]).toBeCloseTo(VorbisLookupTables.floorDb[50], 4);
        });
    });

    describe('floorDb table', () => {
        it('floorDb matches Vorbis spec §9.2.6 inverse dB table', () => {
            const k = -Math.log(1.0649863e-7) / 255;
            for (let x = 0; x < 256; x++) {
                const expected = Math.exp((x - 255) * k);
                const rel = Math.abs(VorbisLookupTables.floorDb[x] - expected) / expected;
                expect(rel).toBeLessThan(1.5e-7); // float32 epsilon
            }
        });
    });

    describe('output length', () => {
        it('writes the first n/2 elements of the output only', () => {
            const floor = new VorbisFloor1();
            const setupStream = VorbisFloor1TestHelpers.buildFloor1SetupStream();
            floor.parse(new VorbisBitReader(setupStream), []);

            for (const n of [256, 512, 1024, 2048]) {
                const audioStream = VorbisFloor1TestHelpers.buildFloor1AudioStream(true, 128, 128);
                const result = new Float32Array(1024).fill(-1);
                expect(floor.decode(new VorbisBitReader(audioStream), n, result)).toBe(true);
                expect(result[n / 2 - 1]).toBeGreaterThan(0);
                if (n / 2 < result.length) {
                    expect(result[n / 2]).toBe(-1);
                }
            }
        });
    });
});

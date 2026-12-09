/**
 * Precomputed lookup tables for the OGG/Vorbis decoder.
 *
 * All tables are allocated once at class-load time and shared across decoder instances.
 * The window builder is called lazily after the identification header is parsed, since
 * block sizes are not known until that point.
 *
 * @internal
 */
export class VorbisLookupTables {
    /**
     * CRC-32 lookup table using the OGG polynomial 0x04C11DB7.
     * Used by OggReader to verify page checksums (OGG framing spec §A).
     */
    static readonly crc32Table: Int32Array = VorbisLookupTables._buildCrc32Table();

    /**
     * Floor 1 amplitude-to-linear conversion table (Vorbis I spec §9.2.6).
     * `table[i] = exp((i − 255) * k)` where `k = −ln(1.0649863e-07) / 255`.
     * Converts a decoded floor amplitude index to a linear multiplier.
     * Index 0 maps to ~1.065e-7 (near silence) and index 255 to 1.0 (unity gain).
     */
    static readonly floorDb: Float32Array = VorbisLookupTables._buildFloorDbTable();

    /**
     * Builds a Vorbis block window with left ramp, flat center, and right ramp
     * (Vorbis I spec §4.3.1, matching NVorbis Mode.CalcWindow).
     *
     * The left ramp length is `prevBlockSize / 2`, the right ramp is
     * `nextBlockSize / 2`, and the center is flat 1.0.  For symmetric blocks
     * (`prev == block == next`) the flat zone is empty and the window reduces
     * to the standard raised-cosine `sin(π/2 · sin²(...))`.
     *
     * @param prevBlockSize  Previous block size (determines left ramp width).
     * @param blockSize      Current block size (window length).
     * @param nextBlockSize  Next block size (determines right ramp width).
     */
    static buildBlockWindow(prevBlockSize: number, blockSize: number, nextBlockSize: number): Float32Array {
        const w = new Float32Array(blockSize);
        const left = prevBlockSize >> 1;
        const right = nextBlockSize >> 1;
        const leftBegin = (blockSize >> 2) - (left >> 1);
        const rightBegin = blockSize - (blockSize >> 2) - (right >> 1);
        const halfPi = Math.PI / 2;

        // Left ramp: raised-cosine slope.
        for (let i = 0; i < left; i++) {
            const x = Math.sin(((i + 0.5) / left) * halfPi);
            w[leftBegin + i] = Math.sin(x * x * halfPi);
        }

        // Flat center zone (1.0).
        for (let i = leftBegin + left; i < rightBegin; i++) {
            w[i] = 1.0;
        }

        // Right ramp: raised-cosine slope (falling).
        for (let i = 0; i < right; i++) {
            const x = Math.sin(((right - i - 0.5) / right) * halfPi);
            w[rightBegin + i] = Math.sin(x * x * halfPi);
        }

        return w;
    }

    private static _buildFloorDbTable(): Float32Array {
        const table = new Float32Array(256);
        const k = -Math.log(1.0649863e-7) / 255;
        for (let i = 0; i < 256; i++) {
            table[i] = Math.exp((i - 255) * k);
        }
        return table;
    }

    private static _buildCrc32Table(): Int32Array {
        const table = new Int32Array(256);
        for (let i = 0; i < 256; i++) {
            let r = i << 24;
            for (let j = 0; j < 8; j++) {
                if ((r & 0x80000000) !== 0) {
                    r = ((r << 1) ^ 0x04c11db7) | 0;
                } else {
                    r = (r << 1) | 0;
                }
            }
            table[i] = r;
        }
        return table;
    }
}

/**
 * Precomputed lookup tables for the OGG/Vorbis decoder.
 *
 * All tables are allocated once at class-load time and shared across decoder instances.
 * The window ramps depend on the block sizes of a stream and are built by each decode job.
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
     * Builds the rising half of the Vorbis window slope of `length` samples (Vorbis I spec §4.3.1):
     * `ramp[i] = sin(π/2 · sin²((i + 0.5) / length · π/2))`. The falling slope is the ramp reversed.
     */
    static buildWindowRamp(length: number): Float32Array {
        const ramp = new Float32Array(length);
        const halfPi = Math.PI / 2;
        for (let i = 0; i < length; i++) {
            const x = Math.sin(((i + 0.5) / length) * halfPi);
            ramp[i] = Math.sin(x * x * halfPi);
        }
        return ramp;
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

/**
 * Utility for encoding synthesizer output as a standard 16-bit PCM WAV file.
 *
 * Produces a well-formed RIFF/WAVE container: a `RIFF` chunk descriptor,
 * a `fmt ` sub-chunk (AudioFormat=1, stereo, 16-bit PCM), and a `data`
 * sub-chunk containing interleaved stereo samples. The total header overhead
 * is 44 bytes.
 *
 * Intended for offline rendering and manual listening tests, not for
 * real-time streaming. A single `encode` call allocates one `Uint8Array`
 * large enough for the complete file.
 *
 * @internal
 */
export class WavWriter {
    /** PCM (uncompressed) audio format tag. */
    private static readonly _audioFormatPcm: number = 1;
    /**
     * Fixed WAV header size in bytes:
     * 12 (RIFF descriptor) + 24 (`fmt ` sub-chunk) + 8 (`data` header) = 44.
     */
    private static readonly _headerSize: number = 44;
    /** Stereo channel count written into every file produced by this class. */
    private static readonly _numChannels: number = 2;
    /** Bits per sample (16-bit signed PCM). */
    private static readonly _bitsPerSample: number = 16;
    /** Bytes per sample frame (2 channels × 2 bytes). */
    private static readonly _blockAlign: number = 4;

    /**
     * Encodes stereo float audio into a complete 16-bit PCM WAV `Uint8Array`.
     *
     * Input samples outside [−1, +1] are clamped before quantisation to
     * prevent signed integer overflow in the output. The returned buffer can
     * be written directly to a `.wav` file or inspected in unit tests.
     *
     * @param left       Left-channel samples normalised to [−1, +1].
     * @param right      Right-channel samples normalised to [−1, +1].
     *                   Must have the same length as `left`.
     * @param sampleRate Sample rate in Hz (e.g. 44100).
     * @returns          Complete WAV file bytes (header + interleaved PCM data).
     */
    encode(left: Float32Array, right: Float32Array, sampleRate: number): Uint8Array {
        if (left.length !== right.length) {
            throw new Error(`WavWriter: left/right buffers must be equal length (${left.length} vs ${right.length})`);
        }
        const numFrames = left.length;
        const byteRate = sampleRate * WavWriter._blockAlign;
        const dataSize = numFrames * WavWriter._blockAlign;
        const fileSize = WavWriter._headerSize + dataSize;

        const out = new Uint8Array(fileSize);
        const view = new DataView(out.buffer);

        // ---- RIFF chunk descriptor (12 bytes) ----
        // "RIFF"
        view.setUint8(0, 0x52);
        view.setUint8(1, 0x49);
        view.setUint8(2, 0x46);
        view.setUint8(3, 0x46);
        view.setUint32(4, fileSize - 8, true); // ChunkSize = fileSize − 8
        // "WAVE"
        view.setUint8(8, 0x57);
        view.setUint8(9, 0x41);
        view.setUint8(10, 0x56);
        view.setUint8(11, 0x45);

        // ---- fmt sub-chunk (24 bytes) ----
        // "fmt "
        view.setUint8(12, 0x66);
        view.setUint8(13, 0x6d);
        view.setUint8(14, 0x74);
        view.setUint8(15, 0x20);
        view.setUint32(16, 16, true); // SubChunk1Size (16 for PCM)
        view.setUint16(20, WavWriter._audioFormatPcm, true); // AudioFormat = 1
        view.setUint16(22, WavWriter._numChannels, true); // NumChannels = 2
        view.setUint32(24, sampleRate, true); // SampleRate
        view.setUint32(28, byteRate, true); // ByteRate
        view.setUint16(32, WavWriter._blockAlign, true); // BlockAlign = 4
        view.setUint16(34, WavWriter._bitsPerSample, true); // BitsPerSample = 16

        // ---- data sub-chunk header (8 bytes) ----
        // "data"
        view.setUint8(36, 0x64);
        view.setUint8(37, 0x61);
        view.setUint8(38, 0x74);
        view.setUint8(39, 0x61);
        view.setUint32(40, dataSize, true); // SubChunk2Size

        // ---- interleaved 16-bit signed PCM samples ----
        // Positive full-scale maps to 32767 (not 32768) to avoid overflow on +1.0.
        // Negative full-scale maps to −32768 (exact signed minimum).
        let byteOff = WavWriter._headerSize;
        for (let i = 0; i < numFrames; i++) {
            const lf = left[i] < -1 ? -1 : left[i] > 1 ? 1 : left[i];
            const rf = right[i] < -1 ? -1 : right[i] > 1 ? 1 : right[i];
            view.setInt16(byteOff, (lf < 0 ? lf * 32768 : lf * 32767) | 0, true);
            byteOff += 2;
            view.setInt16(byteOff, (rf < 0 ? rf * 32768 : rf * 32767) | 0, true);
            byteOff += 2;
        }

        return out;
    }

    /**
     * Returns the total byte length of the WAV file for a given frame count.
     *
     * Useful for pre-allocating a receive buffer before calling `encode`.
     *
     * @param numFrames Number of stereo sample frames.
     * @returns Total file size in bytes (44-byte header + 4 bytes per frame).
     */
    static fileSize(numFrames: number): number {
        return WavWriter._headerSize + numFrames * WavWriter._blockAlign;
    }
}

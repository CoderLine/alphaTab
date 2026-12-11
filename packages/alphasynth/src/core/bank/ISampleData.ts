/**
 * Abstraction over a sound bank's raw PCM sample pool.
 *
 * Decouples the voice engine from the underlying storage format: SF2 banks
 * back this with an `Int16Array` of raw 16-bit samples, while SF3 banks
 * return `isReady() === false` until OGG/Vorbis decoding completes.
 * Consumed by `IRegion` and read sample-by-sample in the oscillator hot path.
 *
 * @internal
 */
export interface ISampleData {
    /**
     * Returns the 16-bit signed PCM sample at the given absolute index into the
     * bank's sample pool, as defined by `shdr.start` plus region offset generators.
     * Returns 0 if `isReady()` is false.
     *
     * **Guard-sample contract (SF2 §7.10):** Implementations MUST provide a
     * readable sample at index `sampleEnd` (one past the last audio sample).
     * The oscillator reads `posInt + 1` during linear interpolation, clamped to
     * `sampleEnd`; if that index is out-of-bounds the interpolation result is
     * undefined. SF2 sample pools always include this guard sample.
     *
     * @param index Absolute sample-pool index (see `IRegion.sampleStart`).
     * @returns 16-bit PCM value in [-32768, 32767], or 0 when not ready.
     */
    getSample(index: int32): number;

    /**
     * Returns `true` once sample data is available for playback.
     * Always `true` for SF2 (raw PCM). For SF3, returns `false` until
     * all OGG/Vorbis streams have been decoded.
     */
    isReady(): boolean;
}

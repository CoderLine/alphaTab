/**
 * A resumable decode of one OGG/Vorbis stream, created by
 * {@link IOggVorbisDecoder.beginDecode}.
 *
 * The host repeatedly calls {@link step} with a bounded work budget until
 * {@link isDone}; bounding the budget bounds the time each call blocks its thread.
 *
 * @internal
 */
export interface IOggVorbisDecodeJob {
    /** `true` once the whole stream is decoded and {@link result} is available. */
    readonly isDone: boolean;

    /** Decoded 16-bit signed PCM (mono; one frame per element), or `null` until {@link isDone}. */
    readonly result: Int16Array | null;

    /**
     * Advances the decode by at most `budget` work units, where one unit is one audio packet.
     * Container and header parsing is indivisible and costs a fixed number of units, so a call
     * may exceed a smaller budget by that amount. Does nothing once done.
     *
     * @param budget Work units this call may spend; values below 1 are treated as 1.
     * @returns Work units actually spent.
     */
    step(budget: number): number;
}

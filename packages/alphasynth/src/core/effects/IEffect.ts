/**
 * Interface implemented by all parallel send effects (reverb, chorus) in the
 * synthesis pipeline.
 *
 * Each effect operates as a fully-wet processor. The caller routes a fraction of
 * each voice's dry signal into the send buses (scaled by `reverbSend` /
 * `chorusSend`), and `processStereo` writes the corresponding wet return into
 * separate output buffers. The caller is responsible for mixing those returns
 * back into the main dry bus.
 *
 * @internal
 */
export interface IEffect {
    /**
     * Processes `count` samples from the stereo send bus and writes the fully-wet
     * return signal into `outputLeft` / `outputRight`. Send and output buffers
     * must be distinct (no in-place processing is supported).
     *
     * @param sendLeft    Left-channel send bus (input, read only).
     * @param sendRight   Right-channel send bus (input, read only).
     * @param outputLeft  Left-channel wet return (output, overwritten not accumulated).
     * @param outputRight Right-channel wet return (output, overwritten not accumulated).
     * @param count       Number of samples to process.
     */
    processStereo(
        sendLeft: Float32Array,
        sendRight: Float32Array,
        outputLeft: Float32Array,
        outputRight: Float32Array,
        count: number
    ): void;

    /** Clears all internal delay-line and filter state to zero. */
    reset(): void;
}

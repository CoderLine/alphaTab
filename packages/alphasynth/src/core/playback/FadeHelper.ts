/**
 * Utility for applying short linear-ramp gain transitions to audio buffers.
 *
 * Used to suppress audible clicks when muting channels or seeking to a new
 * playback position. The ramp length (~220 samples ≈ 5 ms at 44100 Hz) is
 * long enough to prevent transients but short enough not to interfere with
 * deliberate musical fade gestures.
 *
 * @internal
 */
export class FadeHelper {
    /**
     * Number of samples over which a full ramp spans (~5 ms at 44100 Hz).
     * Callers that want a fade shorter than one control block can pass
     * a smaller `count` to `applyToBuffer`.
     */
    static readonly Length: number = 220;

    /**
     * Multiplies each sample in `buffer[0..count)` by a linearly interpolated
     * gain, ramping from `startGain` at index 0 to `endGain` at index
     * `count − 1`.
     *
     * The ramp is computed inline with no temporary allocations. If `count`
     * is 1 the single sample receives `endGain`.
     *
     * @param buffer    Audio buffer to modify in-place.
     * @param count     Number of samples to process (must be ≤ buffer.length).
     * @param startGain Gain applied to sample 0 (0.0 = silence, 1.0 = unity).
     * @param endGain   Gain applied to the last sample.
     */
    static applyToBuffer(buffer: Float32Array, count: number, startGain: number, endGain: number): void {
        if (count <= 0) {
            return;
        }
        if (count === 1) {
            buffer[0] *= endGain;
            return;
        }
        const step = (endGain - startGain) / (count - 1);
        let gain = startGain;
        for (let i = 0; i < count; i++) {
            buffer[i] *= gain;
            gain += step;
        }
    }
}

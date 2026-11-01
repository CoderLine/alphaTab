/**
 * Destination for rendered PCM, owned by the platform host.
 *
 * {@link SynthWorkerHandler} writes 128-frame blocks while `writableFrames >= 128`
 * and stops; the host calls `SynthWorkerHandler.requestRender()` whenever the
 * consumer frees space, and forwards the consumer's position reports to
 * `SynthWorkerHandler.onSamplesPlayed(epoch, totalFrames)`. The sink bounds the
 * amount of audio between generation and output (the target buffer fill), so
 * control changes take effect after at most that much buffered audio.
 *
 * Web: `PortAudioSink` (pooled transferable chunks over a worker ↔ worklet
 * `MessagePort`). Native hosts back it with an SPSC ring read by the audio
 * callback.
 *
 * Epochs: every {@link flush} starts a new epoch. Reports carry the epoch the
 * consumer was playing; the handler ignores reports of other epochs, so frames
 * counted before a flush never move the position after it. The epoch before
 * the first flush is 0.
 *
 * @public
 */
export interface ISynthAudioSink {
    /** Stereo frames acceptable now without exceeding the configured buffer fill. */
    readonly writableFrames: number;

    /**
     * Appends `frames` interleaved stereo frames from `samples[0..2*frames)`. Never
     * blocks; callers keep `frames <= writableFrames`. The sink copies the data.
     */
    write(samples: Float32Array, frames: number): void;

    /**
     * Hands any partially filled chunk to the consumer. Called at the end of each
     * render burst and before the handler waits for the output to drain.
     */
    commit(): void;

    /**
     * Drops queued and in-flight audio and starts a new epoch. The consumer fades
     * the audio it is currently playing over `fadeFrames` before it goes silent,
     * then sends a final report for the old epoch (frames played including the
     * fade) followed by a report for the new epoch.
     *
     * @param fadeFrames Output frames over which the consumer fades to silence.
     * @returns The new epoch.
     */
    flush(fadeFrames: number): number;
}

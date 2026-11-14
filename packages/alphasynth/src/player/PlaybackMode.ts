/**
 * Playback-source mode for the synthesis worker.
 *
 * Two orthogonal gates on {@link SynthWorkerHandler} implement these modes
 * (so the future simultaneous mode is additive rather than a rewrite):
 *
 * - `_audioGenerationEnabled: boolean` — render loop calls `synthesize()`
 *   and writes the ring buffer; also gates `noteOn` voice allocation.
 * - `_positionSource: number` — whether `currentTick` derives from output-
 *   consumed frames or from external-time updates.
 *
 * | Mode                | _audioGenerationEnabled | _positionSource     |
 * | ------------------- | ----------------------- | ------------------- |
 * | Synthesized         | true                    | SequencerOutput (0) |
 * | ExternalClockOnly   | false                   | ExternalMedia   (1) |
 * | ExternalClockMixed  | true                    | ExternalMedia   (1) | (reserved)
 *
 * Only `Synthesized` and `ExternalClockOnly` are implemented today.
 * `ExternalClockMixed` is reserved for a simultaneous-playback mode
 * (synthesized MIDI mixed with backing-track audio, synced to the media
 * clock); drift reconciliation for that mode is not yet implemented.
 *
 * @public
 */
export enum PlaybackMode {
    /** Normal synthesized playback. Sequencer drives position from output frames. */
    Synthesized = 0,
    /**
     * External clock only: a backing track or video defines the position and
     * nothing is rendered. Players following a media in alphaTab request it and
     * run on a {@link PlaybackTimeline} in the thread receiving the media times,
     * which follows the media through a {@link MediaClock}. A
     * {@link SynthWorkerHandler} switched to it mutes its synthesizer (no voice
     * allocation, render loop no-op) and advances its sequencer from the
     * external-time updates, so channel state and the played events stay in sync.
     */
    ExternalClockOnly = 1,
    /**
     * Reserved for a simultaneous-playback mode (synth + external media
     * audible together, synced via the external clock). Not yet
     * implemented; the worker rejects this value — do not set.
     */
    ExternalClockMixed = 2
}

/**
 * Origin of `currentTick` on the synthesis worker. The default (and the
 * value used in `PlaybackMode.Synthesized`) is output-frame-driven
 * position; `ExternalClockOnly` switches to external-time-driven advances.
 *
 * @public
 */
export enum PositionSource {
    /** Position derives from output-consumed frames (ring-buffer backpressure). */
    SequencerOutput = 0,
    /** Position derives from `externalTimeUpdate` messages. */
    ExternalMedia = 1
}

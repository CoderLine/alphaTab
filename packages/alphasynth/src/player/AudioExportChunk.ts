/**
 * A single chunk of rendered audio produced by {@link AudioExporterCore.render}
 * or {@link AudioExporter.render}.
 *
 * `currentTick`/`currentTimeMs` report the START of the rendered chunk (the
 * pre-render position); `nextTick` is the position after it. alphaTab's
 * `AudioExportChunk.currentTime` is the chunk start too, but its `currentTick`
 * is the tick after the chunk — an adapter maps that to `nextTick`. `endTick`
 * and `endTimeMs` report the total duration of the song (constant across all chunks of a
 * given render, also when a playback range bounds the rendered part). With
 * sync points the times are backing-track times.
 *
 * @record
 *
 * @internal
 */
export interface AudioExportChunk {
    /**
     * Interleaved stereo samples (`length = frames * 2`, left/right alternating).
     * Chunks are newly allocated per render call and safe for the caller to
     * retain or transfer.
     */
    samples: Float32Array;

    /** Position at the START of the chunk, in milliseconds. */
    currentTimeMs: number;

    /** Total song duration in milliseconds. */
    endTimeMs: number;

    /** Position at the START of the chunk, in MIDI ticks. */
    currentTick: number;

    /** Position at the END of the chunk, in MIDI ticks. */
    nextTick: number;

    /** Total song duration in MIDI ticks. */
    endTick: number;
}

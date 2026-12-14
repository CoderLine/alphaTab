/**
 * Anchor pair tying MIDI tick / millisecond positions to external-media
 * ("sync") playback time, with the BPM and master-bar metadata needed by
 * UI cursor-animation. Hosts install an array of these via
 * {@link SynthPlayer.updateSyncPoints} so {@link SyncPointMath} can
 * piecewise-linearly map between synth song-time and external-media time.
 *
 * The 7-field shape mirrors alphaTab's `BackingTrackSyncPoint`. With no
 * anchors installed the sequencer falls back to identity mapping
 * (`syncTimeMs === synthTimeMs`) and never reads these fields.
 *
 * @record
 *
 * @internal
 */
export interface BackingTrackSyncPoint {
    /** MIDI-side position in ticks at this anchor. */
    synthTick: number;
    /** MIDI-side position in milliseconds at this anchor. */
    synthTime: number;
    /** MIDI-side tempo in BPM at this anchor (for cursor-animation speed). */
    synthBpm: number;
    /** External-media ("sync") position in milliseconds at this anchor. */
    syncTime: number;
    /** External-media BPM at this anchor (for cursor-animation speed). */
    syncBpm: number;
    /** Zero-based index of the master bar this anchor falls in. */
    masterBarIndex: number;
    /** Occurrence index of the master bar (supports repeat structures). */
    masterBarOccurence: number;
}

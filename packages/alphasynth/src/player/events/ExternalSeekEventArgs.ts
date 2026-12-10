/**
 * Argument passed to {@link SynthPlayer.externalSeekRequested} listeners: the
 * external-media time the worker positioned the sequencer at, which the host
 * applies to its media element (alphaTab `IBackingTrackSynthOutput.seekTo`).
 *
 * @internal
 */
export class ExternalSeekEventArgs {
    /** Target position on the external media's timeline, in milliseconds. */
    public readonly timeMs: number;

    public constructor(timeMs: number) {
        this.timeMs = timeMs;
    }
}

import type { PlaybackRange } from '@coderline/alphasynth/player/SynthPlayer';

/**
 * Argument passed to {@link SynthPlayer.playbackRangeChanged} listeners: the
 * playback range the synthesis worker now applies (alphaTab
 * `PlaybackRangeChangedEventArgs`).
 *
 * @internal
 */
export class PlaybackRangeChangedEventArgs {
    /** The active range, or `null` when the whole song plays. */
    public readonly playbackRange: PlaybackRange | null;

    public constructor(playbackRange: PlaybackRange | null) {
        this.playbackRange = playbackRange;
    }
}

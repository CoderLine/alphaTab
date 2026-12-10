import type { PlayerState } from '@coderline/alphasynth/player/PlayerState';

/**
 * Argument passed to {@link SynthPlayer.stateChanged} listeners.
 *
 * `stopped` distinguishes a hard stop (host called `stop()`, MIDI was
 * reloaded mid-play) from a pause / pause-for-loop / song-ended-naturally
 * event; it is `true` only when the host or an internal reset flipped the
 * worker to idle without the song reaching its end naturally.
 *
 * @internal
 */
export class PlayerStateChangedEventArgs {
    /** The new {@link PlayerState}. */
    public readonly state: PlayerState;
    /** `true` when the transition is a hard stop, `false` otherwise. */
    public readonly stopped: boolean;

    public constructor(state: PlayerState, stopped: boolean) {
        this.state = state;
        this.stopped = stopped;
    }
}

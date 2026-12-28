/**
 * Playback state exposed by {@link SynthPlayer.state}. Matches alphaTab's
 * `PlayerState` enum exactly — only two values. A hard stop is represented
 * as `Paused` paired with `stopped=true` on the `stateChanged` event; a
 * pause-at-end-of-song or pause-for-loop is `Paused` with `stopped=false`.
 *
 * @internal
 */
export enum PlayerState {
    Paused = 0,
    Playing = 1
}

import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';

/**
 * A platform clock of a player: its time (see {@link ISynthClock}) and a periodic tick on the
 * thread that created it, the thread hosting the player's {@link PlaybackTimeline}. Implemented
 * per platform (web: `WebPlayerClock`; .NET and Android: the clocks of alphaTab's player factories).
 *
 * @internal
 */
export interface ITickingClock extends ISynthClock {
    /**
     * Calls `onTick` every `intervalMs` milliseconds on the calling thread until ticking is
     * stopped. A call while ticking restarts the period with the new callback.
     */
    startTicking(intervalMs: number, onTick: () => void): void;

    /** Ends the ticks; no tick arrives after this call, also none already on its way. */
    stopTicking(): void;
}

import type { ExternalSeekEventArgs } from '@coderline/alphasynth/player/events/ExternalSeekEventArgs';
import type { PlayerStateChangedEventArgs } from '@coderline/alphasynth/player/events/PlayerStateChangedEventArgs';
import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
import { PlayerState } from '@coderline/alphasynth/player/PlayerState';
import type { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { IExternalMediaHandler } from '@coderline/alphasynth/webaudio/IExternalMediaHandler';

/**
 * Wires an `HTMLAudioElement` / `HTMLVideoElement`-backed
 * {@link IExternalMediaHandler} to a {@link SynthPlayer} configured in
 * {@link PlaybackMode.ExternalClockOnly}.
 *
 * - Forwards `timeupdate` to `SynthPlayer.updateExternalTime`.
 * - Forwards `ratechange` to `SynthPlayer.setExternalRate`.
 * - Applies the worker's `externalSeekRequested` (player seeks, the rewind of
 *   a stop, loops) to the handler and pauses the handler whenever the player
 *   leaves the playing state, so a finished song also stops the media.
 * - On `ended`, calls `player.stop()` (the media ran out before the song did).
 * - On `durationchange`, forwards the new duration to the worker (used
 *   for tail interpolation).
 *
 * Sub-beat timing precision: browsers fire `timeupdate` at ~4–60 Hz with
 * up to ~100 ms granularity on some platforms. Hosts that need finer
 * cursor highlighting can synthesise timestamps via `requestAnimationFrame`
 * + `media.currentTime` and call `SynthPlayer.updateExternalTime` directly
 * — the bridge is a convenience wrapper, not a requirement.
 *
 * Web-only: uses `HTMLMediaElement` event listeners.
 */
export class ExternalMediaBridge {
    private readonly _player: SynthPlayer;
    private readonly _handler: IExternalMediaHandler;
    private readonly _media: HTMLMediaElement;
    private readonly _onTimeUpdate: () => void;
    private readonly _onRateChange: () => void;
    private readonly _onEnded: () => void;
    private readonly _onDurationChange: () => void;
    private readonly _unsubscribers: Array<() => void> = [];
    private _disposed: boolean = false;

    /**
     * Creates and attaches the bridge. The caller keeps ownership of the
     * media element; call {@link dispose} to remove listeners.
     *
     * @param player  `SynthPlayer` to drive.
     * @param handler `IExternalMediaHandler` implementation (the source of
     *                 truth for play/pause/seek/rate).
     * @param media   The underlying `HTMLMediaElement` whose events we
     *                 observe (`timeupdate`, `ratechange`, `ended`,
     *                 `durationchange`).
     */
    constructor(player: SynthPlayer, handler: IExternalMediaHandler, media: HTMLMediaElement) {
        this._player = player;
        this._handler = handler;
        this._media = media;

        this._onTimeUpdate = () => {
            if (this._disposed) {
                return;
            }
            this._player.updateExternalTime(this._media.currentTime * 1000);
        };
        this._onRateChange = () => {
            if (this._disposed) {
                return;
            }
            this._player.setExternalRate(this._media.playbackRate);
        };
        this._onEnded = () => {
            if (this._disposed) {
                return;
            }
            this._player.stop();
        };
        this._onDurationChange = () => {
            if (this._disposed) {
                return;
            }
            const dur = this._media.duration;
            if (Number.isFinite(dur)) {
                this._player.setBackingTrackDuration(dur * 1000);
            }
        };

        media.addEventListener('timeupdate', this._onTimeUpdate);
        media.addEventListener('ratechange', this._onRateChange);
        media.addEventListener('ended', this._onEnded);
        media.addEventListener('durationchange', this._onDurationChange);

        this._unsubscribers.push(
            player.externalSeekRequested.on((e: ExternalSeekEventArgs) => {
                if (!this._disposed) {
                    this._handler.seek(e.timeMs);
                }
            })
        );
        // `stateChanged` replays the current state to a new subscriber; that
        // replay must not pause media the host started.
        let subscribed = false;
        this._unsubscribers.push(
            player.stateChanged.on((e: PlayerStateChangedEventArgs) => {
                if (subscribed && !this._disposed && e.state !== PlayerState.Playing) {
                    this._handler.pause();
                }
            })
        );
        subscribed = true;

        // Push an initial duration if the media is already primed.
        const initialDuration = media.duration;
        if (Number.isFinite(initialDuration) && initialDuration > 0) {
            player.setBackingTrackDuration(initialDuration * 1000);
        }
    }

    /**
     * Delegates play/pause/seek to the underlying handler; the player stays
     * in ExternalClockOnly mode (no audio), but hosts that want unified
     * transport can call these instead of touching the media element
     * directly.
     */
    play(): void {
        this._handler.play();
        this._player.play();
    }

    pause(): void {
        this._handler.pause();
        this._player.pause();
    }

    seek(timeMs: number): void {
        this._handler.seek(timeMs);
        this._player.updateExternalTime(timeMs);
    }

    setRate(rate: number): void {
        this._handler.setRate(rate);
        this._player.setExternalRate(rate);
    }

    /** Removes all listeners. Safe to call more than once. */
    dispose(): void {
        if (this._disposed) {
            return;
        }
        this._disposed = true;
        for (const unsubscribe of this._unsubscribers) {
            unsubscribe();
        }
        this._media.removeEventListener('timeupdate', this._onTimeUpdate);
        this._media.removeEventListener('ratechange', this._onRateChange);
        this._media.removeEventListener('ended', this._onEnded);
        this._media.removeEventListener('durationchange', this._onDurationChange);
    }

    /** Active mode (always `PlaybackMode.ExternalClockOnly` while attached). */
    get mode(): number {
        return PlaybackMode.ExternalClockOnly;
    }
}

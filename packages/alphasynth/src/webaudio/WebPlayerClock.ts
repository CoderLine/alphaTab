import type { ITickingClock } from '@coderline/alphasynth/player/ITickingClock';

/**
 * The browser clock of a player: `performance.timeOrigin + performance.now()`, one time for the
 * page and its workers, and a `setInterval` tick on the page's event loop.
 *
 * @internal
 */
export class WebPlayerClock implements ITickingClock {
    private _interval: ReturnType<typeof setInterval> | null = null;

    now(): number {
        return performance.timeOrigin + performance.now();
    }

    startTicking(intervalMs: number, onTick: () => void): void {
        this.stopTicking();
        this._interval = setInterval(onTick, intervalMs);
    }

    stopTicking(): void {
        if (this._interval !== null) {
            clearInterval(this._interval);
            this._interval = null;
        }
    }
}

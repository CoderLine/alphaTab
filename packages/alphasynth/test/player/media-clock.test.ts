import { MediaClock, MediaObservation } from '@coderline/alphasynth/player/MediaClock';
import { describe, expect, it } from 'vitest';

/**
 * Feeds a {@link MediaClock} with a synthetic media: its true time at clock moment `t` is
 * `offset + rate * t`. Expected values come from that timing, never from the clock.
 *
 * @internal
 */
class MediaClockTestMedia {
    public readonly clock: MediaClock = new MediaClock();
    public rate: number = 1;
    public offset: number = 0;
    /** Observation kinds, in order. */
    public readonly kinds: Array<MediaObservation> = [];
    /** `|prediction - true media time|` at each observation moment, taken before the observation. */
    public readonly errors: Array<number> = [];

    public truth(moment: number): number {
        return this.offset + this.rate * moment;
    }

    /** Observes the media time `value` at `moment`, recording the prediction error first. */
    public observe(value: number, moment: number): MediaObservation {
        if (this.clock.isMoving(moment)) {
            this.errors.push(Math.abs(this.clock.predict(moment) - this.truth(moment)));
        }
        const kind = this.clock.observe(value, moment);
        this.kinds.push(kind);
        return kind;
    }

    public seeks(): number {
        return this.kinds.filter(
            (k: MediaObservation) => k === MediaObservation.ForwardSeek || k === MediaObservation.BackwardSeek
        ).length;
    }

    public maxError(fromIndex: number): number {
        let max = 0;
        for (let i = fromIndex; i < this.errors.length; i++) {
            max = Math.max(max, this.errors[i]);
        }
        return max;
    }
}

describe('MediaClockTests', () => {
    function regularUpdates(interval: number): MediaClockTestMedia {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        for (let t = interval; t <= 20000; t += interval) {
            media.observe(media.truth(t), t);
        }
        return media;
    }

    it('regular-updates-are-syncs-with-exact-prediction', () => {
        for (const interval of [50, 100, 250, 500]) {
            const media = regularUpdates(interval);
            expect(media.seeks()).toBe(0);
            expect(media.kinds.every((k: MediaObservation) => k === MediaObservation.Sync)).toBe(true);
            expect(media.errors.length).toBe(20000 / interval - 1);
            expect(media.maxError(0)).toBeLessThan(1e-6);
        }
    });

    it('a-50-ms-poll-of-a-250-ms-staircase-is-followed', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        for (let t = 50; t <= 20000; t += 50) {
            const kind = media.observe(Math.floor(t / 250) * 250, t);
            expect(kind).toBe(t % 250 === 0 ? MediaObservation.Sync : MediaObservation.Unchanged);
        }
        expect(media.seeks()).toBe(0);
        // the time changes every 250 ms: the predictions at those moments are exact
        expect(media.maxError(0)).toBeLessThan(1e-6);
        expect(media.clock.intervalMs).toBe(250);
    });

    it('updates-delayed-by-up-to-30-ms-are-syncs', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        const delays = [0, 30, 12, 25, 3, 18, 29, 7, 21, 14];
        let n = 0;
        for (let t = 50; t <= 20000; t += 50) {
            // the value read at `t` arrives `delay` ms later, stale by that much
            const delay = delays[n % delays.length];
            media.observe(media.truth(t), t + delay);
            n++;
        }
        expect(media.seeks()).toBe(0);
        // the values lag the media by 15.9 ms on average (30 ms at most): the prediction lags by about as much
        let sum = 0;
        for (let i = 10; i < media.errors.length; i++) {
            sum += media.errors[i];
        }
        const mean = sum / (media.errors.length - 10);
        expect(mean).toBeLessThanOrEqual(15.9 + 2);
        expect(media.maxError(10)).toBeLessThanOrEqual(30 + 5);
        expect(media.clock.rate).toBeCloseTo(1, 2);
    });

    it('late-updates-after-a-stall-of-the-receiver-are-syncs', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        // the receiving thread is blocked 150 ms, later 400 ms: the media played on meanwhile
        t += 150;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        t += 400;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        for (let i = 0; i < 10; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.seeks()).toBe(0);
        expect(Math.abs(media.clock.predict(t + 20) - media.truth(t + 20))).toBeLessThan(1e-6);
    });

    it('media-seeks-are-detected-at-the-first-update', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        const lineBefore = media.clock.lineId;
        // the media jumps 3 s ahead on its own
        media.offset = 3000;
        t += 50;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.ForwardSeek);
        expect(media.clock.lineId).toBe(lineBefore + 1);
        t += 50;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        // and 5 s back
        media.offset = -2000;
        t += 50;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.BackwardSeek);
        expect(media.clock.lineId).toBe(lineBefore + 2);
        for (let i = 0; i < 10; i++) {
            t += 50;
            expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        }
        expect(Math.abs(media.clock.predict(t + 30) - media.truth(t + 30))).toBeLessThan(1e-6);
    });

    it('a-stalled-media-stops-after-twice-the-update-interval', () => {
        for (const interval of [50, 200]) {
            const media = new MediaClockTestMedia();
            media.clock.play(0);
            let t = 0;
            for (let i = 0; i < 20; i++) {
                t += interval;
                media.observe(media.truth(t), t);
            }
            // the media stands still (buffering): polled values do not change
            const horizon = Math.max(250, 2 * interval);
            const stalled = media.truth(t);
            const lastChange = t;
            for (let p = lastChange + 10; p <= lastChange + horizon; p += 10) {
                media.observe(stalled, p);
                expect(media.clock.isMoving(p)).toBe(true);
            }
            expect(media.clock.isMoving(lastChange + horizon + 1)).toBe(false);
            expect(media.clock.horizonMs).toBe(horizon);
        }
    });

    it('the-horizon-follows-the-median-of-the-last-eight-intervals', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 8; i++) {
            t += 200;
            media.observe(media.truth(t), t);
        }
        // three short intervals do not move the median of the last eight (five of 200, three of 50)
        for (let i = 0; i < 3; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.clock.horizonMs).toBe(400);
        // five more: the median is now 50, the horizon its lower bound
        for (let i = 0; i < 5; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.clock.horizonMs).toBe(250);
    });

    it('a-media-at-rate-1-under-requested-speed-2-is-followed', () => {
        const media = new MediaClockTestMedia();
        media.clock.setSpeed(2, 0);
        media.clock.play(0);
        for (let t = 50; t <= 10000; t += 50) {
            media.observe(media.truth(t), t);
        }
        expect(media.seeks()).toBe(0);
        expect(media.clock.rate).toBeCloseTo(1, 6);
        expect(Math.abs(media.clock.predict(10040) - 10040)).toBeLessThan(1e-6);
    });

    it('the-measured-rate-survives-a-seek-and-restarts-at-a-speed-change', () => {
        const media = new MediaClockTestMedia();
        media.rate = 0.8;
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 60; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.clock.rate).toBeCloseTo(0.8, 6);
        media.offset = 5000;
        t += 50;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.ForwardSeek);
        expect(media.clock.rate).toBeCloseTo(0.8, 6);
        t += 50;
        media.observe(media.truth(t), t);
        expect(Math.abs(media.clock.predict(t + 40) - media.truth(t + 40))).toBeLessThan(1e-6);

        const line = media.clock.lineId;
        media.clock.setSpeed(1.5, t);
        expect(media.clock.rate).toBe(1.5);
        expect(media.clock.lineId).toBe(line + 1);
    });

    it('a-requested-seek-anchors-at-its-target-until-the-media-advances', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 20; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        media.clock.seek(10000, t);
        expect(media.clock.predict(t + 30)).toBe(10000);
        expect(media.clock.isMoving(t + 30)).toBe(false);
        // the media reports the target until it plays from there
        expect(media.clock.observe(10000, t + 20)).toBe(MediaObservation.Unchanged);
        expect(media.clock.observe(10050, t + 50)).toBe(MediaObservation.Sync);
        expect(media.clock.isMoving(t + 60)).toBe(true);
        expect(media.clock.predict(t + 70)).toBeCloseTo(10070, 6);
    });

    it('paused-updates-place-the-media-time', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        for (let t = 50; t <= 1000; t += 50) {
            media.observe(media.truth(t), t);
        }
        media.clock.pause(1000);
        expect(media.clock.isMoving(1010)).toBe(false);
        expect(media.clock.observe(1100, 1500)).toBe(MediaObservation.Sync);
        expect(media.clock.observe(5000, 1600)).toBe(MediaObservation.ForwardSeek);
        expect(media.clock.observe(4000, 1700)).toBe(MediaObservation.BackwardSeek);
        expect(media.clock.predict(2000)).toBe(4000);
        expect(media.clock.isMoving(2000)).toBe(false);
    });

    it('a-media-reporting-right-after-play-and-then-every-500-ms-keeps-moving-between-its-updates', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        // the first report follows play at once, all later ones every 500 ms
        media.observe(media.truth(3), 3);
        let t = 3;
        for (let i = 0; i < 6; i++) {
            t += 500;
            expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        }
        // the interval is learned from the updates: the media counts as moving until the next one
        expect(media.clock.horizonMs).toBeCloseTo(1000, 6);
        expect(media.clock.isMoving(t + 450)).toBe(true);
        expect(media.clock.predict(t + 450)).toBeCloseTo(media.truth(t + 450), 6);
        expect(media.seeks()).toBe(0);
    });
});
